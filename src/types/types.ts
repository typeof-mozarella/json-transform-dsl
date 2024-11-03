// Static types used by the checker. Deliberately small: what a JSON Schema subset can
// describe, plus functions for lambdas and builtins.

export interface Field {
  type: Type;
  optional: boolean;
}

export type Type =
  | { kind: 'any' }
  | { kind: 'never' }
  | { kind: 'null' }
  | { kind: 'boolean' }
  | { kind: 'number' }
  | { kind: 'string' }
  | { kind: 'literal'; value: string | number | boolean }
  | { kind: 'array'; element: Type }
  // rest: type of fields not listed; null means the object is closed
  | { kind: 'object'; fields: Map<string, Field>; rest: Type | null }
  | { kind: 'union'; members: Type[] }
  // builtin: set when the value is a builtin passed around by name (map(xs, upper))
  | { kind: 'function'; params: Type[]; result: Type; builtin?: string };

export const ANY: Type = { kind: 'any' };
export const NEVER: Type = { kind: 'never' };
export const NULL: Type = { kind: 'null' };
export const BOOLEAN: Type = { kind: 'boolean' };
export const NUMBER: Type = { kind: 'number' };
export const STRING: Type = { kind: 'string' };

export function literal(value: string | number | boolean): Type {
  return { kind: 'literal', value };
}

export function arrayOf(element: Type): Type {
  return { kind: 'array', element };
}

export function objectOf(fields: Map<string, Field>, rest: Type | null = ANY): Type {
  return { kind: 'object', fields, rest };
}

export function fnType(params: Type[], result: Type): Type {
  return { kind: 'function', params, result };
}

export function builtinType(name: string): Type {
  return { kind: 'function', params: [], result: ANY, builtin: name };
}

// canonical text, used to dedupe union members
function keyOf(t: Type): string {
  switch (t.kind) {
    case 'literal':
      return `lit:${typeof t.value}:${JSON.stringify(t.value)}`;
    case 'array':
      return `[${keyOf(t.element)}]`;
    case 'object': {
      const fields = [...t.fields]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, f]) => `${JSON.stringify(k)}${f.optional ? '?' : ''}:${keyOf(f.type)}`);
      return `{${fields.join(',')};${t.rest ? keyOf(t.rest) : 'closed'}}`;
    }
    case 'union':
      return t.members.map(keyOf).sort().join('|');
    case 'function':
      if (t.builtin) return `builtin:${t.builtin}`;
      return `(${t.params.map(keyOf).join(',')})=>${keyOf(t.result)}`;
    default:
      return t.kind;
  }
}

export function union(...types: Type[]): Type {
  const flat: Type[] = [];
  for (const t of types) {
    if (t.kind === 'union') flat.push(...t.members);
    else if (t.kind !== 'never') flat.push(t);
  }
  if (flat.some((t) => t.kind === 'any')) return ANY;

  const has = (kind: Type['kind']) => flat.some((t) => t.kind === kind);
  const seen = new Set<string>();
  let members = flat.filter((t) => {
    // a literal adds nothing next to its base type
    if (t.kind === 'literal' && has(typeof t.value as Type['kind'])) return false;
    const k = keyOf(t);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (
    members.some((t) => t.kind === 'literal' && t.value === true) &&
    members.some((t) => t.kind === 'literal' && t.value === false)
  ) {
    members = members.filter((t) => !(t.kind === 'literal' && typeof t.value === 'boolean'));
    members.push(BOOLEAN);
  }
  if (members.length === 0) return NEVER;
  if (members.length === 1) return members[0];
  return { kind: 'union', members };
}

export function members(t: Type): Type[] {
  return t.kind === 'union' ? t.members : [t];
}

// 'literal' folded into its base kind, so "a" counts as a string
export function baseKind(t: Type): Type['kind'] {
  return t.kind === 'literal' ? (typeof t.value as 'string' | 'number' | 'boolean') : t.kind;
}

export function nonNull(t: Type): Type {
  return union(...members(t).filter((m) => m.kind !== 'null'));
}

export function canBeNull(t: Type): boolean {
  return members(t).some((m) => m.kind === 'null');
}

// every member is of this kind (false for never)
export function allOf(t: Type, kind: Type['kind']): boolean {
  const ms = members(t);
  return ms.length > 0 && t.kind !== 'never' && ms.every((m) => baseKind(m) === kind);
}

export function elementOf(t: Type): Type {
  return union(...members(t).map((m) => (m.kind === 'array' ? m.element : ANY)));
}

const MAX_FIELDS_SHOWN = 4;

export function show(t: Type): string {
  switch (t.kind) {
    case 'literal':
      return JSON.stringify(t.value);
    case 'array': {
      const el = show(t.element);
      return t.element.kind === 'union' || t.element.kind === 'function' ? `(${el})[]` : `${el}[]`;
    }
    case 'object': {
      const parts = [...t.fields]
        .slice(0, MAX_FIELDS_SHOWN)
        .map(
          ([k, f]) =>
            `${/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? k : JSON.stringify(k)}${f.optional ? '?' : ''}: ${show(f.type)}`,
        );
      const hidden = t.fields.size - MAX_FIELDS_SHOWN;
      if (hidden > 0) parts.push(`... ${hidden} more`);
      if (t.rest && t.rest.kind !== 'any') parts.push(`[key: string]: ${show(t.rest)}`);
      else if (t.rest && hidden <= 0) parts.push('...');
      return parts.length ? `{ ${parts.join(', ')} }` : '{}';
    }
    case 'union':
      return t.members.map(show).join(' | ');
    case 'function':
      if (t.builtin) return `${t.builtin}()`;
      return `(${t.params.map(show).join(', ')}) => ${show(t.result)}`;
    default:
      return t.kind;
  }
}
