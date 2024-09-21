import type { Node } from "./ast.js";
import type { Span } from "./errors.js";

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type Value = null | boolean | number | string | Value[] | ValueObject | Lambda | Builtin;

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

export interface Runtime {
  call(fn: Value, args: Value[], span: Span): Value;
  // charge fuel for work done outside the evaluator (loops in builtins etc.)
  tick(cost: number, span: Span): void;
}

export class Builtin {
  constructor(
    readonly name: string,
    readonly minArgs: number,
    readonly maxArgs: number,
    readonly impl: (args: Value[], rt: Runtime, span: Span) => Value,
  ) {}
}

export function isFunction(v: Value): v is Lambda | Builtin {
  return v instanceof Lambda || v instanceof Builtin;
}

export type TypeName = "null" | "boolean" | "number" | "string" | "array" | "object" | "function";

export function typeOf(v: Value): TypeName {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (isFunction(v)) return "function";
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
