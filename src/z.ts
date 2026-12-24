// SPDX-License-Identifier: Apache-2.0
/* oxlint-disable typescript/no-explicit-any -- A schema of any type has to fit where a schema is taken. */

import type { Check } from "./check.ts";
import {
  ObjectSchema,
  RecordSchema,
  TaggedUnionSchema,
  TupleSchema,
  type Shape,
} from "./fields.ts";
import {
  ArraySchema,
  ExclusiveUnionSchema,
  IntersectionSchema,
  Schema,
  UnionSchema,
  worded,
  type AnySchema,
  type Wording,
} from "./schema.ts";
import { leaf } from "./sharing.ts";
import {
  AnyValueSchema,
  BigIntSchema,
  BooleanSchema,
  CoercedNumberSchema,
  CoercedStringSchema,
  CustomSchema,
  EnumSchema,
  InstanceSchema,
  LazySchema,
  LiteralSchema,
  NeverSchema,
  NullSchema,
  NumberSchema,
  StringSchema,
  TemplateSchema,
  UndefinedSchema,
  UnknownSchema,
  type Literal,
} from "./values.ts";

export {
  ArraySchema,
  EnumSchema,
  IntersectionSchema,
  LazySchema,
  LiteralSchema,
  NumberSchema,
  ObjectSchema,
  RecordSchema,
  Schema,
  StringSchema,
  TaggedUnionSchema,
  TupleSchema,
  UnionSchema,
};
export { NEVER, type AnySchema, type infer, type input, type output } from "./schema.ts";
export { SchemaError, type Issue } from "./issue.ts";
export type { Shape } from "./fields.ts";

type Extending = { [key: string]: unknown };

let text: StringSchema | undefined;
export const string = (): StringSchema => (text = leaf(text, StringSchema));
let count: NumberSchema | undefined;
export const number = (): NumberSchema => (count = leaf(count, NumberSchema));
let flag: BooleanSchema | undefined;
export const boolean = (): BooleanSchema => (flag = leaf(flag, BooleanSchema));
export const bigint = (): BigIntSchema => new BigIntSchema();
let anything: UnknownSchema | undefined;
export const unknown = (): UnknownSchema => (anything = leaf(anything, UnknownSchema));
export const any = (): AnyValueSchema => new AnyValueSchema();
export const never = (): NeverSchema => new NeverSchema();

const nil = (): NullSchema => new NullSchema();
const missing = (): UndefinedSchema => new UndefinedSchema();
const choice = <const Value extends string>(options: readonly Value[]): EnumSchema<Value> =>
  new EnumSchema(options);
export { choice as enum, missing as undefined, nil as null };

export const int = (wording?: Wording): NumberSchema => number().int(wording);
export const url = (wording?: Wording): StringSchema => string().url(wording);
export const uuid = (wording?: Wording): StringSchema => string().uuid(wording);
export const email = (wording?: Wording): StringSchema => string().email(wording);
export const base64 = (wording?: Wording): StringSchema => string().base64(wording);

export const iso = {
  date: (wording?: Wording): StringSchema => string().date(wording),
  datetime: (wording?: Wording): StringSchema => string().datetime(wording),
} as const;

export const coerce = {
  string: (): CoercedStringSchema => new CoercedStringSchema(),
  number: (): CoercedNumberSchema => new CoercedNumberSchema(),
} as const;

export const literal = <const Value extends Literal>(
  value: Value | readonly Value[],
): LiteralSchema<Value> =>
  new LiteralSchema(Array.isArray(value) ? (value as readonly Value[]) : [value as Value]);

export const object = <const S extends Shape>(shape: S): ObjectSchema<Writable<S>> =>
  new ObjectSchema(shape, "drop");

export const strictObject = <const S extends Shape>(shape: S): ObjectSchema<Writable<S>> =>
  new ObjectSchema(shape, "refuse");

export const looseObject = <const S extends Shape>(
  shape: S,
): ObjectSchema<Writable<S>, Extending> => new ObjectSchema(shape, "keep");

type Writable<S> = { -readonly [K in keyof S]: S[K] };

export const array = <Element extends AnySchema>(element: Element): ArraySchema<Element> =>
  new ArraySchema(element);

export const tuple = <const Items extends readonly AnySchema[]>(items: Items): TupleSchema<Items> =>
  new TupleSchema(items);

export const record = <Key extends Schema<PropertyKey, any>, Value extends AnySchema>(
  key: Key,
  value: Value,
): RecordSchema<Key, Value> => new RecordSchema(key, value, false);

export const partialRecord = <Key extends Schema<PropertyKey, any>, Value extends AnySchema>(
  key: Key,
  value: Value,
): RecordSchema<Key, Value, true> => new RecordSchema(key, value, true);

export const union = <const Options extends readonly AnySchema[]>(
  options: Options,
): UnionSchema<Options> => new UnionSchema(options);

export const xor = <const Options extends readonly AnySchema[]>(
  options: Options,
): ExclusiveUnionSchema<Options> => new ExclusiveUnionSchema(options);

export const discriminatedUnion = <const Options extends readonly AnySchema[]>(
  discriminator: string,
  options: Options,
): TaggedUnionSchema<Options> => new TaggedUnionSchema(discriminator, options);

export const intersection = <Left extends AnySchema, Right extends AnySchema>(
  left: Left,
  right: Right,
): IntersectionSchema<Left, Right> => new IntersectionSchema(left, right);

export const lazy = <Inner extends AnySchema>(getter: () => Inner): LazySchema<Inner> =>
  new LazySchema(getter);

export const custom = <Value>(
  fn?: (value: unknown) => unknown,
  wording?: Wording,
): CustomSchema<Value> => {
  const schema = new CustomSchema<Value>();
  if (fn === undefined) return schema;
  const check: Check = { check: "custom", fn, abort: true, ...worded(wording) };
  return schema.check(check);
};

const instance = <Value>(of: abstract new (...args: any[]) => Value): InstanceSchema<Value> =>
  new InstanceSchema(of);
export { instance as instanceof };

export const templateLiteral = <
  const Parts extends readonly (string | StringSchema | EnumSchema<any>)[],
>(
  parts: Parts,
): TemplateSchema<Parts> => new TemplateSchema(parts);
