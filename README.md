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
| Zod 4                     | 32.5 MB              | 51.5 MB               | 200 ns              | 500 ns           |
| Zod 4, no code generation | 32.5 MB              | 34.8 MB               | 600 ns              | 1,000 ns         |
| schemit                   | 3.3 MB               | 3.5 MB                | 270 ns              | 350 ns           |
| schemit, deferred         | 1.5 MB               | 3.9 MB                | 270 ns              | 350 ns           |

Measured on Node 26 on an Apple silicon Mac. Run it yourself with `npm run bench`. Zod is faster at reading valid data where it may generate code while running. It can't in React Native, or on pages whose security policy forbids `eval`; the second row shows it there.

## Install

Releases are on GitHub, not npm yet:

```sh
npm install https://github.com/acehq-dev/schemit/releases/download/v0.1.0/schemit-0.1.0.tgz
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
