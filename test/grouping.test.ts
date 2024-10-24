import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/interpreter.js';

const people = [
  { name: 'Ada', team: 'core', age: 36 },
  { name: 'Brian', team: 'web', age: 29 },
  { name: 'Cleo', team: 'core', age: 29 },
  { name: 'Dev', team: null, age: 41 },
];

describe('sort_by', () => {
  it('sorts by a number or a string key', () => {
    expect(evaluate('sort_by(., p => p.age)[*].name', people)).toEqual([
      'Brian',
      'Cleo',
      'Ada',
      'Dev',
    ]);
    expect(evaluate('sort_by(., p => p.name, "desc")[*].name', people)).toEqual([
      'Dev',
      'Cleo',
      'Brian',
      'Ada',
    ]);
  });

  it('is stable', () => {
    expect(evaluate('sort_by(., p => p.age) | slice(0, 2) | map(p => p.name)', people)).toEqual([
      'Brian',
      'Cleo',
    ]);
  });

  it('sorts by several keys with an array', () => {
    expect(evaluate('sort_by(., p => [p.age, p.name], "desc")[*].name', people)).toEqual([
      'Dev',
      'Ada',
      'Cleo',
      'Brian',
    ]);
  });

  it('puts nulls last', () => {
    expect(evaluate('sort_by(., p => p.team)[*].name', people)).toEqual([
      'Ada',
      'Cleo',
      'Brian',
      'Dev',
    ]);
  });

  it('refuses mixed keys', () => {
    expect(() => evaluate('sort_by([1, "a"], x => x)', null)).toThrow(
      /cannot order string against number|cannot order number against string/,
    );
    expect(() => evaluate('sort_by([1], x => x, "up")', null)).toThrow(/"asc" or "desc"/);
  });
});

describe('group_by', () => {
  it('groups in input order', () => {
    expect(evaluate('group_by(., p => p.team) | keys', people)).toEqual(['core', 'web', 'null']);
    expect(evaluate('group_by(., p => p.team).core[*].name', people)).toEqual(['Ada', 'Cleo']);
  });

  it('stringifies number and boolean keys', () => {
    expect(evaluate('group_by(., p => p.age > 30) | keys', people)).toEqual(['true', 'false']);
    expect(evaluate('group_by(., p => p.age)["29"] | length', people)).toBe(2);
  });

  it('is safe with odd keys', () => {
    const out = evaluate('group_by(["a", "b"], x => "__proto__")', null) as Record<string, unknown>;
    expect(Object.keys(out)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
  });

  it('rejects object keys', () => {
    expect(() => evaluate('group_by([1], x => {})', null)).toThrow(/keys must be strings/);
  });
});
