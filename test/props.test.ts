import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DslError } from '../src/errors.js';
import { run } from '../src/interpreter.js';
import { parse } from '../src/parser.js';
import { print } from '../src/printer.js';
import { checkAst } from '../src/types/check.js';
import { findNonJson } from '../src/values.js';
import { arbInput, arbNode, arbProgram, strip } from './arbitrary.js';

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

  it('evaluation either returns plain JSON or throws a DslError', () => {
    fc.assert(
      fc.property(arbProgram, arbInput, (ast, input) => {
        let out: unknown;
        try {
          out = run(ast, input, { fuel: 5_000, now: () => 0 });
        } catch (e) {
          if (!(e instanceof DslError)) {
            throw new Error(`${print(ast)} threw ${String(e)}`);
          }
          return;
        }
        expect(findNonJson(out), print(ast)).toBe(null);
      }),
      { numRuns: 3000 },
    );
  });

  it('every program stops within its fuel', () => {
    fc.assert(
      fc.property(arbProgram, arbInput, fc.integer({ min: 1, max: 2000 }), (ast, input, fuel) => {
        const started = performance.now();
        try {
          run(ast, input, { fuel, now: () => 0 });
        } catch (e) {
          if (!(e instanceof DslError)) throw e;
        }
        // very generous; with this little fuel anything slow means some work isn't charged
        expect(performance.now() - started, print(ast)).toBeLessThan(500);
      }),
      { numRuns: 2000 },
    );
  });

  it('more fuel never changes a successful result', () => {
    fc.assert(
      fc.property(arbProgram, arbInput, (ast, input) => {
        let small: unknown;
        try {
          small = run(ast, input, { fuel: 300, now: () => 0 });
        } catch {
          return;
        }
        expect(run(ast, input, { fuel: 100_000, now: () => 0 }), print(ast)).toEqual(small);
      }),
      { numRuns: 2000 },
    );
  });

  it('the checker never throws', () => {
    fc.assert(
      fc.property(fc.oneof(arbNode, arbProgram), (ast) => {
        checkAst(ast);
      }),
      { numRuns: 2000 },
    );
  });
});
