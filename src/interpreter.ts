import type { BinaryOp, Node } from './ast.js';
import { DslError, type Span } from './errors.js';
import { parse } from './parser.js';
import { BUILTINS } from './stdlib/index.js';
import { toDisplayString } from './stdlib/strings.js';
import {
  Builtin,
  Lambda,
  Scope,
  deepEqual,
  findNonJson,
  getOwn,
  isObject,
  setOwn,
  truthy,
  typeOf,
  isFunction,
  type JsonValue,
  type Runtime,
  type Value,
  type ValueObject,
} from './values.js';

export interface EvalOptions {
  // rough budget of evaluation steps; every node costs 1, builtins charge per element
  fuel?: number;
  // max nesting of evaluation (AST depth + call depth)
  maxDepth?: number;
  // clock for now(), epoch milliseconds
  now?: () => number;
}

export const DEFAULT_FUEL = 1_000_000;
export const DEFAULT_MAX_DEPTH = 500;

export function evaluate(src: string, input: unknown, options: EvalOptions = {}): JsonValue {
  return run(parse(src), input, options);
}

export function run(ast: Node, input: unknown, options: EvalOptions = {}): JsonValue {
  return runWithStats(ast, input, options).value;
}

export interface EvalResult {
  value: JsonValue;
  // how much of the budget the program needed, handy for picking a limit
  fuelUsed: number;
}

export function evaluateWithStats(
  src: string,
  input: unknown,
  options: EvalOptions = {},
): EvalResult {
  return runWithStats(parse(src), input, options);
}

export function runWithStats(ast: Node, input: unknown, options: EvalOptions = {}): EvalResult {
  const problem = findNonJson(input);
  if (problem) throw new DslError('runtime', `input is not plain JSON: ${problem}`);
  const interp = new Interpreter(input as Value, options);
  const value = toJson(interp.eval(ast, null), ast.span);
  return { value, fuelUsed: interp.fuelUsed };
}

function fail(message: string, span: Span): never {
  throw new DslError('runtime', message, span);
}

function toJson(v: Value, span: Span): JsonValue {
  if (isFunction(v)) fail('result contains a function', span);
  if (Array.isArray(v)) return v.map((x) => toJson(x, span));
  if (isObject(v)) {
    const out: { [key: string]: JsonValue } = {};
    for (const k of Object.keys(v)) setOwn(out, k, toJson(v[k], span));
    return out;
  }
  return v;
}

export class Interpreter implements Runtime {
  private fuel: number;
  private readonly budget: number;
  private readonly maxDepth: number;
  private depth = 0;
  private readonly clock: () => number;

  constructor(
    private readonly input: Value,
    options: EvalOptions = {},
  ) {
    this.fuel = this.budget = options.fuel ?? DEFAULT_FUEL;
    this.maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
    this.clock = options.now ?? Date.now;
  }

  now(): number {
    return this.clock();
  }

  get fuelUsed(): number {
    return Math.min(this.budget, this.budget - this.fuel);
  }

  tick(cost: number, span: Span): void {
    this.fuel -= cost;
    if (this.fuel < 0) throw new DslError('limit', 'fuel exhausted', span);
  }

  eval(node: Node, scope: Scope | null): Value {
    this.tick(1, node.span);
    if (++this.depth > this.maxDepth) {
      throw new DslError('limit', `maximum depth (${this.maxDepth}) exceeded`, node.span);
    }
    try {
      return this.evalNode(node, scope);
    } finally {
      this.depth--;
    }
  }

  private evalNode(node: Node, scope: Scope | null): Value {
    switch (node.type) {
      case 'Literal':
        return node.value;
      case 'Input':
        return this.input;
      case 'Ident': {
        // not ?? - a variable can legitimately hold null
        let v = scope?.lookup(node.name);
        if (v === undefined) v = BUILTINS.get(node.name);
        if (v === undefined) fail(`unknown variable '${node.name}'`, node.span);
        return v;
      }
      case 'Path':
        return this.path(node, scope);
      case 'Call': {
        const fn = this.eval(node.callee, scope);
        const args = node.args.map((a) => this.eval(a, scope));
        return this.invoke(fn, args, node.span, true);
      }
      case 'Unary': {
        const v = this.eval(node.operand, scope);
        if (node.op === 'not') return !truthy(v);
        if (typeof v !== 'number') fail(`cannot negate ${typeOf(v)}`, node.span);
        return -v;
      }
      case 'Binary':
        return this.binary(node.op, node.left, node.right, scope, node.span);
      case 'Template': {
        let out = '';
        for (const part of node.parts) {
          out +=
            typeof part === 'string' ? part : toDisplayString(this.eval(part, scope), part.span);
        }
        this.tick(out.length, node.span);
        return out;
      }
      case 'Pipe': {
        // `x | f(a, b)` is f(x, a, b); anything else on the right must evaluate to a function
        const left = this.eval(node.left, scope);
        const r = node.right;
        if (r.type === 'Call') {
          const fn = this.eval(r.callee, scope);
          const args = r.args.map((a) => this.eval(a, scope));
          return this.invoke(fn, [left, ...args], r.span, true);
        }
        return this.invoke(this.eval(r, scope), [left], r.span, true);
      }
      case 'If':
        return truthy(this.eval(node.cond, scope))
          ? this.eval(node.then, scope)
          : this.eval(node.else, scope);
      case 'Let': {
        let inner = scope;
        // each binding sees the ones before it
        for (const b of node.bindings) {
          const value = this.eval(b.value, inner);
          inner = new Scope(inner, new Map([[b.name, value]]));
        }
        return this.eval(node.body, inner);
      }
      case 'Lambda':
        return new Lambda(
          node.params.map((p) => p.name),
          node.body,
          scope,
        );
      case 'Array': {
        const out: Value[] = [];
        for (const item of node.items) {
          const v = this.eval(item.value, scope);
          if (item.kind === 'item') {
            out.push(v);
          } else {
            if (!Array.isArray(v)) fail(`cannot spread ${typeOf(v)} into an array`, item.span);
            this.tick(v.length, item.span);
            out.push(...v);
          }
        }
        return out;
      }
      case 'Object': {
        const out: ValueObject = {};
        for (const e of node.entries) {
          if (e.kind === 'spread') {
            const v = this.eval(e.value, scope);
            if (v === null) continue;
            if (!isObject(v)) fail(`cannot spread ${typeOf(v)} into an object`, e.span);
            const keys = Object.keys(v);
            this.tick(keys.length, e.span);
            for (const k of keys) setOwn(out, k, v[k]);
          } else if (e.kind === 'pair') {
            setOwn(out, e.key, this.eval(e.value, scope));
          } else {
            const key = this.eval(e.key, scope);
            if (typeof key !== 'string')
              fail(`object keys must be strings, got ${typeOf(key)}`, e.key.span);
            setOwn(out, key, this.eval(e.value, scope));
          }
        }
        return out;
      }
    }
  }

  // used by builtins: map(xs, upper) calls upper(x, i), so extra args are dropped
  call(fn: Value, args: Value[], span: Span): Value {
    return this.invoke(fn, args, span, false);
  }

  private invoke(fn: Value, args: Value[], span: Span, strict: boolean): Value {
    if (fn instanceof Builtin) {
      if (!strict && args.length > fn.maxArgs) args = args.slice(0, fn.maxArgs);
      if (args.length < fn.minArgs || args.length > fn.maxArgs) {
        const want = fn.minArgs === fn.maxArgs ? `${fn.minArgs}` : `${fn.minArgs}-${fn.maxArgs}`;
        fail(`${fn.name}() takes ${want} argument(s), got ${args.length}`, span);
      }
      const out = fn.impl(args, this, span);
      // sum/avg/round/to_number can overflow; Infinity and NaN are not JSON
      if (typeof out === 'number' && !Number.isFinite(out)) {
        fail(`${fn.name}(): number out of range`, span);
      }
      return out;
    }
    if (!(fn instanceof Lambda)) fail(`${typeOf(fn)} is not a function`, span);
    // missing arguments are null, extra ones are ignored (map passes the index too)
    const vars = new Map<string, Value>();
    fn.params.forEach((p, i) => vars.set(p, args[i] ?? null));
    return this.eval(fn.body, new Scope(fn.scope, vars));
  }

  private path(node: Extract<Node, { type: 'Path' }>, scope: Scope | null): Value {
    // after a wildcard the remaining segments run on every element (a projection)
    let values = [this.eval(node.base, scope)];
    let projected = false;
    for (const seg of node.segments) {
      if (seg.kind === 'wildcard') {
        projected = true;
        values = values.flatMap((v): Value[] => {
          if (Array.isArray(v)) return v;
          if (isObject(v)) return Object.values(v);
          if (v === null) return [];
          return fail(`cannot use * on ${typeOf(v)}`, seg.span);
        });
      } else if (seg.kind === 'field') {
        values = values.map((v) => this.field(v, seg.name, seg.span));
      } else if (seg.kind === 'slice') {
        const start = seg.start ? this.eval(seg.start, scope) : null;
        const end = seg.end ? this.eval(seg.end, scope) : null;
        values = values.map((v) => this.slice(v, start, end, seg.span));
      } else {
        const key = this.eval(seg.index, scope);
        values = values.map((v) => this.index(v, key, seg.span));
      }
    }
    return projected ? values : values[0];
  }

  private field(v: Value, name: string, span: Span): Value {
    if (v === null) return null;
    if (isObject(v)) return getOwn(v, name);
    if (Array.isArray(v))
      fail(`cannot read field '${name}' of an array (did you mean [*].${name}?)`, span);
    return fail(`cannot read field '${name}' of ${typeOf(v)}`, span);
  }

  private slice(v: Value, start: Value, end: Value, span: Span): Value {
    if (v === null) return null;
    for (const bound of [start, end]) {
      if (bound !== null && (typeof bound !== 'number' || !Number.isInteger(bound))) {
        fail(`slice bounds must be integers, got ${typeOf(bound)}`, span);
      }
    }
    const a = (start ?? undefined) as number | undefined;
    const b = (end ?? undefined) as number | undefined;
    if (typeof v === 'string') return v.slice(a, b);
    if (Array.isArray(v)) {
      const out = v.slice(a, b);
      this.tick(out.length, span);
      return out;
    }
    return fail(`cannot slice ${typeOf(v)}`, span);
  }

  private index(v: Value, key: Value, span: Span): Value {
    if (v === null) return null;
    if (typeof key === 'string') return this.field(v, key, span);
    if (typeof key !== 'number' || !Number.isInteger(key)) {
      fail(`index must be an integer or a string, got ${typeOf(key)}`, span);
    }
    if (Array.isArray(v) || typeof v === 'string') {
      const i = key < 0 ? v.length + key : key;
      return v[i] ?? null;
    }
    return fail(`cannot index ${typeOf(v)} with a number`, span);
  }

  private binary(op: BinaryOp, l: Node, r: Node, scope: Scope | null, span: Span): Value {
    if (op === 'and') return truthy(this.eval(l, scope)) && truthy(this.eval(r, scope));
    if (op === 'or') return truthy(this.eval(l, scope)) || truthy(this.eval(r, scope));
    if (op === '??') {
      const left = this.eval(l, scope);
      return left !== null ? left : this.eval(r, scope);
    }
    const a = this.eval(l, scope);
    const b = this.eval(r, scope);
    switch (op) {
      case '==':
        return deepEqual(a, b);
      case '!=':
        return !deepEqual(a, b);
      case '<':
      case '<=':
      case '>':
      case '>=':
        return compare(op, a, b, span);
      case '+':
        // concatenation is charged by size, otherwise doubling in a reduce() eats all memory
        // long before the step count notices
        if (typeof a === 'string' && typeof b === 'string') {
          this.tick(a.length + b.length, span);
          return a + b;
        }
        if (Array.isArray(a) && Array.isArray(b)) {
          this.tick(a.length + b.length, span);
          return [...a, ...b];
        }
        return arith(op, a, b, span);
      default:
        return arith(op, a, b, span);
    }
  }
}

function compare(op: '<' | '<=' | '>' | '>=', a: Value, b: Value, span: Span): boolean {
  if (
    !(
      (typeof a === 'number' && typeof b === 'number') ||
      (typeof a === 'string' && typeof b === 'string')
    )
  ) {
    fail(`cannot compare ${typeOf(a)} with ${typeOf(b)}`, span);
  }
  switch (op) {
    case '<':
      return a < b;
    case '<=':
      return a <= b;
    case '>':
      return a > b;
    case '>=':
      return a >= b;
  }
}

function arith(op: BinaryOp, a: Value, b: Value, span: Span): number {
  if (typeof a !== 'number' || typeof b !== 'number') {
    fail(`cannot apply '${op}' to ${typeOf(a)} and ${typeOf(b)}`, span);
  }
  let out: number;
  switch (op) {
    case '+':
      out = a + b;
      break;
    case '-':
      out = a - b;
      break;
    case '*':
      out = a * b;
      break;
    case '/':
      if (b === 0) fail('division by zero', span);
      out = a / b;
      break;
    case '%':
      if (b === 0) fail('division by zero', span);
      out = a % b;
      break;
    default:
      fail(`unknown operator '${op}'`, span);
  }
  if (!Number.isFinite(out)) fail('number out of range', span);
  return out;
}
