import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/interpreter.js';

const ev = (src: string, input: unknown = null) => evaluate(src, input);

describe('string builtins', () => {
  it('length works on strings, arrays and objects', () => {
    expect(ev('length("abc")')).toBe(3);
    expect(ev('length([1, 2])')).toBe(2);
    expect(ev('length({a: 1})')).toBe(1);
    expect(() => ev('length(1)')).toThrow(/length\(\) expects/);
  });

  it('changes case and trims', () => {
    expect(ev('upper("abc")')).toBe('ABC');
    expect(ev('lower("ÀB")')).toBe('àb');
    expect(ev('trim("  x ")')).toBe('x');
  });

  it('splits and joins', () => {
    expect(ev('split("a,b,,c", ",")')).toEqual(['a', 'b', '', 'c']);
    expect(ev('split("abc", "")')).toEqual(['a', 'b', 'c']);
    expect(ev('join(["a", 1, "b"], "-")')).toBe('a-1-b');
    expect(() => ev('join([null], "-")')).toThrow(/can only join strings and numbers/);
  });

  it('replaces literally', () => {
    expect(ev('replace("a.b.c", ".", "/")')).toBe('a/b/c');
    expect(ev('replace("aaa", "a", "aa")')).toBe('aaaaaa');
    expect(() => ev('replace("abc", "", "x")')).toThrow(/non-empty/);
  });

  it('tests prefixes and contents', () => {
    expect(ev('starts_with("hello", "he")')).toBe(true);
    expect(ev('ends_with("hello", "lo")')).toBe(true);
    expect(ev('contains("hello", "ell")')).toBe(true);
    expect(ev('contains([1, {a: 2}], {a: 2})')).toBe(true);
    expect(ev('contains([1, 2], 3)')).toBe(false);
  });

  it('pads', () => {
    expect(ev('pad_start("7", 3, "0")')).toBe('007');
    expect(ev('pad_end("ab", 4)')).toBe('ab  ');
    expect(() => ev('pad_start("x", 10000000)', null)).not.toThrow(TypeError);
  });

  it('converts', () => {
    expect(ev('to_string(1.5)')).toBe('1.5');
    expect(ev('to_string(null)')).toBe('null');
    expect(ev('to_string({a: [1, "x"]})')).toBe('{"a":[1,"x"]}');
    expect(ev('to_number(" 42 ")')).toBe(42);
    expect(ev('to_number("-1.5e2")')).toBe(-150);
    expect(ev('to_number("0x10")')).toBe(null);
    expect(ev('to_number("")')).toBe(null);
    expect(ev('to_number("abc") ?? 0')).toBe(0);
  });

  it('works with pipes', () => {
    expect(ev('.name | trim | upper | split(" ")', { name: ' ada lovelace ' })).toEqual([
      'ADA',
      'LOVELACE',
    ]);
  });
});
