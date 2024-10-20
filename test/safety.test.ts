import { afterEach, describe, expect, it } from 'vitest';
import { evaluate } from '../src/interpreter.js';

describe('no way into the host', () => {
  afterEach(() => {
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('does not expose prototype members', () => {
    for (const src of [
      '.constructor',
      '.__proto__',
      '.toString',
      '.a.constructor.constructor',
      '.hasOwnProperty',
    ]) {
      expect(evaluate(src, { a: {} })).toBe(null);
    }
    expect(evaluate('.["constructor"]', {})).toBe(null);
  });

  it('does not let index tricks reach string or array methods', () => {
    expect(() => evaluate('"abc"["length"]', null)).toThrow(/cannot read field 'length' of string/);
    expect(() => evaluate('.xs["map"]', { xs: [] })).toThrow(/of an array/);
  });

  it('keeps __proto__ keys as plain data', () => {
    const out = evaluate('{"__proto__": {"polluted": 1}}', null) as Record<string, unknown>;
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(Object.keys(out)).toEqual(['__proto__']);
    expect(out.polluted).toBeUndefined();
    expect(evaluate('{["__pro" + "to__"]: {"polluted": 1}}.polluted', null)).toBe(null);
  });

  it('reads __proto__ from JSON.parse input as data', () => {
    const input = JSON.parse('{"__proto__": {"polluted": 1}, "a": 1}');
    expect(evaluate('.__proto__.polluted', input)).toBe(1);
    expect(evaluate('{...(.)}', input)).toEqual(input);
  });

  it('rejects input that is not plain JSON', () => {
    class Point {
      x = 1;
    }
    expect(() => evaluate('.', { p: new Point() })).toThrow(/\$\.p is not a plain object/);
    expect(() => evaluate('.', { f: () => 1 })).toThrow(/\$\.f is a function/);
    expect(() => evaluate('.', [1, NaN])).toThrow(/\$\[1\] is not a finite number/);
    const withGetter = Object.defineProperty({}, 'x', { get: () => 1, enumerable: true });
    expect(() => evaluate('.', withGetter)).toThrow(/accessor property/);
  });

  it('accepts null-prototype objects', () => {
    const o = Object.assign(Object.create(null), { a: 1 });
    expect(evaluate('.a', o)).toBe(1);
  });
});
