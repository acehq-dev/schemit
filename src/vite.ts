// SPDX-License-Identifier: Apache-2.0

import { deferSchemas, edited } from "./build.ts";

export interface SchemitOptions {
  readonly packageName?: string;
  readonly include?: (id: string) => boolean;
  readonly dropUnused?: (id: string) => boolean;
}

export interface SchemitPlugin {
  readonly name: string;
  transform(
    this: { parse(code: string): unknown },
    code: string,
    id: string,
  ): { code: string; map: null } | null;
}

const ownCode = (id: string): boolean => !id.includes("/node_modules/");

export function schemit(options: SchemitOptions = {}): SchemitPlugin {
  const { packageName = "schemit", include = ownCode, dropUnused } = options;
  return {
    name: "schemit",
    transform(code, id) {
      if (!/\.[cm]?[jt]sx?(?:\?|$)/.test(id) || !include(id)) return null;
      const others = dropUnused?.(id) === true ? "drop-unused" : "leave";
      if (others === "leave" && !code.includes(packageName)) return null;
      const edits = deferSchemas(this.parse(code), { packageName, others });
      return edits.length === 0 ? null : { code: edited(code, edits), map: null };
    },
  };
}
