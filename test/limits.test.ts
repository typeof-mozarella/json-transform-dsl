import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/interpreter.js';
import { parse } from '../src/parser.js';
import { DslError } from '../src/errors.js';

function limitError(fn: () => unknown): DslError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DslError);
    expect((e as DslError).kind).toBe('limit');
    return e as DslError;
  }
  throw new Error('expected a limit error');
}

describe('limits', () => {
  it('runs out of fuel on big inputs', () => {
    const big = Array.from({ length: 1000 }, (_, i) => i);
    expect(evaluate('map(., x => x + 1)', big, { fuel: 10_000 })).toHaveLength(1000);
    const e = limitError(() => evaluate('map(., x => x + 1)', big, { fuel: 500 }));
    expect(e.message).toBe('fuel exhausted');
  });

  it('stops runaway self application', () => {
    // no recursion by name, but self application still loops forever
    const e = limitError(() => evaluate('let f = g => g(g) in f(f)', null));
    expect(e.message).toMatch(/maximum depth/);
  });

  it('respects a custom depth', () => {
    limitError(() => evaluate('[[[[[[1]]]]]]', null, { maxDepth: 4 }));
    expect(evaluate('[[[[[[1]]]]]]', null, { maxDepth: 10 })).toEqual([[[[[[1]]]]]]);
  });

  it('refuses absurdly nested source', () => {
    const src = '('.repeat(10_000) + '1' + ')'.repeat(10_000);
    expect(() => parse(src)).toThrow(/nested too deeply/);
  });
});

describe('allocation', () => {
  it('charges string doubling by size', () => {
    limitError(() => evaluate('reduce(range(40), (acc, x) => acc + acc, "ab") | length', null));
  });

  it('charges array doubling by size', () => {
    limitError(() => evaluate('reduce(range(40), (acc, x) => acc + acc, [1]) | length', null));
  });

  it('charges replace by output size', () => {
    const src = 'replace(pad_start("", 2000, "a"), "a", pad_start("", 2000, "b")) | length';
    limitError(() => evaluate(src, null, { fuel: 100_000 }));
    expect(evaluate('replace("aaa", "a", "bb")', null)).toBe('bbbbbb');
  });

  it('charges join by separator size', () => {
    limitError(() => evaluate('join(range(1000), pad_start("", 1000))', null, { fuel: 100_000 }));
  });
});
