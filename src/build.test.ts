// SPDX-License-Identifier: Apache-2.0

import { parseSync } from "vite";
import { describe, expect, test } from "vitest";
import { deferSchemas, edited, type Deferring } from "./build.ts";

function built(code: string, others?: Deferring["others"]): string {
  const { program } = parseSync("file.ts", code);
  return edited(
    code,
    deferSchemas(program, { packageName: "pkg", ...(others === undefined ? {} : { others }) }),
  );
}
const deferred = (code: string): string[] =>
  [...built(code).matchAll(/(\w+)(?:: \w+)? = \/\* @__PURE__ \*\/ defer\$/g)].map(([, name]) =>
    String(name),
  );

describe("deferring the schemas of a file", () => {
  test("wraps each top-level schema where it stands", () => {
    expect(built('import { z } from "pkg";\nexport const A = z.object({ a: z.string() });\n')).toBe(
      'import { z } from "pkg";\nexport const A = /* @__PURE__ */ defer$(() => (z.object({ a: z.string() })));\n' +
        '\nimport { defer as defer$ } from "pkg/defer";\n',
    );
  });

  test("follows schemas made from other schemas", () => {
    expect(
      deferred(`
        import * as z from "pkg";
        import { Base } from "./base.ts";
        const When = z.iso.datetime();
        const Text = z.string().min(1).max(5);
        const Own = Text.optional();
        const More = Base.extend({ a: Text }).strict();
        const Field = Base.shape.name.optional();
      `),
    ).toEqual(["When", "Text", "Own", "More", "Field"]);
  });

  test("leaves values, answers and other libraries alone", () => {
    expect(
      deferred(`
        import { z } from "pkg";
        import { _, dayjs, Base } from "./other.ts";
        const parsed = z.string().parse("a");
        const names = z.enum(["a"]).options;
        const picked = _.pick({ a: 1 }, ["a"]);
        const day = dayjs.extend(plugin);
        const read = Base.parse({});
        const made = list(Base);
        const late = Base.load.catch(() => 1);
        let changing = z.string();
        function inside() { const Local = z.string(); return Local; }
      `),
    ).toEqual([]);
  });

  test("a file without schemas is unchanged, and other constants can be marked unused", () => {
    const code = "export const Names = list(1);\n";
    expect(built(code)).toBe(code);
    expect(built(code, "drop-unused")).toBe(
      "export const Names = /* @__PURE__ */ (() => (list(1)))();\n",
    );
  });
});
