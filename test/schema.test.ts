import { describe, expect, it } from 'vitest';
import { fromSchema } from '../src/types/schema.js';
import { ANY, NULL, NUMBER, STRING, arrayOf, literal, show, union } from '../src/types/types.js';

const s = (schema: unknown) => show(fromSchema(schema));

describe('union', () => {
  it('flattens, dedupes and absorbs', () => {
    expect(show(union(STRING, union(NUMBER, STRING)))).toBe('string | number');
    expect(show(union(literal('a'), STRING))).toBe('string');
    expect(show(union(NUMBER, ANY))).toBe('any');
    expect(show(union())).toBe('never');
    expect(show(union(literal(true), literal(false)))).toBe('boolean');
    expect(show(union(arrayOf(NUMBER), arrayOf(NUMBER)))).toBe('number[]');
  });

  it('keeps 1 and "1" apart', () => {
    expect(show(union(literal(1), literal('1')))).toBe('1 | "1"');
  });
});

describe('fromSchema', () => {
  it('maps primitive types', () => {
    expect(s({ type: 'string' })).toBe('string');
    expect(s({ type: 'integer' })).toBe('number');
    expect(s({ type: ['string', 'null'] })).toBe('string | null');
    expect(s({})).toBe('any');
    expect(s(true)).toBe('any');
    expect(s(false)).toBe('never');
  });

  it('maps objects with required and optional fields', () => {
    const t = fromSchema({
      type: 'object',
      properties: { id: { type: 'number' }, nick: { type: 'string' } },
      required: ['id'],
    });
    expect(show(t)).toBe('{ id: number, nick?: string, ... }');
    expect(
      s({ type: 'object', properties: { id: { type: 'number' } }, additionalProperties: false }),
    ).toBe('{ id?: number }');
    expect(s({ type: 'object', additionalProperties: { type: 'number' } })).toBe(
      '{ [key: string]: number }',
    );
  });

  it('infers object and array without a type', () => {
    expect(s({ properties: { a: { type: 'string' } }, required: ['a'] })).toBe(
      '{ a: string, ... }',
    );
    expect(s({ items: { type: 'number' } })).toBe('number[]');
  });

  it('maps arrays', () => {
    expect(s({ type: 'array', items: { type: ['number', 'null'] } })).toBe('(number | null)[]');
    expect(s({ type: 'array' })).toBe('any[]');
    expect(s({ type: 'array', items: [{ type: 'string' }, { type: 'number' }] })).toBe(
      '(string | number)[]',
    );
  });

  it('maps enum, const, anyOf and oneOf', () => {
    expect(s({ enum: ['draft', 'paid', null] })).toBe('"draft" | "paid" | null');
    expect(s({ const: 3 })).toBe('3');
    expect(s({ anyOf: [{ type: 'string' }, { type: 'null' }] })).toBe('string | null');
    expect(s({ oneOf: [{ type: 'number' }, { enum: ['n/a'] }] })).toBe('number | "n/a"');
  });

  it('treats unsupported keywords as any', () => {
    expect(s({ $ref: '#/$defs/thing' })).toBe('any');
    expect(s({ type: 'whatever' })).toBe('any');
  });

  it('keeps odd property names as data', () => {
    const t = fromSchema({
      type: 'object',
      properties: { __proto__: { type: 'number' }, constructor: { type: 'string' } },
    });
    expect(t.kind === 'object' && [...t.fields.keys()]).toEqual(['constructor']);
    const parsed = fromSchema(
      JSON.parse(
        '{"type":"object","properties":{"__proto__":{"type":"number"}},"required":["__proto__"]}',
      ),
    );
    expect(show(parsed)).toBe('{ __proto__: number, ... }');
  });

  it('survives silly nesting', () => {
    let schema: unknown = { type: 'string' };
    for (let i = 0; i < 1000; i++) schema = { type: 'array', items: schema };
    expect(() => fromSchema(schema)).not.toThrow();
  });

  it('shortens big objects', () => {
    const props = Object.fromEntries('abcdef'.split('').map((k) => [k, { type: 'number' }]));
    expect(s({ type: 'object', properties: props, required: Object.keys(props) })).toBe(
      '{ a: number, b: number, c: number, d: number, ... 2 more }',
    );
  });

  it('can be compared with constructed types', () => {
    expect(fromSchema({ type: 'null' })).toEqual(NULL);
  });
});
