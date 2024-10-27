import type { Node } from './ast.js';
import type { Span } from './errors.js';

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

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
    const v = this.vars.get(name);
    if (v !== undefined) return v;
    return this.parent?.lookup(name);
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
  // epoch ms, injectable so programs stay deterministic in tests
  now(): number;
}

export class Builtin {
  readonly minArgs: number;
  readonly maxArgs: number;

  constructor(
    readonly name: string,
    // "x?" is optional, "...xs" takes the rest
    readonly params: string[],
    readonly doc: string,
    readonly impl: (args: Value[], rt: Runtime, span: Span) => Value,
  ) {
    this.minArgs = params.filter((p) => !p.endsWith('?') && !p.startsWith('...')).length;
    this.maxArgs = params.some((p) => p.startsWith('...')) ? Infinity : params.length;
  }

  signature(): string {
    return `${this.name}(${this.params.join(', ')})`;
  }
}

export function isFunction(v: Value): v is Lambda | Builtin {
  return v instanceof Lambda || v instanceof Builtin;
}

export type TypeName = 'null' | 'boolean' | 'number' | 'string' | 'array' | 'object' | 'function';

export function typeOf(v: Value): TypeName {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (isFunction(v)) return 'function';
  return typeof v as 'boolean' | 'number' | 'string' | 'object';
}

export function isObject(v: Value): v is ValueObject {
  return typeOf(v) === 'object';
}

// Only own properties are ever visible: `.constructor`, `.__proto__`, `.toString` are just
// missing fields, not a way into the host.
export function getOwn(obj: ValueObject, key: string): Value {
  return Object.hasOwn(obj, key) ? obj[key] : null;
}

// plain assignment would hit the __proto__ setter for that key
export function setOwn(obj: ValueObject, key: string, value: Value): void {
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
}

function isPlainObject(v: object): boolean {
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

// Checks that host input is plain JSON data before the evaluator touches it.
// Returns a description of the first problem, or null.
export function findNonJson(v: unknown, path = '$'): string | null {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? null : `${path} is not a finite number`;
  if (typeof v !== 'object') return `${path} is a ${typeof v}`;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const err = findNonJson(v[i], `${path}[${i}]`);
      if (err) return err;
    }
    return null;
  }
  if (!isPlainObject(v)) return `${path} is not a plain object`;
  for (const key of Object.keys(v)) {
    const desc = Object.getOwnPropertyDescriptor(v, key)!;
    if (!('value' in desc)) return `${path}.${key} is an accessor property`;
    const err = findNonJson(desc.value, `${path}.${key}`);
    if (err) return err;
  }
  return null;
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
