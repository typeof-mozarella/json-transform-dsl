import { describe, expect, it } from 'vitest';
import { parse } from '../src/parser.js';
import { print } from '../src/printer.js';

const roundTrip = (src: string) => print(parse(src));

describe('printer', () => {
  it('normalizes spacing and quotes', () => {
    expect(roundTrip('  .a.b [ 0 ]+1')).toBe('.a.b[0] + 1');
    expect(roundTrip("{'x y': 'z', b:1}")).toBe('{"x y": "z", b: 1}');
  });

  it('keeps needed parens and drops the rest', () => {
    expect(roundTrip('(1 + 2) * 3')).toBe('(1 + 2) * 3');
    expect(roundTrip('1 + (2 * 3)')).toBe('1 + 2 * 3');
    expect(roundTrip('(.a).b')).toBe('(.a).b');
    expect(roundTrip('a - (b - c)')).toBe('a - (b - c)');
    expect(roundTrip('(a - b) - c')).toBe('a - b - c');
    expect(roundTrip('a | (b | c)')).toBe('a | (b | c)');
    expect(roundTrip('(x => x)(1)')).toBe('(x => x)(1)');
    expect(roundTrip('a | (x => x + 1)')).toBe('a | (x => x + 1)');
  });

  it('prints paths on the input', () => {
    expect(roundTrip('.')).toBe('.');
    expect(roundTrip('.[0]')).toBe('.[0]');
    expect(roundTrip('.*')).toBe('.[*]');
    expect(roundTrip('."a b".if')).toBe('."a b".if');
  });

  it('prints the rest', () => {
    expect(roundTrip('let a = 1, b = (x, y) => x in if a then b else not c')).toBe(
      'let a = 1, b = (x, y) => x in if a then b else not c',
    );
    expect(roundTrip('[1, ...xs]')).toBe('[1, ...xs]');
    expect(roundTrip('{a, [k]: 1, ...o}')).toBe('{a: a, [k]: 1, ...o}');
    expect(roundTrip('-(-x)')).toBe('--x');
  });
});

describe('printer: slices', () => {
  it('prints all the forms', () => {
    expect(roundTrip('.a[1:2]')).toBe('.a[1:2]');
    expect(roundTrip('.a[ : -1 ]')).toBe('.a[:-1]');
    expect(roundTrip('.a[2:]')).toBe('.a[2:]');
    expect(roundTrip('.a[:]')).toBe('.a[:]');
  });
});
