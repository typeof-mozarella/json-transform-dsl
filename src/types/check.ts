import type { BinaryOp, Node, NodeOf } from '../ast.js';
import { DslError, type Span } from '../errors.js';
import { parse } from '../parser.js';
import { BUILTINS } from '../stdlib/index.js';
import { RULES, type CallContext } from './builtins.js';
import { fromSchema } from './schema.js';
import { closest } from './suggest.js';
import {
  ANY,
  BOOLEAN,
  NULL,
  NUMBER,
  STRING,
  allOf,
  arrayOf,
  baseKind,
  builtinType,
  canBeNull,
  elementOf,
  literal,
  members,
  nonNull,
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
  hint?: string;
}

export interface CheckResult {
  type: Type;
  diagnostics: Diagnostic[];
}

type Env = ReadonlyMap<string, Type>;

// an argument is either a node to infer or an already known type (the piped value)
interface Arg {
  node?: Node;
  type?: Type;
  span: Span;
}

const argOf = (node: Node): Arg => ({ node, span: node.span });

const NULL_HINT = 'give it a default with ?? or check for null first';
type Kind = Type['kind'];

// Parses and checks `src` against an optional JSON Schema for the input. Syntax errors come
// back as diagnostics too, so editors can show everything the same way.
// does `name` occur free in node (taking shadowing by let and lambda params into account)
function uses(node: Node, name: string): boolean {
  const u = (n: Node) => uses(n, name);
  switch (node.type) {
    case 'Literal':
    case 'Input':
      return false;
    case 'Ident':
      return node.name === name;
    case 'Path':
      return (
        u(node.base) ||
        node.segments.some((s) =>
          s.kind === 'index'
            ? u(s.index)
            : s.kind === 'slice' &&
              ((s.start !== null && u(s.start)) || (s.end !== null && u(s.end))),
        )
      );
    case 'Call':
      return u(node.callee) || node.args.some(u);
    case 'Unary':
      return u(node.operand);
    case 'Binary':
    case 'Pipe':
      return u(node.left) || u(node.right);
    case 'If':
      return u(node.cond) || u(node.then) || u(node.else);
    case 'Let':
      for (const b of node.bindings) {
        if (u(b.value)) return true;
        if (b.name === name) return false;
      }
      return u(node.body);
    case 'Lambda':
      return !node.params.some((p) => p.name === name) && u(node.body);
    case 'Array':
      return node.items.some((i) => u(i.value));
    case 'Object':
      return node.entries.some((e) => (e.kind === 'computed' ? u(e.key) : false) || u(e.value));
    case 'Template':
      return node.parts.some((p) => typeof p !== 'string' && u(p));
  }
}

// Narrowing: `if .note != null then upper(.note) else ""` should not warn. Refined types live
// in the same env as variables; a variable refines under its own name, a path under a key
// starting with "@" (which can't clash with an identifier).
function pathKey(node: Node): string | null {
  if (node.type === 'Ident') return node.name;
  if (node.type !== 'Path') return null;
  let key: string;
  if (node.base.type === 'Input') key = '@';
  else if (node.base.type === 'Ident') key = `@${node.base.name}`;
  else return null;
  for (const seg of node.segments) {
    if (seg.kind === 'field') key += `.${JSON.stringify(seg.name)}`;
    else if (seg.kind === 'index' && seg.index.type === 'Literal' && seg.index.value !== null) {
      key += `[${JSON.stringify(seg.index.value)}]`;
    } else return null;
  }
  return key;
}

// binds a variable and forgets what was known about paths through an older one of that name
function bind(env: Env, name: string, t: Type): Map<string, Type> {
  const out = new Map(env);
  out.set(name, t);
  for (const k of out.keys()) {
    if (k.startsWith(`@${name}.`) || k.startsWith(`@${name}[`)) out.delete(k);
  }
  return out;
}

function refine(env: Env, facts: ReadonlyMap<string, Type>): Env {
  if (!facts.size) return env;
  return new Map([...env, ...facts]);
}

const NO_FACTS: ReadonlyMap<string, Type> = new Map();

interface Facts {
  whenTrue: ReadonlyMap<string, Type>;
  whenFalse: ReadonlyMap<string, Type>;
}

export function check(src: string, schema?: unknown): CheckResult {
  let ast: Node;
  try {
    ast = parse(src);
  } catch (e) {
    if (!(e instanceof DslError)) throw e;
    const span = e.span ?? { start: 0, end: src.length };
    return { type: ANY, diagnostics: [{ severity: 'error', message: e.message, span }] };
  }
  return checkAst(ast, schema === undefined ? ANY : fromSchema(schema));
}

export function checkAst(ast: Node, input: Type = ANY): CheckResult {
  const c = new Checker(input);
  const type = c.infer(ast, new Map());
  return { type, diagnostics: c.diagnostics };
}

class Checker {
  readonly diagnostics: Diagnostic[] = [];

  constructor(private readonly input: Type) {}

  report(severity: Severity, message: string, span: Span, hint?: string): void {
    this.diagnostics.push(hint ? { severity, message, span, hint } : { severity, message, span });
  }

  // null flows through paths quietly, but most operators and builtins refuse it at runtime
  nullCheck(t: Type, what: string, span: Span): void {
    if (t.kind === 'null') {
      this.report('error', `${what} got null`, span);
    } else if (canBeNull(t)) {
      this.report('warning', `possibly null: ${what} fails on null`, span, NULL_HINT);
    }
  }

  // Checks that t is one of `kinds`. Errors when it can never be, warns when it only
  // sometimes is.
  expectKinds(t: Type, kinds: Kind[], what: string, span: Span): void {
    if (t.kind === 'any') return;
    const want = kinds.join(' or ');
    if (t.kind === 'null') {
      this.report('error', `${what} expects ${want}, got null`, span);
      return;
    }
    const ms = members(nonNull(t));
    const bad = ms.filter((m) => m.kind !== 'any' && !kinds.includes(baseKind(m)));
    if (bad.length === ms.length) {
      this.report('error', `${what} expects ${want}, got ${show(t)}`, span);
      return;
    }
    if (bad.length > 0) {
      this.report(
        'warning',
        `${what} expects ${want}, but this can be ${show(union(...bad))}`,
        span,
      );
    }
    if (canBeNull(t)) {
      this.report('warning', `possibly null: ${what} expects ${want}`, span, NULL_HINT);
    }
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
        if (BUILTINS.has(node.name)) return builtinType(node.name);
        const names = [...env.keys()].filter((k) => !k.startsWith('@'));
        const guess = closest(node.name, [...names, ...BUILTINS.keys()]);
        this.report(
          'error',
          `unknown variable '${node.name}'`,
          node.span,
          guess && `did you mean '${guess}'?`,
        );
        return ANY;
      }
      case 'Path':
        return this.path(node, env);
      case 'Unary': {
        const t = this.infer(node.operand, env);
        if (node.op === 'not') return BOOLEAN;
        this.expectKinds(t, ['number'], "unary '-'", node.span);
        return NUMBER;
      }
      case 'Binary':
        return this.binary(node.op, node.left, node.right, env, node.span);
      case 'Let': {
        let inner = env;
        node.bindings.forEach((b, i) => {
          const t = this.infer(b.value, inner);
          inner = bind(inner, b.name, t);
          const rest: Node = { ...node, bindings: node.bindings.slice(i + 1) };
          if (!b.name.startsWith('_') && !uses(rest, b.name)) {
            this.report(
              'warning',
              `'${b.name}' is never used`,
              b.nameSpan,
              'prefix it with _ to silence this',
            );
          }
        });
        return this.infer(node.body, inner);
      }
      case 'If': {
        this.infer(node.cond, env);
        const facts = this.narrow(node.cond, env);
        return union(
          this.infer(node.then, refine(env, facts.whenTrue)),
          this.infer(node.else, refine(env, facts.whenFalse)),
        );
      }
      case 'Array': {
        const items: Type[] = [];
        for (const item of node.items) {
          const t = this.infer(item.value, env);
          if (item.kind === 'item') {
            items.push(t);
          } else {
            this.expectKinds(t, ['array'], 'array spread', item.span);
            items.push(elementOf(t));
          }
        }
        return arrayOf(union(...items));
      }
      case 'Object': {
        const fields = new Map<string, Field>();
        let rest: Type | null = null;
        for (const e of node.entries) {
          if (e.kind === 'pair') {
            fields.set(e.key, { type: this.infer(e.value, env), optional: false });
          } else if (e.kind === 'computed') {
            this.expectKinds(this.infer(e.key, env), ['string'], 'object key', e.key.span);
            this.infer(e.value, env);
            rest = ANY;
          } else {
            this.spreadInto(fields, this.infer(e.value, env), e.span);
            rest = ANY;
          }
        }
        return objectOf(fields, rest);
      }
      case 'Template':
        for (const part of node.parts) {
          if (typeof part === 'string') continue;
          const t = this.infer(part, env);
          if (t.kind === 'function') {
            this.report('error', 'cannot put a function into a template', part.span);
          } else if (t.kind === 'null') {
            this.report('warning', 'this is always null and comes out as "null"', part.span);
          } else if (canBeNull(t)) {
            this.report(
              'warning',
              'possibly null: comes out as "null" in the text',
              part.span,
              NULL_HINT,
            );
          }
        }
        return STRING;
      case 'Call':
        return this.call(node.callee, node.args.map(argOf), node.span, env);
      case 'Pipe': {
        const piped: Arg = { type: this.infer(node.left, env), span: node.left.span };
        const r = node.right;
        if (r.type === 'Call')
          return this.call(r.callee, [piped, ...r.args.map(argOf)], r.span, env);
        return this.call(r, [piped], r.span, env);
      }
      case 'Lambda': {
        let inner: Env = env;
        for (const p of node.params) inner = bind(inner, p.name, ANY);
        return {
          kind: 'function',
          params: node.params.map(() => ANY),
          result: this.infer(node.body, inner),
        };
      }
    }
  }

  private argType(a: Arg, env: Env): Type {
    return a.type ?? this.infer(a.node!, env);
  }

  // checks a lambda body with known parameter types
  private lambdaBody(node: NodeOf<'Lambda'>, params: Type[], env: Env): Type {
    let inner: Env = env;
    // missing arguments are null at runtime
    node.params.forEach((p, i) => (inner = bind(inner, p.name, params[i] ?? NULL)));
    return this.infer(node.body, inner);
  }

  private call(callee: Node, args: Arg[], span: Span, env: Env): Type {
    if (callee.type === 'Lambda') {
      // (x => ...)(1) or `v | (x => ...)`: the parameter types are right there
      return this.lambdaBody(
        callee,
        args.map((a) => this.argType(a, env)),
        env,
      );
    }
    const fn = this.infer(callee, env);
    if (fn.kind === 'function' && fn.builtin) return this.callBuiltin(fn.builtin, args, span, env);
    for (const a of args) this.argType(a, env);
    return this.apply(fn, span);
  }

  private apply(fn: Type, span: Span): Type {
    if (fn.kind === 'any') return ANY;
    if (fn.kind === 'function') return fn.result;
    this.report('error', `${show(fn)} is not a function`, span);
    return ANY;
  }

  private callBuiltin(name: string, args: Arg[], span: Span, env: Env, callback = false): Type {
    const b = BUILTINS.get(name)!;
    // map(xs, upper) calls upper(x, i): extra arguments are dropped like at runtime
    if (callback) args = args.slice(0, b.maxArgs);
    if (args.length < b.minArgs || args.length > b.maxArgs) {
      const want =
        b.minArgs === b.maxArgs
          ? `${b.minArgs}`
          : b.maxArgs === Infinity
            ? `at least ${b.minArgs}`
            : `${b.minArgs}-${b.maxArgs}`;
      this.report(
        'error',
        `${name}() takes ${want} argument(s), got ${args.length}`,
        span,
        `${b.signature()}: ${b.doc}`,
      );
      for (const a of args) this.argType(a, env);
      return ANY;
    }
    const types = new Map<number, Type>();
    const called = new Set<number>();
    const cx: CallContext = {
      name,
      span,
      count: args.length,
      arg: (i) => {
        let t = types.get(i);
        if (!t) {
          t = this.argType(args[i], env);
          types.set(i, t);
        }
        return t;
      },
      expect: (i, kinds) => {
        const t = cx.arg(i);
        this.expectKinds(t, kinds, `${name}()`, args[i].span);
        return t;
      },
      callback: (i, params) => {
        called.add(i);
        const a = args[i];
        if (a.node?.type === 'Lambda') {
          return this.lambdaBody(a.node, params, env);
        }
        const t = cx.arg(i);
        if (t.kind === 'function' && t.builtin) {
          const typed = params.map((p) => ({ type: p, span: a.span }));
          return this.callBuiltin(t.builtin, typed, a.span, env, true);
        }
        if (t.kind === 'function' || t.kind === 'any') return this.apply(t, a.span);
        this.report('error', `${name}() expects a function, got ${show(t)}`, a.span);
        return ANY;
      },
      argSpan: (i) => args[i].span,
      report: (severity, message, at, hint) =>
        this.report(severity, message, at ?? args[0]?.span ?? span, hint),
    };
    const result = RULES[name]?.(cx) ?? ANY;
    // anything the rule didn't look at still gets checked on its own
    for (let i = 0; i < args.length; i++) if (!types.has(i) && !called.has(i)) cx.arg(i);
    return result;
  }

  // type of an expression without reporting anything (it was or will be checked elsewhere)
  private quietly(node: Node, env: Env): Type {
    const before = this.diagnostics.length;
    const t = this.infer(node, env);
    this.diagnostics.length = before;
    return t;
  }

  // what a condition tells us when it is true / false
  narrow(cond: Node, env: Env): Facts {
    if (cond.type === 'Binary' && cond.op === 'and') {
      const a = this.narrow(cond.left, env);
      const b = this.narrow(cond.right, refine(env, a.whenTrue));
      return { whenTrue: new Map([...a.whenTrue, ...b.whenTrue]), whenFalse: NO_FACTS };
    }
    if (cond.type === 'Binary' && cond.op === 'or') {
      const a = this.narrow(cond.left, env);
      const b = this.narrow(cond.right, refine(env, a.whenFalse));
      return { whenTrue: NO_FACTS, whenFalse: new Map([...a.whenFalse, ...b.whenFalse]) };
    }
    if (cond.type === 'Unary' && cond.op === 'not') {
      const f = this.narrow(cond.operand, env);
      return { whenTrue: f.whenFalse, whenFalse: f.whenTrue };
    }
    if (cond.type === 'Binary' && (cond.op === '==' || cond.op === '!=')) {
      const isNull = (n: Node) => n.type === 'Literal' && n.value === null;
      const subject = isNull(cond.right) ? cond.left : isNull(cond.left) ? cond.right : null;
      const key = subject && pathKey(subject);
      if (!subject || !key) return { whenTrue: NO_FACTS, whenFalse: NO_FACTS };
      const notNull = new Map([[key, nonNull(this.quietly(subject, env))]]);
      const isNullFacts = new Map([[key, NULL]]);
      return cond.op === '!='
        ? { whenTrue: notNull, whenFalse: isNullFacts }
        : { whenTrue: isNullFacts, whenFalse: notNull };
    }
    // a plain truthiness test: `if .note then ...`
    const key = pathKey(cond);
    if (key) {
      return { whenTrue: new Map([[key, nonNull(this.quietly(cond, env))]]), whenFalse: NO_FACTS };
    }
    return { whenTrue: NO_FACTS, whenFalse: NO_FACTS };
  }

  private spreadInto(fields: Map<string, Field>, t: Type, span: Span): void {
    this.expectKinds(t, ['object'], 'object spread', span);
    for (const m of members(t)) {
      if (m.kind !== 'object') continue;
      for (const [k, f] of m.fields) fields.set(k, f);
    }
  }

  private binary(op: BinaryOp, l: Node, r: Node, env: Env, span: Span): Type {
    const left = this.infer(l, env);
    // `a and b` only evaluates b when a is truthy, `a or b` when it isn't
    let rightEnv = env;
    if (op === 'and') rightEnv = refine(env, this.narrow(l, env).whenTrue);
    if (op === 'or') rightEnv = refine(env, this.narrow(l, env).whenFalse);
    const right = this.infer(r, rightEnv);
    switch (op) {
      case 'and':
      case 'or':
        return BOOLEAN;
      case '==':
      case '!=':
        this.enumCompare(op, left, right, l, r, span);
        return BOOLEAN;
      case '??':
        if (left.kind !== 'any' && !canBeNull(left)) {
          this.report('warning', `left side of ?? is never null`, l.span);
        }
        return union(nonNull(left), right);
      case '<':
      case '<=':
      case '>':
      case '>=':
        if (!this.sameKind(left, right, ['number', 'string'])) {
          this.report('error', `cannot compare ${show(left)} with ${show(right)}`, span);
        } else {
          this.nullCheck(left, `'${op}'`, l.span);
          this.nullCheck(right, `'${op}'`, r.span);
        }
        return BOOLEAN;
      case '+': {
        const t = this.plus(left, right, span);
        if (t.kind !== 'any' || left.kind === 'any' || right.kind === 'any') {
          this.nullCheck(left, "'+'", l.span);
          this.nullCheck(right, "'+'", r.span);
        }
        return t;
      }
      default:
        this.expectKinds(left, ['number'], `'${op}'`, l.span);
        this.expectKinds(right, ['number'], `'${op}'`, r.span);
        return NUMBER;
    }
  }

  // `.status == "piad"` when status is "draft" | "paid": always false, almost certainly a typo
  private enumCompare(
    op: '==' | '!=',
    left: Type,
    right: Type,
    l: Node,
    r: Node,
    span: Span,
  ): void {
    const [lit, other] =
      r.type === 'Literal' && r.value !== null
        ? [r, left]
        : l.type === 'Literal' && l.value !== null
          ? [l, right]
          : [];
    if (!lit || !other || lit.type !== 'Literal' || lit.value === null) return;
    const options = members(other);
    if (!options.every((m) => m.kind === 'literal' || m.kind === 'null')) return;
    if (options.some((m) => m.kind === 'literal' && m.value === lit.value)) return;
    const values = options.filter((m) => m.kind === 'literal').map((m) => String(m.value));
    const guess = typeof lit.value === 'string' ? closest(lit.value, values) : undefined;
    this.report(
      'warning',
      `this is always ${op === '==' ? 'false' : 'true'}: the value is ${show(other)}`,
      span,
      guess === undefined ? undefined : `did you mean ${JSON.stringify(guess)}?`,
    );
  }

  // both sides (ignoring null) are entirely one of the given kinds
  private sameKind(a: Type, b: Type, kinds: Kind[]): Kind | 'any' | null {
    if (a.kind === 'any' || b.kind === 'any') return 'any';
    const an = nonNull(a);
    const bn = nonNull(b);
    for (const k of kinds) if (allOf(an, k) && allOf(bn, k)) return k;
    return null;
  }

  private plus(left: Type, right: Type, span: Span): Type {
    switch (this.sameKind(left, right, ['number', 'string', 'array'])) {
      case 'any':
        return ANY;
      case 'number':
        return NUMBER;
      case 'string':
        return STRING;
      case 'array':
        return arrayOf(union(elementOf(nonNull(left)), elementOf(nonNull(right))));
      default:
        this.report('error', `cannot apply '+' to ${show(left)} and ${show(right)}`, span);
        return ANY;
    }
  }

  private path(node: NodeOf<'Path'>, env: Env): Type {
    let t = this.infer(node.base, env);
    let projected = false;
    for (const seg of node.segments) {
      if (seg.kind === 'wildcard') {
        projected = true;
        t = this.wildcard(t, seg.span);
      } else if (seg.kind === 'field') {
        t = this.field(t, seg.name, seg.span);
      } else if (seg.kind === 'slice') {
        for (const bound of [seg.start, seg.end]) {
          if (bound) this.expectKinds(this.infer(bound, env), ['number'], 'slice', bound.span);
        }
        this.expectKinds(t, ['array', 'string'], 'slice', seg.span);
        t = union(...members(t).map((m) => (baseKind(m) === 'string' ? STRING : m)));
      } else {
        const index = this.infer(seg.index, env);
        t = this.index(t, index, seg.index, seg.span);
      }
    }
    const key = pathKey(node);
    if (key && env.has(key)) return env.get(key)!;
    return projected ? arrayOf(t) : t;
  }

  private wildcard(t: Type, span: Span): Type {
    const out: Type[] = [];
    for (const m of members(t)) {
      if (m.kind === 'array') out.push(m.element);
      else if (m.kind === 'object')
        out.push(...[...m.fields.values()].map((f) => f.type), ...(m.rest ? [m.rest] : []));
      else if (m.kind === 'any') out.push(ANY);
      else if (m.kind !== 'null') this.report('error', `cannot use * on ${show(m)}`, span);
    }
    return union(...out);
  }

  private index(t: Type, index: Type, indexNode: Node, span: Span): Type {
    if (indexNode.type === 'Literal' && typeof indexNode.value === 'string') {
      return this.field(t, indexNode.value, span);
    }
    this.expectKinds(index, ['number', 'string'], 'index', indexNode.span);
    const out: Type[] = [];
    for (const m of members(t)) {
      // out of range gives null at runtime
      if (m.kind === 'array') out.push(m.element, NULL);
      else if (baseKind(m) === 'string') out.push(STRING);
      else if (m.kind === 'object') out.push(ANY);
      else if (m.kind === 'any' || m.kind === 'null') out.push(m);
      else this.report('error', `cannot index ${show(m)}`, span);
    }
    return union(...out);
  }

  private field(t: Type, name: string, span: Span): Type {
    const results: Type[] = [];
    const wrong: Type[] = [];
    // object members that don't have the field, closed or open
    const closedMiss: Extract<Type, { kind: 'object' }>[] = [];
    const openMiss: Extract<Type, { kind: 'object' }>[] = [];
    let found = false;
    for (const m of members(t)) {
      if (m.kind === 'any' || m.kind === 'null') {
        results.push(m);
      } else if (m.kind === 'object') {
        const f = m.fields.get(name);
        if (f) {
          found = true;
          results.push(f.optional ? union(f.type, NULL) : f.type);
        } else if (m.rest === null) {
          closedMiss.push(m);
          results.push(NULL);
        } else {
          if (m.rest.kind === 'any' && m.fields.size > 0) openMiss.push(m);
          else found = true;
          results.push(union(m.rest, NULL));
        }
      } else {
        wrong.push(m);
      }
    }
    if (wrong.length && !results.length) {
      const arrays = wrong.some((w) => w.kind === 'array');
      this.report(
        'error',
        `cannot read field '${name}' of ${show(t)}`,
        span,
        arrays ? `use [*].${name} to read it from every element` : undefined,
      );
      return ANY;
    }
    if (wrong.length) {
      this.report(
        'warning',
        `field '${name}' is read on a value that can be ${show(union(...wrong))}`,
        span,
      );
    }
    if (!found && (closedMiss.length || openMiss.length)) {
      const known = new Set([...closedMiss, ...openMiss].flatMap((o) => [...o.fields.keys()]));
      const guess = closest(name, known);
      const hint = guess
        ? `did you mean '${guess}'?`
        : `known fields: ${[...known].slice(0, 8).join(', ')}${known.size > 8 ? ', ...' : ''}`;
      if (closedMiss.length && !openMiss.length) {
        this.report('error', `unknown field '${name}'`, span, hint);
        return ANY;
      }
      this.report('warning', `field '${name}' is not declared in the schema`, span, hint);
    }
    return union(...results);
  }
}
