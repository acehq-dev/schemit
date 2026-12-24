// SPDX-License-Identifier: Apache-2.0

import { transformAsync } from "@babel/core";
import { parseSync } from "vite";
import { describe, expect, test } from "vitest";
import babel from "./babel.ts";
import { defer } from "./defer.ts";
import { z } from "./index.ts";
import { schemit } from "./vite.ts";

const source = `
import { z } from "schemit";
export const Address = z.object({ city: z.string().min(1) });
export const Person = z.object({ name: z.string(), address: Address.optional() });
export const limit = Math.max(1, 2);
`;

const parser = { parse: (code: string): unknown => parseSync("file.js", code).program };

async function withBabel(code: string): Promise<string> {
  const built = await transformAsync(code, { plugins: [babel], configFile: false, babelrc: false });
  return built?.code ?? "";
}

const withVite = (code: string): string =>
  schemit().transform.call(parser, code, "/src/people.ts")?.code ?? code;

function run(code: string): { exports: Record<string, z.Schema>; made: () => number } {
  let count = 0;
  const later = (make: () => z.Schema) =>
    defer(() => {
      count++;
      return make();
    });
  const body = code
    .replace(/import \{ defer as (\S+) \} from "schemit\/defer";/, "const $1 = later;")
    .replace(/import \{ z \} from "schemit";/, "")
    .replaceAll("export const", "exports.names.push(0); const");
  const names = ["Address", "Person"];
  const hoisted = body.replace(/const \S+ = later;/, "");
  const alias = /const (\S+) = later;/.exec(body)?.[1] ?? "none";
  const exports = new Function(
    "z",
    alias,
    `const exports = { names: [] }; ${hoisted}; return { ${names.join(", ")} };`,
  )(z, later) as Record<string, z.Schema>;
  return { exports, made: () => count };
}

describe.each([
  ["Vite", async (code: string) => withVite(code)],
  ["Babel", withBabel],
])("the %s plugin", (_name, build) => {
  test("makes each schema on first use, with the same answers", async () => {
    const { exports, made } = run(await build(source));
    expect(made()).toBe(0);
    expect(exports["Address"]?.parse({ city: "Oslo" })).toEqual({ city: "Oslo" });
    expect(made()).toBe(1);
    expect(exports["Person"]?.safeParse({ name: "Ada", address: { city: "" } }).success).toBe(
      false,
    );
    expect(made()).toBe(2);
  });

  test("leaves a file without schemas as it was", async () => {
    const code = "export const limit = Math.max(1, 2);";
    expect((await build(code)).trim()).toBe(code);
  });
});

test("the Vite plugin leaves installed packages alone unless told otherwise", () => {
  const id = "/node_modules/other/index.js";
  expect(schemit().transform.call(parser, source, id)).toBeNull();
  const all = schemit({ include: () => true }).transform.call(parser, source, id);
  expect(all?.code).toContain("defer$");
});
