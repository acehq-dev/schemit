// SPDX-License-Identifier: Apache-2.0

import type { Finding } from "./issue.ts";
import {
  isBare,
  isPlain,
  mistyped,
  OptionalSchema,
  Schema,
  under,
  UnionSchema,
  type AnySchema,
  type input,
  type output,
} from "./schema.ts";
import { EnumSchema } from "./values.ts";
import {
  isWriting,
  readsBeforeWriting,
  writtenReader,
  type Fields,
  type Reader,
} from "./writing.ts";

export type Shape = Readonly<Record<string, AnySchema>>;

type Flat<T> = { [K in keyof T]: T[K] } & {};
type Omitted = { readonly "~omits": true };
type Skipped = { readonly "~skips": true };

export type ShapeOutput<S, More> = string extends keyof S
  ? { [key: string]: output<Extract<S[keyof S], AnySchema>> }
  : [keyof S | keyof More] extends [never]
    ? Record<string, never>
    : Flat<
        {
          -readonly [K in keyof S as S[K] extends Omitted ? never : K]: S[K] extends AnySchema
            ? output<S[K]>
            : never;
        } & {
          -readonly [K in keyof S as S[K] extends Omitted ? K : never]?: S[K] extends AnySchema
            ? output<S[K]>
            : never;
        } & More
      >;

export type ShapeInput<S, More> = string extends keyof S
  ? { [key: string]: input<Extract<S[keyof S], AnySchema>> }
  : [keyof S | keyof More] extends [never]
    ? Record<string, never>
    : Flat<
        {
          -readonly [K in keyof S as S[K] extends Skipped ? never : K]: S[K] extends AnySchema
            ? input<S[K]>
            : never;
        } & {
          -readonly [K in keyof S as S[K] extends Skipped ? K : never]?: S[K] extends AnySchema
            ? input<S[K]>
            : never;
        } & More
      >;

export type Joined<A, B> = Flat<keyof A & keyof B extends never ? A & B : Omit<A, keyof B> & B>;

type Mask<S> = { readonly [K in keyof S]?: true };
type Optioned<S, M> = {
  [K in keyof S]: K extends M ? OptionalSchema<Extract<S[K], AnySchema>> : S[K];
};
type Unoptioned<T> = T extends OptionalSchema<infer Inner> ? Unoptioned<Inner> : T;
type Demanded<S, M> = { [K in keyof S]: K extends M ? Unoptioned<S[K]> : S[K] };

type NoExtra = {};
type AnyExtra = { [key: string]: unknown };

export type Extra = "drop" | "refuse" | "keep" | AnySchema;

function joined(...shapes: readonly object[]): Shape {
  const shape = {};
  for (const each of shapes) Object.defineProperties(shape, Object.getOwnPropertyDescriptors(each));
  return shape;
}

const mayBeSkipped = 1;
const isFilled = 2;
const isOmittable = 4;

const mannerOf = ({ absence, omittable, bare }: AnySchema): number =>
  bare |
  (absence === "skipped" ? mayBeSkipped : absence === "filled" ? isFilled : 0) |
  (omittable ? isOmittable : 0);

const hasGetter = (given: Shape): boolean =>
  Object.values(Object.getOwnPropertyDescriptors(given)).some(({ get }) => get !== undefined);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** @ts-expect-error -- TypeScript can't see that a mapped shape follows its fields. */
export class ObjectSchema<out S extends Shape = Shape, out More = NoExtra> extends Schema<
  ShapeOutput<S, More>,
  ShapeInput<S, More>
> {
  get type(): "object" {
    return "object";
  }

  readonly extra: Extra;
  private readonly names: readonly string[];
  private schemas: readonly AnySchema[] | undefined;
  declare private unread: Shape | undefined;
  declare private manners: readonly number[] | undefined;
  declare private reads: number | undefined;
  declare private written: Reader | undefined;

  constructor(given: Shape, extra: Extra) {
    super();
    this.extra = extra;
    const names = Object.keys(given);
    this.names = names.includes("__proto__") ? names.filter((name) => name !== "__proto__") : names;
    if (hasGetter(given)) this.unread = given;
    else this.schemas = this.names.map((name) => given[name] as AnySchema);
  }

  get shape(): S {
    const schemas = this.fields();
    return Object.fromEntries(this.names.map((name, at) => [name, schemas[at]])) as S;
  }

  has(name: string): boolean {
    return this.names.includes(name);
  }

  override tags(key: string): readonly unknown[] | undefined {
    return this.fields()[this.names.indexOf(key)]?.fixed;
  }

  private fields(): readonly AnySchema[] {
    if (this.schemas !== undefined) return this.schemas;
    const given = this.unread ?? {};
    this.schemas = this.names.map((name) => given[name] as AnySchema);
    this.unread = undefined;
    return this.schemas;
  }

  private given(): Shape {
    return this.unread ?? this.shape;
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (this.written !== undefined) return this.written(value, findings);
    if (isWriting()) this.countRead();
    return this.readEach(value, findings);
  }

  private countRead(): void {
    this.reads = (this.reads ?? 0) + 1;
    if (this.reads === readsBeforeWriting) this.write();
  }

  private write(): void {
    const { names } = this;
    const schemas = this.fields();
    const manners = schemas.map(mannerOf);
    this.written = writtenReader({
      names,
      schemas,
      anyway: (value, findings) => this.readEach(value, findings),
      field: (at, value, read, findings) => {
        const name = names[at] as string;
        const manner = manners[at] as number;
        readField(name, schemas[at] as AnySchema, manner, value[name], value, read, findings);
      },
      more:
        this.extra === "drop"
          ? undefined
          : (value, read, findings) => this.more(value, read, findings),
    });
  }

  private readEach(value: unknown, findings: Finding[]): unknown {
    if (!isObject(value)) {
      mistyped("object", value, findings);
      return value;
    }
    const { names } = this;
    const schemas = this.fields();
    const manners = (this.manners ??= schemas.map(mannerOf));
    const read: Record<string, unknown> = {};
    for (let at = 0; at < names.length; at++) {
      const name = names[at] as string;
      const manner = manners[at] as number;
      const given = value[name];
      if (isBare(manner, given)) read[name] = given;
      else readField(name, schemas[at] as AnySchema, manner, given, value, read, findings);
    }
    if (this.extra !== "drop") this.more(value, read, findings);
    return read;
  }

  private more(value: Fields, read: Fields, findings: Finding[]): void {
    const { extra } = this;
    const manner = typeof extra === "object" ? mannerOf(extra) : 0;
    let refused: string[] | undefined;
    for (const key in value) {
      if (Object.hasOwn(read, key)) continue;
      if (extra === "refuse") (refused ??= []).push(key);
      else if (key === "__proto__") continue;
      else if (typeof extra === "object")
        readField(key, extra, manner, value[key], value, read, findings);
      else read[key] = value[key];
    }
    if (refused !== undefined)
      findings.push({ code: "unrecognized_keys", path: [], input: value, keys: refused });
  }

  extend<More2 extends Shape>(more: More2): ObjectSchema<Joined<S, More2>, More> {
    return this.with(joined(this.given(), more));
  }

  safeExtend<More2 extends Shape>(more: More2): ObjectSchema<Joined<S, More2>, More> {
    return this.with(joined(this.given(), more));
  }

  private with<Next extends Shape>(given: Shape): ObjectSchema<Next, More> {
    const next = new ObjectSchema<Next, More>(given, this.extra);
    return this.checks.length === 0
      ? next
      : (Object.assign(next, { checks: this.checks }) as never);
  }

  private unchecked(change: string): void {
    if (this.checks.length > 0)
      throw new Error(`An object with rules of its own can't be changed with ${change}()`);
  }

  pick<const M extends Mask<S>>(
    mask: M,
  ): ObjectSchema<Flat<Pick<S, Extract<keyof S, keyof M>>>, More> {
    this.unchecked("pick");
    return new ObjectSchema(chosen(this.given(), Object.keys(mask)), this.extra);
  }

  omit<const M extends Mask<S>>(
    mask: M,
  ): ObjectSchema<Flat<Omit<S, Extract<keyof S, keyof M>>>, More> {
    this.unchecked("omit");
    const kept = this.names.filter((key) => !Object.hasOwn(mask, key));
    return new ObjectSchema(chosen(this.given(), kept), this.extra);
  }

  partial(): ObjectSchema<Optioned<S, keyof S>, More>;
  partial<const M extends Mask<S>>(mask: M): ObjectSchema<Optioned<S, keyof M>, More>;
  partial(mask?: Mask<S>): AnySchema {
    this.unchecked("partial");
    const shape = Object.fromEntries(
      Object.entries(this.shape).map(([key, schema]) => [
        key,
        mask === undefined || Object.hasOwn(mask, key) ? new OptionalSchema(schema) : schema,
      ]),
    );
    return new ObjectSchema(shape, this.extra);
  }

  required<const M extends Mask<S>>(mask: M): ObjectSchema<Demanded<S, keyof M>, More> {
    this.unchecked("required");
    const shape = Object.fromEntries(
      Object.entries(this.shape).map(([key, schema]) => {
        let inner: AnySchema = schema;
        if (Object.hasOwn(mask, key))
          while (inner instanceof OptionalSchema) inner = (inner as OptionalSchema).inner;
        return [key, inner];
      }),
    );
    return new ObjectSchema(shape, this.extra);
  }

  keyof(): EnumSchema<Extract<keyof S, string>> {
    return new EnumSchema([...this.names] as Extract<keyof S, string>[]);
  }

  private extras<Next>(extra: Extra): ObjectSchema<S, Next> {
    const next = new ObjectSchema<S, Next>(this.given(), extra);
    return this.checks.length === 0
      ? next
      : (Object.assign(next, { checks: this.checks }) as never);
  }

  strict(): ObjectSchema<S, NoExtra> {
    return this.extras("refuse");
  }

  loose(): ObjectSchema<S, AnyExtra> {
    return this.extras("keep");
  }

  catchall<Value extends AnySchema>(
    value: Value,
  ): ObjectSchema<S, { [key: string]: output<Value> }> {
    return this.extras(value.type === "unknown" ? "keep" : value);
  }
}

function chosen(given: Shape, keys: readonly string[]): Shape {
  const shape = {};
  for (const key of keys) {
    const field = Object.getOwnPropertyDescriptor(given, key);
    if (field === undefined) throw new Error(`No field called ${key}`);
    Object.defineProperty(shape, key, field);
  }
  return shape;
}

function readField(
  key: string,
  schema: AnySchema,
  manner: number,
  given: unknown,
  value: Record<string, unknown>,
  read: Record<string, unknown>,
  findings: Finding[],
): void {
  if (given !== undefined) {
    const from = findings.length;
    read[key] = schema.run(given, findings);
    if (findings.length > from) under(key, findings, from);
    return;
  }
  const present = key in value;
  const omittable = (manner & isOmittable) !== 0;
  const filled = (manner & isFilled) !== 0;
  if (!present && omittable && manner & mayBeSkipped) return;
  const from = findings.length;
  const field = schema.run(undefined, findings);
  if (findings.length > from) {
    if (!present && omittable && filled) {
      findings.length = from;
      return;
    }
    under(key, findings, from);
  }
  if (!present && !filled && !(manner & mayBeSkipped)) {
    if (findings.length === from)
      findings.push({
        code: "invalid_type",
        path: [key],
        expected: "nonoptional",
        input: undefined,
      });
    return;
  }
  if (field !== undefined || present || (filled && !omittable)) read[key] = field;
}

export class RecordSchema<
  Key extends AnySchema = AnySchema,
  out Value extends AnySchema = AnySchema,
  out Partial = false,
> extends Schema<
  RecordOf<output<Key>, output<Value>, Partial>,
  RecordOf<input<Key>, input<Value>, Partial>
> {
  get type(): "record" {
    return "record";
  }

  readonly key: Key;
  readonly value: Value;
  readonly partial: boolean;

  constructor(key: Key, value: Value, partial: boolean) {
    super();
    this.key = key;
    this.value = value;
    this.partial = partial;
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (!isPlain(value)) {
      mistyped("record", value, findings);
      return value;
    }
    const named = this.key.fixed;
    return named === undefined || this.partial
      ? this.each(value, named !== undefined, findings)
      : this.every(value, named, findings);
  }

  private every(
    value: Record<string, unknown>,
    named: readonly unknown[],
    findings: Finding[],
  ): unknown {
    const read: Record<string, unknown> = {};
    const known = new Set(named.map(String));
    for (const key of known) this.entry(key, key, value, read, findings);
    refuseKeys(
      value,
      Object.keys(value).filter((key) => !known.has(key)),
      findings,
    );
    return read;
  }

  private each(value: Record<string, unknown>, named: boolean, findings: Finding[]): unknown {
    const read: Record<string, unknown> = {};
    const refused: string[] = [];
    for (const key of Object.keys(value)) {
      if (key === "__proto__") continue;
      const own: Finding[] = [];
      const name = this.key.run(key, own);
      if (own.length === 0) this.entry(key, String(name), value, read, findings);
      else if (named) refused.push(key);
      else findings.push({ code: "invalid_key", path: [key], input: key, origin: "record" });
    }
    refuseKeys(value, refused, findings);
    return read;
  }

  private entry(
    key: string,
    name: string,
    value: Record<string, unknown>,
    read: Record<string, unknown>,
    findings: Finding[],
  ): void {
    if (name === "__proto__") return;
    const from = findings.length;
    read[name] = this.value.run(value[key], findings);
    if (findings.length > from) under(key, findings, from);
  }
}

type RecordOf<Key, Value, Partial> = Partial extends true
  ? { [K in Extract<Key, PropertyKey>]?: Value }
  : { [K in Extract<Key, PropertyKey>]: Value };

function refuseKeys(value: unknown, keys: string[], findings: Finding[]): void {
  if (keys.length > 0)
    findings.push({ code: "unrecognized_keys", path: [], input: value, keys, recoverable: true });
}

type TupleOutput<Items extends readonly AnySchema[]> = Items extends readonly [
  ...infer Head extends readonly AnySchema[],
  infer Last extends AnySchema,
]
  ? Last extends Omitted
    ? [...TupleOutput<Head>, output<Last>?]
    : { -readonly [K in keyof Items]: output<Items[K]> }
  : [];

type TupleInput<Items extends readonly AnySchema[]> = Items extends readonly [
  ...infer Head extends readonly AnySchema[],
  infer Last extends AnySchema,
]
  ? Last extends Skipped
    ? [...TupleInput<Head>, input<Last>?]
    : { -readonly [K in keyof Items]: input<Items[K]> }
  : [];

export class TupleSchema<
  out Items extends readonly AnySchema[] = readonly AnySchema[],
> extends Schema<TupleOutput<Items>, TupleInput<Items>> {
  get type(): "tuple" {
    return "tuple";
  }

  readonly items: Items;

  constructor(items: Items) {
    super();
    this.items = items;
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (!Array.isArray(value)) {
      mistyped("tuple", value, findings);
      return value;
    }
    const { items } = this;
    const minimum = items.findLastIndex((item) => item.absence === "refused") + 1;
    if (value.length < minimum) {
      findings.push({
        code: "too_small",
        path: [],
        input: value,
        origin: "array",
        minimum,
        inclusive: true,
      });
      return value;
    }
    if (value.length > items.length) {
      findings.push({
        code: "too_big",
        path: [],
        input: value,
        origin: "array",
        maximum: items.length,
        inclusive: true,
      });
      return value;
    }
    return this.readItems(value, findings);
  }

  private readItems(value: readonly unknown[], findings: Finding[]): unknown[] {
    const { items } = this;
    const tail = items.findLastIndex((item) => !item.omittable) + 1;
    const read: unknown[] = [];
    for (const [at, item] of items.entries()) {
      const absent = at >= value.length && at >= tail;
      if (absent && item.absence === "skipped") break;
      const from = findings.length;
      const entry = item.run(value[at], findings);
      if (findings.length > from) {
        if (absent) {
          findings.length = from;
          break;
        }
        under(at, findings, from);
      }
      read[at] = entry;
    }
    while (
      read.length > value.length &&
      read.at(-1) === undefined &&
      items[read.length - 1]?.omittable
    )
      read.pop();
    return read;
  }
}

export class TaggedUnionSchema<
  out Options extends readonly AnySchema[] = readonly AnySchema[],
> extends UnionSchema<Options> {
  override get exclusive(): boolean {
    return true;
  }

  private readonly tag: string;
  declare private byTag: ReadonlyMap<unknown, AnySchema> | undefined;

  constructor(discriminator: string, options: Options) {
    super(options);
    this.tag = discriminator;
    for (const option of options)
      if (option instanceof ObjectSchema && !option.has(discriminator))
        throw new Error(`A choice by "${discriminator}" has an option without it`);
  }

  override get discriminator(): string {
    return this.tag;
  }

  choices(): ReadonlyMap<unknown, AnySchema> {
    if (this.byTag !== undefined) return this.byTag;
    const byTag = new Map<unknown, AnySchema>();
    for (const option of this.options) {
      const tags = option.tags(this.discriminator);
      if (tags === undefined || tags.length === 0)
        throw new Error(`A choice by "${this.discriminator}" has an option without a fixed one`);
      for (const tag of new Set(tags)) {
        if (byTag.has(tag))
          throw new Error(`Two options share "${this.discriminator}": ${String(tag)}`);
        byTag.set(tag, option);
      }
    }
    return (this.byTag = byTag);
  }

  override read(value: unknown, findings: Finding[]): unknown {
    if (!isObject(value)) {
      mistyped("object", value, findings);
      return value;
    }
    const choices = this.choices();
    const option = choices.get(value[this.discriminator]);
    if (option !== undefined) return option.run(value, findings);
    findings.push({
      code: "invalid_union",
      path: [this.discriminator],
      input: value,
      errors: [],
      options: [...choices.keys()],
    });
    return value;
  }
}
