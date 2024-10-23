import { describe, expect, it } from 'vitest';
import { parse } from '../src/parser.js';
import { DslError } from '../src/errors.js';
import type { Node } from '../src/ast.js';

// strips spans so the expected trees stay readable
function strip(node: unknown): unknown {
  return JSON.parse(
    JSON.stringify(node, (k, v) =>
      k === 'span' || k === 'keySpan' || k === 'nameSpan' ? undefined : v,
    ),
  );
}

const p = (src: string) => strip(parse(src));

const lit = (value: string | number | boolean | null) => ({ type: 'Literal', value });
const id = (name: string) => ({ type: 'Ident', name });
const bin = (op: string, left: unknown, right: unknown) => ({ type: 'Binary', op, left, right });

describe('parser', () => {
  it('parses literals', () => {
    expect(p('42')).toEqual(lit(42));
    expect(p('"hi"')).toEqual(lit('hi'));
    expect(p('true')).toEqual(lit(true));
    expect(p('null')).toEqual(lit(null));
  });

  it('respects precedence', () => {
    expect(p('1 + 2 * 3')).toEqual(bin('+', lit(1), bin('*', lit(2), lit(3))));
    expect(p('(1 + 2) * 3')).toEqual(bin('*', bin('+', lit(1), lit(2)), lit(3)));
    expect(p('a or b and c')).toEqual(bin('or', id('a'), bin('and', id('b'), id('c'))));
    expect(p('a == 1 and b < 2')).toEqual(
      bin('and', bin('==', id('a'), lit(1)), bin('<', id('b'), lit(2))),
    );
    expect(p('a ?? b or c')).toEqual(bin('??', id('a'), bin('or', id('b'), id('c'))));
  });

  it('is left associative', () => {
    expect(p('1 - 2 - 3')).toEqual(bin('-', bin('-', lit(1), lit(2)), lit(3)));
    expect(p('1 - (2 - 3)')).toEqual(bin('-', lit(1), bin('-', lit(2), lit(3))));
  });

  it('parses unary operators', () => {
    expect(p('-x * 2')).toEqual(bin('*', { type: 'Unary', op: '-', operand: id('x') }, lit(2)));
    expect(p('not a')).toEqual({ type: 'Unary', op: 'not', operand: id('a') });
  });

  it('parses paths on the input', () => {
    expect(p('.')).toEqual({ type: 'Input' });
    expect(p('.a.b[0]')).toEqual({
      type: 'Path',
      base: { type: 'Input' },
      segments: [
        { kind: 'field', name: 'a' },
        { kind: 'field', name: 'b' },
        { kind: 'index', index: lit(0) },
      ],
    });
    expect(p('.[1]')).toEqual({
      type: 'Path',
      base: { type: 'Input' },
      segments: [{ kind: 'index', index: lit(1) }],
    });
  });

  it('allows keywords and quoted names as fields', () => {
    expect(p('.if."a b"')).toEqual({
      type: 'Path',
      base: { type: 'Input' },
      segments: [
        { kind: 'field', name: 'if' },
        { kind: 'field', name: 'a b' },
      ],
    });
  });

  it('treats a dot followed by whitespace as the bare input', () => {
    expect(p('if a then . else b')).toEqual({
      type: 'If',
      cond: id('a'),
      then: { type: 'Input' },
      else: id('b'),
    });
    expect(p('. * 2')).toEqual(bin('*', { type: 'Input' }, lit(2)));
    expect(p('.*')).toEqual({
      type: 'Path',
      base: { type: 'Input' },
      segments: [{ kind: 'wildcard' }],
    });
  });

  it('starts a new path after parentheses', () => {
    const node = parse('(.a).b') as Extract<Node, { type: 'Path' }>;
    expect(node.base.type).toBe('Path');
    expect(node.segments).toHaveLength(1);
  });

  it('parses calls', () => {
    expect(p('f(1, x)')).toEqual({ type: 'Call', callee: id('f'), args: [lit(1), id('x')] });
    expect(p('f()')).toEqual({ type: 'Call', callee: id('f'), args: [] });
  });

  it('parses pipes with the lowest precedence', () => {
    expect(p('a + 1 | f(2)')).toEqual({
      type: 'Pipe',
      left: bin('+', id('a'), lit(1)),
      right: { type: 'Call', callee: id('f'), args: [lit(2)] },
    });
  });

  it('parses lambdas', () => {
    expect(p('x => x + 1')).toEqual({
      type: 'Lambda',
      params: [{ name: 'x' }],
      body: bin('+', id('x'), lit(1)),
    });
    expect(p('(a, b) => a')).toEqual({
      type: 'Lambda',
      params: [{ name: 'a' }, { name: 'b' }],
      body: id('a'),
    });
    expect(p('() => 1')).toEqual({ type: 'Lambda', params: [], body: lit(1) });
  });

  it('does not mistake grouping for lambda params', () => {
    expect(p('(x) + 1')).toEqual(bin('+', id('x'), lit(1)));
    expect(p('f((x), y)')).toEqual({ type: 'Call', callee: id('f'), args: [id('x'), id('y')] });
  });

  it('parses let and if', () => {
    expect(p('let a = 1, b = a in b')).toEqual({
      type: 'Let',
      bindings: [
        { name: 'a', value: lit(1) },
        { name: 'b', value: id('a') },
      ],
      body: id('b'),
    });
    expect(p('if a then 1 else 2')).toEqual({
      type: 'If',
      cond: id('a'),
      then: lit(1),
      else: lit(2),
    });
  });

  it('parses arrays and objects', () => {
    expect(p('[1, ...xs,]')).toEqual({
      type: 'Array',
      items: [
        { kind: 'item', value: lit(1) },
        { kind: 'spread', value: id('xs') },
      ],
    });
    expect(p('{a, b: 1, "c d": 2, [k]: 3, ...o}')).toEqual({
      type: 'Object',
      entries: [
        { kind: 'pair', key: 'a', value: id('a') },
        { kind: 'pair', key: 'b', value: lit(1) },
        { kind: 'pair', key: 'c d', value: lit(2) },
        { kind: 'computed', key: id('k'), value: lit(3) },
        { kind: 'spread', value: id('o') },
      ],
    });
  });

  it('keeps spans', () => {
    const node = parse('  a + bc ');
    expect(node.span).toEqual({ start: 2, end: 8 });
  });

  it('reports syntax errors with a location', () => {
    expect(() => parse('1 +')).toThrow(/expected an expression, found end of input/);
    expect(() => parse('(1')).toThrow(/expected '\)'/);
    expect(() => parse('1 2')).toThrow(/expected end of input/);
    try {
      parse('if a then b');
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DslError);
      expect((e as DslError).span).toEqual({ start: 11, end: 12 });
    }
  });
});
