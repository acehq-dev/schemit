// SPDX-License-Identifier: Apache-2.0

import { overfull, runChecks, type Check, type CheckContext } from "./check.ts";
import { isTracing, sharedNarrowing } from "./sharing.ts";
import { settle } from "./waiting.ts";
import { SchemaError, toIssue, type Finding, type Issue, type PathPart } from "./issue.ts";

export interface Meta {
  id?: string;
  title?: string;
  description?: string;
  examples?: readonly unknown[];
  [key: string]: unknown;
}

export type Absence = "refused" | "skipped" | "filled";

export type Parsed<T> =
  | { success: true; data: T; error?: undefined }
  | { success: false; data?: undefined; error: SchemaError };

export type Wording =
  | string
  | {
      readonly message?: string | undefined;
      readonly path?: readonly PathPart[] | undefined;
      readonly abort?: boolean | undefined;
    };

export type output<T extends { readonly "~output": unknown }> = T["~output"];
export type input<T extends { readonly "~input": unknown }> = T["~input"];
export type { output as infer };

export type Omits<T> = T extends { readonly "~omits": true } ? true : false;
export type Skips<T> = T extends { readonly "~skips": true } ? true : false;

export interface StandardIssue {
  readonly message: string;
  readonly path: readonly PathPart[];
}

export interface Standard<In, Out> {
  readonly version: 1;
  readonly vendor: "schemit";
  readonly validate: (
    value: unknown,
  ) =>
    | { readonly value: Out; readonly issues?: undefined }
    | { readonly issues: readonly StandardIssue[] };
  readonly types?: { readonly input: In; readonly output: Out } | undefined;
}

function inherited(notes: Meta | undefined): Meta | undefined {
  if (notes?.id === undefined) return notes;
  const { id: _id, ...kept } = notes;
  return kept;
}

export const worded = (wording: Wording | undefined): Exclude<Wording, string> =>
  typeof wording === "string" ? { message: wording } : (wording ?? {});

export interface AnySchema {
  readonly "~output": unknown;
  readonly "~input": unknown;
  readonly "~omits"?: boolean;
  readonly "~skips"?: boolean;
  readonly type: string;
  readonly checks: readonly Check[];
  readonly source: AnySchema | undefined;
  readonly notes: Meta | undefined;
  readonly absence: Absence;
  readonly omittable: boolean;
  readonly fixed: readonly unknown[] | undefined;
  readonly bare: number;
  tags(key: string): readonly unknown[] | undefined;
  run(value: unknown, findings: Finding[]): unknown;
}

export const bareNothing = 0;
export const bareText = 8;
export const bareNumber = 16;
export const bareFlag = 32;

export const isBare = (kinds: number, value: unknown): boolean => {
  switch (typeof value) {
    case "string":
      return (kinds & bareText) !== 0;
    case "number":
      return (kinds & bareNumber) !== 0 && Number.isFinite(value);
    case "boolean":
      return (kinds & bareFlag) !== 0;
    default:
      return false;
  }
};

class Refusal {
  readonly success = false;
  private readonly findings: readonly Finding[];
  private made: SchemaError | undefined = undefined;

  constructor(findings: readonly Finding[]) {
    this.findings = findings;
  }

  get error(): SchemaError {
    return (this.made ??= new SchemaError(this.findings.map(toIssue)));
  }
}

export abstract class Schema<out Out = unknown, out In = unknown> {
  declare readonly "~output": Out;
  declare readonly "~input": In;
  declare readonly "~omits"?: boolean;
  declare readonly "~skips"?: boolean;

  declare readonly checks: readonly Check[];
  declare readonly source: AnySchema | undefined;
  declare readonly notes: Meta | undefined;

  static [Symbol.hasInstance](value: unknown): boolean {
    settle(value);
    return Function.prototype[Symbol.hasInstance].call(this, value);
  }

  abstract get type(): string;

  abstract read(value: unknown, findings: Finding[]): unknown;

  get absence(): Absence {
    return "refused";
  }

  get omittable(): boolean {
    return false;
  }

  get fixed(): readonly unknown[] | undefined {
    return undefined;
  }

  get bare(): number {
    return bareNothing;
  }

  tags(_key: string): readonly unknown[] | undefined {
    return undefined;
  }

  run(value: unknown, findings: Finding[]): unknown {
    const from = findings.length;
    const read = this.read(value, findings);
    return this.checks.length === 0 ? read : runChecks(this.checks, read, findings, from);
  }

  safeParse(value: unknown): Parsed<Out> {
    const findings: Finding[] = [];
    const data = this.run(value, findings);
    return findings.length === 0 ? { success: true, data: data as Out } : new Refusal(findings);
  }

  parse(value: unknown): Out {
    const parsed = this.safeParse(value);
    if (parsed.success) return parsed.data;
    throw parsed.error;
  }

  get "~standard"(): Standard<In, Out> {
    return {
      version: 1,
      vendor: "schemit",
      validate: (value) => {
        const parsed = this.safeParse(value);
        return parsed.success ? { value: parsed.data } : { issues: parsed.error.issues };
      },
    };
  }

  protected copy(changes: object): this {
    return Object.assign(
      Object.create(Object.getPrototypeOf(this) as object) as this,
      this,
      isTracing() ? { source: this } : undefined,
      changes,
    );
  }

  check(...checks: readonly Check[]): this {
    return sharedNarrowing(this, checks, () =>
      this.copy({ checks: this.checks.concat(checks), notes: inherited(this.notes) }),
    );
  }

  refine(fn: (value: Out) => unknown, wording?: Wording): this {
    return this.check({ check: "custom", fn, ...worded(wording) });
  }

  superRefine(fn: (value: Out, context: CheckContext) => void): this {
    return this.check({ check: "inspect", fn });
  }

  meta(): Meta | undefined;
  meta(notes: Meta): this;
  meta(notes?: Meta): this | Meta | undefined {
    if (notes === undefined) return this.notes;
    return this.copy({ notes: { ...inherited(this.notes), ...notes } });
  }

  describe(description: string): this {
    return this.meta({ description });
  }

  optional(): OptionalSchema<this> {
    return new OptionalSchema(this);
  }

  nullable(): NullableSchema<this> {
    return new NullableSchema(this);
  }

  nullish(): OptionalSchema<NullableSchema<this>> {
    return new OptionalSchema(new NullableSchema(this));
  }

  default(value: Present<Out> | (() => Present<Out>)): DefaultSchema<this> {
    return new DefaultSchema(this, value);
  }

  prefault(value: In | (() => In)): PrefaultSchema<this> {
    return new PrefaultSchema(this, value);
  }

  catch(value: Out | ((failure: CatchFailure) => Out)): CatchSchema<this> {
    return new CatchSchema(this, value);
  }

  transform<New>(
    change: (value: Out, context: TransformContext) => New,
  ): PipeSchema<this, TransformSchema<Awaited<New>, Out>> {
    return new PipeSchema(this, new TransformSchema<Awaited<New>, Out>(change as never));
  }

  pipe<Next extends AnySchema>(next: Next): PipeSchema<this, Next> {
    return new PipeSchema(this, next);
  }

  array(): ArraySchema<this> {
    return new ArraySchema(this);
  }

  or<Other extends AnySchema>(other: Other): UnionSchema<readonly [this, Other]> {
    return new UnionSchema([this, other] as const);
  }

  brand<Name extends string>(): BrandedSchema<this, Name> {
    return this as unknown as BrandedSchema<this, Name>;
  }

  and<Other extends AnySchema>(other: Other): IntersectionSchema<this, Other> {
    return new IntersectionSchema(this, other);
  }

  readonly(): ReadonlySchema<this> {
    return new ReadonlySchema(this);
  }
}

const unset: Pick<Schema, "checks" | "source" | "notes"> = {
  checks: [],
  source: undefined,
  notes: undefined,
};
Object.assign(Schema.prototype, unset);

type Present<T> = T extends undefined ? never : T;

export abstract class Wrapper<out Inner extends AnySchema, out Out, out In> extends Schema<
  Out,
  In
> {
  readonly inner: Inner;

  constructor(inner: Inner) {
    super();
    this.inner = inner;
  }

  unwrap(): Inner {
    return this.inner;
  }

  override get bare(): number {
    return this.checks.length === 0 ? this.inner.bare : bareNothing;
  }
}

export class OptionalSchema<out Inner extends AnySchema = AnySchema> extends Wrapper<
  Inner,
  output<Inner> | undefined,
  input<Inner> | undefined
> {
  declare readonly "~omits": true;
  declare readonly "~skips": true;
  get type(): "optional" {
    return "optional";
  }

  override get absence(): Absence {
    return this.inner.absence === "filled" ? "filled" : "skipped";
  }

  override get omittable(): boolean {
    return true;
  }

  override get fixed(): readonly unknown[] | undefined {
    const { fixed } = this.inner;
    return fixed && [...fixed, undefined];
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (value !== undefined) return this.inner.run(value, findings);
    if (this.inner.absence !== "filled") return undefined;
    const own: Finding[] = [];
    const read = this.inner.run(undefined, own);
    return own.length === 0 ? read : undefined;
  }
}

export class NullableSchema<out Inner extends AnySchema = AnySchema> extends Wrapper<
  Inner,
  output<Inner> | null,
  input<Inner> | null
> {
  declare readonly "~omits": Omits<Inner>;
  declare readonly "~skips": Skips<Inner>;
  get type(): "nullable" {
    return "nullable";
  }

  override get absence(): Absence {
    return this.inner.absence;
  }

  override get omittable(): boolean {
    return this.inner.omittable;
  }

  override get fixed(): readonly unknown[] | undefined {
    const { fixed } = this.inner;
    return fixed && [...fixed, null];
  }

  read(value: unknown, findings: Finding[]): unknown {
    return value === null ? null : this.inner.run(value, findings);
  }
}

export class ReadonlySchema<out Inner extends AnySchema = AnySchema> extends Wrapper<
  Inner,
  Frozen<output<Inner>>,
  Frozen<input<Inner>>
> {
  declare readonly "~omits": Omits<Inner>;
  declare readonly "~skips": Skips<Inner>;
  get type(): "readonly" {
    return "readonly";
  }

  override get absence(): Absence {
    return this.inner.absence;
  }

  override get omittable(): boolean {
    return this.inner.omittable;
  }

  override get fixed(): readonly unknown[] | undefined {
    return this.inner.fixed;
  }

  override tags(key: string): readonly unknown[] | undefined {
    return this.inner.tags(key);
  }

  read(value: unknown, findings: Finding[]): unknown {
    return Object.freeze(this.inner.run(value, findings));
  }
}

type Frozen<T> = T extends readonly unknown[] | object ? Readonly<T> : T;

const supplied = (value: unknown): unknown =>
  typeof value === "function" ? (value as () => unknown)() : copied(value);

function copied(value: unknown): unknown {
  if (Array.isArray(value)) return [...value];
  if (
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  )
    return { ...value };
  return value;
}

export class DefaultSchema<out Inner extends AnySchema = AnySchema> extends Wrapper<
  Inner,
  Exclude<output<Inner>, undefined>,
  input<Inner> | undefined
> {
  declare readonly "~skips": true;
  get type(): "default" {
    return "default";
  }

  readonly given: unknown;

  constructor(inner: Inner, given: unknown) {
    super(inner);
    this.given = given;
  }

  get fallback(): unknown {
    return supplied(this.given);
  }

  override get absence(): Absence {
    return "filled";
  }

  override get fixed(): readonly unknown[] | undefined {
    return this.inner.fixed;
  }

  override tags(key: string): readonly unknown[] | undefined {
    return this.inner.tags(key);
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (value === undefined) return this.fallback;
    const read = this.inner.run(value, findings);
    return read === undefined ? this.fallback : read;
  }
}

export class PrefaultSchema<out Inner extends AnySchema = AnySchema> extends Wrapper<
  Inner,
  output<Inner>,
  input<Inner> | undefined
> {
  declare readonly "~skips": true;
  get type(): "prefault" {
    return "prefault";
  }

  readonly given: unknown;

  constructor(inner: Inner, given: unknown) {
    super(inner);
    this.given = given;
  }

  get fallback(): unknown {
    return supplied(this.given);
  }

  override get absence(): Absence {
    return "filled";
  }

  override get fixed(): readonly unknown[] | undefined {
    return this.inner.fixed;
  }

  override tags(key: string): readonly unknown[] | undefined {
    return this.inner.tags(key);
  }

  read(value: unknown, findings: Finding[]): unknown {
    return this.inner.run(value === undefined ? this.fallback : value, findings);
  }
}

export interface CatchFailure {
  readonly input: unknown;
  readonly value: unknown;
  readonly error: { readonly issues: readonly Issue[] };
}

export class CatchSchema<out Inner extends AnySchema = AnySchema> extends Wrapper<
  Inner,
  output<Inner>,
  input<Inner>
> {
  declare readonly "~omits": Omits<Inner>;
  declare readonly "~skips": Skips<Inner>;
  get type(): "catch" {
    return "catch";
  }

  readonly given: unknown;

  constructor(inner: Inner, given: unknown) {
    super(inner);
    this.given = given;
  }

  fallback(failure: CatchFailure): unknown {
    const given = this.given;
    return typeof given === "function"
      ? (given as (failure: CatchFailure) => unknown)(failure)
      : given;
  }

  override get absence(): Absence {
    return this.inner.absence === "filled" ? "filled" : "skipped";
  }

  override get omittable(): boolean {
    return this.inner.omittable;
  }

  override get fixed(): readonly unknown[] | undefined {
    return this.inner.fixed;
  }

  read(value: unknown): unknown {
    const own: Finding[] = [];
    const read = this.inner.run(value, own);
    if (own.length === 0) return read;
    const given = this.given;
    if (typeof given !== "function" || given.length === 0)
      return this.fallback({ input: value, value, error: { issues: [] } });
    return this.fallback({ input: value, value, error: { issues: own.map(toIssue) } });
  }
}

export const NEVER = undefined as never;

export type TransformContext = CheckContext;

export class TransformSchema<out Out = unknown, out In = unknown> extends Schema<Out, In> {
  get type(): "transform" {
    return "transform";
  }

  readonly change: (value: never, context: TransformContext) => Out;

  constructor(change: (value: never, context: TransformContext) => Out) {
    super();
    this.change = change;
  }

  override get absence(): Absence {
    return "skipped";
  }

  read(value: unknown, findings: Finding[]): unknown {
    return this.change(value as never, {
      value,
      addIssue: (issue) => {
        const { message, path = [] } = typeof issue === "string" ? { message: issue } : issue;
        findings.push({ code: "custom", path: [...path], input: value, message });
      },
    });
  }
}

export class PipeSchema<
  out First extends AnySchema = AnySchema,
  out Next extends AnySchema = AnySchema,
> extends Schema<output<Next>, input<First>> {
  declare readonly "~omits": Omits<Next>;
  declare readonly "~skips": Skips<First>;
  get type(): "pipe" {
    return "pipe";
  }

  readonly first: First;
  readonly next: Next;

  constructor(first: First, next: Next) {
    super();
    this.first = first;
    this.next = next;
  }

  override get absence(): Absence {
    return this.first.absence;
  }

  override get omittable(): boolean {
    return this.next.omittable;
  }

  override get fixed(): readonly unknown[] | undefined {
    return this.first.fixed;
  }

  override tags(key: string): readonly unknown[] | undefined {
    return this.first.tags(key);
  }

  read(value: unknown, findings: Finding[]): unknown {
    const from = findings.length;
    const read = this.first.run(value, findings);
    for (let at = from; at < findings.length; at++) {
      const finding = findings[at];
      if (finding === undefined || finding.code === "unrecognized_keys") continue;
      finding.recoverable = false;
      return read;
    }
    return this.next.run(read, findings);
  }
}

export function under(key: PathPart, findings: Finding[], from: number): void {
  for (let at = from; at < findings.length; at++) findings[at]?.path.unshift(key);
}

export function mistyped(expected: string, input: unknown, findings: Finding[]): undefined {
  findings.push({ code: "invalid_type", path: [], expected, input });
  return undefined;
}

export class ArraySchema<out Element extends AnySchema = AnySchema> extends Schema<
  output<Element>[],
  input<Element>[]
> {
  get type(): "array" {
    return "array";
  }

  readonly element: Element;

  constructor(element: Element) {
    super();
    this.element = element;
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (!Array.isArray(value)) {
      mistyped("array", value, findings);
      return value;
    }
    const excess = overfull(this.checks, value);
    if (excess !== undefined) {
      findings.push(excess);
      return value;
    }
    const { element } = this;
    const { bare } = element;
    const read: unknown[] = [];
    for (let at = 0; at < value.length; at++) {
      const given: unknown = value[at];
      if (isBare(bare, given)) {
        read[at] = given;
        continue;
      }
      const from = findings.length;
      read[at] = element.run(given, findings);
      if (findings.length > from) under(at, findings, from);
    }
    return read;
  }

  min(minimum: number, wording?: Wording): this {
    return this.check({ check: "min_length", minimum, ...worded(wording) });
  }

  max(maximum: number, wording?: Wording): this {
    return this.check({ check: "max_length", maximum, ...worded(wording) });
  }

  length(length: number, wording?: Wording): this {
    return this.check({ check: "length_equals", length, ...worded(wording) });
  }

  nonempty(wording?: Wording): this {
    return this.min(1, wording);
  }

  unwrap(): Element {
    return this.element;
  }
}

export class UnionSchema<
  out Options extends readonly AnySchema[] = readonly AnySchema[],
> extends Schema<output<Options[number]>, input<Options[number]>> {
  get type(): "union" {
    return "union";
  }

  readonly options: Options;
  get exclusive(): boolean {
    return false;
  }

  get discriminator(): string | undefined {
    return undefined;
  }

  constructor(options: Options) {
    super();
    this.options = options;
  }

  override get absence(): Absence {
    let absence: Absence = "refused";
    for (const option of this.options) {
      if (option.absence === "filled") return "filled";
      if (option.absence === "skipped") absence = "skipped";
    }
    return absence;
  }

  override get omittable(): boolean {
    return this.options.some((option) => option.omittable);
  }

  override get fixed(): readonly unknown[] | undefined {
    const values: unknown[] = [];
    for (const { fixed } of this.options) {
      if (fixed === undefined) return undefined;
      values.push(...fixed);
    }
    return values;
  }

  override get bare(): number {
    if (this.checks.length > 0) return bareNothing;
    let kinds = 0;
    for (const { bare } of this.options) {
      if (bare === bareNothing) return bareNothing;
      kinds |= bare;
    }
    return kinds;
  }

  override tags(key: string): readonly unknown[] | undefined {
    const values: unknown[] = [];
    for (const option of this.options) {
      const own = option.tags(key);
      if (own === undefined) return undefined;
      values.push(...own);
    }
    return values;
  }

  read(value: unknown, findings: Finding[]): unknown {
    const [only] = this.options;
    if (only !== undefined && this.options.length === 1) return only.run(value, findings);
    const refusals: Finding[][] = [];
    let recovered: { read: unknown; own: Finding[] } | undefined;
    let recoverable = 0;
    for (const option of this.options) {
      const own: Finding[] = [];
      const read = option.run(value, own);
      if (own.length === 0) return read;
      refusals.push(own);
      if (own.every((finding) => finding.recoverable === true)) {
        recoverable++;
        recovered = { read, own };
      }
    }
    if (recoverable === 1 && recovered !== undefined) {
      findings.push(...recovered.own);
      return recovered.read;
    }
    findings.push({ code: "invalid_union", path: [], input: value, errors: refusals });
    return value;
  }
}

export class ExclusiveUnionSchema<
  out Options extends readonly AnySchema[] = readonly AnySchema[],
> extends UnionSchema<Options> {
  override get exclusive(): boolean {
    return true;
  }

  override get bare(): number {
    return bareNothing;
  }

  override read(value: unknown, findings: Finding[]): unknown {
    const refusals: Finding[][] = [];
    const matches: unknown[] = [];
    for (const option of this.options) {
      const own: Finding[] = [];
      const read = option.run(value, own);
      if (own.length === 0) matches.push(read);
      else refusals.push(own);
    }
    if (matches.length === 1) return matches[0];
    findings.push({
      code: "invalid_union",
      path: [],
      input: value,
      ...(matches.length === 0 ? { errors: refusals } : { errors: [], matches: matches.length }),
    });
    return value;
  }
}

export type Brand<Name extends string> = { readonly "~brand": { readonly [K in Name]: true } };

export type BrandedSchema<Inner, Name extends string> = Inner extends {
  readonly "~output": infer Out;
}
  ? Schema<Out & Brand<Name>, input<Extract<Inner, AnySchema>>> & Omit<Inner, keyof Schema>
  : never;

type Both<A, B> = A & B;

export class IntersectionSchema<
  out Left extends AnySchema = AnySchema,
  out Right extends AnySchema = AnySchema,
> extends Schema<Both<output<Left>, output<Right>>, Both<input<Left>, input<Right>>> {
  get type(): "intersection" {
    return "intersection";
  }

  readonly left: Left;
  readonly right: Right;

  constructor(left: Left, right: Right) {
    super();
    this.left = left;
    this.right = right;
  }

  override tags(key: string): readonly unknown[] | undefined {
    return this.left.tags(key) ?? this.right.tags(key);
  }

  read(value: unknown, findings: Finding[]): unknown {
    const leftFindings: Finding[] = [];
    const rightFindings: Finding[] = [];
    const left = this.left.run(value, leftFindings);
    const right = this.right.run(value, rightFindings);
    const from = findings.length;
    reconcile(leftFindings, rightFindings, findings);
    const merged = merge(left, right);
    if (merged !== undefined) return merged.value;
    if (findings.length === from)
      findings.push({ code: "custom", path: [], input: value, message: "Sides disagree" });
    return value;
  }
}

function keysRefused(finding: Finding): readonly string[] | undefined {
  if (finding.code === "unrecognized_keys" && finding.path.length === 0) return finding.keys ?? [];
  if (finding.code === "invalid_key" && finding.path.length === 1) return [String(finding.path[0])];
  return undefined;
}

const refusedBy = (side: Finding[]) => new Set(side.flatMap((one) => keysRefused(one) ?? []));

function reconcile(left: Finding[], right: Finding[], findings: Finding[]): void {
  const leftKeys = refusedBy(left);
  const rightKeys = refusedBy(right);
  const reported = new Set<string>();
  for (const finding of [...left, ...right]) {
    const keys = keysRefused(finding);
    if (keys === undefined) {
      findings.push(finding);
      continue;
    }
    const shared = keys.filter(
      (key) => leftKeys.has(key) && rightKeys.has(key) && !reported.has(key),
    );
    if (shared.length === 0) continue;
    for (const key of shared) reported.add(key);
    findings.push(finding.code === "unrecognized_keys" ? { ...finding, keys: shared } : finding);
  }
}

export function isPlain(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}

function merge(left: unknown, right: unknown): { value: unknown } | undefined {
  if (Object.is(left, right) || left === right) return { value: left };
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return undefined;
    const value: unknown[] = [];
    for (let at = 0; at < left.length; at++) {
      const entry = merge(left[at], right[at]);
      if (entry === undefined) return undefined;
      value.push(entry.value);
    }
    return { value };
  }
  if (!isPlain(left) || !isPlain(right)) return undefined;
  const value: Record<string, unknown> = { ...left, ...right };
  for (const key of Object.keys(left)) {
    if (!Object.hasOwn(right, key)) continue;
    const entry = merge(left[key], right[key]);
    if (entry === undefined) return undefined;
    value[key] = entry.value;
  }
  return { value };
}
