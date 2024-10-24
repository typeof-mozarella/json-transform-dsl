import { DATE_BUILTINS } from './dates.js';
import { DslError, type Span } from './errors.js';
import {
  Builtin,
  deepEqual,
  getOwn,
  isFunction,
  isObject,
  setOwn,
  truthy,
  typeOf,
  type Value,
  type ValueObject,
} from './values.js';

function fail(message: string, span: Span): never {
  throw new DslError('runtime', message, span);
}

function array(name: string, v: Value, span: Span): Value[] {
  if (!Array.isArray(v)) fail(`${name}() expects an array, got ${typeOf(v)}`, span);
  return v;
}

function str(name: string, v: Value, span: Span): string {
  if (typeof v !== 'string') fail(`${name}() expects a string, got ${typeOf(v)}`, span);
  return v;
}

function int(name: string, v: Value, span: Span): number {
  if (typeof v !== 'number' || !Number.isInteger(v))
    fail(`${name}() expects an integer, got ${typeOf(v)}`, span);
  return v;
}

function num(name: string, v: Value, span: Span): number {
  if (typeof v !== 'number') fail(`${name}() expects a number, got ${typeOf(v)}`, span);
  return v;
}

function obj(name: string, v: Value, span: Span): ValueObject {
  if (!isObject(v)) fail(`${name}() expects an object, got ${typeOf(v)}`, span);
  return v;
}

// numbers in an array, nulls skipped
function numbers(name: string, v: Value, span: Span): number[] {
  const out: number[] = [];
  for (const x of array(name, v, span)) {
    if (x === null) continue;
    if (typeof x !== 'number') fail(`${name}() expects numbers, found ${typeOf(x)}`, span);
    out.push(x);
  }
  return out;
}

// canonical text for a value, used for set-like operations
function keyOf(v: Value, span: Span): string {
  if (isFunction(v)) fail('functions cannot be compared', span);
  if (Array.isArray(v)) return `[${v.map((x) => keyOf(x, span)).join(',')}]`;
  if (isObject(v)) {
    const keys = Object.keys(v).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${keyOf(v[k], span)}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

function flat(items: Value[], depth: number): Value[] {
  const out: Value[] = [];
  for (const x of items) {
    if (Array.isArray(x) && depth > 0) out.push(...flat(x, depth - 1));
    else out.push(x);
  }
  return out;
}

// ordering for sort_by keys: numbers, strings, or arrays of those compared element by
// element; null sorts after everything else
function compareKeys(a: Value, b: Value, span: Span): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const c = compareKeys(a[i], b[i], span);
      if (c !== 0) return c;
    }
    return a.length - b.length;
  }
  return fail(`sort_by() cannot order ${typeOf(a)} against ${typeOf(b)}`, span);
}

export function toDisplayString(v: Value, span: Span): string {
  if (typeof v === 'string') return v;
  if (v === null || typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v, (_k, x: Value) => {
    if (isFunction(x)) fail('cannot convert a function to a string', span);
    return x;
  });
}

// strict JSON number syntax, surrounding whitespace allowed
const NUMBER_RE = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

function fn(name: string, v: Value, span: Span): Value {
  if (!isFunction(v)) fail(`${name}() expects a function, got ${typeOf(v)}`, span);
  return v;
}

const defs = [
  new Builtin('map', 2, 2, ([xs, f], rt, span) => {
    const items = array('map', xs, span);
    fn('map', f, span);
    rt.tick(items.length, span);
    return items.map((x, i) => rt.call(f, [x, i], span));
  }),
  new Builtin('filter', 2, 2, ([xs, f], rt, span) => {
    const items = array('filter', xs, span);
    fn('filter', f, span);
    rt.tick(items.length, span);
    return items.filter((x, i) => truthy(rt.call(f, [x, i], span)));
  }),
  new Builtin('reduce', 3, 3, ([xs, f, init], rt, span) => {
    const items = array('reduce', xs, span);
    fn('reduce', f, span);
    rt.tick(items.length, span);
    let acc = init;
    items.forEach((x, i) => {
      acc = rt.call(f, [acc, x, i], span);
    });
    return acc;
  }),

  // strings
  new Builtin('length', 1, 1, ([v], _rt, span) => {
    if (typeof v === 'string' || Array.isArray(v)) return v.length;
    if (isObject(v)) return Object.keys(v).length;
    return fail(`length() expects a string, array or object, got ${typeOf(v)}`, span);
  }),
  new Builtin('upper', 1, 1, ([s], _rt, span) => str('upper', s, span).toUpperCase()),
  new Builtin('lower', 1, 1, ([s], _rt, span) => str('lower', s, span).toLowerCase()),
  new Builtin('trim', 1, 1, ([s], _rt, span) => str('trim', s, span).trim()),
  new Builtin('split', 2, 2, ([s, sep], rt, span) => {
    const text = str('split', s, span);
    rt.tick(text.length, span);
    return text.split(str('split', sep, span));
  }),
  new Builtin('join', 2, 2, ([xs, sep], rt, span) => {
    const items = array('join', xs, span);
    const glue = str('join', sep, span);
    rt.tick(items.length * (1 + glue.length), span);
    const parts = items.map((x) => {
      if (typeof x !== 'string' && typeof x !== 'number') {
        fail(`join() can only join strings and numbers, got ${typeOf(x)}`, span);
      }
      return String(x);
    });
    return parts.join(glue);
  }),
  new Builtin('replace', 3, 3, ([s, from, to], rt, span) => {
    // plain text replacement on purpose - no regexes, so no catastrophic backtracking
    const text = str('replace', s, span);
    const needle = str('replace', from, span);
    if (needle === '') fail('replace() needs a non-empty search string', span);
    const replacement = str('replace', to, span);
    rt.tick(text.length, span);
    const parts = text.split(needle);
    rt.tick((parts.length - 1) * replacement.length, span);
    return parts.join(replacement);
  }),
  new Builtin('starts_with', 2, 2, ([s, p], _rt, span) =>
    str('starts_with', s, span).startsWith(str('starts_with', p, span)),
  ),
  new Builtin('ends_with', 2, 2, ([s, p], _rt, span) =>
    str('ends_with', s, span).endsWith(str('ends_with', p, span)),
  ),
  new Builtin('contains', 2, 2, ([hay, needle], rt, span) => {
    if (typeof hay === 'string') return hay.includes(str('contains', needle, span));
    if (Array.isArray(hay)) {
      rt.tick(hay.length, span);
      return hay.some((x) => deepEqual(x, needle));
    }
    return fail(`contains() expects a string or an array, got ${typeOf(hay)}`, span);
  }),
  new Builtin('pad_start', 2, 3, ([s, len, fill], rt, span) => {
    const n = int('pad_start', len, span);
    rt.tick(n, span);
    return str('pad_start', s, span).padStart(n, fill == null ? ' ' : str('pad_start', fill, span));
  }),
  new Builtin('pad_end', 2, 3, ([s, len, fill], rt, span) => {
    const n = int('pad_end', len, span);
    rt.tick(n, span);
    return str('pad_end', s, span).padEnd(n, fill == null ? ' ' : str('pad_end', fill, span));
  }),
  new Builtin('to_string', 1, 1, ([v], rt, span) => {
    const out = toDisplayString(v, span);
    rt.tick(out.length, span);
    return out;
  }),
  new Builtin('to_number', 1, 1, ([v], _rt, span) => {
    if (typeof v === 'number') return v;
    if (typeof v !== 'string')
      return fail(`to_number() expects a string or a number, got ${typeOf(v)}`, span);
    const t = v.trim();
    if (!NUMBER_RE.test(t)) return null;
    const n = Number(t);
    // "1e400" is valid syntax but not a number we can represent
    return Number.isFinite(n) ? n : null;
  }),

  // arrays
  new Builtin('first', 1, 1, ([xs], _rt, span) => array('first', xs, span)[0] ?? null),
  new Builtin('last', 1, 1, ([xs], _rt, span) => array('last', xs, span).at(-1) ?? null),
  new Builtin('reverse', 1, 1, ([v], rt, span) => {
    if (typeof v === 'string') return [...v].reverse().join('');
    const items = array('reverse', v, span);
    rt.tick(items.length, span);
    return [...items].reverse();
  }),
  new Builtin('slice', 2, 3, ([v, start, end], _rt, span) => {
    const a = int('slice', start, span);
    const b = end == null ? undefined : int('slice', end, span);
    if (typeof v === 'string') return v.slice(a, b);
    return array('slice', v, span).slice(a, b);
  }),
  new Builtin('find', 2, 2, ([xs, f], rt, span) => {
    const items = array('find', xs, span);
    fn('find', f, span);
    for (let i = 0; i < items.length; i++) {
      rt.tick(1, span);
      if (truthy(rt.call(f, [items[i], i], span))) return items[i];
    }
    return null;
  }),
  new Builtin('any', 1, 2, ([xs, f], rt, span) => {
    const items = array('any', xs, span);
    rt.tick(items.length, span);
    return f == null
      ? items.some(truthy)
      : items.some((x, i) => truthy(rt.call(fn('any', f, span), [x, i], span)));
  }),
  new Builtin('all', 1, 2, ([xs, f], rt, span) => {
    const items = array('all', xs, span);
    rt.tick(items.length, span);
    return f == null
      ? items.every(truthy)
      : items.every((x, i) => truthy(rt.call(fn('all', f, span), [x, i], span)));
  }),
  new Builtin('compact', 1, 1, ([xs], rt, span) => {
    const items = array('compact', xs, span);
    rt.tick(items.length, span);
    return items.filter((x) => x !== null);
  }),
  new Builtin('unique', 1, 1, ([xs], rt, span) => {
    const items = array('unique', xs, span);
    rt.tick(items.length, span);
    const seen = new Set<string>();
    return items.filter((x) => {
      const k = keyOf(x, span);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }),
  new Builtin('flatten', 1, 2, ([xs, depth], rt, span) => {
    const items = array('flatten', xs, span);
    const d = depth == null ? 1 : int('flatten', depth, span);
    rt.tick(items.length, span);
    return flat(items, d);
  }),
  new Builtin('sort', 1, 1, ([xs], rt, span) => {
    const items = array('sort', xs, span);
    rt.tick(items.length, span);
    if (items.every((x) => typeof x === 'number')) return [...items].sort((a, b) => a - b);
    if (items.every((x) => typeof x === 'string'))
      return [...items].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return fail('sort() expects all numbers or all strings; use sort_by for anything else', span);
  }),
  new Builtin('sort_by', 2, 3, ([xs, f, order], rt, span) => {
    const items = array('sort_by', xs, span);
    fn('sort_by', f, span);
    if (order != null && order !== 'asc' && order !== 'desc') {
      fail('sort_by() order must be "asc" or "desc"', span);
    }
    const dir = order === 'desc' ? -1 : 1;
    // n log n comparisons, charge something in that ballpark
    rt.tick(items.length * Math.max(1, Math.ceil(Math.log2(items.length + 1))), span);
    const keyed = items.map((x, i) => ({ x, key: rt.call(f, [x, i], span) }));
    // Array#sort is stable, so equal keys keep their order
    keyed.sort((a, b) => dir * compareKeys(a.key, b.key, span));
    return keyed.map((k) => k.x);
  }),
  new Builtin('group_by', 2, 2, ([xs, f], rt, span) => {
    const items = array('group_by', xs, span);
    fn('group_by', f, span);
    rt.tick(items.length, span);
    const out: ValueObject = {};
    items.forEach((x, i) => {
      const k = rt.call(f, [x, i], span);
      if (typeof k !== 'string' && typeof k !== 'number' && typeof k !== 'boolean' && k !== null) {
        fail(`group_by() keys must be strings, numbers, booleans or null, got ${typeOf(k)}`, span);
      }
      const key = String(k);
      const group = getOwn(out, key);
      if (Array.isArray(group)) group.push(x);
      else setOwn(out, key, [x]);
    });
    return out;
  }),
  new Builtin('range', 1, 3, ([a, b, step], rt, span) => {
    const [from, to] =
      b == null ? [0, int('range', a, span)] : [int('range', a, span), int('range', b, span)];
    const by = step == null ? 1 : int('range', step, span);
    if (by === 0) fail('range() step cannot be 0', span);
    const count = Math.max(0, Math.ceil((to - from) / by));
    // charge before allocating anything
    rt.tick(count, span);
    return Array.from({ length: count }, (_, i) => from + i * by);
  }),

  // numbers
  new Builtin('sum', 1, 1, ([xs], rt, span) => {
    const ns = numbers('sum', xs, span);
    rt.tick(ns.length, span);
    return ns.reduce((a, b) => a + b, 0);
  }),
  new Builtin('min', 1, 1, ([xs], rt, span) => {
    const ns = numbers('min', xs, span);
    rt.tick(ns.length, span);
    return ns.length ? ns.reduce((a, b) => Math.min(a, b)) : null;
  }),
  new Builtin('max', 1, 1, ([xs], rt, span) => {
    const ns = numbers('max', xs, span);
    rt.tick(ns.length, span);
    return ns.length ? ns.reduce((a, b) => Math.max(a, b)) : null;
  }),
  new Builtin('avg', 1, 1, ([xs], rt, span) => {
    const ns = numbers('avg', xs, span);
    rt.tick(ns.length, span);
    return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : null;
  }),
  new Builtin('round', 1, 2, ([x, digits], _rt, span) => {
    const n = num('round', x, span);
    const d = digits == null ? 0 : int('round', digits, span);
    const f = 10 ** d;
    return Math.round(n * f) / f;
  }),
  new Builtin('floor', 1, 1, ([x], _rt, span) => Math.floor(num('floor', x, span))),
  new Builtin('ceil', 1, 1, ([x], _rt, span) => Math.ceil(num('ceil', x, span))),
  new Builtin('abs', 1, 1, ([x], _rt, span) => Math.abs(num('abs', x, span))),

  // objects
  new Builtin('keys', 1, 1, ([o], _rt, span) => Object.keys(obj('keys', o, span))),
  new Builtin('values', 1, 1, ([o], _rt, span) => Object.values(obj('values', o, span))),
  new Builtin('entries', 1, 1, ([o], rt, span) => {
    const src = obj('entries', o, span);
    const keys = Object.keys(src);
    rt.tick(keys.length, span);
    return keys.map((key) => ({ key, value: src[key] }));
  }),
  new Builtin('from_entries', 1, 1, ([xs], rt, span) => {
    const items = array('from_entries', xs, span);
    rt.tick(items.length, span);
    const out: ValueObject = {};
    for (const e of items) {
      let key: Value;
      let value: Value;
      if (Array.isArray(e)) [key, value] = [e[0] ?? null, e[1] ?? null];
      else if (isObject(e)) [key, value] = [getOwn(e, 'key'), getOwn(e, 'value')];
      else
        return fail(
          `from_entries() expects [key, value] pairs or {key, value} objects, got ${typeOf(e)}`,
          span,
        );
      if (typeof key !== 'string')
        fail(`from_entries() keys must be strings, got ${typeOf(key)}`, span);
      setOwn(out, key, value);
    }
    return out;
  }),
  new Builtin('has', 2, 2, ([o, k], _rt, span) =>
    Object.hasOwn(obj('has', o, span), str('has', k, span)),
  ),
  new Builtin('merge', 1, Infinity, (args, rt, span) => {
    const out: ValueObject = {};
    for (const a of args) {
      if (a === null) continue;
      const src = obj('merge', a, span);
      const keys = Object.keys(src);
      rt.tick(keys.length, span);
      for (const k of keys) setOwn(out, k, src[k]);
    }
    return out;
  }),
  new Builtin('pick', 2, 2, ([o, ks], _rt, span) => {
    const src = obj('pick', o, span);
    const out: ValueObject = {};
    for (const k of array('pick', ks, span)) {
      const key = str('pick', k, span);
      if (Object.hasOwn(src, key)) setOwn(out, key, src[key]);
    }
    return out;
  }),
  new Builtin('omit', 2, 2, ([o, ks], _rt, span) => {
    const src = obj('omit', o, span);
    const drop = new Set(array('omit', ks, span).map((k) => str('omit', k, span)));
    const out: ValueObject = {};
    for (const k of Object.keys(src)) if (!drop.has(k)) setOwn(out, k, src[k]);
    return out;
  }),

  // misc
  new Builtin('type', 1, 1, ([v]) => typeOf(v)),

  ...DATE_BUILTINS,
];

export const BUILTINS: ReadonlyMap<string, Builtin> = new Map(defs.map((b) => [b.name, b]));
