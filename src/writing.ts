// SPDX-License-Identifier: Apache-2.0

import type { Finding } from "./issue.ts";
import type { AnySchema } from "./schema.ts";

export type Fields = Record<string, unknown>;
export type Reader = (value: unknown, findings: Finding[]) => unknown;

export interface ReaderParts {
  readonly names: readonly string[];
  readonly schemas: readonly AnySchema[];
  readonly anyway: Reader;
  readonly field: (at: number, value: Fields, read: Fields, findings: Finding[]) => void;
  readonly more: ((value: Fields, read: Fields, findings: Finding[]) => void) | undefined;
}

type Writer = (parts: ReaderParts) => Reader | undefined;

let writer: Writer | undefined;

export const writeReadersWith = (next: Writer | undefined): void => {
  writer = next;
};

export const readsBeforeWriting = 200;

export const isWriting = (): boolean => writer !== undefined;

export const writtenReader = (parts: ReaderParts): Reader | undefined => writer?.(parts);
