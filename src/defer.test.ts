// SPDX-License-Identifier: Apache-2.0

import { describe, expect, test } from "vitest";
import { defer } from "./defer.ts";
import { described } from "./describe.ts";
import { z } from "./index.ts";

function counted<Made extends z.AnySchema>(make: () => Made) {
  const count = { made: 0 };
  const schema = defer(() => {
    count.made++;
    return make();
  });
  return { schema, count };
}

describe("a deferred schema", () => {
  test("is made on first use and only once", () => {
    const { schema, count } = counted(() => z.object({ name: z.string().min(1) }));
    expect(count.made).toBe(0);
    expect(schema.parse({ name: "a", more: 1 })).toEqual({ name: "a" });
    expect(schema.safeParse({ name: "" }).success).toBe(false);
    expect(schema.shape.name.parse("b")).toBe("b");
    expect(count.made).toBe(1);
  });

  test("isn't made by being a field, an item or a choice of another", () => {
    const { schema, count } = counted(() => z.object({ kind: z.literal("a"), n: z.number() }));
    const other = z.object({ kind: z.literal("b") });
    const parent = z.object({ field: schema, list: z.array(schema) });
    const either = z.union([other, schema]);
    expect(count.made).toBe(0);
    expect(either.parse({ kind: "a", n: 1 })).toEqual({ kind: "a", n: 1 });
    expect(parent.safeParse({ field: { kind: "a", n: 1 }, list: [{ kind: "a" }] }).success).toBe(
      false,
    );
    expect(count.made).toBe(1);
  });

  test("can be changed like any other", () => {
    const { schema } = counted(() => z.object({ a: z.string(), b: z.number() }));
    const wider = schema.omit({ b: true }).extend({ c: z.boolean().optional() });
    expect(wider.parse({ a: "x", b: 1, c: true })).toEqual({ a: "x", c: true });
    expect(schema.optional().parse(undefined)).toBeUndefined();
    expect(schema.keyof().options).toEqual(["a", "b"]);
  });

  test("is an instance of its own kind, before and after use", () => {
    const { schema } = counted(() => z.object({ a: z.string() }));
    expect(schema instanceof z.ObjectSchema).toBe(true);
    expect(schema instanceof z.StringSchema).toBe(false);
    expect(schema instanceof z.Schema).toBe(true);
    expect(described(schema).type).toBe("object");
  });

  test("works as an option of a choice by tag, and its missing tag is still refused", () => {
    const { schema } = counted(() => z.object({ type: z.literal("a") }));
    const { schema: untagged } = counted(() => z.object({ other: z.string() }));
    const choice = z.discriminatedUnion("type", [schema, z.object({ type: z.literal("b") })]);
    expect(choice.parse({ type: "a" })).toEqual({ type: "a" });
    expect(() => z.discriminatedUnion("type", [schema, untagged])).toThrow('"type"');
  });

  test("can stand for another deferred schema and refer to itself", () => {
    const { schema: inner } = counted(() => z.string().max(2));
    const { schema: outer } = counted(() => inner);
    expect(outer.safeParse("abc").success).toBe(false);
    interface Tree {
      children: Tree[];
    }
    const tree: z.Schema<Tree> = defer(() => z.object({ children: z.array(z.lazy(() => tree)) }));
    expect(tree.parse({ children: [{ children: [] }] })).toEqual({ children: [{ children: [] }] });
  });

  test("says so when it needs itself to be made, and can be tried again after a failure", () => {
    const circular: z.ObjectSchema = defer(() => circular.extend({ a: z.string() }));
    expect(() => circular.parse({})).toThrow("still being made");
    let ready = false;
    const late = defer(() => {
      if (!ready) throw new Error("not yet");
      return z.string();
    });
    expect(() => late.parse("a")).toThrow("not yet");
    ready = true;
    expect(late.parse("a")).toBe("a");
  });

  test("is found by code that looks for a standard schema", () => {
    const { schema, count } = counted(() => z.string());
    expect("~standard" in schema).toBe(true);
    expect(count.made).toBe(0);
    expect(schema["~standard"].validate("a")).toEqual({ value: "a" });
  });
});
