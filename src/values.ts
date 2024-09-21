import type { Node } from "./ast.js";

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type Value = null | boolean | number | string | Value[] | ValueObject | Lambda;

export interface ValueObject {
  [key: string]: Value;
}

export class Scope {
  constructor(
    readonly parent: Scope | null,
    readonly vars: Map<string, Value>,
  ) {}

  lookup(name: string): Value | undefined {
    for (let s: Scope | null = this; s; s = s.parent) {
      const v = s.vars.get(name);
      if (v !== undefined) return v;
    }
    return undefined;
  }
}

export class Lambda {
  constructor(
    readonly params: string[],
    readonly body: Node,
    readonly scope: Scope | null,
  ) {}
}

export type TypeName = "null" | "boolean" | "number" | "string" | "array" | "object" | "function";

export function typeOf(v: Value): TypeName {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (v instanceof Lambda) return "function";
  return typeof v as "boolean" | "number" | "string" | "object";
}

export function isObject(v: Value): v is ValueObject {
  return typeOf(v) === "object";
}

export function truthy(v: Value): boolean {
  return v !== null && v !== false;
}

export function deepEqual(a: Value, b: Value): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => deepEqual(x, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    return ka.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}
