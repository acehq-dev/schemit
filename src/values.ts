// SPDX-License-Identifier: Apache-2.0
/* oxlint-disable typescript/no-explicit-any -- A schema of any type has to fit where a schema is taken. */

import type { Check } from "./check.ts";
import {
  base64Pattern,
  datePattern,
  datetimePattern,
  emailPattern,
  quoted,
  uuidPattern,
} from "./format.ts";
import type { Finding } from "./issue.ts";
import {
  bareFlag,
  bareNothing,
  bareNumber,
  bareText,
  mistyped,
  Schema,
  worded,
  type Absence,
  type AnySchema,
  type input,
  type Omits,
  type output,
  type Skips,
  type Wording,
} from "./schema.ts";

const pattern = (format: string, regex: RegExp, wording?: Wording, detail?: string): Check => ({
  check: "string_format",
  format,
  pattern: regex,
  ...(detail === undefined ? {} : { detail }),
  ...worded(wording),
});

const change = (name: string, to: (value: string) => string): Check => ({
  check: "overwrite",
  name,
  change: to,
});
const trimmed = change("trim", (value) => value.trim());
const lowered = change("lowercase", (value) => value.toLowerCase());
const raised = change("uppercase", (value) => value.toUpperCase());

export class StringSchema<out In = string> extends Schema<string, In> {
  get type(): "string" {
    return "string";
  }

  get coerce(): boolean {
    return false;
  }

  override get bare(): number {
    return this.checks.length === 0 && !this.coerce ? bareText : bareNothing;
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (typeof value === "string") return value;
    if (this.coerce) return String(value);
    mistyped("string", value, findings);
    return value;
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

  regex(regex: RegExp, wording?: Wording): this {
    return this.check(pattern("regex", regex, wording, `match pattern ${String(regex)}`));
  }

  startsWith(prefix: string, wording?: Wording): this {
    const regex = new RegExp(`^${quoted(prefix)}.*`);
    return this.check(pattern("starts_with", regex, wording, `start with "${prefix}"`));
  }

  endsWith(suffix: string, wording?: Wording): this {
    const regex = new RegExp(`.*${quoted(suffix)}$`);
    return this.check(pattern("ends_with", regex, wording, `end with "${suffix}"`));
  }

  includes(part: string, wording?: Wording): this {
    return this.check(pattern("includes", new RegExp(quoted(part)), wording, `include "${part}"`));
  }

  url(wording?: Wording): this {
    return this.check({ check: "string_format", format: "url", ...worded(wording) });
  }

  uuid(wording?: Wording): this {
    return this.check(pattern("uuid", uuidPattern, wording));
  }

  email(wording?: Wording): this {
    return this.check(pattern("email", emailPattern, wording));
  }

  base64(wording?: Wording): this {
    return this.check(pattern("base64", base64Pattern, wording));
  }

  date(wording?: Wording): this {
    return this.check(pattern("date", datePattern, wording));
  }

  datetime(wording?: Wording): this {
    return this.check(pattern("datetime", datetimePattern, wording));
  }

  trim(): this {
    return this.check(trimmed);
  }

  toLowerCase(): this {
    return this.check(lowered);
  }

  toUpperCase(): this {
    return this.check(raised);
  }
}

export class CoercedStringSchema extends StringSchema<unknown> {
  override get coerce(): boolean {
    return true;
  }
}

const safeInteger: Check = { check: "number_format", format: "safeint" };

abstract class RangeSchema<out Value extends number | bigint, out In> extends Schema<Value, In> {
  protected abstract readonly zero: Value;

  gt(value: Value, wording?: Wording): this {
    return this.check({ check: "greater_than", value, inclusive: false, ...worded(wording) });
  }

  gte(value: Value, wording?: Wording): this {
    return this.check({ check: "greater_than", value, inclusive: true, ...worded(wording) });
  }

  min(value: Value, wording?: Wording): this {
    return this.gte(value, wording);
  }

  lt(value: Value, wording?: Wording): this {
    return this.check({ check: "less_than", value, inclusive: false, ...worded(wording) });
  }

  lte(value: Value, wording?: Wording): this {
    return this.check({ check: "less_than", value, inclusive: true, ...worded(wording) });
  }

  max(value: Value, wording?: Wording): this {
    return this.lte(value, wording);
  }

  positive(wording?: Wording): this {
    return this.gt(this.zero, wording);
  }

  negative(wording?: Wording): this {
    return this.lt(this.zero, wording);
  }

  nonnegative(wording?: Wording): this {
    return this.gte(this.zero, wording);
  }

  nonpositive(wording?: Wording): this {
    return this.lte(this.zero, wording);
  }
}

export class NumberSchema<out In = number> extends RangeSchema<number, In> {
  get type(): "number" {
    return "number";
  }

  get coerce(): boolean {
    return false;
  }

  protected get zero(): number {
    return 0;
  }

  override get bare(): number {
    return this.checks.length === 0 && !this.coerce ? bareNumber : bareNothing;
  }

  read(value: unknown, findings: Finding[]): unknown {
    const number = this.coerce ? Number(value) : value;
    if (typeof number === "number" && Number.isFinite(number)) return number;
    mistyped("number", number, findings);
    return value;
  }

  int(wording?: Wording): this {
    return this.check({ ...safeInteger, ...worded(wording) });
  }

  multipleOf(value: number, wording?: Wording): this {
    return this.check({ check: "multiple_of", value, ...worded(wording) });
  }
}

export class CoercedNumberSchema extends NumberSchema<unknown> {
  override get coerce(): boolean {
    return true;
  }
}

export class BigIntSchema extends RangeSchema<bigint, bigint> {
  get type(): "bigint" {
    return "bigint";
  }

  protected get zero(): bigint {
    return 0n;
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (typeof value !== "bigint") mistyped("bigint", value, findings);
    return value;
  }
}

export class BooleanSchema extends Schema<boolean, boolean> {
  get type(): "boolean" {
    return "boolean";
  }

  override get bare(): number {
    return this.checks.length === 0 ? bareFlag : bareNothing;
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (typeof value !== "boolean") mistyped("boolean", value, findings);
    return value;
  }
}

export class NullSchema extends Schema<null, null> {
  get type(): "null" {
    return "null";
  }

  override get fixed(): readonly unknown[] | undefined {
    return [null];
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (value !== null) mistyped("null", value, findings);
    return value;
  }
}

export class UndefinedSchema extends Schema<undefined, undefined> {
  get type(): "undefined" {
    return "undefined";
  }

  override get fixed(): readonly unknown[] | undefined {
    return [undefined];
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (value !== undefined) mistyped("undefined", value, findings);
    return value;
  }
}

export class UnknownSchema extends Schema<unknown, unknown> {
  get type(): "unknown" {
    return "unknown";
  }

  read(value: unknown): unknown {
    return value;
  }
}

export class AnyValueSchema extends Schema<any, any> {
  get type(): "any" {
    return "any";
  }

  read(value: unknown): unknown {
    return value;
  }
}

export class NeverSchema extends Schema<never, never> {
  get type(): "never" {
    return "never";
  }

  read(value: unknown, findings: Finding[]): unknown {
    mistyped("never", value, findings);
    return value;
  }
}

export type Literal = string | number | bigint | boolean | null | undefined;

export class LiteralSchema<out Value extends Literal = Literal> extends Schema<Value, Value> {
  get type(): "literal" {
    return "literal";
  }

  readonly values: readonly Value[];

  constructor(values: readonly Value[]) {
    super();
    this.values = values;
  }

  get value(): Value {
    const [value] = this.values;
    if (this.values.length !== 1) throw new Error("This literal has several values; read `values`");
    return value as Value;
  }

  override get fixed(): readonly unknown[] | undefined {
    return this.values;
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (!this.values.includes(value as Value))
      findings.push({ code: "invalid_value", path: [], input: value, values: this.values });
    return value;
  }
}

export class EnumSchema<out Value extends string = string> extends Schema<Value, Value> {
  get type(): "enum" {
    return "enum";
  }

  readonly options: readonly Value[];

  constructor(options: readonly Value[]) {
    super();
    this.options = options;
  }

  override get fixed(): readonly unknown[] | undefined {
    return this.options;
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (!this.options.includes(value as Value))
      findings.push({ code: "invalid_value", path: [], input: value, values: this.options });
    return value;
  }

  extract<const Kept extends Value>(kept: readonly Kept[]): EnumSchema<Kept> {
    return new EnumSchema(
      this.options.filter((option): option is Kept => kept.includes(option as Kept)),
    );
  }

  exclude<const Dropped extends Value>(
    dropped: readonly Dropped[],
  ): EnumSchema<Exclude<Value, Dropped>> {
    return new EnumSchema(
      this.options.filter(
        (option): option is Exclude<Value, Dropped> =>
          !dropped.includes(option as unknown as Dropped),
      ),
    );
  }
}

export class CustomSchema<out Value = unknown> extends Schema<Value, Value> {
  get type(): "custom" {
    return "custom";
  }

  read(value: unknown): unknown {
    return value;
  }
}

export class InstanceSchema<out Value = unknown> extends Schema<Value, Value> {
  get type(): "custom" {
    return "custom";
  }

  readonly of: abstract new (...args: any[]) => Value;

  constructor(of: abstract new (...args: any[]) => Value) {
    super();
    this.of = of;
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (!(value instanceof this.of)) mistyped(this.of.name, value, findings);
    return value;
  }
}

export class LazySchema<out Inner extends AnySchema = AnySchema> extends Schema<
  output<Inner>,
  input<Inner>
> {
  declare readonly "~omits": Omits<Inner>;
  declare readonly "~skips": Skips<Inner>;
  get type(): "lazy" {
    return "lazy";
  }

  readonly resolve: () => Inner;

  constructor(getter: () => Inner) {
    super();
    let inner: Inner | undefined;
    this.resolve = () => (inner ??= getter());
  }

  unwrap(): Inner {
    return this.resolve();
  }

  override get absence(): Absence {
    return this.resolve().absence;
  }

  override get omittable(): boolean {
    return this.resolve().omittable;
  }

  override get fixed(): readonly unknown[] | undefined {
    return this.resolve().fixed;
  }

  override tags(key: string): readonly unknown[] | undefined {
    return this.resolve().tags(key);
  }

  read(value: unknown, findings: Finding[]): unknown {
    return this.resolve().run(value, findings);
  }
}

type PartText<Part> = Part extends { readonly "~output": infer Text extends string } ? Text : Part;
export type TemplateText<Parts extends readonly unknown[]> = Parts extends readonly [
  infer First,
  ...infer Rest,
]
  ? `${PartText<First> & string}${TemplateText<Rest>}`
  : "";

export class TemplateSchema<
  out Parts extends readonly (string | StringSchema | EnumSchema<any>)[],
> extends Schema<TemplateText<Parts>, TemplateText<Parts>> {
  get type(): "template_literal" {
    return "template_literal";
  }

  readonly parts: Parts;
  readonly pattern: RegExp;

  constructor(parts: Parts) {
    super();
    this.parts = parts;
    this.pattern = new RegExp(`^${parts.map(partSource).join("")}$`);
  }

  read(value: unknown, findings: Finding[]): unknown {
    if (typeof value !== "string") mistyped("string", value, findings);
    else if (!this.pattern.test(value))
      findings.push({ code: "invalid_format", path: [], input: value, format: "template" });
    return value;
  }
}

function partSource(part: string | StringSchema | EnumSchema<any>): string {
  if (typeof part === "string") return quoted(part);
  if (part instanceof EnumSchema) return `(${part.options.map(quoted).join("|")})`;
  const regex = part.checks.find((check) => check.check === "string_format")?.pattern;
  if (regex === undefined) throw new Error("A template's text part needs a pattern");
  return regex.source.replace(/^\^/, "").replace(/\$$/, "");
}
