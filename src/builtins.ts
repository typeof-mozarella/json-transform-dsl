import { DslError, type Span } from "./errors.js";
import { Builtin, deepEqual, isFunction, isObject, truthy, typeOf, type Value } from "./values.js";

function fail(message: string, span: Span): never {
  throw new DslError("runtime", message, span);
}

function array(name: string, v: Value, span: Span): Value[] {
  if (!Array.isArray(v)) fail(`${name}() expects an array, got ${typeOf(v)}`, span);
  return v;
}

function str(name: string, v: Value, span: Span): string {
  if (typeof v !== "string") fail(`${name}() expects a string, got ${typeOf(v)}`, span);
  return v;
}

function int(name: string, v: Value, span: Span): number {
  if (typeof v !== "number" || !Number.isInteger(v)) fail(`${name}() expects an integer, got ${typeOf(v)}`, span);
  return v;
}

export function toDisplayString(v: Value): string {
  if (typeof v === "string") return v;
  if (v === null || typeof v === "number" || typeof v === "boolean") return String(v);
  if (isFunction(v)) return "<function>";
  return JSON.stringify(v);
}

// strict JSON number syntax, surrounding whitespace allowed
const NUMBER_RE = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

function fn(name: string, v: Value, span: Span): Value {
  if (!isFunction(v)) fail(`${name}() expects a function, got ${typeOf(v)}`, span);
  return v;
}

const defs = [
  new Builtin("map", 2, 2, ([xs, f], rt, span) => {
    const items = array("map", xs, span);
    fn("map", f, span);
    rt.tick(items.length, span);
    return items.map((x, i) => rt.call(f, [x, i], span));
  }),
  new Builtin("filter", 2, 2, ([xs, f], rt, span) => {
    const items = array("filter", xs, span);
    fn("filter", f, span);
    rt.tick(items.length, span);
    return items.filter((x, i) => truthy(rt.call(f, [x, i], span)));
  }),
  new Builtin("reduce", 3, 3, ([xs, f, init], rt, span) => {
    const items = array("reduce", xs, span);
    fn("reduce", f, span);
    rt.tick(items.length, span);
    let acc = init;
    items.forEach((x, i) => {
      acc = rt.call(f, [acc, x, i], span);
    });
    return acc;
  }),

  // strings
  new Builtin("length", 1, 1, ([v], _rt, span) => {
    if (typeof v === "string" || Array.isArray(v)) return v.length;
    if (isObject(v)) return Object.keys(v).length;
    return fail(`length() expects a string, array or object, got ${typeOf(v)}`, span);
  }),
  new Builtin("upper", 1, 1, ([s], _rt, span) => str("upper", s, span).toUpperCase()),
  new Builtin("lower", 1, 1, ([s], _rt, span) => str("lower", s, span).toLowerCase()),
  new Builtin("trim", 1, 1, ([s], _rt, span) => str("trim", s, span).trim()),
  new Builtin("split", 2, 2, ([s, sep], rt, span) => {
    const text = str("split", s, span);
    rt.tick(text.length, span);
    return text.split(str("split", sep, span));
  }),
  new Builtin("join", 2, 2, ([xs, sep], rt, span) => {
    const items = array("join", xs, span);
    rt.tick(items.length, span);
    const parts = items.map((x) => {
      if (typeof x !== "string" && typeof x !== "number") {
        fail(`join() can only join strings and numbers, got ${typeOf(x)}`, span);
      }
      return String(x);
    });
    return parts.join(str("join", sep, span));
  }),
  new Builtin("replace", 3, 3, ([s, from, to], rt, span) => {
    // plain text replacement on purpose - no regexes, so no catastrophic backtracking
    const text = str("replace", s, span);
    const needle = str("replace", from, span);
    if (needle === "") fail("replace() needs a non-empty search string", span);
    rt.tick(text.length, span);
    return text.split(needle).join(str("replace", to, span));
  }),
  new Builtin("starts_with", 2, 2, ([s, p], _rt, span) => str("starts_with", s, span).startsWith(str("starts_with", p, span))),
  new Builtin("ends_with", 2, 2, ([s, p], _rt, span) => str("ends_with", s, span).endsWith(str("ends_with", p, span))),
  new Builtin("contains", 2, 2, ([hay, needle], rt, span) => {
    if (typeof hay === "string") return hay.includes(str("contains", needle, span));
    if (Array.isArray(hay)) {
      rt.tick(hay.length, span);
      return hay.some((x) => deepEqual(x, needle));
    }
    return fail(`contains() expects a string or an array, got ${typeOf(hay)}`, span);
  }),
  new Builtin("pad_start", 2, 3, ([s, len, fill], rt, span) => {
    const n = int("pad_start", len, span);
    rt.tick(n, span);
    return str("pad_start", s, span).padStart(n, fill == null ? " " : str("pad_start", fill, span));
  }),
  new Builtin("pad_end", 2, 3, ([s, len, fill], rt, span) => {
    const n = int("pad_end", len, span);
    rt.tick(n, span);
    return str("pad_end", s, span).padEnd(n, fill == null ? " " : str("pad_end", fill, span));
  }),
  new Builtin("to_string", 1, 1, ([v]) => toDisplayString(v)),
  new Builtin("to_number", 1, 1, ([v], _rt, span) => {
    if (typeof v === "number") return v;
    if (typeof v !== "string") return fail(`to_number() expects a string or a number, got ${typeOf(v)}`, span);
    const t = v.trim();
    return NUMBER_RE.test(t) ? Number(t) : null;
  }),
];

export const BUILTINS: ReadonlyMap<string, Builtin> = new Map(defs.map((b) => [b.name, b]));
