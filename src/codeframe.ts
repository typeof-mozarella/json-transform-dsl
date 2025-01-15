import { DslError, type Span } from './errors.js';

export interface LineCol {
  line: number; // 1-based
  col: number; // 1-based
}

export function lineCol(src: string, offset: number): LineCol {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < offset && i < src.length; i++) {
    if (src[i] === '\n') {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, col: offset - lineStart + 1 };
}

// Renders the source line of `span` with a ^^^ marker under it:
//
//   error: cannot apply '+' to string and number
//    --> 1:1
//     |
//   1 | .name + 1
//     | ^^^^^^^^^
export function codeFrame(
  src: string,
  span: Span,
  message: string,
  label = 'error',
  hint?: string,
): string {
  const { line, col } = lineCol(src, span.start);
  const lines = src.split('\n');
  const text = lines[line - 1] ?? '';
  const gutter = String(line).length;
  const pad = ' '.repeat(gutter);
  // spans can run over several lines, only the first one is underlined
  const width = Math.max(1, Math.min(span.end - span.start, text.length - (col - 1)));
  // copy tabs from the source line so the carets line up whatever the tab width is
  const indent = text.slice(0, col - 1).replace(/[^\t]/g, ' ');
  const out = [
    `${label}: ${message}`,
    `${pad}--> ${line}:${col}`,
    `${pad} |`,
    `${line} | ${text}`,
    `${pad} | ${indent}${'^'.repeat(width)}`,
  ];
  if (hint) out.push(`${pad} = hint: ${hint}`);
  return out.join('\n');
}

export interface DiagnosticLike {
  severity: string;
  message: string;
  span: Span;
  hint?: string;
}

export function formatDiagnostic(src: string, d: DiagnosticLike): string {
  return codeFrame(src, d.span, d.message, d.severity, d.hint);
}

export function formatError(src: string, err: unknown): string {
  if (err instanceof DslError) {
    if (!err.span) return `error: ${err.message}`;
    return codeFrame(src, err.span, err.message);
  }
  return `error: ${String(err)}`;
}
