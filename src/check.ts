// SPDX-License-Identifier: Apache-2.0
/* oxlint-disable typescript/no-explicit-any -- A schema of any type has to fit where a schema is taken. */

import type { Finding, PathPart } from "./issue.ts";

interface Worded {
  readonly message?: string | undefined;
  readonly abort?: boolean | undefined;
}

export interface CheckContext {
  readonly value: unknown;
  addIssue(issue: string | { code?: "custom"; message?: string; path?: readonly PathPart[] }): void;
}

export type Check = Worded &
  (
    | { readonly check: "min_length"; readonly minimum: number }
    | { readonly check: "max_length"; readonly maximum: number }
    | { readonly check: "length_equals"; readonly length: number }
    | {
        readonly check: "greater_than";
        readonly value: number | bigint;
        readonly inclusive: boolean;
      }
    | { readonly check: "less_than"; readonly value: number | bigint; readonly inclusive: boolean }
    | { readonly check: "multiple_of"; readonly value: number }
    | { readonly check: "number_format"; readonly format: "safeint" }
    | {
        readonly check: "string_format";
        readonly format: string;
        readonly pattern: RegExp;
        readonly detail?: string;
      }
    | { readonly check: "string_format"; readonly format: "url"; readonly pattern?: undefined }
    | {
        readonly check: "overwrite";
        readonly name: string;
        readonly change: (value: any) => unknown;
      }
    | {
        readonly check: "custom";
        readonly fn: (value: any) => unknown;
        readonly path?: readonly PathPart[] | undefined;
      }
    | {
        readonly check: "inspect";
        readonly fn: (value: any, context: CheckContext) => void;
      }
  );

interface Found extends Omit<Finding, "path" | "input" | "message" | "recoverable"> {
  path?: readonly PathPart[] | undefined;
}

function codePointCount(text: string): number {
  let count = text.length;
  for (let at = 1; at < text.length; at++) {
    const low = text.charCodeAt(at);
    if (low < 0xdc00 || low > 0xdfff) continue;
    const high = text.charCodeAt(at - 1);
    if (high >= 0xd800 && high <= 0xdbff) {
      count--;
      at++;
    }
  }
  return count;
}

const sizeOf = (value: string | readonly unknown[]): number =>
  typeof value === "string" ? codePointCount(value) : value.length;

const hasAtLeast = (value: string | readonly unknown[], minimum: number): boolean =>
  value.length >= minimum * 2 - 1 || sizeOf(value) >= minimum;

const originOf = (value: unknown): string => (Array.isArray(value) ? "array" : typeof value);

const tooSmall = (
  value: unknown,
  minimum: number | bigint,
  inclusive: boolean,
  exact = false,
): Found => ({
  code: "too_small",
  origin: originOf(value),
  minimum,
  inclusive,
  ...(exact ? { exact } : {}),
});

const tooBig = (
  value: unknown,
  maximum: number | bigint,
  inclusive: boolean,
  exact = false,
): Found => ({
  code: "too_big",
  origin: originOf(value),
  maximum,
  inclusive,
  ...(exact ? { exact } : {}),
});

function multipleOf(value: number, divisor: number): boolean {
  const ratio = value / divisor;
  const nearest = Math.round(ratio);
  return Math.abs(ratio - nearest) <= Number.EPSILON * Math.max(Math.abs(ratio), 1);
}

function notWhole(value: number): Found {
  if (!Number.isInteger(value)) return { code: "invalid_type", expected: "int", format: "safeint" };
  if (value > Number.MAX_SAFE_INTEGER)
    return { code: "too_big", origin: "int", maximum: Number.MAX_SAFE_INTEGER, inclusive: true };
  return { code: "too_small", origin: "int", minimum: Number.MIN_SAFE_INTEGER, inclusive: true };
}

export function urlText(value: string): string | undefined {
  const text = value.trim();
  try {
    void new URL(text);
    return text.replace(/[\t\n\r]/g, "");
  } catch {
    return undefined;
  }
}

export function overfull(checks: readonly Check[], value: readonly unknown[]): Finding | undefined {
  for (const check of checks)
    if (check.check === "max_length" && value.length > check.maximum)
      return {
        ...tooBig(value, check.maximum, true),
        path: [],
        input: value,
        message: check.message,
      };
  return undefined;
}

export function passes(check: Check, value: any): boolean {
  switch (check.check) {
    case "min_length":
      return value.length >= check.minimum && hasAtLeast(value, check.minimum);
    case "max_length":
      return value.length <= check.maximum || sizeOf(value) <= check.maximum;
    case "greater_than":
      return check.inclusive ? value >= check.value : value > check.value;
    case "less_than":
      return check.inclusive ? value <= check.value : value < check.value;
    case "number_format":
      return Number.isSafeInteger(value);
    case "string_format":
      return check.pattern !== undefined && check.pattern.test(value);
    case "custom":
      return Boolean(check.fn(value));
    case "length_equals":
      return sizeOf(value) === check.length;
    case "multiple_of":
      return multipleOf(value, check.value);
    case "overwrite":
    case "inspect":
      return false;
  }
}

function refusal(check: Check, value: any): Found {
  switch (check.check) {
    case "min_length":
      return tooSmall(value, check.minimum, true);
    case "max_length":
      return tooBig(value, check.maximum, true);
    case "length_equals":
      return sizeOf(value) < check.length
        ? tooSmall(value, check.length, true, true)
        : tooBig(value, check.length, true, true);
    case "greater_than":
      return tooSmall(value, check.value, check.inclusive);
    case "less_than":
      return tooBig(value, check.value, check.inclusive);
    case "multiple_of":
      return { code: "not_multiple_of", divisor: check.value };
    case "number_format":
      return notWhole(value);
    case "string_format":
      return {
        code: "invalid_format",
        format: check.format,
        ...(check.pattern === undefined || check.detail === undefined
          ? {}
          : { detail: check.detail }),
      };
    case "custom":
      return { code: "custom", path: check.path };
    case "overwrite":
    case "inspect":
      return { code: "custom" };
  }
}

export function aborted(findings: readonly Finding[], from: number): boolean {
  for (let at = from; at < findings.length; at++)
    if (findings[at]?.recoverable !== true) return true;
  return false;
}

export function runChecks(
  checks: readonly Check[],
  input: unknown,
  findings: Finding[],
  from: number,
): unknown {
  if (findings.length > from && aborted(findings, from)) return input;
  let value = input;
  for (let at = 0; at < checks.length; at++) {
    const check = checks[at] as Check;
    if (passes(check, value)) continue;
    if (check.check === "overwrite") {
      value = check.change(value);
      continue;
    }
    const before = findings.length;
    if (check.check === "inspect") inspect(check, value, findings);
    else {
      if (check.check === "string_format" && check.format === "url") {
        const text = urlText(value as string);
        if (text !== undefined) {
          value = text;
          continue;
        }
      }
      const found = refusal(check, value);
      findings.push({
        ...found,
        path: [...(found.path ?? [])],
        input: value,
        message: check.message,
        recoverable: check.abort !== true,
      });
    }
    if (findings.length > before && aborted(findings, before)) return value;
  }
  return value;
}

function inspect(
  check: Extract<Check, { check: "inspect" }>,
  value: unknown,
  findings: Finding[],
): void {
  check.fn(value, {
    value,
    addIssue: (issue) => {
      const { message, path = [] } = typeof issue === "string" ? { message: issue } : issue;
      findings.push({ code: "custom", path: [...path], input: value, message, recoverable: true });
    },
  });
}
