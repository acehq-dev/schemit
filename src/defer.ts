// SPDX-License-Identifier: Apache-2.0

import { Schema, type AnySchema } from "./schema.ts";
import { settle, waitingLike } from "./waiting.ts";

const untouched = /* @__PURE__ */ new Proxy(Schema.prototype, {
  get(_prototype, key, waiting: object) {
    settle(waiting);
    if (Object.getPrototypeOf(waiting) === untouched)
      throw new Error("A schema was used while it was still being made");
    return Reflect.get(waiting, key, waiting) as unknown;
  },
});

export const defer = <Made extends AnySchema>(make: () => Made): Made =>
  waitingLike(untouched, make) as Made;
