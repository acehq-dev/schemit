// SPDX-License-Identifier: Apache-2.0

const making = Symbol("making");

interface Waiting {
  [making]: (() => object) | undefined;
}

export function settle(value: unknown): void {
  if (value === null || typeof value !== "object" || !Object.hasOwn(value, making)) return;
  const waiting = value as Waiting;
  const make = waiting[making];
  if (make === undefined) return;
  waiting[making] = undefined;
  try {
    const made = make();
    settle(made);
    Object.setPrototypeOf(waiting, Object.getPrototypeOf(made) as object);
    Object.assign(waiting, made);
  } catch (error) {
    waiting[making] = make;
    throw error;
  }
}

export function waitingLike(prototype: object, make: () => object): object {
  const waiting = Object.create(prototype) as Waiting;
  Object.defineProperty(waiting, making, { value: make, writable: true });
  return waiting;
}
