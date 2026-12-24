// SPDX-License-Identifier: Apache-2.0

import { passes, type Check } from "./check.ts";
import type { Finding } from "./issue.ts";
import { NullableSchema, OptionalSchema, under, type AnySchema } from "./schema.ts";
import {
  BooleanSchema,
  EnumSchema,
  LiteralSchema,
  NumberSchema,
  StringSchema,
  type Literal,
} from "./values.ts";
import { writeReadersWith, type Reader, type ReaderParts } from "./writing.ts";

const longestList = 8;

const limit = (value: number | bigint): string =>
  typeof value === "bigint" ? `(${value}n)` : `(${Number(value)})`;

function checkTest(check: Check, x: string, constants: unknown[]): string | undefined {
  const given = (value: unknown): string => `c[${constants.push(value) - 1}]`;
  switch (check.check) {
    case "min_length":
      return `(${x}.length >= ${limit(check.minimum * 2)} || passes(${given(check)}, ${x}))`;
    case "max_length":
      return `(${x}.length <= ${limit(check.maximum)} || passes(${given(check)}, ${x}))`;
    case "greater_than":
      return `${x} ${check.inclusive ? ">=" : ">"} ${limit(check.value)}`;
    case "less_than":
      return `${x} ${check.inclusive ? "<=" : "<"} ${limit(check.value)}`;
    case "number_format":
      return `Number.isSafeInteger(${x})`;
    case "length_equals":
    case "multiple_of":
      return `passes(${given(check)}, ${x})`;
    case "string_format":
      if (check.pattern === undefined || check.pattern.global || check.pattern.sticky)
        return undefined;
      return `passes(${given(check)}, ${x})`;
    default:
      return undefined;
  }
}

function allTests(
  first: string,
  checks: readonly Check[],
  x: string,
  constants: unknown[],
): string | undefined {
  const tests = [first];
  for (const check of checks) {
    const test = checkTest(check, x, constants);
    if (test === undefined) return undefined;
    tests.push(test);
  }
  return tests.join(" && ");
}

function sameAsAny(values: readonly Literal[], x: string): string | undefined {
  if (values.length > longestList) return undefined;
  const tests: string[] = [];
  for (const value of values) {
    if (typeof value === "bigint" || value === undefined || Number.isNaN(value)) return undefined;
    tests.push(`${x} === ${typeof value === "number" ? limit(value) : JSON.stringify(value)}`);
  }
  return `(${tests.join(" || ")})`;
}

function keptAsGiven(schema: AnySchema, x: string, constants: unknown[]): string | undefined {
  const { checks } = schema;
  if (schema instanceof StringSchema)
    return schema.coerce ? undefined : allTests(`typeof ${x} === "string"`, checks, x, constants);
  if (schema instanceof NumberSchema)
    return schema.coerce ? undefined : allTests(`Number.isFinite(${x})`, checks, x, constants);
  if (checks.length > 0) return undefined;
  if (schema instanceof BooleanSchema) return `typeof ${x} === "boolean"`;
  if (schema instanceof LiteralSchema) return sameAsAny(schema.values, x);
  if (schema instanceof EnumSchema) return sameAsAny(schema.options, x);
  if (schema instanceof OptionalSchema) return keptAsGiven(schema.inner, x, constants);
  if (schema instanceof NullableSchema) {
    const inner = keptAsGiven(schema.inner, x, constants);
    return inner === undefined ? `${x} === null` : `(${x} === null || (${inner}))`;
  }
  return undefined;
}

export function readerSource(
  { names, schemas, more }: Pick<ReaderParts, "names" | "schemas" | "more">,
  constants: unknown[],
): string {
  const keys = names.map((name) => JSON.stringify(name));
  const needed = schemas.map(({ absence }) => absence === "refused");
  const parts = schemas.map((schema, at) => {
    const kept = keptAsGiven(schema, `g${at}`, constants);
    const run = `run(s[${at}], ${keys[at]}, g${at}, findings)`;
    return kept === undefined ? run : `${kept} ? g${at} : ${run}`;
  });
  const firstLoose = needed.indexOf(false);
  const together = firstLoose < 0 ? names.length : firstLoose;
  const missing = needed.flatMap((need, at) => (need ? [`g${at} === undefined`] : []));
  const lines = [
    `if (typeof value !== "object" || value === null || Array.isArray(value)) return anyway(value, findings);`,
    ...keys.map((key, at) => `const g${at} = value[${key}];`),
    ...(missing.length === 0
      ? []
      : [`if (${missing.join(" || ")}) return anyway(value, findings);`]),
    `const read = { ${parts
      .slice(0, together)
      .map((part, at) => `${keys[at]}: ${part}`)
      .join(", ")} };`,
  ];
  for (let at = together; at < names.length; at++) {
    const store = `read[${keys[at]}] = ${parts[at]};`;
    lines.push(
      needed[at]
        ? store
        : `if (g${at} !== undefined) ${store} else field(${at}, value, read, findings);`,
    );
  }
  if (more !== undefined) lines.push("more(value, read, findings);");
  lines.push("return read;");
  return lines.join("\n");
}

function run(schema: AnySchema, key: string, given: unknown, findings: Finding[]): unknown {
  const from = findings.length;
  const read = schema.run(given, findings);
  if (findings.length > from) under(key, findings, from);
  return read;
}

function written(parts: ReaderParts): Reader | undefined {
  const constants: unknown[] = [];
  const source = `"use strict"; return (value, findings) => {\n${readerSource(parts, constants)}\n};`;
  try {
    const make = new Function("s", "c", "anyway", "field", "more", "run", "passes", source) as (
      ...given: unknown[]
    ) => Reader;
    return make(parts.schemas, constants, parts.anyway, parts.field, parts.more, run, passes);
  } catch {
    writeReadersWith(undefined);
    return undefined;
  }
}

writeReadersWith(written);
