import type { Span } from '../errors.js';
import { DATE_PARTS, DATE_UNITS, TRUNC_UNITS } from '../stdlib/dates.js';
import { closest } from './suggest.js';
import {
  ANY,
  BOOLEAN,
  NULL,
  NUMBER,
  STRING,
  arrayOf,
  elementOf,
  literal,
  members,
  nonNull,
  objectOf,
  union,
  type Field,
  type Type,
} from './types.js';

// Type rules for the builtins. Arity is checked by the caller from the runtime
// definitions; a rule only looks at argument types and computes the result.

export interface CallContext {
  name: string;
  span: Span;
  count: number;
  // type of argument i, inferred on first use
  arg(i: number): Type;
  // reports unless argument i is one of `kinds`; returns its type
  expect(i: number, kinds: Type['kind'][]): Type;
  // argument i is called with arguments of these types; returns what it gives back
  callback(i: number, params: Type[]): Type;
  argSpan(i: number): Span;
  report(severity: 'error' | 'warning', message: string, span?: Span, hint?: string): void;
}

export type Rule = (cx: CallContext) => Type;

function elementsOf(cx: CallContext, i: number): Type {
  return elementOf(nonNull(cx.expect(i, ['array'])));
}

// all value types of an object type
function valuesOf(t: Type): Type {
  return union(
    ...members(t).flatMap((m) =>
      m.kind === 'object'
        ? [...[...m.fields.values()].map((f) => f.type), ...(m.rest ? [m.rest] : [])]
        : [ANY],
    ),
  );
}

function numbersIn(cx: CallContext): void {
  const el = elementsOf(cx, 0);
  const bad = members(el).filter(
    (m) => m.kind !== 'any' && m.kind !== 'null' && m.kind !== 'number',
  );
  if (bad.length)
    cx.report('error', `${cx.name}() expects an array of numbers, got ${showArr(el)}`);
}

function showArr(el: Type): string {
  return el.kind === 'union'
    ? `(${members(el)
        .map((m) => m.kind)
        .join(' | ')})[]`
    : `${el.kind}[]`;
}

const strings =
  (n: number, result: Type): Rule =>
  (cx) => {
    for (let i = 0; i < Math.min(n, cx.count); i++) cx.expect(i, ['string']);
    return result;
  };

const numeric: Rule = (cx) => {
  for (let i = 0; i < cx.count; i++) cx.expect(i, ['number']);
  return NUMBER;
};

// string arguments that pick an option: when they're literals we can check them right away
function option(cx: CallContext, i: number, allowed: readonly string[], what: string): void {
  if (i >= cx.count) return;
  for (const m of members(cx.expect(i, ['string']))) {
    if (m.kind !== 'literal' || typeof m.value !== 'string' || allowed.includes(m.value)) continue;
    const guess = closest(m.value, allowed);
    cx.report(
      'error',
      `${cx.name}(): unknown ${what} ${JSON.stringify(m.value)}`,
      cx.argSpan(i),
      guess ? `did you mean ${JSON.stringify(guess)}?` : `one of: ${allowed.join(', ')}`,
    );
  }
}

const TYPE_NAMES = ['null', 'boolean', 'number', 'string', 'array', 'object', 'function'];

export const RULES: Record<string, Rule> = {
  map: (cx) => arrayOf(cx.callback(1, [elementsOf(cx, 0), NUMBER])),
  filter: (cx) => {
    const el = elementsOf(cx, 0);
    cx.callback(1, [el, NUMBER]);
    return arrayOf(el);
  },
  reduce: (cx) => {
    const el = elementsOf(cx, 0);
    const init = cx.arg(2);
    // the accumulator type isn't known until the fixpoint, any keeps it quiet
    return union(init, cx.callback(1, [ANY, el, NUMBER]));
  },
  find: (cx) => {
    const el = elementsOf(cx, 0);
    cx.callback(1, [el, NUMBER]);
    return union(el, NULL);
  },
  any: (cx) => {
    const el = elementsOf(cx, 0);
    if (cx.count > 1) cx.callback(1, [el, NUMBER]);
    return BOOLEAN;
  },
  all: (cx) => {
    const el = elementsOf(cx, 0);
    if (cx.count > 1) cx.callback(1, [el, NUMBER]);
    return BOOLEAN;
  },
  first: (cx) => union(elementsOf(cx, 0), NULL),
  last: (cx) => union(elementsOf(cx, 0), NULL),
  reverse: (cx) => nonNull(cx.expect(0, ['array', 'string'])),
  slice: (cx) => {
    const t = cx.expect(0, ['array', 'string']);
    for (let i = 1; i < cx.count; i++) cx.expect(i, ['number']);
    return nonNull(t);
  },
  compact: (cx) => arrayOf(nonNull(elementsOf(cx, 0))),
  unique: (cx) => arrayOf(elementsOf(cx, 0)),
  flatten: (cx) => {
    const el = elementsOf(cx, 0);
    if (cx.count > 1) {
      cx.expect(1, ['number']);
      return arrayOf(ANY);
    }
    return arrayOf(union(...members(el).map((m) => (m.kind === 'array' ? m.element : m))));
  },
  sort: (cx) => {
    const el = elementsOf(cx, 0);
    const kinds = new Set(members(el).map((m) => (m.kind === 'literal' ? typeof m.value : m.kind)));
    if (!kinds.has('any') && (kinds.size > 1 || !(kinds.has('number') || kinds.has('string')))) {
      cx.report('error', `sort() needs all numbers or all strings, got ${showArr(el)}`);
    }
    return arrayOf(el);
  },
  sort_by: (cx) => {
    const el = elementsOf(cx, 0);
    cx.callback(1, [el, NUMBER]);
    option(cx, 2, ['asc', 'desc'], 'order');
    return arrayOf(el);
  },
  group_by: (cx) => {
    const el = elementsOf(cx, 0);
    cx.callback(1, [el, NUMBER]);
    return objectOf(new Map(), arrayOf(el));
  },
  range: (cx) => {
    numeric(cx);
    return arrayOf(NUMBER);
  },

  sum: (cx) => {
    numbersIn(cx);
    return NUMBER;
  },
  min: (cx) => {
    numbersIn(cx);
    return union(NUMBER, NULL);
  },
  max: (cx) => {
    numbersIn(cx);
    return union(NUMBER, NULL);
  },
  avg: (cx) => {
    numbersIn(cx);
    return union(NUMBER, NULL);
  },
  round: numeric,
  floor: numeric,
  ceil: numeric,
  abs: numeric,

  keys: (cx) => {
    cx.expect(0, ['object']);
    return arrayOf(STRING);
  },
  values: (cx) => arrayOf(valuesOf(nonNull(cx.expect(0, ['object'])))),
  entries: (cx) => {
    const value = valuesOf(nonNull(cx.expect(0, ['object'])));
    const fields = new Map<string, Field>([
      ['key', { type: STRING, optional: false }],
      ['value', { type: value, optional: false }],
    ]);
    return arrayOf(objectOf(fields, null));
  },
  from_entries: (cx) => {
    cx.expect(0, ['array']);
    return objectOf(new Map(), ANY);
  },
  has: (cx) => {
    cx.expect(0, ['object']);
    cx.expect(1, ['string']);
    return BOOLEAN;
  },
  merge: (cx) => {
    const fields = new Map<string, Field>();
    let rest: Type | null = null;
    for (let i = 0; i < cx.count; i++) {
      const t = cx.arg(i);
      if (t.kind === 'null') continue;
      cx.expect(i, ['object']);
      if (t.kind !== 'object') {
        rest = ANY;
        continue;
      }
      for (const [k, f] of t.fields) fields.set(k, f);
      if (t.rest) rest = rest ? union(rest, t.rest) : t.rest;
    }
    return objectOf(fields, rest);
  },
  pick: (cx) => {
    cx.expect(0, ['object']);
    cx.expect(1, ['array']);
    return objectOf(new Map(), ANY);
  },
  omit: (cx) => {
    cx.expect(0, ['object']);
    cx.expect(1, ['array']);
    return objectOf(new Map(), ANY);
  },
  type: () => union(...TYPE_NAMES.map(literal)),

  length: (cx) => {
    cx.expect(0, ['string', 'array', 'object']);
    return NUMBER;
  },
  upper: strings(1, STRING),
  lower: strings(1, STRING),
  trim: strings(1, STRING),
  split: strings(2, arrayOf(STRING)),
  join: (cx) => {
    const el = elementsOf(cx, 0);
    const bad = members(el).filter((m) => !['any', 'string', 'number', 'literal'].includes(m.kind));
    if (bad.length)
      cx.report('error', `join() can only join strings and numbers, got ${showArr(el)}`);
    cx.expect(1, ['string']);
    return STRING;
  },
  replace: strings(3, STRING),
  starts_with: strings(2, BOOLEAN),
  ends_with: strings(2, BOOLEAN),
  contains: (cx) => {
    cx.expect(0, ['string', 'array']);
    cx.arg(1);
    return BOOLEAN;
  },
  pad_start: (cx) => {
    cx.expect(0, ['string']);
    cx.expect(1, ['number']);
    if (cx.count > 2) cx.expect(2, ['string']);
    return STRING;
  },
  to_string: (cx) => {
    cx.arg(0);
    return STRING;
  },
  to_number: (cx) => {
    cx.expect(0, ['string', 'number']);
    return union(NUMBER, NULL);
  },

  parse_date: (cx) => {
    cx.arg(0);
    return union(STRING, NULL);
  },
  now: () => STRING,
  to_epoch_ms: strings(1, NUMBER),
  from_epoch_ms: (cx) => {
    cx.expect(0, ['number']);
    return STRING;
  },
  date_add: (cx) => {
    cx.expect(0, ['string']);
    cx.expect(1, ['number']);
    option(cx, 2, DATE_UNITS, 'unit');
    return STRING;
  },
  date_diff: (cx) => {
    cx.expect(0, ['string']);
    cx.expect(1, ['string']);
    option(cx, 2, DATE_UNITS, 'unit');
    return NUMBER;
  },
  date_format: strings(2, STRING),
  date_trunc: (cx) => {
    cx.expect(0, ['string']);
    option(cx, 1, TRUNC_UNITS, 'unit');
    return STRING;
  },
  iso_week: strings(1, NUMBER),
  date_part: (cx) => {
    cx.expect(0, ['string']);
    option(cx, 1, DATE_PARTS, 'part');
    return NUMBER;
  },
};

RULES.pad_end = RULES.pad_start;
