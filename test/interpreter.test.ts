import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/interpreter.js';

const input = {
  name: 'Ada',
  age: 36,
  tags: ['x', 'y'],
  orders: [
    { id: 1, total: 10, items: [{ sku: 'a' }, { sku: 'b' }] },
    { id: 2, total: 25, items: [{ sku: 'c' }] },
  ],
  meta: { a: 1, b: 2 },
};

describe('evaluate', () => {
  it('returns literals', () => {
    expect(evaluate('1', null)).toBe(1);
    expect(evaluate('"s"', null)).toBe('s');
    expect(evaluate('null', null)).toBe(null);
  });

  it('reads paths', () => {
    expect(evaluate('.', input)).toEqual(input);
    expect(evaluate('.name', input)).toBe('Ada');
    expect(evaluate('.orders[1].total', input)).toBe(25);
    expect(evaluate('.meta["b"]', input)).toBe(2);
  });

  it('returns null for missing fields', () => {
    expect(evaluate('.nope', input)).toBe(null);
    expect(evaluate('.nope.deeper', input)).toBe(null);
    expect(evaluate('.orders[9]', input)).toBe(null);
  });

  it('projects wildcards', () => {
    expect(evaluate('.orders[*].id', input)).toEqual([1, 2]);
    expect(evaluate('.orders[*].items[*].sku', input)).toEqual(['a', 'b', 'c']);
    expect(evaluate('.meta.*', input)).toEqual([1, 2]);
  });

  it('does arithmetic', () => {
    expect(evaluate('1 + 2 * 3', null)).toBe(7);
    expect(evaluate('.age - 6', input)).toBe(30);
    expect(evaluate('-.age', input)).toBe(-36);
  });

  it('compares', () => {
    expect(evaluate('.age > 30 and .name == "Ada"', input)).toBe(true);
    expect(evaluate('.tags == ["x", "y"]', input)).toBe(true);
    expect(evaluate('not (.age < 18)', input)).toBe(true);
  });

  it('falls back with ??', () => {
    expect(evaluate('.nickname ?? .name', input)).toBe('Ada');
  });

  it('evaluates if', () => {
    expect(evaluate('if .age >= 18 then "adult" else "minor"', input)).toBe('adult');
    expect(evaluate('if null then 1 else 2', input)).toBe(2);
  });

  it('builds arrays and objects', () => {
    expect(evaluate('[.name, ...(.tags), 3]', input)).toEqual(['Ada', 'x', 'y', 3]);
    expect(evaluate('{who: .name, n: .age + 1, ...(.meta), ["k" + "ey"]: true}', input)).toEqual({
      who: 'Ada',
      n: 37,
      a: 1,
      b: 2,
      key: true,
    });
  });
});

describe('let and lambdas', () => {
  it('binds variables', () => {
    expect(evaluate('let x = 2, y = x * 3 in x + y', null)).toBe(8);
  });

  it('shadows outer bindings', () => {
    expect(evaluate('let x = 1 in let x = x + 1 in x', null)).toBe(2);
  });

  it('calls lambdas with closures', () => {
    expect(evaluate('let k = 10, add = x => x + k in add(5)', null)).toBe(15);
    expect(evaluate('let f = (a, b) => a * b in f(3, 4)', null)).toBe(12);
  });

  it('fills missing arguments with null', () => {
    expect(evaluate('let f = (a, b) => b in f(1)', null)).toBe(null);
  });

  it('refuses to return functions', () => {
    expect(() => evaluate('x => x', null)).toThrow(/result contains a function/);
  });

  it('refuses to call non-functions', () => {
    expect(() => evaluate('let f = 1 in f(2)', null)).toThrow(/number is not a function/);
  });
});

describe('strict operators', () => {
  it('does not coerce', () => {
    expect(() => evaluate('"a" + 1', null)).toThrow(/cannot apply '\+' to string and number/);
    expect(() => evaluate('1 < "2"', null)).toThrow(/cannot compare number with string/);
  });

  it('concatenates strings and arrays', () => {
    expect(evaluate('"a" + "b"', null)).toBe('ab');
    expect(evaluate('[1] + [2, 3]', null)).toEqual([1, 2, 3]);
  });

  it('rejects division by zero', () => {
    expect(() => evaluate('1 / 0', null)).toThrow(/division by zero/);
  });

  it('explains field access on arrays', () => {
    expect(() => evaluate('.orders.id', input)).toThrow(/did you mean \[\*\]\.id/);
  });

  it('supports negative indices', () => {
    expect(evaluate('.tags[-1]', input)).toBe('y');
  });
});

describe('map / filter / reduce', () => {
  it('maps with the index', () => {
    expect(evaluate('map(.orders, o => o.total * 2)', input)).toEqual([20, 50]);
    expect(evaluate('map(.tags, (t, i) => i)', input)).toEqual([0, 1]);
  });

  it('filters by truthiness', () => {
    expect(evaluate('filter(.orders, o => o.total > 15)[*].id', input)).toEqual([2]);
    expect(evaluate('filter([1, null, false, 0, ""], x => x)', null)).toEqual([1, 0, '']);
  });

  it('reduces', () => {
    expect(evaluate('reduce(.orders, (acc, o) => acc + o.total, 0)', input)).toBe(35);
  });

  it('checks arity and argument types', () => {
    expect(() => evaluate('map(.orders)', input)).toThrow(/map\(\) takes 2 argument\(s\), got 1/);
    expect(() => evaluate('map(.name, x => x)', input)).toThrow(
      /map\(\) expects an array, got string/,
    );
    expect(() => evaluate('map(.orders, 1)', input)).toThrow(/expects a function/);
  });

  it('lets variables shadow builtins', () => {
    expect(evaluate('let map = 3 in map + 1', null)).toBe(4);
  });
});

describe('pipes', () => {
  it('passes the left side as the first argument', () => {
    expect(evaluate('.orders | map(o => o.id)', input)).toEqual([1, 2]);
    expect(
      evaluate(
        '.orders | filter(o => o.total > 5) | map(o => o.total) | reduce((a, b) => a + b, 0)',
        input,
      ),
    ).toBe(35);
  });

  it('calls a bare function value', () => {
    expect(evaluate('let double = x => x * 2 in 21 | double', null)).toBe(42);
    expect(evaluate('4 | (x => x + 1)', null)).toBe(5);
  });

  it('lets a lambda body contain pipes', () => {
    expect(evaluate('.orders | map(o => o.items | map(i => i.sku))', input)).toEqual([
      ['a', 'b'],
      ['c'],
    ]);
  });

  it('complains when the right side is not callable', () => {
    expect(() => evaluate('1 | 2', null)).toThrow(/number is not a function/);
  });
});

describe('slices', () => {
  it('slices arrays and strings', () => {
    expect(evaluate('.tags[0:1]', input)).toEqual(['x']);
    expect(evaluate('.orders[1:][*].id', input)).toEqual([2]);
    expect(evaluate('.name[:-1]', input)).toBe('Ad');
    expect(evaluate('.name[:]', input)).toBe('Ada');
    expect(evaluate('let n = 1 in [1, 2, 3, 4][n:n + 2]', null)).toEqual([2, 3]);
  });

  it('works inside projections', () => {
    expect(evaluate('.orders[*].items[:1][*].sku', input)).toEqual(['a', 'c']);
  });

  it('passes null through and rejects the rest', () => {
    expect(evaluate('.nope[1:]', input)).toBe(null);
    expect(() => evaluate('.age[1:]', input)).toThrow(/cannot slice number/);
    expect(() => evaluate('.tags[0.5:]', input)).toThrow(/slice bounds must be integers/);
  });
});
