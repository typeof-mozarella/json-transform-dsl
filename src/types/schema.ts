import {
  ANY,
  BOOLEAN,
  NEVER,
  NULL,
  NUMBER,
  STRING,
  arrayOf,
  literal,
  objectOf,
  union,
  type Field,
  type Type,
} from './types.js';

// Supported subset of JSON Schema: type (incl. arrays of types), properties, required,
// additionalProperties, items, enum, const, anyOf, oneOf. Anything else ($ref, allOf,
// patternProperties, ...) is ignored and the value is treated as `any`.

type Schema = boolean | { [key: string]: unknown };

const MAX_DEPTH = 64;

function isRecord(v: unknown): v is { [key: string]: unknown } {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function own(o: { [key: string]: unknown }, key: string): unknown {
  return Object.hasOwn(o, key) ? o[key] : undefined;
}

function fromValue(v: unknown): Type {
  if (v === null) return NULL;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return literal(v);
  // enum members that are arrays or objects aren't worth modelling
  return ANY;
}

function fromTypeName(name: unknown, s: { [key: string]: unknown }, depth: number): Type {
  switch (name) {
    case 'null':
      return NULL;
    case 'boolean':
      return BOOLEAN;
    case 'number':
    case 'integer':
      return NUMBER;
    case 'string':
      return STRING;
    case 'array': {
      const items = own(s, 'items');
      if (Array.isArray(items)) return arrayOf(union(...items.map((i) => convert(i, depth + 1))));
      return arrayOf(items === undefined ? ANY : convert(items, depth + 1));
    }
    case 'object': {
      const fields = new Map<string, Field>();
      const props = own(s, 'properties');
      const required = own(s, 'required');
      const req = new Set(
        Array.isArray(required) ? required.filter((r) => typeof r === 'string') : [],
      );
      if (isRecord(props)) {
        for (const key of Object.keys(props)) {
          fields.set(key, { type: convert(props[key], depth + 1), optional: !req.has(key) });
        }
      }
      const extra = own(s, 'additionalProperties');
      const rest =
        extra === false
          ? null
          : extra === undefined || extra === true
            ? ANY
            : convert(extra, depth + 1);
      return objectOf(fields, rest);
    }
    default:
      return ANY;
  }
}

function convert(schema: unknown, depth: number): Type {
  if (depth > MAX_DEPTH) return ANY;
  if (schema === true) return ANY;
  if (schema === false) return NEVER;
  if (!isRecord(schema)) return ANY;

  const c = own(schema, 'const');
  if (c !== undefined) return fromValue(c);

  const e = own(schema, 'enum');
  if (Array.isArray(e)) return union(...e.map(fromValue));

  for (const key of ['anyOf', 'oneOf']) {
    const alts = own(schema, key);
    if (Array.isArray(alts)) return union(...alts.map((a) => convert(a, depth + 1)));
  }

  let t = own(schema, 'type');
  if (t === undefined) {
    if (isRecord(own(schema, 'properties'))) t = 'object';
    else if (own(schema, 'items') !== undefined) t = 'array';
    else return ANY;
  }
  if (Array.isArray(t)) return union(...t.map((name) => fromTypeName(name, schema, depth)));
  return fromTypeName(t, schema, depth);
}

export function fromSchema(schema: Schema | unknown): Type {
  return convert(schema, 0);
}
