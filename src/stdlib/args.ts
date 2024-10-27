import { DslError, type Span } from '../errors.js';
import { isFunction, isObject, typeOf, type Value, type ValueObject } from '../values.js';

// argument checks shared by the builtins; they all fail with a message naming the builtin

export function fail(message: string, span: Span): never {
  throw new DslError('runtime', message, span);
}
export function array(name: string, v: Value, span: Span): Value[] {
  if (!Array.isArray(v)) fail(`${name}() expects an array, got ${typeOf(v)}`, span);
  return v;
}
export function str(name: string, v: Value, span: Span): string {
  if (typeof v !== 'string') fail(`${name}() expects a string, got ${typeOf(v)}`, span);
  return v;
}
export function int(name: string, v: Value, span: Span): number {
  if (typeof v !== 'number' || !Number.isInteger(v))
    fail(`${name}() expects an integer, got ${typeOf(v)}`, span);
  return v;
}
export function num(name: string, v: Value, span: Span): number {
  if (typeof v !== 'number') fail(`${name}() expects a number, got ${typeOf(v)}`, span);
  return v;
}
export function obj(name: string, v: Value, span: Span): ValueObject {
  if (!isObject(v)) fail(`${name}() expects an object, got ${typeOf(v)}`, span);
  return v;
}
// numbers in an array, nulls skipped
export function numbers(name: string, v: Value, span: Span): number[] {
  const out: number[] = [];
  for (const x of array(name, v, span)) {
    if (x === null) continue;
    if (typeof x !== 'number') fail(`${name}() expects numbers, found ${typeOf(x)}`, span);
    out.push(x);
  }
  return out;
}
export function fn(name: string, v: Value, span: Span): Value {
  if (!isFunction(v)) fail(`${name}() expects a function, got ${typeOf(v)}`, span);
  return v;
}
