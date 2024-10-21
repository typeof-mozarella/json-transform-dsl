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

export const { node: arbNode } = fc.letrec<{ node: Node }>((tie) => {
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
      { maxDepth: 4, depthSize: 'small', withCrossShrink: true },
      leaf,
      fc
        .tuple(node, fc.array(segment, { minLength: 1, maxLength: 3 }))
        .map(([base, segments]): Node => ({ type: 'Path', base, segments, span })),
      fc
        .tuple(node, fc.array(node, { maxLength: 3 }))
        .map(([callee, args]): Node => ({ type: 'Call', callee, args, span })),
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
      fc.array(arrayItem, { maxLength: 3 }).map((items): Node => ({ type: 'Array', items, span })),
      fc.array(entry, { maxLength: 3 }).map((entries): Node => ({ type: 'Object', entries, span })),
    ),
  };
});
