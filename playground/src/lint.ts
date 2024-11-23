import { linter, type Diagnostic } from '@codemirror/lint';
import { check } from '../../src/index.js';

// Runs the static checker on every (debounced) edit. The schema is read through a callback
// so the extension doesn't have to be rebuilt when it changes.
export function dslLinter(getSchema: () => unknown) {
  return linter(
    (view) => {
      const src = view.state.doc.toString();
      return check(src, getSchema()).diagnostics.map(
        (d): Diagnostic => ({
          from: Math.min(d.span.start, src.length),
          to: Math.min(d.span.end, src.length),
          severity: d.severity,
          message: d.hint ? `${d.message} (${d.hint})` : d.message,
        }),
      );
    },
    { delay: 250 },
  );
}

export function parseSchema(text: string): unknown {
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
