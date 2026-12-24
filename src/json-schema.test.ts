// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "vitest";
import { z } from "./index.ts";
import { toJsonSchema, toJsonSchemas } from "./json-schema.ts";

const written = (schema: z.Schema, io: "input" | "output" = "input") => {
  const { $schema: _draft, ...json } = toJsonSchema(schema, { io });
  return json;
};

test("limits and formats are written in JSON Schema's words", () => {
  expect(written(z.string().min(1).max(8))).toEqual({ type: "string", minLength: 1, maxLength: 8 });
  expect(written(z.url())).toEqual({ type: "string", format: "uri" });
  expect(written(z.number().gt(0).max(5))).toEqual({
    type: "number",
    exclusiveMinimum: 0,
    maximum: 5,
  });
  expect(written(z.int().min(0))).toEqual({
    type: "integer",
    minimum: 0,
    maximum: Number.MAX_SAFE_INTEGER,
  });
  expect(written(z.array(z.boolean()).max(3))).toEqual({
    type: "array",
    items: { type: "boolean" },
    maxItems: 3,
  });
});

test("a field with a default may be left out when sent, and is always there once read", () => {
  const Row = z.object({ id: z.string(), size: z.number().default(1) });
  expect(written(Row, "input").required).toEqual(["id"]);
  expect(written(Row, "output").required).toEqual(["id", "size"]);
});

test("a schema that refers to itself is written with a reference", () => {
  interface Tree {
    children: Tree[];
  }
  const Tree: z.Schema<Tree> = z.object({ children: z.array(z.lazy(() => Tree)) });
  expect(written(Tree)).toEqual({
    type: "object",
    properties: { children: { type: "array", items: { $ref: "#" } } },
    required: ["children"],
  });
});

test("schemas written together refer to each other by name", () => {
  const Id = z.string().max(4);
  const { schemas } = toJsonSchemas(
    [
      ["Id", Id],
      ["Row", z.object({ id: Id })],
    ],
    { io: "input", uri: (name) => `app:${name}`, sharedUri: "app:shared" },
  );
  expect(schemas.Row?.properties).toEqual({ id: { $ref: "app:Id" } });
  expect(schemas.Id).toMatchObject({ $id: "app:Id", type: "string", maxLength: 4 });
});

test("a value JSON can't hold is refused unless the caller allows anything", () => {
  const Size = z.object({ size: z.bigint() });
  expect(() => toJsonSchema(Size)).toThrow(/BigInt/);
  expect(toJsonSchema(Size, { unrepresentable: "any" }).properties).toEqual({ size: {} });
});
