// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "vitest";
import { z } from "./index.ts";

const problems = (schema: z.Schema, value: unknown) =>
  schema
    .safeParse(value)
    .error?.issues.map(({ code, path }) => `${path.join(".") || "root"} ${code}`);

test("reading an object keeps the fields it names and leaves the caller's object alone", () => {
  const Person = z.object({ name: z.string(), age: z.number().int().optional() });
  const given = { name: "Ada", age: 36, extra: true };
  const read = Person.parse(given);
  expect(read).toEqual({ name: "Ada", age: 36 });
  expect(read).not.toBe(given);
  expect(given).toEqual({ name: "Ada", age: 36, extra: true });
});

test("fields an object doesn't name are dropped, refused, kept or read by their own rule", () => {
  const value = { id: 1, more: "x" };
  const id = z.number();
  expect(z.object({ id }).parse(value)).toEqual({ id: 1 });
  expect(problems(z.strictObject({ id }), value)).toEqual(["root unrecognized_keys"]);
  expect(z.looseObject({ id }).parse(value)).toEqual(value);
  expect(z.object({ id }).catchall(z.string()).parse(value)).toEqual(value);
  expect(problems(z.object({ id }).catchall(z.number()), value)).toEqual(["more invalid_type"]);
});

test("a key named __proto__ in untrusted data never reaches the prototype", () => {
  const value: unknown = JSON.parse('{"id":1,"__proto__":{"admin":true}}');
  for (const schema of [
    z.looseObject({ id: z.number() }),
    z.object({ id: z.number() }).catchall(z.unknown()),
    z.record(z.string(), z.unknown()),
  ]) {
    const read = schema.parse(value) as Record<string, unknown>;
    expect(Object.getPrototypeOf(read)).toBe(Object.prototype);
    expect(read.admin).toBeUndefined();
    expect(Object.hasOwn(read, "__proto__")).toBe(false);
  }
});

test("a missing field is refused, skipped or filled according to its schema", () => {
  const Row = z.object({
    skipped: z.string().optional(),
    filled: z.array(z.string()).default([]),
    caught: z.number().catch(7),
  });
  const read = Row.parse({});
  expect(read).toEqual({ filled: [], caught: 7 });
  expect("skipped" in read).toBe(false);
  expect(problems(z.object({ needed: z.unknown() }), {})).toEqual(["needed invalid_type"]);
  expect(problems(z.object({ needed: z.string().nullable() }), {})).toEqual([
    "needed invalid_type",
  ]);
});

test("a filled-in default is a new value for every read", () => {
  const Row = z.object({ tags: z.array(z.string()).default([]) });
  Row.parse({}).tags.push("mine");
  expect(Row.parse({}).tags).toEqual([]);
});

test("text length counts characters, so an emoji is one", () => {
  const Short = z.string().max(2);
  expect(Short.safeParse("👍👍").success).toBe(true);
  expect(Short.safeParse("👍👍👍").success).toBe(false);
  expect(z.string().min(2).safeParse("👍").success).toBe(false);
  expect(z.string().length(1).safeParse("👍").success).toBe(true);
});

test("text is changed and checked in the order the rules are written", () => {
  expect(z.string().trim().min(1).safeParse("   ").success).toBe(false);
  expect(z.string().min(1).trim().parse("   ")).toBe("");
  expect(z.string().trim().toLowerCase().parse(" Ada ")).toBe("ada");
});

test.each<[string, z.Schema, unknown[], unknown[]]>([
  [
    "url",
    z.url(),
    ["https://example.com/a", "ws://127.0.0.1:1", " https://example.com "],
    ["", "example.com", "https://"],
  ],
  [
    "uuid",
    z.uuid(),
    ["123e4567-e89b-42d3-a456-426614174000"],
    ["123e4567", "123e4567-e89b-02d3-a456-426614174000"],
  ],
  [
    "email",
    z.email(),
    ["someone@example.invalid", "a.b+c@mail.example.invalid"],
    ["someone", "a@b", "a..b@example.invalid"],
  ],
  ["base64", z.base64(), ["", "YWNl", "YQ=="], ["YQ=", "a b c d"]],
  ["date", z.iso.date(), ["2024-02-29", "2026-12-31"], ["2023-02-29", "2026-13-01"]],
  [
    "date and time",
    z.iso.datetime(),
    ["2026-12-23T18:00:00Z", "2026-12-23T18:00:00.123Z"],
    ["2026-12-23", "2026-12-23T18:00:00+02:00", "2026-12-23T25:00:00Z"],
  ],
])("%s text is recognised", (_name, schema, accepted, refused) => {
  expect(accepted.filter((value) => !schema.safeParse(value).success)).toEqual([]);
  expect(refused.filter((value) => schema.safeParse(value).success)).toEqual([]);
});

test("a number is finite, and a whole number is one JavaScript can hold exactly", () => {
  for (const value of [Number.NaN, Infinity, "1", null])
    expect(z.number().safeParse(value).success).toBe(false);
  expect(z.int().safeParse(1.5).success).toBe(false);
  expect(z.int().safeParse(Number.MAX_SAFE_INTEGER + 1).success).toBe(false);
  expect(z.number().multipleOf(0.1).safeParse(0.3).success).toBe(true);
  expect(z.number().positive().safeParse(0).success).toBe(false);
  expect(z.number().nonnegative().safeParse(0).success).toBe(true);
});

test("every problem in a value is reported with where it is", () => {
  const Team = z.object({ people: z.array(z.object({ name: z.string().min(1) })), size: z.int() });
  expect(problems(Team, { people: [{ name: "Ada" }, { name: "" }, {}], size: 1.5 })).toEqual([
    "people.1.name too_small",
    "people.2.name invalid_type",
    "size invalid_type",
  ]);
  expect(() => Team.parse({ people: [], size: "2" })).toThrow(/size: /);
});

test("a list far over its limit is refused without reading its items", () => {
  let read = 0;
  const Item = z.unknown().refine(() => {
    read++;
    return true;
  });
  expect(
    problems(
      z.array(Item).max(2),
      Array.from({ length: 1000 }, () => 0),
    ),
  ).toEqual(["root too_big"]);
  expect(read).toBe(0);
});

test("a rule over a whole object waits until its fields can be trusted", () => {
  const seen: unknown[] = [];
  const Range = z.object({ low: z.number(), high: z.number() }).refine(
    (range) => {
      seen.push(range);
      return range.low <= range.high;
    },
    { message: "Low is above high", path: ["low"] },
  );
  expect(problems(Range, { low: "a", high: 1 })).toEqual(["low invalid_type"]);
  expect(seen).toEqual([]);
  expect(Range.safeParse({ low: 2, high: 1 }).error?.issues).toMatchObject([
    { path: ["low"], message: "Low is above high" },
  ]);
});

test("a rule over a whole object still sees a field that only broke a limit", () => {
  const Request = z
    .object({ reviewers: z.array(z.string()).max(1) })
    .refine((request) => request.reviewers.length > 0);
  expect(problems(Request, { reviewers: ["a", "b"] })).toEqual(["reviewers too_big"]);
});

test("a union takes the first option that fits, and a tagged one only looks at its tag", () => {
  const Either = z.union([z.object({ a: z.number() }), z.object({ b: z.number() })]);
  expect(Either.parse({ a: 1, b: 2 })).toEqual({ a: 1 });
  expect(problems(Either, {})).toEqual(["root invalid_union"]);

  const Event = z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: z.string() }),
    z.object({ type: z.enum(["start", "stop"]), at: z.number() }),
  ]);
  expect(Event.parse({ type: "stop", at: 3 })).toEqual({ type: "stop", at: 3 });
  expect(problems(Event, { type: "text" })).toEqual(["text invalid_type"]);
  expect(problems(Event, { type: "other" })).toEqual(["type invalid_union"]);
});

test("exactly one option may fit an exclusive union", () => {
  const One = z.xor([z.object({ a: z.number() }), z.object({ b: z.number() })]);
  expect(One.safeParse({ a: 1 }).success).toBe(true);
  expect(One.safeParse({ a: 1, b: 2 }).success).toBe(false);
});

test("a record reads its keys and values, and a list of names asks for each of them", () => {
  const Ports = z.record(z.string().min(2), z.int());
  expect(Ports.parse({ web: 80 })).toEqual({ web: 80 });
  expect(problems(Ports, { w: 80, api: "x" })).toEqual(["w invalid_key", "api invalid_type"]);

  const sides = z.enum(["left", "right"]);
  expect(problems(z.record(sides, z.int()), { left: 1 })).toEqual(["right invalid_type"]);
  expect(z.partialRecord(sides, z.int()).parse({ left: 1 })).toEqual({ left: 1 });
  expect(z.partialRecord(sides, z.int()).safeParse({ up: 1 }).success).toBe(false);
});

test("both sides of an intersection apply", () => {
  const Both = z.object({ id: z.string() }).and(z.object({ size: z.number() }));
  expect(Both.parse({ id: "a", size: 1, more: 1 })).toEqual({ id: "a", size: 1 });
  expect(problems(Both, { id: "a" })).toEqual(["size invalid_type"]);
});

test("a transform changes the value, can refuse it, and isn't run on a bad one", () => {
  let runs = 0;
  const Count = z.string().transform((text, context) => {
    runs++;
    const count = Number(text);
    if (!Number.isNaN(count)) return count;
    context.addIssue({ message: "Not a count" });
    return z.NEVER;
  });
  expect(Count.parse("12")).toBe(12);
  expect(Count.safeParse("x").error?.issues).toMatchObject([{ message: "Not a count" }]);
  expect(Count.safeParse(12).success).toBe(false);
  expect(runs).toBe(2);
  expect(z.string().transform(Number).pipe(z.int()).safeParse("1.5").success).toBe(false);
});

test("a schema can refer to itself", () => {
  interface Tree {
    name: string;
    children: Tree[];
  }
  const Tree: z.Schema<Tree> = z.object({
    name: z.string(),
    children: z.array(z.lazy(() => Tree)),
  });
  const tree = { name: "a", children: [{ name: "b", children: [] }] };
  expect(Tree.parse(tree)).toEqual(tree);
  expect(problems(Tree, { name: "a", children: [{ name: "b" }] })).toEqual([
    "children.0.children invalid_type",
  ]);
});

test("a schema made from another leaves the first as it was", () => {
  const Base = z.object({ id: z.string(), size: z.number() });
  const Named = Base.extend({ name: z.string() });
  expect(Object.keys(Named.shape)).toEqual(["id", "size", "name"]);
  expect(Base.pick({ id: true }).parse({ id: "a" })).toEqual({ id: "a" });
  expect(Base.omit({ id: true }).parse({ size: 1 })).toEqual({ size: 1 });
  expect(Base.partial().parse({})).toEqual({});
  expect(Base.partial({ size: true }).safeParse({ size: 1 }).success).toBe(false);
  expect(Base.safeParse({ id: "a" }).success).toBe(false);
  const id = z.string().meta({ description: "An id" });
  expect(id.max(3).safeParse("abcd").success).toBe(false);
  expect(id.safeParse("abcd").success).toBe(true);
});

test("picking a field an object doesn't have, or changing one with its own rules, is a mistake", () => {
  const Base = z.object({ id: z.string() });
  expect(() => Base.pick({ name: true } as never)).toThrow(/name/);
  expect(() => Base.refine(() => true).omit({ id: true })).toThrow(/rules/);
});

test("a field that reads its own object back can be reached before and after the first read", () => {
  interface Node {
    name: string;
    children: Node[];
  }
  const fields = {
    name: z.string(),
    get children(): z.Schema<Node[]> {
      return z.array(Node);
    },
  };
  const Node: z.Schema<Node> = z.object(fields);
  const Titled = z.object(fields).extend({ title: z.string() });
  const tree = { name: "a", children: [{ name: "b", children: [] }] };
  expect(Node.parse(tree)).toEqual(tree);
  expect(Titled.parse({ ...tree, title: "t" })).toEqual({ ...tree, title: "t" });
  expect(problems(Node, { name: "a", children: [{ name: 1, children: [] }] })).toEqual([
    "children.0.name invalid_type",
  ]);
});

test("a limit put on one text schema doesn't reach another one", () => {
  const short = z.string().max(2);
  const long = z.string().max(4, "Too long");
  expect(z.string().safeParse("abcdef").success).toBe(true);
  expect(short.safeParse("abc").success).toBe(false);
  expect(long.safeParse("abc").success).toBe(true);
  expect(z.string().max(4).safeParse("abcde").error?.issues[0]?.message).not.toBe("Too long");
});

test("a tuple reads each place by its own schema and refuses the wrong length", () => {
  const Pair = z.tuple([z.string(), z.number().optional()]);
  expect(Pair.parse(["a", 1])).toEqual(["a", 1]);
  expect(Pair.parse(["a"])).toEqual(["a"]);
  expect(problems(Pair, [])).toEqual(["root too_small"]);
  expect(problems(Pair, ["a", 1, 2])).toEqual(["root too_big"]);
});

test("other libraries can check a value through the shared schema interface", () => {
  const { validate } = z.object({ id: z.string() })["~standard"];
  expect(validate({ id: "a" })).toEqual({ value: { id: "a" } });
  expect(validate({})).toMatchObject({ issues: [{ path: ["id"] }] });
});
