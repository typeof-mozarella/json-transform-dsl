import { DslError, type Span } from './errors.js';
import { isKeyword, tokenize, type Token, type TokenType } from './lexer.js';
import type { ArrayItem, BinaryOp, Binding, Node, ObjectEntry, Param, Segment } from './ast.js';

// binding powers, higher binds tighter
const INFIX: Partial<Record<TokenType, number>> = {
  '|': 10,
  '??': 20,
  or: 30,
  and: 40,
  '==': 50,
  '!=': 50,
  '<': 60,
  '<=': 60,
  '>': 60,
  '>=': 60,
  '+': 70,
  '-': 70,
  '*': 80,
  '/': 80,
  '%': 80,
};

const PREFIX_BP = 90;

// keeps hostile input like "((((((...." from blowing the JS stack
const MAX_NESTING = 256;

function join(a: Span, b: Span): Span {
  return { start: a.start, end: b.end };
}

export function parse(src: string): Node {
  const p = new Parser(src, tokenize(src));
  const node = p.expression(0);
  p.expect('eof', 'end of input');
  return node;
}

class Parser {
  private pos = 0;
  private nesting = 0;
  // nodes that came out of parentheses; a path continuing after `(...)` starts a new path
  private readonly grouped = new WeakSet<Node>();

  constructor(
    private readonly src: string,
    private readonly tokens: Token[],
    // interpolations are parsed by a nested parser that inherits the depth so far
    nesting = 0,
  ) {
    this.nesting = nesting;
  }

  peek(): Token {
    return this.tokens[this.pos];
  }

  next(): Token {
    const t = this.tokens[this.pos];
    if (t.type !== 'eof') this.pos++;
    return t;
  }

  expect(type: TokenType, what = `'${type}'`): Token {
    const t = this.peek();
    if (t.type !== type) throw this.unexpected(t, what);
    return this.next();
  }

  unexpected(t: Token, expected: string): DslError {
    const found = t.type === 'eof' ? 'end of input' : `'${t.text}'`;
    return new DslError('syntax', `expected ${expected}, found ${found}`, {
      start: t.start,
      end: Math.max(t.end, t.start + 1),
    });
  }

  expression(minBp: number): Node {
    if (++this.nesting > MAX_NESTING) {
      const t = this.peek();
      throw new DslError('syntax', 'expression is nested too deeply', {
        start: t.start,
        end: t.end,
      });
    }
    try {
      return this.expressionInner(minBp);
    } finally {
      this.nesting--;
    }
  }

  private expressionInner(minBp: number): Node {
    let left = this.prefix();
    while (true) {
      const t = this.peek();
      if (t.type === '.' || t.type === '[' || t.type === '(') {
        left = this.postfix(left);
        continue;
      }
      const bp = INFIX[t.type];
      if (bp === undefined || bp <= minBp) break;
      this.next();
      const right = this.expression(bp);
      const span = join(left.span, right.span);
      left =
        t.type === '|'
          ? { type: 'Pipe', left, right, span }
          : { type: 'Binary', op: t.type as BinaryOp, left, right, span };
    }
    return left;
  }

  prefix(): Node {
    const t = this.next();
    const span = { start: t.start, end: t.end };
    switch (t.type) {
      case 'num':
      case 'str':
        return { type: 'Literal', value: t.value!, span };
      case 'true':
        return { type: 'Literal', value: true, span };
      case 'false':
        return { type: 'Literal', value: false, span };
      case 'null':
        return { type: 'Literal', value: null, span };
      case 'template': {
        const parts = t.parts!.map((part) => {
          if (part.kind === 'text') return part.value;
          const inner = new Parser(
            this.src,
            tokenize(this.src, part.start, part.end),
            this.nesting,
          );
          const node = inner.expression(0);
          inner.expect('eof', "'}'");
          return node;
        });
        return { type: 'Template', parts, span };
      }
      case 'ident':
        if (this.peek().type === '=>') {
          return this.lambdaBody([{ name: t.text, span }], span);
        }
        return { type: 'Ident', name: t.text, span };
      case '.': {
        const input: Node = { type: 'Input', span };
        const n = this.peek();
        // `.name` only when the name is glued to the dot: in `if c then . else d` the
        // `else` is a keyword, and `. * 2` is a multiplication
        const glued = n.start === t.end;
        if (
          glued &&
          (n.type === 'ident' || n.type === 'str' || n.type === '*' || isKeywordToken(n))
        ) {
          const seg = this.fieldAfterDot(span);
          return { type: 'Path', base: input, segments: [seg], span: join(span, seg.span) };
        }
        return input;
      }
      case '(': {
        if (this.atLambdaParams()) {
          const params: Param[] = [];
          while (this.peek().type !== ')') {
            const id = this.expect('ident', 'a parameter name');
            params.push({ name: id.text, span: { start: id.start, end: id.end } });
            if (this.peek().type !== ')') this.expect(',');
          }
          this.next();
          return this.lambdaBody(params, span);
        }
        const inner = this.expression(0);
        this.expect(')');
        this.grouped.add(inner);
        return inner;
      }
      case '[':
        return this.array(span);
      case '{':
        return this.object(span);
      case 'if': {
        const cond = this.expression(0);
        this.expect('then');
        const then = this.expression(0);
        this.expect('else');
        const otherwise = this.expression(0);
        return { type: 'If', cond, then, else: otherwise, span: join(span, otherwise.span) };
      }
      case 'let': {
        const bindings: Binding[] = [];
        do {
          const id = this.expect('ident', 'a variable name');
          this.expect('=');
          const value = this.expression(0);
          bindings.push({ name: id.text, nameSpan: { start: id.start, end: id.end }, value });
        } while (this.peek().type === ',' && this.next());
        this.expect('in');
        const body = this.expression(0);
        return { type: 'Let', bindings, body, span: join(span, body.span) };
      }
      case '-':
      case 'not': {
        const operand = this.expression(PREFIX_BP);
        return { type: 'Unary', op: t.type, operand, span: join(span, operand.span) };
      }
      default:
        throw this.unexpected(t, 'an expression');
    }
  }

  // called right after '(' - looks ahead for `ident, ident) =>` without consuming anything
  atLambdaParams(): boolean {
    let i = this.pos;
    if (this.tokens[i].type === ')') return this.tokens[i + 1].type === '=>';
    while (this.tokens[i].type === 'ident') {
      const sep = this.tokens[i + 1].type;
      if (sep === ')') return this.tokens[i + 2].type === '=>';
      if (sep !== ',') return false;
      i += 2;
    }
    return false;
  }

  lambdaBody(params: Param[], start: Span): Node {
    this.expect('=>');
    const body = this.expression(0);
    return { type: 'Lambda', params, body, span: join(start, body.span) };
  }

  array(open: Span): Node {
    const items: ArrayItem[] = [];
    while (this.peek().type !== ']') {
      const t = this.peek();
      if (t.type === '...') {
        this.next();
        const value = this.expression(0);
        items.push({ kind: 'spread', value, span: join(t, value.span) });
      } else {
        items.push({ kind: 'item', value: this.expression(0) });
      }
      if (this.peek().type !== ']') this.expect(',', "',' or ']'");
    }
    const close = this.next();
    return { type: 'Array', items, span: join(open, close) };
  }

  object(open: Span): Node {
    const entries: ObjectEntry[] = [];
    while (this.peek().type !== '}') {
      const t = this.next();
      if (t.type === '...') {
        const value = this.expression(0);
        entries.push({ kind: 'spread', value, span: join(t, value.span) });
      } else if (t.type === '[') {
        const key = this.expression(0);
        this.expect(']');
        this.expect(':');
        entries.push({ kind: 'computed', key, value: this.expression(0) });
      } else if (t.type === 'ident' || t.type === 'str' || isKeywordToken(t)) {
        const key = t.type === 'str' ? (t.value as string) : t.text;
        const keySpan = { start: t.start, end: t.end };
        if (t.type === 'ident' && this.peek().type !== ':') {
          // shorthand {name} == {name: name}
          entries.push({
            kind: 'pair',
            key,
            keySpan,
            value: { type: 'Ident', name: key, span: keySpan },
          });
        } else {
          this.expect(':');
          entries.push({ kind: 'pair', key, keySpan, value: this.expression(0) });
        }
      } else {
        throw this.unexpected(t, 'a key');
      }
      if (this.peek().type !== '}') this.expect(',', "',' or '}'");
    }
    const close = this.next();
    return { type: 'Object', entries, span: join(open, close) };
  }

  postfix(left: Node): Node {
    const t = this.next();
    if (t.type === '(') {
      const args: Node[] = [];
      while (this.peek().type !== ')') {
        args.push(this.expression(0));
        if (this.peek().type !== ')') this.expect(',', "',' or ')'");
      }
      const close = this.next();
      return { type: 'Call', callee: left, args, span: join(left.span, close) };
    }
    let seg: Segment;
    if (t.type === '.') {
      seg = this.fieldAfterDot(t);
    } else if (this.peek().type === '*' && this.tokens[this.pos + 1].type === ']') {
      this.next();
      const close = this.next();
      seg = { kind: 'wildcard', span: join(t, close) };
    } else {
      const index = this.peek().type === ':' ? null : this.expression(0);
      if (this.peek().type === ':') {
        this.next();
        const end = this.peek().type === ']' ? null : this.expression(0);
        const close = this.expect(']');
        seg = { kind: 'slice', start: index, end, span: join(t, close) };
      } else {
        const close = this.expect(']', "']' or ':'");
        seg = { kind: 'index', index: index!, span: join(t, close) };
      }
    }
    if (left.type === 'Path' && !this.grouped.has(left)) {
      return { ...left, segments: [...left.segments, seg], span: join(left.span, seg.span) };
    }
    return { type: 'Path', base: left, segments: [seg], span: join(left.span, seg.span) };
  }

  // the '.' has already been consumed
  fieldAfterDot(dot: Span): Segment {
    const t = this.next();
    if (t.type === 'ident' || isKeywordToken(t)) {
      return { kind: 'field', name: t.text, span: join(dot, t) };
    }
    if (t.type === 'str') {
      return { kind: 'field', name: t.value as string, span: join(dot, t) };
    }
    if (t.type === '*') {
      return { kind: 'wildcard', span: join(dot, t) };
    }
    throw this.unexpected(t, 'a field name');
  }
}

function isKeywordToken(t: Token): boolean {
  return isKeyword(t.type);
}
