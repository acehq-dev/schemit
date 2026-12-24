// SPDX-License-Identifier: Apache-2.0
/* oxlint-disable typescript/no-explicit-any -- A schema of any type has to fit where a schema is taken. */

import type { ObjectSchema, RecordSchema, TupleSchema } from "./fields.ts";
import type {
  AnySchema,
  ArraySchema,
  CatchSchema,
  DefaultSchema,
  IntersectionSchema,
  NullableSchema,
  OptionalSchema,
  PipeSchema,
  PrefaultSchema,
  ReadonlySchema,
  TransformSchema,
  UnionSchema,
} from "./schema.ts";
import type {
  AnyValueSchema,
  BigIntSchema,
  BooleanSchema,
  CustomSchema,
  EnumSchema,
  LazySchema,
  LiteralSchema,
  NeverSchema,
  NullSchema,
  NumberSchema,
  StringSchema,
  TemplateSchema,
  UndefinedSchema,
  UnknownSchema,
} from "./values.ts";

export type { Check } from "./check.ts";
export {
  ObjectSchema,
  RecordSchema,
  TaggedUnionSchema,
  TupleSchema,
  type Shape,
} from "./fields.ts";
export {
  ArraySchema,
  CatchSchema,
  DefaultSchema,
  IntersectionSchema,
  NullableSchema,
  OptionalSchema,
  PipeSchema,
  PrefaultSchema,
  ReadonlySchema,
  Schema,
  TransformSchema,
  UnionSchema,
  Wrapper,
  type AnySchema,
  type Meta,
} from "./schema.ts";
export {
  CustomSchema,
  EnumSchema,
  LazySchema,
  LiteralSchema,
  NumberSchema,
  StringSchema,
  TemplateSchema,
} from "./values.ts";

export type Described =
  | AnyValueSchema
  | ArraySchema
  | BigIntSchema
  | BooleanSchema
  | CatchSchema
  | CustomSchema
  | DefaultSchema
  | EnumSchema
  | IntersectionSchema
  | LazySchema
  | LiteralSchema
  | NeverSchema
  | NullSchema
  | NullableSchema
  | NumberSchema
  | ObjectSchema
  | OptionalSchema
  | PipeSchema
  | PrefaultSchema
  | ReadonlySchema
  | RecordSchema
  | StringSchema
  | TemplateSchema<any>
  | TransformSchema
  | TupleSchema
  | UndefinedSchema
  | UnionSchema
  | UnknownSchema;

export const described = (schema: AnySchema): Described => schema as Described;
