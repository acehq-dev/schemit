// SPDX-License-Identifier: Apache-2.0

export interface Node {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly [key: string]: unknown;
}

export interface Edit {
  readonly at: number;
  readonly text: string;
}

export interface Deferring {
  readonly packageName?: string | undefined;
  readonly others?: "leave" | "drop-unused" | undefined;
}

const words = (text: string): string[] => text.split(" ");
const makesASchema = new Set(
  words(
    "extend safeExtend pick omit partial required keyof strict loose catchall optional nullable " +
      "nullish readonly default prefault refine superRefine meta describe brand",
  ),
);
const mayFollow = new Set([
  ...makesASchema,
  ...words(
    "min max length nonempty regex startsWith endsWith includes trim toLowerCase toUpperCase " +
      "gt gte lt lte int multipleOf positive negative nonnegative nonpositive extract exclude " +
      "check array or and catch transform pipe url uuid email base64 date datetime",
  ),
]);
const mayBeUnused = new Set([
  "CallExpression",
  "ArrayExpression",
  "ObjectExpression",
  "NewExpression",
]);

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && typeof (value as Node).type === "string";
const nodes = (value: unknown): Node[] => (Array.isArray(value) ? value.filter(isNode) : []);
const nameOf = (value: unknown): string | undefined =>
  isNode(value) && value.type === "Identifier" ? String(value["name"]) : undefined;

interface Imports {
  readonly z: ReadonlySet<string>;
  readonly schemas: ReadonlySet<string>;
}

function importsOf(body: readonly Node[], packageName: string): Imports {
  const z = new Set<string>();
  const schemas = new Set<string>();
  for (const statement of body) {
    if (statement.type !== "ImportDeclaration") continue;
    const source = isNode(statement["source"]) ? statement["source"]["value"] : undefined;
    for (const specifier of nodes(statement["specifiers"])) {
      const local = nameOf(specifier["local"]);
      if (local === undefined) continue;
      if (source !== packageName) schemas.add(local);
      else if (
        specifier.type === "ImportNamespaceSpecifier" ||
        nameOf(specifier["imported"]) === "z"
      )
        z.add(local);
    }
  }
  return { z, schemas };
}

const looksLikeASchema = /^[A-Z]\w*[a-z]/;

function isSchemaCall(init: Node, { z, schemas }: Imports): boolean {
  const calls: string[] = [];
  const fields: string[] = [];
  let at: unknown = init;
  while (isNode(at) && at.type !== "Identifier") {
    const callee: unknown = at.type === "CallExpression" ? at["callee"] : at;
    if (!isNode(callee) || callee.type !== "MemberExpression" || callee["computed"]) return false;
    (at === callee ? fields : calls).unshift(nameOf(callee["property"]) ?? "");
    at = callee["object"];
  }
  const root = nameOf(at) ?? "";
  const [first = "", ...rest] = calls;
  if (init.type !== "CallExpression" || !rest.every((call) => mayFollow.has(call))) return false;
  if (z.has(root)) return true;
  return (
    schemas.has(root) &&
    looksLikeASchema.test(root) &&
    makesASchema.has(first) &&
    (fields.length === 0 || fields.includes("shape"))
  );
}

export interface Definition {
  readonly declarator: Node;
  readonly init: Node;
  readonly isSchema: boolean;
}

export function definitionsOf(program: unknown, packageName: string): Definition[] {
  if (!isNode(program)) return [];
  const body = nodes(program["body"]);
  const imports = importsOf(body, packageName);
  const known = { z: imports.z, schemas: new Set(imports.schemas) };
  const found: Definition[] = [];
  for (const statement of body) {
    const declaration =
      statement.type === "ExportNamedDeclaration" ? statement["declaration"] : statement;
    if (!isNode(declaration) || declaration.type !== "VariableDeclaration") continue;
    if (declaration["kind"] !== "const") continue;
    for (const declarator of nodes(declaration["declarations"])) {
      const { id, init } = declarator;
      if (!isNode(init)) continue;
      const isSchema = isSchemaCall(init, known);
      if (isSchema) known.schemas.add(nameOf(id) ?? "");
      found.push({ declarator, init, isSchema });
    }
  }
  return found;
}

export function deferSchemas(program: unknown, options: Deferring = {}): Edit[] {
  const { packageName = "schemit", others = "leave" } = options;
  const edits: Edit[] = [];
  let deferred = false;
  for (const { init, isSchema } of definitionsOf(program, packageName)) {
    if (isSchema) {
      deferred = true;
      edits.push({ at: init.start, text: "/* @__PURE__ */ defer$(() => (" });
      edits.push({ at: init.end, text: "))" });
    } else if (others === "drop-unused" && mayBeUnused.has(init.type)) {
      edits.push({ at: init.start, text: "/* @__PURE__ */ (() => (" });
      edits.push({ at: init.end, text: "))()" });
    }
  }
  if (deferred)
    edits.push({
      at: (program as Node).end,
      text: `\nimport { defer as defer$ } from ${JSON.stringify(`${packageName}/defer`)};\n`,
    });
  return edits;
}

export function edited(code: string, edits: readonly Edit[]): string {
  let out = "";
  let from = 0;
  for (const { at, text } of edits) {
    out += code.slice(from, at) + text;
    from = at;
  }
  return out + code.slice(from);
}
