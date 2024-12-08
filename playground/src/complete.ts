import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { BUILTINS, fromSchema, showType, type Type } from '../../src/index.js';

const KEYWORDS = ['let', 'in', 'if', 'then', 'else', 'and', 'or', 'not', 'true', 'false', 'null'];

const builtinCompletions: Completion[] = [...BUILTINS.values()].map((b) => ({
  label: b.name,
  type: 'function',
  detail: b.signature().slice(b.name.length),
  info: b.doc,
  apply: `${b.name}(`,
}));

const keywordCompletions: Completion[] = KEYWORDS.map((k) => ({ label: k, type: 'keyword' }));

// type at the end of a simple input path like ".customer.address", or null
export function typeAtPath(root: Type, path: string[]): Type | null {
  let t: Type = root;
  for (const name of path) {
    if (t.kind === 'union') {
      const objects = t.members.filter((m) => m.kind === 'object');
      if (objects.length !== 1) return null;
      t = objects[0];
    }
    if (t.kind !== 'object') return null;
    const f = t.fields.get(name);
    if (!f) return null;
    t = f.type;
  }
  return t;
}

export function fieldCompletions(root: Type, path: string[]): Completion[] {
  let t = typeAtPath(root, path);
  if (t?.kind === 'union') t = t.members.find((m) => m.kind === 'object') ?? null;
  if (t?.kind !== 'object') return [];
  return [...t.fields].map(([name, f]) => ({
    label: name,
    type: 'property',
    detail: (f.optional ? '?: ' : ': ') + showType(f.type),
  }));
}

export function dslCompletions(getSchema: () => unknown) {
  return (cx: CompletionContext): CompletionResult | null => {
    // a path on the input: ".", ".cust", ".customer.na"
    const path = cx.matchBefore(/(?<![\w\])])\.(?:[A-Za-z_]\w*\.)*\w*$/);
    if (path) {
      const parts = path.text.slice(1).split('.');
      const partial = parts.pop() ?? '';
      const options = fieldCompletions(fromSchema(getSchema()), parts);
      if (!options.length) return null;
      return { from: path.to - partial.length, options, validFor: /^\w*$/ };
    }
    const word = cx.matchBefore(/[A-Za-z_]\w*/);
    if (!word && !cx.explicit) return null;
    return {
      from: word ? word.from : cx.pos,
      options: [...builtinCompletions, ...keywordCompletions],
      validFor: /^\w*$/,
    };
  };
}
