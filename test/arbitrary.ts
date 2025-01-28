import fc from 'fast-check';
import type { ArrayItem, BinaryOp, Node, ObjectEntry, Segment } from '../src/ast.js';
import { isKeyword } from '../src/lexer.js';

// Random ASTs for property tests. Spans are all zero; compare with strip().

const span = { start: 0, end: 0 };

export function strip(node: unknown): unknown {
  return JSON.parse(
    JSON.stringify(node, (k, v) =>
      k === 'span' || k === 'keySpan' || k === 'nameSpan' ? undefined : v,
    ),
  );
}

export const ident = fc.stringMatching(/^[a-z_][a-z0-9_]{0,4}$/).filter((s) => !isKeyword(s));

// anything goes in strings, including control chars and lone surrogates
const anyString = fc.oneof(
  fc.string({ maxLength: 6 }),
  fc.string({ unit: 'binary', maxLength: 6 }),
  fc.string({ unit: 'binary-ascii', maxLength: 6 }),
  fc.string({
    unit: fc.integer({ min: 0xd800, max: 0xdfff }).map((c) => String.fromCharCode(c)),
    maxLength: 2,
  }),
);

const fieldName = fc.oneof(ident, fc.constantFrom('if', 'null', 'in'), anyString);

// no negative numbers: "-1" parses back as unary minus applied to 1
const number = fc.oneof(
  fc.nat({ max: 1000 }),
  fc.double({ min: 0, max: 1e25, noNaN: true, noDefaultInfinity: true }).map(Math.abs),
);

export const literal: fc.Arbitrary<Node> = fc
  .oneof(fc.constantFrom(null, true, false), number, anyString)
  .map((value) => ({ type: 'Literal', value, span }));

const binaryOps: BinaryOp[] = [
  '+',
  '-',
  '*',
  '/',
  '%',
  '==',
  '!=',
  '<',
  '<=',
  '>',
  '>=',
  'and',
  'or',
  '??',
];

// the parser never produces empty or adjacent text parts
function templateParts(raw: (string | Node)[]): (string | Node)[] {
  const out: (string | Node)[] = [];
  for (const p of raw) {
    if (p === '') continue;
    const last = out.at(-1);
    if (typeof p === 'string' && typeof last === 'string') out[out.length - 1] = last + p;
    else out.push(p);
  }
  return out;
}

interface Pools {
  ident: fc.Arbitrary<string>;
  field: fc.Arbitrary<string>;
  literal: fc.Arbitrary<Node>;
  maxDepth: number;
  // when set, direct calls to these names are generated a lot more often
  callees?: string[];
}

function makeNode({
  ident,
  field: fieldName,
  literal,
  maxDepth,
  callees,
}: Pools): fc.Arbitrary<Node> {
  return fc.letrec<{ node: Node }>((tie) => {
    const node = tie('node');
    const leaf: fc.Arbitrary<Node> = fc.oneof(
      literal,
      fc.constant<Node>({ type: 'Input', span }),
      ident.map((name): Node => ({ type: 'Ident', name, span })),
    );
    const segment: fc.Arbitrary<Segment> = fc.oneof(
      fieldName.map((name): Segment => ({ kind: 'field', name, span })),
      node.map((index): Segment => ({ kind: 'index', index, span })),
      fc.constant<Segment>({ kind: 'wildcard', span }),
      fc
        .tuple(fc.option(node, { nil: null }), fc.option(node, { nil: null }))
        .map(([start, end]): Segment => ({ kind: 'slice', start, end, span })),
    );
    const arrayItem: fc.Arbitrary<ArrayItem> = fc.oneof(
      node.map((value): ArrayItem => ({ kind: 'item', value })),
      node.map((value): ArrayItem => ({ kind: 'spread', value, span })),
    );
    const entry: fc.Arbitrary<ObjectEntry> = fc.oneof(
      fc
        .tuple(fieldName, node)
        .map(([key, value]): ObjectEntry => ({ kind: 'pair', key, keySpan: span, value })),
      fc.tuple(node, node).map(([key, value]): ObjectEntry => ({ kind: 'computed', key, value })),
      node.map((value): ObjectEntry => ({ kind: 'spread', value, span })),
    );
    const param = ident.map((name) => ({ name, span }));

    return {
      node: fc.oneof(
        { maxDepth, depthSize: 'small', withCrossShrink: true },
        leaf,
        fc
          .tuple(node, fc.array(segment, { minLength: 1, maxLength: 3 }))
          .map(([base, segments]): Node => ({ type: 'Path', base, segments, span })),
        fc
          .tuple(node, fc.array(node, { maxLength: 3 }))
          .map(([callee, args]): Node => ({ type: 'Call', callee, args, span })),
        {
          weight: callees ? 6 : 0,
          arbitrary: fc
            .tuple(fc.constantFrom(...(callees ?? ['map'])), fc.array(node, { maxLength: 3 }))
            .map(
              ([name, args]): Node => ({
                type: 'Call',
                callee: { type: 'Ident', name, span },
                args,
                span,
              }),
            ),
        },
        fc
          .tuple(fc.constantFrom<'-' | 'not'>('-', 'not'), node)
          .map(([op, operand]): Node => ({ type: 'Unary', op, operand, span })),
        fc
          .tuple(fc.constantFrom(...binaryOps), node, node)
          .map(([op, left, right]): Node => ({ type: 'Binary', op, left, right, span })),
        fc.tuple(node, node).map(([left, right]): Node => ({ type: 'Pipe', left, right, span })),
        fc.tuple(node, node, node).map(
          ([cond, then, otherwise]): Node => ({
            type: 'If',
            cond,
            then,
            else: otherwise,
            span,
          }),
        ),
        fc
          .tuple(
            fc.array(
              fc.tuple(ident, node).map(([name, value]) => ({ name, nameSpan: span, value })),
              { minLength: 1, maxLength: 2 },
            ),
            node,
          )
          .map(([bindings, body]): Node => ({ type: 'Let', bindings, body, span })),
        fc
          .tuple(fc.array(param, { maxLength: 3 }), node)
          .map(([params, body]): Node => ({ type: 'Lambda', params, body, span })),
        fc
          .array(arrayItem, { maxLength: 3 })
          .map((items): Node => ({ type: 'Array', items, span })),
        fc
          .array(entry, { maxLength: 3 })
          .map((entries): Node => ({ type: 'Object', entries, span })),
        fc
          .array(fc.oneof(anyString, node), { maxLength: 4 })
          .map((raw): Node => ({ type: 'Template', parts: templateParts(raw), span })),
      ),
    };
  }).node;
}

// any syntactically valid tree
export const arbNode = makeNode({ ident, field: fieldName, literal, maxDepth: 4 });

// trees that have a fair chance of actually running: names of builtins, fields that
// exist in arbInput, small literals
const BUILTIN_NAMES = [
  'map',
  'filter',
  'reduce',
  'find',
  'any',
  'all',
  'first',
  'last',
  'reverse',
  'slice',
  'compact',
  'unique',
  'flatten',
  'sort',
  'range',
  'sum',
  'min',
  'max',
  'avg',
  'round',
  'floor',
  'ceil',
  'abs',
  'keys',
  'values',
  'entries',
  'from_entries',
  'has',
  'merge',
  'pick',
  'omit',
  'length',
  'upper',
  'lower',
  'trim',
  'split',
  'join',
  'replace',
  'starts_with',
  'ends_with',
  'contains',
  'pad_start',
  'pad_end',
  'to_string',
  'to_number',
  'type',
  'parse_date',
  'now',
  'to_epoch_ms',
  'from_epoch_ms',
  'date_add',
  'date_diff',
  'date_format',
  'date_part',
  'date_trunc',
  'iso_week',
];

const FIELDS = ['a', 'b', 'items', 'name', 'n', 'at'];

const smallLiteral: fc.Arbitrary<Node> = fc
  .oneof(
    fc.constantFrom(null, true, false, 0, 1, 2, -1, 0.5, 1e308, '', 'a', 'day', 'month'),
    fc.integer({ min: -5, max: 50 }),
    fc.constantFrom('2024-10-23', '2024-01-31T10:00:00Z', 'YYYY-MM-DD', 'x,y', ',', '1e400'),
  )
  .map((value) => ({ type: 'Literal', value, span }));

const programBody = makeNode({
  ident: fc.oneof(fc.constantFrom(...BUILTIN_NAMES), fc.constantFrom('x', 'y', 'acc', 'w')),
  field: fc.constantFrom(...FIELDS),
  literal: smallLiteral,
  maxDepth: 5,
  callees: BUILTIN_NAMES,
});

const inputPath = (name: string): Node => ({
  type: 'Path',
  base: { type: 'Input', span },
  segments: [{ kind: 'field', name, span }],
  span,
});

const g: Node = { type: 'Ident', name: 'g', span };
const selfApply: Node = {
  type: 'Lambda',
  params: [{ name: 'g', span }],
  body: { type: 'Call', callee: g, args: [g], span },
  span,
};

// wrapped in a let so the usual variable names are bound to something
export const arbProgram: fc.Arbitrary<Node> = programBody.map((body) => ({
  type: 'Let',
  bindings: [
    { name: 'x', nameSpan: span, value: { type: 'Input', span } },
    { name: 'y', nameSpan: span, value: inputPath('items') },
    { name: 'acc', nameSpan: span, value: { type: 'Literal', value: 0, span } },
    // w(w) never terminates on its own
    { name: 'w', nameSpan: span, value: selfApply },
  ],
  body,
  span,
}));

const scalar = fc.oneof(
  fc.constantFrom(null, true, false, '', '2024-10-23', 'abc', 0, -0, 1e308),
  fc.integer(),
  fc.double({ noNaN: true, noDefaultInfinity: true }),
  fc.string({ maxLength: 5 }),
);

export const arbInput: fc.Arbitrary<unknown> = fc.letrec<{ value: unknown }>((tie) => ({
  value: fc.oneof(
    { maxDepth: 3 },
    scalar,
    fc.array(tie('value'), { maxLength: 4 }),
    fc.dictionary(fc.constantFrom(...FIELDS), tie('value'), { maxKeys: 4 }),
  ),
})).value;
