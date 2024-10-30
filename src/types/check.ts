import type { Node, Segment } from '../ast.js';
import type { Span } from '../errors.js';
import { BUILTINS } from '../stdlib/index.js';
import {
  ANY,
  BOOLEAN,
  NULL,
  NUMBER,
  STRING,
  arrayOf,
  literal,
  objectOf,
  show,
  union,
  type Field,
  type Type,
} from './types.js';

export type Severity = 'error' | 'warning';

export interface Diagnostic {
  severity: Severity;
  message: string;
  span: Span;
}

export interface CheckResult {
  type: Type;
  diagnostics: Diagnostic[];
}

type Env = ReadonlyMap<string, Type>;

export function checkAst(ast: Node, input: Type = ANY): CheckResult {
  const c = new Checker(input);
  const type = c.infer(ast, new Map());
  return { type, diagnostics: c.diagnostics };
}

class Checker {
  readonly diagnostics: Diagnostic[] = [];

  constructor(private readonly input: Type) {}

  report(severity: Severity, message: string, span: Span): void {
    this.diagnostics.push({ severity, message, span });
  }

  infer(node: Node, env: Env): Type {
    switch (node.type) {
      case 'Literal':
        if (node.value === null) return NULL;
        if (typeof node.value === 'string') return literal(node.value);
        return typeof node.value === 'number' ? NUMBER : BOOLEAN;
      case 'Input':
        return this.input;
      case 'Ident': {
        const t = env.get(node.name);
        if (t) return t;
        if (BUILTINS.has(node.name)) return ANY; // TODO builtin types
        this.report('error', `unknown variable '${node.name}'`, node.span);
        return ANY;
      }
      case 'Path':
        return this.path(node, env);
      case 'Let': {
        let inner = env;
        for (const b of node.bindings) {
          const t = this.infer(b.value, inner);
          inner = new Map([...inner, [b.name, t]]);
        }
        return this.infer(node.body, inner);
      }
      case 'If':
        this.infer(node.cond, env);
        return union(this.infer(node.then, env), this.infer(node.else, env));
      case 'Array': {
        const items: Type[] = [];
        for (const item of node.items) {
          const t = this.infer(item.value, env);
          if (item.kind === 'item') items.push(t);
          else items.push(t.kind === 'array' ? t.element : ANY);
        }
        return arrayOf(union(...items));
      }
      case 'Object': {
        const fields = new Map<string, Field>();
        let rest: Type | null = null;
        for (const e of node.entries) {
          if (e.kind === 'pair') {
            fields.set(e.key, { type: this.infer(e.value, env), optional: false });
          } else {
            // computed keys and spreads: we no longer know the exact shape
            this.infer(e.kind === 'computed' ? e.key : e.value, env);
            if (e.kind === 'computed') this.infer(e.value, env);
            rest = ANY;
          }
        }
        return objectOf(fields, rest);
      }
      default:
        return ANY; // wip
    }
  }

  private path(node: Extract<Node, { type: 'Path' }>, env: Env): Type {
    let t = this.infer(node.base, env);
    let projected = false;
    for (const seg of node.segments) {
      if (seg.kind === 'wildcard') {
        projected = true;
        if (t.kind === 'array') t = t.element;
        else if (t.kind === 'object')
          t = union(...[...t.fields.values()].map((f) => f.type), t.rest ?? ANY);
        else t = ANY;
      } else if (seg.kind === 'field') {
        t = this.field(t, seg.name, seg);
      } else {
        this.infer(seg.index, env);
        t = t.kind === 'array' ? t.element : ANY;
      }
    }
    return projected ? arrayOf(t) : t;
  }

  private field(t: Type, name: string, seg: Segment): Type {
    if (t.kind === 'object') {
      const f = t.fields.get(name);
      if (f) return f.optional ? union(f.type, NULL) : f.type;
      if (t.rest === null) {
        this.report('error', `unknown field '${name}' on ${show(t)}`, seg.span);
        return ANY;
      }
      return union(t.rest, NULL);
    }
    if (t.kind === 'null' || t.kind === 'any') return t;
    // TODO unions
    if (t.kind !== 'union') {
      this.report('error', `cannot read field '${name}' of ${show(t)}`, seg.span);
    }
    return ANY;
  }
}
