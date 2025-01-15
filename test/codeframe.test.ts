import { describe, expect, it } from 'vitest';
import { codeFrame, formatError, lineCol } from '../src/codeframe.js';
import { evaluate } from '../src/interpreter.js';
import { parse } from '../src/parser.js';

function errorOf(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('no error');
}

describe('code frames', () => {
  it('computes line and column', () => {
    expect(lineCol('abc', 0)).toEqual({ line: 1, col: 1 });
    expect(lineCol('ab\ncd\nef', 4)).toEqual({ line: 2, col: 2 });
    expect(lineCol('ab\n', 3)).toEqual({ line: 2, col: 1 });
  });

  it('underlines the span', () => {
    expect(codeFrame('.name + 1', { start: 0, end: 9 }, 'boom')).toBe(
      ['error: boom', ' --> 1:1', '  |', '1 | .name + 1', '  | ^^^^^^^^^'].join('\n'),
    );
  });

  it('works on later lines', () => {
    const src = 'let x = 1 in\n  x + "a"';
    const e = errorOf(() => evaluate(src, null));
    expect(formatError(src, e)).toBe(
      [
        "error: cannot apply '+' to number and string",
        ' --> 2:3',
        '  |',
        '2 |   x + "a"',
        '  |   ^^^^^^^',
      ].join('\n'),
    );
  });

  it('shows at least one caret at the end of input', () => {
    const src = '1 +';
    const out = formatError(
      src,
      errorOf(() => parse(src)),
    );
    expect(out.split('\n').at(-1)).toBe('  |    ^');
  });

  it('falls back for errors without a span', () => {
    expect(formatError('', new Error('x'))).toBe('error: Error: x');
  });

  it('keeps carets aligned when the line has tabs', () => {
    const src = '\tlet x = 1 in\n\t\tx + "a"';
    const out = formatError(
      src,
      errorOf(() => evaluate(src, null)),
    );
    expect(out.split('\n').slice(-2)).toEqual(['2 | \t\tx + "a"', '  | \t\t^^^^^^^']);
  });
});
