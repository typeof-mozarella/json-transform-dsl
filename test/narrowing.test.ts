import { describe, expect, it } from 'vitest';
import { check } from '../src/types/check.js';

const schema = {
  type: 'object',
  required: ['items'],
  properties: {
    note: { type: ['string', 'null'] },
    tag: { type: ['string', 'null'] },
    customer: {
      type: 'object',
      properties: { email: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } } },
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['price'],
        properties: { price: { type: 'number' }, discount: { type: 'number' } },
      },
    },
  },
};

const messages = (src: string) => check(src, schema).diagnostics.map((d) => d.message);
const POSSIBLY_NULL = 'possibly null: upper() expects string';

describe('narrowing', () => {
  it('needs a check to begin with', () => {
    expect(messages('upper(.note)')).toEqual([POSSIBLY_NULL]);
  });

  it('narrows both branches of if', () => {
    expect(messages('if .note != null then upper(.note) else ""')).toEqual([]);
    expect(messages('if null != .note then upper(.note) else ""')).toEqual([]);
    expect(messages('if .note == null then "" else upper(.note)')).toEqual([]);
    expect(messages('if .note == null then upper(.note) else ""')).toEqual([
      'upper() expects string, got null',
    ]);
  });

  it('understands truthiness and not', () => {
    expect(messages('if .note then upper(.note) else ""')).toEqual([]);
    expect(messages('if not (.note == null) then upper(.note) else ""')).toEqual([]);
    // falsy can mean false or null, nothing to learn
    expect(messages('if .note then "" else upper(.note)')).toEqual([POSSIBLY_NULL]);
  });

  it('works through and / or', () => {
    expect(messages('.note != null and upper(.note) == "X"')).toEqual([]);
    expect(messages('.note == null or upper(.note) == "X"')).toEqual([]);
    expect(
      messages('if .note != null and .tag != null then upper(.note) + upper(.tag) else ""'),
    ).toEqual([]);
    expect(messages('if .note != null or .tag != null then upper(.note) else ""')).toEqual([
      POSSIBLY_NULL,
    ]);
  });

  it('narrows deeper paths and variables', () => {
    expect(messages('if .customer.email != null then upper(.customer.email) else ""')).toEqual([]);
    expect(messages('let n = .note in if n != null then upper(n) else ""')).toEqual([]);
    expect(
      messages('.items | map(i => if i.discount != null then i.price - i.discount else i.price)'),
    ).toEqual([]);
  });

  it('does not leak into other paths', () => {
    expect(messages('if .note != null then upper(.tag) else ""')).toEqual([POSSIBLY_NULL]);
  });

  it('forgets when a variable is rebound', () => {
    expect(
      messages(
        'let c = .customer in if c.email != null then (let c = {email: null} in upper(c.email)) else ""',
      ),
    ).toEqual(['upper() expects string, got null']);
    expect(
      messages(
        'let c = .customer in if c.email != null then map([1], c => upper(c.email)) else []',
      ),
    ).toEqual(["cannot read field 'email' of number"]);
  });
});
