// SPDX-License-Identifier: Apache-2.0

import type { Check } from "./check.ts";

const mostPerSchema = 256;
const narrowed = new WeakMap<object, Map<string, object>>();
let tracing = false;

export const isTracing = (): boolean => tracing;

export function traceSchemas(): void {
  tracing = true;
}

export function leaf<Made extends object>(kept: Made | undefined, Kind: new () => Made): Made {
  if (tracing) return new Kind();
  if (kept !== undefined) return kept;
  const made = new Kind();
  narrowed.set(made, new Map());
  return made;
}

function nameOf(check: Check): string | undefined {
  if (check.message !== undefined || check.abort !== undefined) return undefined;
  switch (check.check) {
    case "min_length":
      return `min ${check.minimum}`;
    case "max_length":
      return `max ${check.maximum}`;
    case "greater_than":
      return `${check.inclusive ? "from" : "above"} ${check.value}`;
    case "less_than":
      return `${check.inclusive ? "to" : "below"} ${check.value}`;
    case "number_format":
      return check.format;
    default:
      return undefined;
  }
}

export function sharedNarrowing<Made extends object>(
  from: Made,
  checks: readonly Check[],
  make: () => Made,
): Made {
  const known = narrowed.get(from);
  const [check] = checks;
  if (known === undefined || check === undefined || checks.length !== 1) return make();
  const name = nameOf(check);
  if (name === undefined || known.size >= mostPerSchema) return make();
  const existing = known.get(name) as Made | undefined;
  if (existing !== undefined) return existing;
  const made = make();
  known.set(name, made);
  narrowed.set(made, new Map());
  return made;
}
