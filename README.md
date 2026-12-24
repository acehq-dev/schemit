# schemit

Schemas for TypeScript that take little memory. Describe your data once, then check it, get its type, and write it as JSON Schema. Works in browsers, React Native and Node, with no dependencies.

Schemas are written the way Zod's are, so for most files moving over means changing the import.

```ts
import { z } from "schemit";

const Person = z.object({
  name: z.string().min(1),
  email: z.email().optional(),
  tags: z.array(z.string()).default([]),
});
type Person = z.infer<typeof Person>;

Person.parse({ name: "Ada" }); // { name: "Ada", tags: [] }

const result = Person.safeParse({ name: "" });
if (!result.success) result.error.issues; // [{ path: ["name"], code: "too_small", message: "…" }]
```

## Why

An app that describes everything it sends and receives can have a thousand schemas, and keeps all of them in memory. Here is what 1,000 object schemas of 9 fields cost:

|                           | Memory after loading | After using each once | Read a valid object | Refuse a bad one |
| ------------------------- | -------------------- | --------------------- | ------------------- | ---------------- |
| Zod 4                     | 32.5 MB              | 51.5 MB               | 230 ns              | 490 ns           |
| Zod 4, no code generation | 32.5 MB              | 34.8 MB               | 670 ns              | 1,050 ns         |
| schemit                   | 3.3 MB               | 3.6 MB                | 320 ns              | 450 ns           |
| schemit, deferred         | 1.5 MB               | 3.9 MB                | 320 ns              | 410 ns           |
| schemit, generated        | 3.3 MB               | 3.6 MB                | 100 ns              | 240 ns           |

Measured on Node 26 on a busy Apple silicon Mac, the faster of two runs. Run it yourself with `npm run bench`. Zod generates code by default. It can't in React Native, or on pages whose security policy forbids `eval`; the second row shows it there. schemit does it only when you [ask](#generate-code-while-running).

## Install

Releases are on GitHub, not npm yet:

```sh
npm install https://github.com/acehq-dev/schemit/releases/download/v0.2.0/schemit-0.2.0.tgz
```

## Make each schema on first use

Normally every schema in a file is made when the file loads, even if nothing uses it. The plugins turn `const Person = z.object(…)` into a small placeholder that becomes the real schema the first time it's touched. Your code doesn't change, and bundlers can then drop the schemas nothing uses.

```ts
// vite.config.ts (also works in Rollup and Rolldown)
import { schemit } from "schemit/vite";
export default { plugins: [schemit()] };
```

```js
// babel.config.js, for React Native
module.exports = { presets: ["module:@react-native/babel-preset"], plugins: ["schemit/babel"] };
```

Only top-level `const`s that are schemas are changed. A mistake in a schema, like picking a field that doesn't exist, then shows up on first use instead of at load.

Without a build step, do it by hand:

```ts
import { defer } from "schemit/defer";
const Person = defer(() => z.object({ name: z.string() }));
```

Other bundlers can use `deferSchemas` from `schemit/build`: give it a parsed file and it returns the edits to make.

## Generate code while running

On a server that reads a lot, import this once, anywhere:

```ts
import "schemit/generate";
```

An object schema that has been read 200 times then gets a function written just for it. Results and errors are the same; schemas you rarely use cost nothing extra. Where making code is forbidden, reading carries on the ordinary way. A browser may report that one attempt as a policy violation, so leave the import out of pages that forbid `eval`.

## JSON Schema

```ts
import { toJsonSchema } from "schemit/json-schema";
toJsonSchema(Person, { io: "input" });
```

`toJsonSchemas` writes many schemas that refer to each other by name.

## Reading a schema from code

A schema is plain data. `described` from `schemit/describe` gives you its `type`, its `checks` and its children, which is enough to write a code generator. If your generator needs to know which schema another was made from, import `schemit/trace` before any schema: it records that in `source`.

schemit also implements [Standard Schema](https://standardschema.dev), so libraries that accept it take these schemas directly.

## Different from Zod

- Everything is synchronous. There is no `parseAsync`.
- Text length counts characters, so an emoji is one. `z.string().max(2)` accepts `"👍👍"`.
- Messages are in English. Pass your own with any rule: `z.string().min(1, "Enter a name")`.
- No custom error maps, registries, codecs, `z.file`, `z.map`, `z.set`, `z.date` or `z.promise`. Formats are `url`, `uuid`, `email`, `base64`, `iso.date` and `iso.datetime` (UTC).
- The classes have their own names, such as `z.ObjectSchema`, and there are no `_def` or `_zod` internals.

## Develop

`npm install`, then `npm run check`. `scripts/release.sh` builds the package; with `--publish` it also makes the GitHub release.

## License

Apache-2.0. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
