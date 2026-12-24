// SPDX-License-Identifier: Apache-2.0

export type PathPart = string | number | symbol;

export type IssueCode =
  | "invalid_type"
  | "invalid_value"
  | "invalid_format"
  | "invalid_key"
  | "invalid_union"
  | "not_multiple_of"
  | "too_big"
  | "too_small"
  | "unrecognized_keys"
  | "custom";

export interface Issue {
  readonly code: IssueCode;
  readonly path: PathPart[];
  readonly message: string;
  readonly expected?: string;
  readonly values?: readonly unknown[];
  readonly format?: string;
  readonly keys?: readonly string[];
  readonly origin?: string;
  readonly minimum?: number | bigint;
  readonly maximum?: number | bigint;
  readonly inclusive?: boolean;
  readonly errors?: readonly (readonly Issue[])[];
}

export interface Finding {
  code: IssueCode;
  path: PathPart[];
  input: unknown;
  message?: string | undefined;
  recoverable?: boolean;
  expected?: string;
  values?: readonly unknown[];
  format?: string;
  detail?: string;
  keys?: string[];
  origin?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  exact?: boolean;
  inclusive?: boolean;
  divisor?: number;
  options?: readonly unknown[];
  matches?: number;
  errors?: Finding[][];
}

const units: Record<string, string> = { string: "characters", array: "items" };

const formats: Record<string, string> = {
  email: "email address",
  url: "URL",
  uuid: "UUID",
  datetime: "ISO datetime",
  date: "ISO date",
  base64: "base64-encoded string",
};

function typeName(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isFinite(value) ? "number" : String(value);
  if (typeof value === "object") {
    const { constructor } = value;
    if (typeof constructor === "function" && constructor !== Object) return constructor.name;
  }
  return typeof value;
}

const shown = (value: unknown): string =>
  typeof value === "string"
    ? `"${value}"`
    : typeof value === "bigint"
      ? `${value}n`
      : String(value);

const shownList = (values: readonly unknown[], separator: string): string =>
  values.map(shown).join(separator);

function limitWords(finding: Finding, side: "minimum" | "maximum"): string {
  const { origin = "value", exact, inclusive } = finding;
  const sign = exact ? "exactly " : `${side === "minimum" ? ">" : "<"}${inclusive ? "=" : ""}`;
  const unit = units[origin];
  const limit = `${sign}${String(finding[side])}`;
  return unit === undefined
    ? `expected ${origin} to be ${limit}`
    : `expected ${origin} to have ${limit} ${unit}`;
}

function words(finding: Finding): string {
  switch (finding.code) {
    case "invalid_type":
      return `Invalid input: expected ${finding.expected}, received ${typeName(finding.input)}`;
    case "invalid_value": {
      const values = finding.values ?? [];
      return values.length === 1
        ? `Invalid input: expected ${shownList(values, "")}`
        : `Invalid option: expected one of ${shownList(values, "|")}`;
    }
    case "invalid_format":
      return finding.detail === undefined
        ? `Invalid ${formats[finding.format ?? ""] ?? finding.format}`
        : `Invalid string: must ${finding.detail}`;
    case "invalid_key":
      return `Invalid key in ${finding.origin}`;
    case "not_multiple_of":
      return `Invalid number: must be a multiple of ${finding.divisor}`;
    case "too_big":
      return `Too big: ${limitWords(finding, "maximum")}`;
    case "too_small":
      return `Too small: ${limitWords(finding, "minimum")}`;
    case "unrecognized_keys": {
      const keys = finding.keys ?? [];
      return `Unrecognized key${keys.length > 1 ? "s" : ""}: ${shownList(keys, ", ")}`;
    }
    case "invalid_union":
      if (finding.options !== undefined && finding.options.length > 0)
        return `Invalid discriminator value. Expected ${finding.options.map((option) => `'${String(option)}'`).join(" | ")}`;
      return finding.matches === undefined
        ? "Invalid input"
        : "Invalid input: more than one option matched";
    case "custom":
      return "Invalid input";
  }
}

export function toIssue(finding: Finding): Issue {
  const { input: _input, recoverable: _recoverable, detail: _detail, errors, ...rest } = finding;
  return {
    ...rest,
    message: finding.message ?? words(finding),
    ...(errors === undefined ? {} : { errors: errors.map((option) => option.map(toIssue)) }),
  };
}

export class SchemaError extends Error {
  override readonly name = "SchemaError";
  readonly issues: readonly Issue[];

  constructor(issues: readonly Issue[]) {
    super(
      issues
        .map(({ path, message }) =>
          path.length === 0 ? message : `${path.map(String).join(".")}: ${message}`,
        )
        .join("\n"),
    );
    this.issues = issues;
  }
}
