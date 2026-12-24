// SPDX-License-Identifier: Apache-2.0

import { expectTypeOf, test } from "vitest";
import { z } from "./index.ts";

test("TypeScript types follow from a schema", () => {
  const Row = z.object({
    id: z.string().brand<"RowId">(),
    size: z.number().default(1),
    note: z.string().optional(),
    kind: z.enum(["a", "b"]),
    tags: z.array(z.string()).nullable(),
  });
  type Row = z.infer<typeof Row>;
  expectTypeOf<Row["size"]>().toEqualTypeOf<number>();
  expectTypeOf<Row["note"]>().toEqualTypeOf<string | undefined>();
  expectTypeOf<Row["kind"]>().toEqualTypeOf<"a" | "b">();
  expectTypeOf<Row["tags"]>().toEqualTypeOf<string[] | null>();
  expectTypeOf<z.input<typeof Row>["size"]>().toEqualTypeOf<number | undefined>();
  expectTypeOf<string>().not.toExtend<Row["id"]>();
  const Event = z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: z.string() }),
    z.object({ type: z.literal("stop") }),
  ]);
  expectTypeOf<z.infer<typeof Event>["type"]>().toEqualTypeOf<"text" | "stop">();
  expectTypeOf(z.string().transform(Number)).toExtend<z.Schema<number, string>>();
});
