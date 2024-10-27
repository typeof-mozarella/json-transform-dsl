import type { Span } from '../errors.js';
import { Builtin, deepEqual, isFunction, isObject, typeOf, type Value } from '../values.js';
import { array, fail, int, str } from './args.js';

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

export const STRING_BUILTINS = [
  new Builtin(
    'length',
    ['v'],
    'length of a string or array, number of keys of an object',
    ([v], _rt, span) => {
      if (typeof v === 'string' || Array.isArray(v)) return v.length;
      if (isObject(v)) return Object.keys(v).length;
      return fail(`length() expects a string, array or object, got ${typeOf(v)}`, span);
    },
  ),
  new Builtin('upper', ['s'], 'upper case', ([s], _rt, span) =>
    str('upper', s, span).toUpperCase(),
  ),
  new Builtin('lower', ['s'], 'lower case', ([s], _rt, span) =>
    str('lower', s, span).toLowerCase(),
  ),
  new Builtin('trim', ['s'], 'strips leading and trailing whitespace', ([s], _rt, span) =>
    str('trim', s, span).trim(),
  ),
  new Builtin(
    'split',
    ['s', 'sep'],
    'splits on a literal separator; "" splits into characters',
    ([s, sep], rt, span) => {
      const text = str('split', s, span);
      rt.tick(text.length, span);
      return text.split(str('split', sep, span));
    },
  ),
  new Builtin(
    'join',
    ['xs', 'sep'],
    'joins strings and numbers with sep',
    ([xs, sep], rt, span) => {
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
    },
  ),
  new Builtin(
    'replace',
    ['s', 'from', 'to'],
    'replaces every occurrence of the literal text from',
    ([s, from, to], rt, span) => {
      // plain text replacement on purpose - no regexes, so no catastrophic backtracking
      const text = str('replace', s, span);
      const needle = str('replace', from, span);
      if (needle === '') fail('replace() needs a non-empty search string', span);
      const replacement = str('replace', to, span);
      rt.tick(text.length, span);
      const parts = text.split(needle);
      rt.tick((parts.length - 1) * replacement.length, span);
      return parts.join(replacement);
    },
  ),
  new Builtin('starts_with', ['s', 'prefix'], 'prefix test', ([s, p], _rt, span) =>
    str('starts_with', s, span).startsWith(str('starts_with', p, span)),
  ),
  new Builtin('ends_with', ['s', 'suffix'], 'suffix test', ([s, p], _rt, span) =>
    str('ends_with', s, span).endsWith(str('ends_with', p, span)),
  ),
  new Builtin(
    'contains',
    ['hay', 'needle'],
    'substring test for strings, deep equality for arrays',
    ([hay, needle], rt, span) => {
      if (typeof hay === 'string') return hay.includes(str('contains', needle, span));
      if (Array.isArray(hay)) {
        rt.tick(hay.length, span);
        return hay.some((x) => deepEqual(x, needle));
      }
      return fail(`contains() expects a string or an array, got ${typeOf(hay)}`, span);
    },
  ),
  new Builtin(
    'pad_start',
    ['s', 'len', 'fill?'],
    'pads on the left up to len characters',
    ([s, len, fill], rt, span) => {
      const n = int('pad_start', len, span);
      rt.tick(n, span);
      return str('pad_start', s, span).padStart(
        n,
        fill == null ? ' ' : str('pad_start', fill, span),
      );
    },
  ),
  new Builtin(
    'pad_end',
    ['s', 'len', 'fill?'],
    'pads on the right up to len characters',
    ([s, len, fill], rt, span) => {
      const n = int('pad_end', len, span);
      rt.tick(n, span);
      return str('pad_end', s, span).padEnd(n, fill == null ? ' ' : str('pad_end', fill, span));
    },
  ),
  new Builtin(
    'to_string',
    ['v'],
    'strings as they are, everything else as JSON',
    ([v], rt, span) => {
      const out = toDisplayString(v, span);
      rt.tick(out.length, span);
      return out;
    },
  ),
  new Builtin(
    'to_number',
    ['v'],
    "parses a JSON number, null if the string isn't one",
    ([v], _rt, span) => {
      if (typeof v === 'number') return v;
      if (typeof v !== 'string')
        return fail(`to_number() expects a string or a number, got ${typeOf(v)}`, span);
      const t = v.trim();
      if (!NUMBER_RE.test(t)) return null;
      const n = Number(t);
      // "1e400" is valid syntax but not a number we can represent
      return Number.isFinite(n) ? n : null;
    },
  ),
];
