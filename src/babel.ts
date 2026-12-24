// SPDX-License-Identifier: Apache-2.0
/* oxlint-disable typescript/no-explicit-any -- Babel hands a plugin its own types at run time. */

import { definitionsOf } from "./build.ts";

export interface SchemitBabelOptions {
  readonly packageName?: string;
}

export default function schemit(
  { types: t }: { types: any },
  { packageName = "schemit" }: SchemitBabelOptions = {},
): { name: string; visitor: object } {
  return {
    name: "schemit",
    visitor: {
      Program(path: any) {
        const schemas = definitionsOf(path.node, packageName).filter(({ isSchema }) => isSchema);
        if (schemas.length === 0) return;
        const defer = path.scope.generateUidIdentifier("defer");
        for (const { declarator, init } of schemas) {
          const call = t.callExpression(defer, [t.arrowFunctionExpression([], init)]);
          (declarator as unknown as { init: unknown }).init = t.addComment(
            call,
            "leading",
            "#__PURE__",
          );
        }
        path.unshiftContainer(
          "body",
          t.importDeclaration(
            [t.importSpecifier(defer, t.identifier("defer"))],
            t.stringLiteral(`${packageName}/defer`),
          ),
        );
        path.scope.crawl();
      },
    },
  };
}
