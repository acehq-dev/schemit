// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import "./generate.ts";
import { z } from "./index.ts";
import type { AnySchema } from "./schema.ts";
import { readsBeforeWriting } from "./writing.ts";

const evenLength = (value: string) => value.length % 2 === 0;

const schemas: Record<string, () => z.Schema> = {
  "text and numbers": () =>
    z.object({
      a: z.string().min(2).max(3),
      b: z.number().int().min(-1).max(5),
      c: z.number().gt(0).lt(2.5).multipleOf(0.5),
      d: z.string().length(2),
      e: z.boolean(),
    }),
  "fixed values": () =>
    z.object({
      a: z.literal(["x", 0, null, true]),
      b: z.enum(["x", "y\u2028", '"'] as const),
      c: z.literal(Number.NaN),
      d: z.enum(["a", "b", "c", "d", "e", "f", "g", "h", "i", "x"]),
    }),
  "absent values": () =>
    z.object({
      a: z.string().optional(),
      b: z.number().nullable(),
      c: z.string().default("given"),
      d: z.string().default("given").optional(),
      e: z.unknown(),
      f: z.number().nullish(),
      g: z.string().catch("caught"),
      h: z.undefined(),
    }),
  "changed values": () =>
    z.object({
      a: z.string().trim().min(1),
      b: z.coerce.number(),
      c: z.string().refine(evenLength, "uneven"),
      d: z.string().transform((value) => value.length),
      e: z.url().optional(),
    }),
  "strict with odd names": () =>
    z.strictObject({ "a-b": z.string(), constructor: z.number().optional(), "`${1}": z.boolean() }),
  "extra values": () => z.object({ a: z.string() }).catchall(z.number()),
  "loose with rules": () =>
    z.looseObject({ a: z.string(), b: z.string() }).refine(({ a, b }) => a === b, { path: ["b"] }),
  nested: () =>
    z.object({
      a: z.object({ x: z.string(), y: z.array(z.object({ z: z.number() })).max(2) }),
      b: z.union([z.string(), z.object({ a: z.number() })]).optional(),
      c: z.record(z.string(), z.object({ v: z.string() })).optional(),
    }),
};

const values: readonly unknown[] = [
  ...["", "x", "xy", "abc", "abcd", " a ", "😀", "😀😀", "y\u2028", '"', "https://a.example/ "],
  ...[0, -0, 1, 1.5, 2.5, 5, 6, -2, 2 ** 53, Number.NaN, Infinity],
  ...[true, false, null, undefined, [], {}, 1n],
  ...[
    { x: "a", y: [{ z: 1 }] },
    { x: 1, y: [{ z: "a" }, { z: 1 }, {}] },
    { a: 1 },
    { k: { v: "a" } },
  ],
];

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

const answer = (schema: z.Schema, value: unknown): unknown => {
  const parsed = schema.safeParse(value);
  return parsed.success
    ? { data: parsed.data, order: JSON.stringify(parsed.data) }
    : { issues: parsed.error.issues };
};

function warmed(make: () => z.Schema): z.Schema {
  const schema = make();
  for (let turn = 0; turn < readsBeforeWriting + 1; turn++) {
    schema.safeParse({});
    schema.safeParse({ a: { y: [{}, {}] }, b: {}, c: { k: {} } });
  }
  return schema;
}

describe("generated readers", () => {
  test.each(Object.entries(schemas))("answer like the ordinary ones: %s", (_name, make) => {
    const next = random(7);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)] as T;
    const generated = warmed(make);
    const keys = [
      ...Object.keys((generated as unknown as { shape: Record<string, AnySchema> }).shape),
      "extra",
    ];
    for (const value of values) expect(answer(generated, value)).toEqual(answer(make(), value));
    let accepted = 0;
    for (let turn = 0; turn < 4000; turn++) {
      const fields = keys.filter(() => next() < 0.85).map((key) => [key, pick(values)] as const);
      const value = Object.fromEntries(next() < 0.5 ? fields : fields.toReversed());
      const expected = answer(make(), value);
      expect(answer(generated, value)).toEqual(expected);
      if ("data" in (expected as object)) accepted++;
    }
    if (keys.length < 5) expect(accepted).toBeGreaterThan(0);
  });

  test("run a rule once for each read, also when it refuses", () => {
    let calls = 0;
    const schema = warmed(() =>
      z.object({ a: z.string(), b: z.string().refine(() => (calls++, false)) }),
    );
    calls = 0;
    expect(schema.safeParse({ a: "x", b: "y" }).success).toBe(false);
    expect(calls).toBe(1);
  });

  test("give way to the ordinary reader where making code is forbidden", () => {
    const src = fileURLToPath(new URL(".", import.meta.url));
    const script = `
      await import("${src}generate.ts");
      const { z } = await import("${src}index.ts");
      const schema = z.object({ a: z.string() });
      let accepted = 0;
      for (let turn = 0; turn < 1000; turn++) if (schema.safeParse({ a: "x" }).success) accepted++;
      console.log(accepted, schema.safeParse({ a: 1 }).error.issues[0].path[0]);`;
    const out = execFileSync(
      process.execPath,
      ["--disallow-code-generation-from-strings", "--input-type=module", "-e", script],
      { encoding: "utf8" },
    );
    expect(out.trim()).toBe("1000 a");
  });
});
