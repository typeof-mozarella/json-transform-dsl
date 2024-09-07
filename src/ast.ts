import type { Span } from "./errors.js";

export type BinaryOp =
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "=="
  | "!="
  | "<"
  | "<="
  | ">"
  | ">="
  | "and"
  | "or"
  | "??";

export type UnaryOp = "-" | "not";

export type Segment =
  | { kind: "field"; name: string; span: Span }
  | { kind: "index"; index: Node; span: Span };

export type Node =
  | { type: "Literal"; value: string | number | boolean | null; span: Span }
  | { type: "Input"; span: Span }
  | { type: "Ident"; name: string; span: Span }
  | { type: "Path"; base: Node; segments: Segment[]; span: Span }
  | { type: "Call"; callee: Node; args: Node[]; span: Span }
  | { type: "Unary"; op: UnaryOp; operand: Node; span: Span }
  | { type: "Binary"; op: BinaryOp; left: Node; right: Node; span: Span }
  | { type: "Pipe"; left: Node; right: Node; span: Span };

export type NodeOf<T extends Node["type"]> = Extract<Node, { type: T }>;
