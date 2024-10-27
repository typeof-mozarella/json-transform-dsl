import type { Span } from '../errors.js';
import {
  Builtin,
  getOwn,
  isFunction,
  isObject,
  setOwn,
  truthy,
  typeOf,
  type Value,
  type ValueObject,
} from '../values.js';
import { array, fail, fn, int } from './args.js';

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
export const ARRAY_BUILTINS = [
  new Builtin('map', ['xs', 'f'], 'f(item, index) for every item', ([xs, f], rt, span) => {
    const items = array('map', xs, span);
    fn('map', f, span);
    rt.tick(items.length, span);
    return items.map((x, i) => rt.call(f, [x, i], span));
  }),
  new Builtin(
    'filter',
    ['xs', 'f'],
    'items where f(item, index) is truthy',
    ([xs, f], rt, span) => {
      const items = array('filter', xs, span);
      fn('filter', f, span);
      rt.tick(items.length, span);
      return items.filter((x, i) => truthy(rt.call(f, [x, i], span)));
    },
  ),
  new Builtin(
    'reduce',
    ['xs', 'f', 'init'],
    'folds with f(acc, item, index), starting from init',
    ([xs, f, init], rt, span) => {
      const items = array('reduce', xs, span);
      fn('reduce', f, span);
      rt.tick(items.length, span);
      let acc = init;
      items.forEach((x, i) => {
        acc = rt.call(f, [acc, x, i], span);
      });
      return acc;
    },
  ),
  new Builtin(
    'first',
    ['xs'],
    'first item or null',
    ([xs], _rt, span) => array('first', xs, span)[0] ?? null,
  ),
  new Builtin(
    'last',
    ['xs'],
    'last item or null',
    ([xs], _rt, span) => array('last', xs, span).at(-1) ?? null,
  ),
  new Builtin('reverse', ['v'], 'reverses an array or a string', ([v], rt, span) => {
    if (typeof v === 'string') return [...v].reverse().join('');
    const items = array('reverse', v, span);
    rt.tick(items.length, span);
    return [...items].reverse();
  }),
  new Builtin(
    'slice',
    ['v', 'start', 'end?'],
    'part of an array or string; negative indices count from the end',
    ([v, start, end], _rt, span) => {
      const a = int('slice', start, span);
      const b = end == null ? undefined : int('slice', end, span);
      if (typeof v === 'string') return v.slice(a, b);
      return array('slice', v, span).slice(a, b);
    },
  ),
  new Builtin(
    'find',
    ['xs', 'f'],
    'first item where f(item, index) is truthy, or null',
    ([xs, f], rt, span) => {
      const items = array('find', xs, span);
      fn('find', f, span);
      for (let i = 0; i < items.length; i++) {
        rt.tick(1, span);
        if (truthy(rt.call(f, [items[i], i], span))) return items[i];
      }
      return null;
    },
  ),
  new Builtin(
    'any',
    ['xs', 'f?'],
    'true if any item (or f(item)) is truthy',
    ([xs, f], rt, span) => {
      const items = array('any', xs, span);
      rt.tick(items.length, span);
      return f == null
        ? items.some(truthy)
        : items.some((x, i) => truthy(rt.call(fn('any', f, span), [x, i], span)));
    },
  ),
  new Builtin(
    'all',
    ['xs', 'f?'],
    'true if every item (or f(item)) is truthy',
    ([xs, f], rt, span) => {
      const items = array('all', xs, span);
      rt.tick(items.length, span);
      return f == null
        ? items.every(truthy)
        : items.every((x, i) => truthy(rt.call(fn('all', f, span), [x, i], span)));
    },
  ),
  new Builtin('compact', ['xs'], 'drops nulls', ([xs], rt, span) => {
    const items = array('compact', xs, span);
    rt.tick(items.length, span);
    return items.filter((x) => x !== null);
  }),
  new Builtin(
    'unique',
    ['xs'],
    'drops duplicates (deep equality), keeps the first one',
    ([xs], rt, span) => {
      const items = array('unique', xs, span);
      rt.tick(items.length, span);
      const seen = new Set<string>();
      return items.filter((x) => {
        const k = keyOf(x, span);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    },
  ),
  new Builtin(
    'flatten',
    ['xs', 'depth?'],
    'flattens nested arrays, one level by default',
    ([xs, depth], rt, span) => {
      const items = array('flatten', xs, span);
      const d = depth == null ? 1 : int('flatten', depth, span);
      rt.tick(items.length, span);
      return flat(items, d);
    },
  ),
  new Builtin('sort', ['xs'], 'sorts an array of numbers or of strings', ([xs], rt, span) => {
    const items = array('sort', xs, span);
    rt.tick(items.length, span);
    if (items.every((x) => typeof x === 'number')) return [...items].sort((a, b) => a - b);
    if (items.every((x) => typeof x === 'string'))
      return [...items].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return fail('sort() expects all numbers or all strings; use sort_by for anything else', span);
  }),
  new Builtin(
    'sort_by',
    ['xs', 'f', 'order?'],
    'stable sort by f(item): numbers, strings or arrays of those; order is "asc" or "desc"',
    ([xs, f, order], rt, span) => {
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
    },
  ),
  new Builtin('group_by', ['xs', 'f'], 'object of arrays keyed by f(item)', ([xs, f], rt, span) => {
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
  new Builtin(
    'range',
    ['a', 'b?', 'step?'],
    'range(n) is 0..n-1, range(a, b, step) counts from a up to b (exclusive)',
    ([a, b, step], rt, span) => {
      const [from, to] =
        b == null ? [0, int('range', a, span)] : [int('range', a, span), int('range', b, span)];
      const by = step == null ? 1 : int('range', step, span);
      if (by === 0) fail('range() step cannot be 0', span);
      const count = Math.max(0, Math.ceil((to - from) / by));
      // charge before allocating anything
      rt.tick(count, span);
      return Array.from({ length: count }, (_, i) => from + i * by);
    },
  ),
];
