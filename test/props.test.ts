import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parse } from '../src/parser.js';
import { print } from '../src/printer.js';
import { arbNode, strip } from './arbitrary.js';

describe('properties', () => {
  it('parse(print(ast)) gives back the same ast', () => {
    fc.assert(
      fc.property(arbNode, (ast) => {
        const src = print(ast);
        expect(strip(parse(src)), src).toEqual(strip(ast));
      }),
      { numRuns: 2000 },
    );
  });
});
