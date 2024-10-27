import { Builtin } from '../values.js';
import { int, num, numbers } from './args.js';

export const NUMBER_BUILTINS = [
  new Builtin('sum', ['xs'], 'sum of numbers, nulls skipped', ([xs], rt, span) => {
    const ns = numbers('sum', xs, span);
    rt.tick(ns.length, span);
    return ns.reduce((a, b) => a + b, 0);
  }),
  new Builtin('min', ['xs'], 'smallest number, null for an empty array', ([xs], rt, span) => {
    const ns = numbers('min', xs, span);
    rt.tick(ns.length, span);
    return ns.length ? ns.reduce((a, b) => Math.min(a, b)) : null;
  }),
  new Builtin('max', ['xs'], 'largest number, null for an empty array', ([xs], rt, span) => {
    const ns = numbers('max', xs, span);
    rt.tick(ns.length, span);
    return ns.length ? ns.reduce((a, b) => Math.max(a, b)) : null;
  }),
  new Builtin('avg', ['xs'], 'mean, null for an empty array', ([xs], rt, span) => {
    const ns = numbers('avg', xs, span);
    rt.tick(ns.length, span);
    return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : null;
  }),
  new Builtin(
    'round',
    ['x', 'digits?'],
    'rounds half up to digits decimals',
    ([x, digits], _rt, span) => {
      const n = num('round', x, span);
      const d = digits == null ? 0 : int('round', digits, span);
      const f = 10 ** d;
      return Math.round(n * f) / f;
    },
  ),
  new Builtin('floor', ['x'], 'rounds down', ([x], _rt, span) => Math.floor(num('floor', x, span))),
  new Builtin('ceil', ['x'], 'rounds up', ([x], _rt, span) => Math.ceil(num('ceil', x, span))),
  new Builtin('abs', ['x'], 'absolute value', ([x], _rt, span) => Math.abs(num('abs', x, span))),
];
