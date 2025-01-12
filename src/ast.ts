import type { Span } from './errors.js';

export type BinaryOp =
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'
  | '=='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | 'and'
  | 'or'
  | '??';

export type UnaryOp = '-' | 'not';

export type Segment =
  | { kind: 'field'; name: string; span: Span }
  | { kind: 'index'; index: Node; span: Span }
  | { kind: 'wildcard'; span: Span }
  // [start:end], either side may be left out
  | { kind: 'slice'; start: Node | null; end: Node | null; span: Span };

export interface Param {
  name: string;
  span: Span;
}

export interface Binding {
  name: string;
  nameSpan: Span;
  value: Node;
}

export type ArrayItem = { kind: 'item'; value: Node } | { kind: 'spread'; value: Node; span: Span };

export type ObjectEntry =
  | { kind: 'pair'; key: string; keySpan: Span; value: Node }
  | { kind: 'computed'; key: Node; value: Node }
  | { kind: 'spread'; value: Node; span: Span };

export type Node =
  | { type: 'Literal'; value: string | number | boolean | null; span: Span }
  | { type: 'Input'; span: Span }
  | { type: 'Ident'; name: string; span: Span }
  | { type: 'Path'; base: Node; segments: Segment[]; span: Span }
  | { type: 'Call'; callee: Node; args: Node[]; span: Span }
  | { type: 'Unary'; op: UnaryOp; operand: Node; span: Span }
  | { type: 'Binary'; op: BinaryOp; left: Node; right: Node; span: Span }
  | { type: 'Pipe'; left: Node; right: Node; span: Span }
  | { type: 'If'; cond: Node; then: Node; else: Node; span: Span }
  | { type: 'Let'; bindings: Binding[]; body: Node; span: Span }
  | { type: 'Lambda'; params: Param[]; body: Node; span: Span }
  | { type: 'Array'; items: ArrayItem[]; span: Span }
  | { type: 'Object'; entries: ObjectEntry[]; span: Span }
  // `text ${expr} text`: strings are literal text
  | { type: 'Template'; parts: (string | Node)[]; span: Span };

export type NodeOf<T extends Node['type']> = Extract<Node, { type: T }>;
