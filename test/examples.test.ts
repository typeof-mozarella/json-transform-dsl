import { describe, expect, it } from 'vitest';
import { EXAMPLES } from '../playground/src/examples.js';
import { DslError } from '../src/errors.js';
import { evaluate } from '../src/interpreter.js';
import { check } from '../src/types/check.js';

const byName = (name: string) => EXAMPLES.find((e) => e.name === name)!;
const schemaOf = (text: string) => (text ? JSON.parse(text) : undefined);

describe('playground examples', () => {
  it('have valid JSON', () => {
    for (const ex of EXAMPLES) {
      expect(() => JSON.parse(ex.input), ex.name).not.toThrow();
      if (ex.schema) expect(() => JSON.parse(ex.schema), ex.name).not.toThrow();
    }
  });

  it('run', () => {
    expect(
      evaluate(byName('Paid order totals').program, JSON.parse(byName('Paid order totals').input)),
    ).toEqual([
      { id: 'A-1', total: 19 },
      { id: 'A-3', total: 42 },
    ]);
    expect(
      evaluate(byName('Group by team').program, JSON.parse(byName('Group by team').input)),
    ).toEqual([
      { team: 'core', count: 2, names: ['Ada', 'Linus'] },
      { team: 'web', count: 1, names: ['Grace'] },
      { team: 'none', count: 1, names: ['Edsger'] },
    ]);
    expect(
      evaluate(byName('Reshape a webhook').program, JSON.parse(byName('Reshape a webhook').input)),
    ).toEqual({
      external_id: 'pay_0001',
      amount: 42.5,
      currency: 'EUR',
      paid_on: '8 Dec 2024',
      customer: 'someone@example.com',
      tags: ['winter'],
    });
  });

  it('are clean except the one about typos', () => {
    for (const ex of EXAMPLES) {
      const diags = check(ex.program, schemaOf(ex.schema)).diagnostics;
      if (ex.name === 'Typos the schema catches') {
        expect(diags.map((d) => d.hint)).toEqual(['did you mean "paid"?', "did you mean 'price'?"]);
      } else {
        expect(diags, ex.name).toEqual([]);
      }
    }
  });

  it('stops the runaway one', () => {
    try {
      evaluate(byName('A program that never ends').program, null);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DslError);
      expect((e as DslError).kind).toBe('limit');
    }
  });
});
