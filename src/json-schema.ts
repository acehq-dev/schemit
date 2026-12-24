// SPDX-License-Identifier: Apache-2.0
/* oxlint-disable typescript/no-explicit-any -- A schema of any type has to fit where a schema is taken. */

import type { Check } from "./check.ts";
import {
  IntersectionSchema,
  LazySchema,
  ObjectSchema,
  RecordSchema,
  TemplateSchema,
  TupleSchema,
  UnionSchema,
} from "./describe.ts";
import {
  ArraySchema,
  CatchSchema,
  DefaultSchema,
  NullableSchema,
  PipeSchema,
  PrefaultSchema,
  ReadonlySchema,
  Schema,
  Wrapper,
  type AnySchema,
} from "./schema.ts";
import { EnumSchema, LiteralSchema } from "./values.ts";

export interface JsonSchema {
  $defs?: Record<string, JsonSchema>;
  $id?: string;
  $ref?: string;
  $schema?: string;
  allOf?: JsonSchema[];
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  prefixItems?: JsonSchema[];
  properties?: Record<string, JsonSchema>;
  additionalProperties?: JsonSchema | boolean;
  propertyNames?: JsonSchema;
  items?: JsonSchema | boolean;
  type?: string | string[];
  enum?: unknown[];
  examples?: readonly unknown[];
  required?: string[];
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  multipleOf?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  format?: string;
  pattern?: string;
  description?: string;
  [key: string]: any;
}

export interface JsonSchemaOptions {
  readonly io?: "input" | "output";
  readonly reused?: "inline" | "ref";
  readonly unrepresentable?: "throw" | "any";
  readonly override?: (written: { schema: AnySchema; json: JsonSchema }) => void;
}

interface Bounds {
  low?: number;
  high?: number;
  above?: number;
  below?: number;
}

const draft = "https://json-schema.org/draft/2020-12/schema";
const own = Object.hasOwn;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const segment = (name: string): string => name.replace(/~/g, "~0").replace(/\//g, "~1");

const formatNames: Record<string, string> = { url: "uri", datetime: "date-time" };

const unspeakable: Record<string, string> = {
  bigint: "BigInt",
  undefined: "Undefined",
  custom: "Custom types",
  transform: "Transforms",
};

function boundsOf(checks: readonly Check[]): Bounds {
  const bounds: Bounds = {};
  const raise = (key: "low" | "above", value: number): void => {
    bounds[key] = Math.max(bounds[key] ?? -Infinity, value);
  };
  const lower = (key: "high" | "below", value: number): void => {
    bounds[key] = Math.min(bounds[key] ?? Infinity, value);
  };
  for (const check of checks)
    switch (check.check) {
      case "min_length":
        raise("low", check.minimum);
        break;
      case "max_length":
        lower("high", check.maximum);
        break;
      case "length_equals":
        raise("low", check.length);
        lower("high", check.length);
        break;
      case "greater_than":
        raise(check.inclusive ? "low" : "above", Number(check.value));
        break;
      case "less_than":
        lower(check.inclusive ? "high" : "below", Number(check.value));
        break;
      case "number_format":
        raise("low", Number.MIN_SAFE_INTEGER);
        lower("high", Number.MAX_SAFE_INTEGER);
        break;
      default:
        break;
    }
  return bounds;
}

function textJson(checks: readonly Check[]): JsonSchema {
  const { low, high } = boundsOf(checks);
  const json: JsonSchema = { type: "string" };
  if (low !== undefined) json.minLength = low;
  if (high !== undefined) json.maxLength = high;
  const patterns = new Set<string>();
  let format: string | undefined;
  for (const check of checks) {
    if (check.check !== "string_format") continue;
    format = check.format;
    if (check.pattern !== undefined) patterns.add(check.pattern.source);
  }
  if (format !== undefined && format !== "regex") json.format = formatNames[format] ?? format;
  if (format === "base64") json.contentEncoding = format;
  const [first, ...others] = patterns;
  if (others.length > 0) json.allOf = [...patterns].map((pattern) => ({ pattern }));
  else if (first !== undefined) json.pattern = first;
  return json;
}

function numberJson(checks: readonly Check[]): JsonSchema {
  const {
    low = -Infinity,
    high = Infinity,
    above = -Infinity,
    below = Infinity,
  } = boundsOf(checks);
  const whole = checks.some(({ check }) => check === "number_format");
  const json: JsonSchema = { type: whole ? "integer" : "number" };
  if (above > -Infinity && above >= low) json.exclusiveMinimum = above;
  else if (low > -Infinity) json.minimum = low;
  if (below < Infinity && below <= high) json.exclusiveMaximum = below;
  else if (high < Infinity) json.maximum = high;
  const divisors = checks.flatMap((check) => (check.check === "multiple_of" ? [check.value] : []));
  const [divisor, ...others] = divisors;
  if (divisor !== undefined) json.multipleOf = divisor;
  if (others.length > 0) json.allOf = others.map((multipleOf) => ({ multipleOf }));
  return json;
}

function valuesJson(values: readonly unknown[]): JsonSchema {
  if (values.length === 0) return { not: {} };
  const kinds = new Set(values.map((value) => (value === null ? "null" : typeof value)));
  const [kind] = kinds;
  return { ...(kinds.size === 1 ? { type: kind } : {}), enum: [...values] };
}

function changes(schema: AnySchema, seen = new Set<AnySchema>()): boolean {
  if (seen.has(schema)) return false;
  seen.add(schema);
  if (schema.type === "transform") return true;
  if (schema instanceof PipeSchema)
    return changes(schema.first as AnySchema, seen) || changes(schema.next as AnySchema, seen);
  return children(schema, "output").some((child) => changes(child, seen));
}

function innerOf(schema: AnySchema, io: "input" | "output"): AnySchema | undefined {
  if (schema instanceof NullableSchema) return undefined;
  if (schema instanceof Wrapper) return schema.inner as AnySchema;
  if (schema instanceof LazySchema) return schema.resolve() as AnySchema;
  if (!(schema instanceof PipeSchema)) return undefined;
  const { first, next } = schema as PipeSchema;
  return io === "input" && first.type !== "transform" ? first : next;
}

function children(schema: AnySchema, io: "input" | "output"): readonly AnySchema[] {
  const inner = innerOf(schema, io);
  if (inner !== undefined) return [inner];
  if (schema instanceof NullableSchema) return [schema.inner as AnySchema];
  if (schema instanceof ArraySchema) return [schema.element as AnySchema];
  if (schema instanceof UnionSchema) return schema.options as readonly AnySchema[];
  if (schema instanceof TupleSchema) return schema.items as readonly AnySchema[];
  if (schema instanceof IntersectionSchema)
    return [schema.left as AnySchema, schema.right as AnySchema];
  if (schema instanceof RecordSchema) return [schema.key as AnySchema, schema.value as AnySchema];
  if (!(schema instanceof ObjectSchema)) return [];
  const { shape, extra } = schema as ObjectSchema;
  return [...Object.values(shape), ...(typeof extra === "object" ? [extra] : [])];
}

function mayBeAbsent(schema: AnySchema, io: "input" | "output"): boolean {
  if (io === "output") return schema.omittable;
  if (schema instanceof CatchSchema) return mayBeAbsent(schema.inner as AnySchema, io);
  if (schema instanceof PipeSchema && (schema.first as AnySchema).type === "transform")
    return mayBeAbsent(schema.next as AnySchema, io);
  return schema.absence !== "refused";
}

interface Place {
  uses: number;
  loops: boolean;
  ref?: string;
  name?: string;
}

class Writer {
  readonly #options: JsonSchemaOptions;
  readonly #io: "input" | "output";
  readonly #places = new Map<AnySchema, Place>();
  readonly #bodies = new Map<AnySchema, JsonSchema>();

  constructor(options: JsonSchemaOptions) {
    this.#options = options;
    this.#io = options.io ?? "output";
  }

  survey(schema: AnySchema, trail: readonly AnySchema[] = []): void {
    const known = this.#places.get(schema);
    if (known !== undefined) {
      known.uses++;
      if (trail.includes(schema)) known.loops = true;
      return;
    }
    this.#places.set(schema, { uses: 1, loops: false });
    const here = [...trail, schema];
    for (const child of children(schema, this.#io)) this.survey(child, here);
    if (schema.source !== undefined) this.survey(schema.source, here);
  }

  place(refOf: (schema: AnySchema) => string | undefined, prefix: string, unnamed: string): void {
    let count = 0;
    for (const [schema, place] of this.#places) {
      const ref = refOf(schema);
      if (ref !== undefined) {
        place.ref = ref;
        continue;
      }
      const id = schema.notes?.id;
      const shared = place.uses > 1 && this.#options.reused === "ref";
      if (id === undefined && !place.loops && !shared) continue;
      place.name = id ?? `${unnamed}${count++}`;
      place.ref = `${prefix}#/$defs/${segment(place.name)}`;
    }
  }

  definitions(): JsonSchema {
    const definitions: JsonSchema = {};
    for (const [schema, { name }] of this.#places)
      if (name !== undefined) definitions[name] = settled(this.document(schema));
    return definitions;
  }

  document(schema: AnySchema): JsonSchema {
    const { id: _id, ...json } = this.#body(schema);
    return json;
  }

  #use(schema: AnySchema): JsonSchema {
    const ref = this.#places.get(schema)?.ref;
    return ref === undefined ? this.#body(schema) : { $ref: ref };
  }

  #body(schema: AnySchema): JsonSchema {
    const known = this.#bodies.get(schema);
    if (known !== undefined) return known;
    const json = this.#kind(schema);
    for (const [key, note] of Object.entries(schema.notes ?? {}))
      json[key] = note instanceof Schema ? true : note;
    if (this.#io === "input" && changes(schema)) {
      delete json.examples;
      delete json.default;
    }
    this.#bodies.set(schema, json);
    const inner = innerOf(schema, this.#io);
    const { source } = schema;
    if (inner !== undefined) this.#inherit(json, inner);
    else if (source !== undefined) this.#narrow(json, source);
    if (inner !== undefined && source !== undefined && source !== inner) {
      const { $ref } = this.#use(source);
      if ($ref !== undefined) {
        json.$ref = $ref;
        this.#withoutRepeats(json, source);
      }
    }
    this.#options.override?.({ schema, json });
    return json;
  }

  #inherit(json: JsonSchema, from: AnySchema): void {
    const given = this.#use(from);
    const before = { ...json };
    Object.assign(json, given, before);
    if (given.$ref !== undefined) this.#withoutRepeats(json, from);
  }

  #narrow(json: JsonSchema, from: AnySchema): void {
    const { $ref } = this.#use(from);
    if ($ref === undefined) return;
    json.$ref = $ref;
    this.#withoutRepeats(json, from);
  }

  #withoutRepeats(json: JsonSchema, from: AnySchema): void {
    if (this.#places.get(from)?.ref === undefined) return;
    if (Object.keys(json).length === 1) return;
    const definition = this.#body(from);
    for (const key of Object.keys(json))
      if (
        key !== "$ref" &&
        key !== "allOf" &&
        own(definition, key) &&
        same(json[key], definition[key])
      )
        delete json[key];
  }

  #unspeakable(words: string): JsonSchema {
    if (this.#options.unrepresentable === "any") return {};
    throw new Error(`${words} cannot be represented in JSON Schema`);
  }

  #kind(schema: AnySchema): JsonSchema {
    if (schema instanceof ObjectSchema) return this.#object(schema as ObjectSchema);
    if (schema instanceof ArraySchema) {
      const { low, high } = boundsOf(schema.checks);
      return {
        ...(low === undefined ? {} : { minItems: low }),
        ...(high === undefined ? {} : { maxItems: high }),
        type: "array",
        items: this.#use(schema.element as AnySchema),
      };
    }
    if (schema instanceof UnionSchema) {
      const options = (schema as UnionSchema).options.map((option) => this.#use(option));
      return schema.exclusive ? { oneOf: options } : { anyOf: options };
    }
    if (schema instanceof IntersectionSchema) return this.#both(schema as IntersectionSchema);
    if (schema instanceof TupleSchema) return this.#tuple(schema as TupleSchema);
    if (schema instanceof RecordSchema) return this.#record(schema as RecordSchema);
    if (schema instanceof NullableSchema)
      return { anyOf: [this.#use(schema.inner as AnySchema), { type: "null" }] };
    if (schema instanceof DefaultSchema) return { default: jsonCopy(schema.fallback) };
    if (schema instanceof PrefaultSchema)
      return this.#io === "input" ? { default: jsonCopy(schema.fallback) } : {};
    if (schema instanceof CatchSchema)
      return {
        default: schema.fallback({ input: undefined, value: undefined, error: { issues: [] } }),
      };
    if (schema instanceof ReadonlySchema) return { readOnly: true };
    if (schema instanceof EnumSchema) return valuesJson(schema.options);
    if (schema instanceof LiteralSchema) return this.#literal(schema);
    if (schema instanceof TemplateSchema) return { type: "string", pattern: schema.pattern.source };
    return this.#simple(schema);
  }

  #simple(schema: AnySchema): JsonSchema {
    switch (schema.type) {
      case "string":
        return textJson(schema.checks);
      case "number":
        return numberJson(schema.checks);
      case "boolean":
      case "null":
        return { type: schema.type };
      case "never":
        return { not: {} };
      default: {
        const words = unspeakable[schema.type];
        return words === undefined ? {} : this.#unspeakable(words);
      }
    }
  }

  #literal({ values }: LiteralSchema): JsonSchema {
    const spoken = values.filter((value) => value !== undefined && typeof value !== "bigint");
    if (spoken.length < values.length) this.#unspeakable("This literal");
    if (values.length > 0 && spoken.length === 0) return {};
    const [value] = spoken;
    if (spoken.length !== 1) return valuesJson(spoken);
    return { type: value === null ? "null" : typeof value, const: value };
  }

  #object(schema: ObjectSchema): JsonSchema {
    const { shape, extra } = schema;
    const properties: JsonSchema = {};
    for (const [key, field] of Object.entries(shape)) properties[key] = this.#use(field);
    const required = Object.keys(shape).filter((key) => {
      const field = shape[key];
      return field !== undefined && !mayBeAbsent(field, this.#io);
    });
    const json: JsonSchema = { type: "object", properties };
    if (required.length > 0) json.required = required;
    if (extra === "refuse" || (extra === "drop" && this.#io === "output"))
      json.additionalProperties = false;
    else if (extra === "keep") json.additionalProperties = {};
    else if (typeof extra === "object") json.additionalProperties = this.#use(extra);
    return json;
  }

  #both({ left, right }: IntersectionSchema): JsonSchema {
    const sides = [this.#use(left), this.#use(right)];
    return {
      allOf: sides.flatMap((side) =>
        Array.isArray(side.allOf) && Object.keys(side).length === 1 ? side.allOf : [side],
      ),
    };
  }

  #tuple({ items, checks }: TupleSchema): JsonSchema {
    const { low, high } = boundsOf(checks);
    const minimum = low ?? items.findLastIndex((item) => !mayBeAbsent(item, this.#io)) + 1;
    return {
      type: "array",
      prefixItems: items.map((item) => this.#use(item)),
      items: false,
      ...(minimum > 0 ? { minItems: minimum } : {}),
      maxItems: high ?? items.length,
    };
  }

  #record({ key, value, partial }: RecordSchema): JsonSchema {
    const json: JsonSchema = {
      type: "object",
      propertyNames: this.#use(key),
      additionalProperties: this.#use(value),
    };
    const { fixed } = key;
    const demanded = !partial && !(this.#io === "input" && mayBeAbsent(value, "input"));
    if (fixed !== undefined && fixed.length > 0 && demanded) json.required = fixed.map(String);
    return json;
  }
}

const jsonCopy = (value: unknown): unknown =>
  value === undefined ? undefined : (JSON.parse(JSON.stringify(value)) as unknown);

const schemaMaps = new Set(["properties", "patternProperties", "$defs"]);
const schemaLists = new Set(["anyOf", "oneOf", "allOf", "prefixItems"]);
const schemaSlots = new Set(["items", "additionalProperties", "propertyNames", "not"]);

function settled(json: JsonSchema): JsonSchema {
  const each = (value: unknown): unknown =>
    value !== null && typeof value === "object" ? settled(value) : value;
  const node: JsonSchema = {};
  for (const [key, value] of Object.entries(json)) {
    if (schemaMaps.has(key))
      node[key] = Object.fromEntries(
        Object.entries(value as JsonSchema).map(([name, child]) => [name, each(child)]),
      );
    else if (schemaLists.has(key) && Array.isArray(value)) node[key] = value.map(each);
    else node[key] = schemaSlots.has(key) ? each(value) : value;
  }
  return oneObject(oneType(node));
}

function oneType(json: JsonSchema): JsonSchema {
  const { anyOf, ...rest } = json;
  if (!Array.isArray(anyOf) || anyOf.length === 0 || json.type !== undefined) return json;
  const types = new Set<string>();
  for (const option of anyOf as JsonSchema[]) {
    if (Object.keys(option).length !== 1 || option.type === undefined) return json;
    for (const type of [option.type].flat() as string[]) types.add(type);
  }
  const [type, ...others] = types;
  return type === undefined ? json : { ...rest, type: others.length === 0 ? type : [...types] };
}

const objectWords = new Set(["type", "properties", "required", "additionalProperties"]);

const isBareObject = (json: JsonSchema): boolean =>
  json.type === "object" && Object.keys(json).every((key) => objectWords.has(key));

const extraRule = ({ additionalProperties: extra }: JsonSchema): JsonSchema | undefined =>
  extra !== null && typeof extra === "object" && Object.keys(extra).length > 0 ? extra : undefined;

function distinct(parts: readonly JsonSchema[]): JsonSchema[] {
  return parts.filter((part, at) => parts.findIndex((other) => same(part, other)) === at);
}

function joinedObjects(members: readonly JsonSchema[]): JsonSchema | undefined {
  if (!members.every(isBareObject)) return undefined;
  const keys = new Set(members.flatMap(({ properties }) => Object.keys(properties ?? {})));
  const properties: JsonSchema = {};
  for (const key of keys) {
    const parts = distinct(
      members.flatMap((member) => member.properties?.[key] ?? extraRule(member) ?? []),
    );
    properties[key] = parts.length === 1 ? parts[0] : (joinedObjects(parts) ?? { allOf: parts });
  }
  const required = [...new Set(members.flatMap((member) => (member.required ?? []) as string[]))];
  const json: JsonSchema = { type: "object", properties };
  if (required.length > 0) json.required = required;
  const extras = distinct(members.flatMap((member) => extraRule(member) ?? []));
  if (members.every(({ additionalProperties }) => additionalProperties === false))
    json.additionalProperties = false;
  else if (extras.length > 0)
    json.additionalProperties =
      extras.length === 1 && extras[0] !== undefined ? extras[0] : { allOf: extras };
  return json;
}

function oneObject(json: JsonSchema): JsonSchema {
  const { allOf, ...rest } = json;
  if (!Array.isArray(allOf) || allOf.length < 2) return json;
  if (Object.keys(rest).some((key) => objectWords.has(key))) return json;
  const members = allOf as JsonSchema[];
  const choice = members.find(
    (member) => Array.isArray(member.oneOf) || Array.isArray(member.anyOf),
  );
  if (choice === undefined) {
    const joined = joinedObjects(members);
    return joined === undefined ? json : { ...rest, ...joined };
  }
  if (Object.keys(choice).length !== 1) return json;
  const word = Array.isArray(choice.oneOf) ? "oneOf" : "anyOf";
  const others = members.filter((member) => member !== choice);
  const branches = (choice[word] as JsonSchema[]).map((branch) =>
    joinedObjects([...others, branch]),
  );
  return branches.includes(undefined) ? json : { ...rest, [word]: branches };
}

export function toJsonSchema(schema: AnySchema, options: JsonSchemaOptions = {}): JsonSchema {
  const writer = new Writer(options);
  writer.survey(schema);
  const id = schema.notes?.id;
  writer.place((each) => (each === schema && id === undefined ? "#" : undefined), "", "__schema");
  const definitions = writer.definitions();
  return {
    $schema: draft,
    ...(id === undefined ? settled(writer.document(schema)) : { $ref: `#/$defs/${segment(id)}` }),
    ...(Object.keys(definitions).length > 0 ? { $defs: definitions } : {}),
  };
}

export interface JsonSchemaSet {
  readonly schemas: Readonly<Record<string, JsonSchema>>;
  readonly shared: JsonSchema | undefined;
}

export function toJsonSchemas(
  entries: readonly (readonly [name: string, schema: AnySchema])[],
  options: JsonSchemaOptions & {
    readonly uri: (name: string) => string;
    readonly sharedUri: string;
  },
): JsonSchemaSet {
  const writer = new Writer(options);
  const names = new Map(entries.map(([name, schema]) => [schema, name]));
  if (names.size < entries.length) throw new Error("Two names for one schema");
  for (const [, schema] of entries) writer.survey(schema);
  writer.place(
    (schema) => {
      const name = names.get(schema);
      return name === undefined ? undefined : options.uri(name);
    },
    options.sharedUri,
    "schema",
  );
  const definitions = writer.definitions();
  return {
    schemas: Object.fromEntries(
      entries.map(([name, schema]) => [
        name,
        { $schema: draft, $id: options.uri(name), ...settled(writer.document(schema)) },
      ]),
    ),
    shared: Object.keys(definitions).length > 0 ? { $defs: definitions } : undefined,
  };
}
