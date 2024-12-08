import { describe, expect, it } from 'vitest';
import { fieldCompletions } from '../playground/src/complete.js';
import { fromSchema } from '../src/types/schema.js';

const root = fromSchema({
  type: 'object',
  required: ['customer'],
  properties: {
    customer: {
      type: ['object', 'null'],
      properties: {
        name: { type: 'string' },
        address: { type: 'object', properties: { city: { type: 'string' } } },
      },
    },
    total: { type: 'number' },
  },
});

describe('field completions', () => {
  it('lists fields at the root', () => {
    expect(fieldCompletions(root, []).map((c) => `${c.label}${c.detail}`)).toEqual([
      'customer: { name?: string, address?: { city?: string, ... }, ... } | null',
      'total?: number',
    ]);
  });

  it('walks through nullable objects', () => {
    expect(fieldCompletions(root, ['customer']).map((c) => c.label)).toEqual(['name', 'address']);
    expect(fieldCompletions(root, ['customer', 'address']).map((c) => c.label)).toEqual(['city']);
  });

  it('gives up on unknown paths', () => {
    expect(fieldCompletions(root, ['nope'])).toEqual([]);
    expect(fieldCompletions(root, ['total'])).toEqual([]);
    expect(fieldCompletions(fromSchema(undefined), [])).toEqual([]);
  });
});
