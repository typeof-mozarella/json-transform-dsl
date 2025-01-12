import { describe, expect, it } from 'vitest';
import { DslError } from '../src/errors.js';
import { evaluate } from '../src/interpreter.js';
import { tokenize } from '../src/lexer.js';
import { parse } from '../src/parser.js';
import { print } from '../src/printer.js';
import { check } from '../src/types/check.js';

describe('template strings', () => {
  it('lexes text and interpolation ranges', () => {
    const src = '`a ${x} b`';
    const [tok] = tokenize(src);
    expect(tok.type).toBe('template');
    expect(tok.parts).toEqual([
      { kind: 'text', value: 'a ' },
      { kind: 'expr', start: 5, end: 6 },
      { kind: 'text', value: ' b' },
    ]);
  });

  it('finds the right closing brace', () => {
    expect(evaluate('`${ {a: "}"}.a }!`', null)).toBe('}!');
    expect(evaluate('`${ `in ${1 + 1}` }`', null)).toBe('in 2');
  });

  it('interpolates any value', () => {
    expect(evaluate('`${.name} is ${.age}`', { name: 'Ada', age: 36 })).toBe('Ada is 36');
    expect(evaluate('`${null} ${true} ${[1, "x"]} ${{a: 1}}`', null)).toBe(
      'null true [1,"x"] {"a":1}',
    );
    expect(() => evaluate('`${upper}`', null)).toThrow(/cannot convert a function/);
  });

  it('supports escapes and line breaks', () => {
    expect(evaluate('`\\` \\${x} $ {}`', null)).toBe('` ${x} $ {}');
    expect(evaluate('`a\nb`', null)).toBe('a\nb');
  });

  it('keeps spans inside interpolations', () => {
    try {
      evaluate('`total: ${.a + 1}`', { a: 'x' });
      expect.unreachable();
    } catch (e) {
      expect((e as DslError).span).toEqual({ start: 10, end: 16 });
    }
  });

  it('reports syntax errors', () => {
    expect(() => parse('`abc')).toThrow(/unterminated template/);
    expect(() => parse('`${1 + }`')).toThrow(/expected an expression/);
    expect(() => parse('`${1 2}`')).toThrow(/expected '}'/);
    expect(() => parse('`${1`')).toThrow(/unterminated/);
    expect(() => parse('`${1')).toThrow(/unterminated \$\{ in template/);
  });

  it('prints back', () => {
    for (const src of ['`a ${x + 1} b`', '``', '`\\`\\${}\\\\`', '`${`${x}`}`']) {
      expect(print(parse(src))).toBe(src);
    }
  });

  it('is checked', () => {
    const schema = { type: 'object', properties: { nick: { type: ['string', 'null'] } } };
    expect(check('`hi ${.nick}`', schema).diagnostics.map((d) => d.message)).toEqual([
      'possibly null: comes out as "null" in the text',
    ]);
    expect(check('`hi ${.nick ?? "you"}`', schema).diagnostics).toEqual([]);
    expect(check('`${upper}`').diagnostics.map((d) => d.message)).toEqual([
      'cannot put a function into a template',
    ]);
  });
});
