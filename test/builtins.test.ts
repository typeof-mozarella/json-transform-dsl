import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/interpreter.js';
import { BUILTINS } from '../src/stdlib/index.js';

const ev = (src: string, input: unknown = null) => evaluate(src, input);

describe('array builtins', () => {
  it('first / last / reverse / slice', () => {
    expect(ev('first([3, 4])')).toBe(3);
    expect(ev('last([3, 4])')).toBe(4);
    expect(ev('first([])')).toBe(null);
    expect(ev('reverse([1, 2, 3])')).toEqual([3, 2, 1]);
    expect(ev('reverse("abc")')).toBe('cba');
    expect(ev('slice([1, 2, 3, 4], 1, -1)')).toEqual([2, 3]);
    expect(ev('slice("hello", 1)')).toBe('ello');
  });

  it('find / any / all', () => {
    expect(ev('find([1, 5, 8], x => x > 4)')).toBe(5);
    expect(ev('find([1], x => x > 4)')).toBe(null);
    expect(ev('any([false, null, 1])')).toBe(true);
    expect(ev('all([1, 2], x => x > 0)')).toBe(true);
    expect(ev('all([])')).toBe(true);
  });

  it('compact / unique / flatten / sort', () => {
    expect(ev('compact([1, null, 2])')).toEqual([1, 2]);
    expect(ev('unique([1, 2, 1, {a: 1, b: 2}, {b: 2, a: 1}])')).toEqual([1, 2, { a: 1, b: 2 }]);
    expect(ev('flatten([[1], [2, [3]]])')).toEqual([1, 2, [3]]);
    expect(ev('flatten([[1], [2, [3]]], 2)')).toEqual([1, 2, 3]);
    expect(ev('sort([10, 9, 1])')).toEqual([1, 9, 10]);
    expect(ev('sort(["b", "a"])')).toEqual(['a', 'b']);
    expect(() => ev('sort([1, "a"])')).toThrow(/sort_by/);
  });

  it('range', () => {
    expect(ev('range(3)')).toEqual([0, 1, 2]);
    expect(ev('range(2, 5)')).toEqual([2, 3, 4]);
    expect(ev('range(5, 0, -2)')).toEqual([5, 3, 1]);
    expect(ev('range(3, 1)')).toEqual([]);
    expect(() => ev('range(0, 5, 0)')).toThrow(/step cannot be 0/);
  });

  it('charges fuel before building huge ranges', () => {
    expect(() => evaluate('range(1000000000)', null, { fuel: 1000 })).toThrow(/fuel exhausted/);
  });
});

describe('number builtins', () => {
  it('aggregates and skips nulls', () => {
    expect(ev('sum([1, 2, null, 3])')).toBe(6);
    expect(ev('min([3, 1, 2])')).toBe(1);
    expect(ev('max([3, 1, 2])')).toBe(3);
    expect(ev('avg([1, 2, 3, 6])')).toBe(3);
    expect(ev('avg([])')).toBe(null);
    expect(() => ev('sum([1, "2"])')).toThrow(/expects numbers, found string/);
  });

  it('rounds', () => {
    expect(ev('round(2.5)')).toBe(3);
    expect(ev('round(3.14159, 2)')).toBe(3.14);
    expect(ev('floor(-1.5)')).toBe(-2);
    expect(ev('ceil(1.2)')).toBe(2);
    expect(ev('abs(-4)')).toBe(4);
  });
});

describe('object builtins', () => {
  const o = { a: 1, b: 2 };

  it('keys / values / entries', () => {
    expect(ev('keys(.)', o)).toEqual(['a', 'b']);
    expect(ev('values(.)', o)).toEqual([1, 2]);
    expect(ev('entries(.)', o)).toEqual([
      { key: 'a', value: 1 },
      { key: 'b', value: 2 },
    ]);
  });

  it('from_entries accepts pairs and entry objects', () => {
    expect(ev('from_entries([["x", 1], {key: "y", value: 2}])')).toEqual({ x: 1, y: 2 });
    expect(
      ev('entries(.) | map(e => {key: upper(e.key), value: e.value}) | from_entries', o),
    ).toEqual({
      A: 1,
      B: 2,
    });
  });

  it('has / merge / pick / omit', () => {
    expect(ev('has(., "a")', o)).toBe(true);
    expect(ev('has(., "toString")', o)).toBe(false);
    expect(ev('merge(., {b: 3, c: 4}, null)', o)).toEqual({ a: 1, b: 3, c: 4 });
    expect(ev('pick(., ["b", "zz"])', o)).toEqual({ b: 2 });
    expect(ev('omit(., ["a"])', o)).toEqual({ b: 2 });
  });

  it('type', () => {
    expect(ev('map([1, "s", null, [], {}, true, x => x], type)')).toEqual([
      'number',
      'string',
      'null',
      'array',
      'object',
      'boolean',
      'function',
    ]);
  });
});

describe('numbers stay finite', () => {
  it('rejects overflowing builtins', () => {
    expect(() => ev('sum([1e308, 1e308])')).toThrow(/sum\(\): number out of range/);
    expect(() => ev('avg([1e308, 1e308])')).toThrow(/out of range/);
    expect(() => ev('round(1.5, 400)')).toThrow(/round\(\): number out of range/);
  });

  it('treats unrepresentable numbers as invalid', () => {
    expect(ev('to_number("1e400")')).toBe(null);
  });
});

describe('functions are not data', () => {
  it('cannot be stringified or deduplicated', () => {
    expect(() => ev('to_string([x => x])')).toThrow(/cannot convert a function to a string/);
    expect(() => ev('to_string({f: upper})')).toThrow(/cannot convert a function/);
    expect(() => ev('unique([upper, upper])')).toThrow(/functions cannot be compared/);
  });
});

describe('registry', () => {
  it('documents every builtin', () => {
    for (const b of BUILTINS.values()) {
      expect(b.doc, b.name).not.toBe('');
      expect(b.signature()).toMatch(new RegExp(`^${b.name}\\(`));
    }
  });

  it('derives arity from params', () => {
    expect(BUILTINS.get('pad_start')).toMatchObject({ minArgs: 2, maxArgs: 3 });
    expect(BUILTINS.get('merge')).toMatchObject({ minArgs: 0, maxArgs: Infinity });
    expect(BUILTINS.get('sort_by')?.signature()).toBe('sort_by(xs, f, order?)');
  });
});
