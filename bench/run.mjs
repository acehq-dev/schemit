// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync } from "vite";
import { deferSchemas, edited } from "../dist/build.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const count = Number(process.argv[2] ?? 1000);

const fields = [
  (at) => `id${at}: z.string().min(1).max(${64 + (at % 7)})`,
  (at) => `title${at}: z.string().max(200).optional()`,
  (at) => `size${at}: z.number().int().min(0)`,
  (at) => `open${at}: z.boolean()`,
  (at) => `kind${at}: z.enum(["a${at}", "b${at}", "c${at}"])`,
  (at) => `tags${at}: z.array(z.string().max(40)).max(16)`,
  (at) => `link${at}: z.string().nullable()`,
  (at) => (at === 0 ? `none0: z.boolean()` : `parent${at}: Row${at - 1}.optional()`),
];

const definitions = Array.from(
  { length: count },
  (_, at) =>
    `export const Row${at} = z.object({ type: z.literal("row${at}"), ${fields.map((field) => field(at)).join(", ")} });`,
).join("\n");

const probe = `
const settle = async () => {
  for (let pass = 0; pass < 6; pass++) {
    gc();
    await new Promise((done) => setTimeout(done, 5));
  }
};
const heap = async () => (await settle(), process.memoryUsage().heapUsed);
const before = await heap();
const started = performance.now();
const rows = Object.values(await import(process.argv[1]));
const load = performance.now() - started;
const loaded = await heap();
for (const row of rows) row.safeParse({});
const used = await heap();
const at = 1;
const value = { type: "row1", id1: "a", size1: 1, open1: true, kind1: "a1", tags1: ["x", "y"], link1: null };
const Row = rows.find((row) => row.safeParse(value).success);
const time = (value) => {
  let best = Infinity;
  for (let round = 0; round < 15; round++) {
    const from = performance.now();
    for (let turn = 0; turn < 20000; turn++) Row.safeParse(value);
    best = Math.min(best, performance.now() - from);
  }
  return (best / 20000) * 1e6;
};
console.log(JSON.stringify({ load, loaded: loaded - before, used: used - before, read: time(value), refuse: time({ ...value, size1: -1 }) }));
`;

mkdirSync(join(root, ".bench"), { recursive: true });
const dir = mkdtempSync(join(root, ".bench/run-"));
try {
  const plain = `import { z } from "schemit";\n${definitions}\n`;
  const { program } = parseSync("rows.js", plain);
  const cases = {
    "zod 4": `import { z } from "zod";\n${definitions}\n`,
    "zod 4, no code generation": `import { z } from "zod";\nz.config({ jitless: true });\n${definitions}\n`,
    schemit: plain,
    "schemit, deferred": edited(plain, deferSchemas(program)),
    "schemit, generated": `import "schemit/generate";\n${plain}`,
  };
  const table = {};
  for (const [name, code] of Object.entries(cases)) {
    const file = join(dir, `${name.replaceAll(/\W+/g, "-")}.mjs`);
    writeFileSync(file, code);
    const out = execFileSync(
      process.execPath,
      ["--expose-gc", "--input-type=module", "-e", probe, file],
      { encoding: "utf8" },
    );
    const { load, loaded, used, read, refuse } = JSON.parse(out);
    const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;
    table[name] = {
      "memory after loading": mb(loaded),
      "after using each once": mb(used),
      "load time": `${load.toFixed(0)} ms`,
      "read one": `${read.toFixed(0)} ns`,
      "refuse one": `${refuse.toFixed(0)} ns`,
    };
  }
  console.log(`${count} object schemas of 9 fields, Node ${process.versions.node}`);
  console.table(table);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
