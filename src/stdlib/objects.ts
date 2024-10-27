import {
  Builtin,
  getOwn,
  isObject,
  setOwn,
  typeOf,
  type Value,
  type ValueObject,
} from '../values.js';
import { array, fail, obj, str } from './args.js';

export const OBJECT_BUILTINS = [
  new Builtin('keys', ['o'], 'own keys in insertion order', ([o], _rt, span) =>
    Object.keys(obj('keys', o, span)),
  ),
  new Builtin('values', ['o'], 'own values in insertion order', ([o], _rt, span) =>
    Object.values(obj('values', o, span)),
  ),
  new Builtin('entries', ['o'], '[{key, value}, ...]', ([o], rt, span) => {
    const src = obj('entries', o, span);
    const keys = Object.keys(src);
    rt.tick(keys.length, span);
    return keys.map((key) => ({ key, value: src[key] }));
  }),
  new Builtin(
    'from_entries',
    ['xs'],
    'object from [key, value] pairs or {key, value} objects',
    ([xs], rt, span) => {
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
    },
  ),
  new Builtin('has', ['o', 'key'], 'own key test', ([o, k], _rt, span) =>
    Object.hasOwn(obj('has', o, span), str('has', k, span)),
  ),
  new Builtin(
    'merge',
    ['...objects'],
    'shallow merge, later keys win, nulls skipped',
    (args, rt, span) => {
      const out: ValueObject = {};
      for (const a of args) {
        if (a === null) continue;
        const src = obj('merge', a, span);
        const keys = Object.keys(src);
        rt.tick(keys.length, span);
        for (const k of keys) setOwn(out, k, src[k]);
      }
      return out;
    },
  ),
  new Builtin('pick', ['o', 'keys'], 'only the given keys', ([o, ks], _rt, span) => {
    const src = obj('pick', o, span);
    const out: ValueObject = {};
    for (const k of array('pick', ks, span)) {
      const key = str('pick', k, span);
      if (Object.hasOwn(src, key)) setOwn(out, key, src[key]);
    }
    return out;
  }),
  new Builtin('omit', ['o', 'keys'], 'everything but the given keys', ([o, ks], _rt, span) => {
    const src = obj('omit', o, span);
    const drop = new Set(array('omit', ks, span).map((k) => str('omit', k, span)));
    const out: ValueObject = {};
    for (const k of Object.keys(src)) if (!drop.has(k)) setOwn(out, k, src[k]);
    return out;
  }),
  new Builtin(
    'type',
    ['v'],
    '"null", "boolean", "number", "string", "array", "object" or "function"',
    ([v]) => typeOf(v),
  ),
];
