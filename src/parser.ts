import { DslError, type Span } from "./errors.js";
import { tokenize, type Token, type TokenType } from "./lexer.js";
import type { BinaryOp, Node } from "./ast.js";

// binding powers, higher binds tighter
const INFIX: Partial<Record<TokenType, number>> = {
  "|": 10,
  "??": 20,
  or: 30,
  and: 40,
  "==": 50,
  "!=": 50,
  "<": 60,
  "<=": 60,
  ">": 60,
  ">=": 60,
  "+": 70,
  "-": 70,
  "*": 80,
  "/": 80,
  "%": 80,
};

const PREFIX_BP = 90;

function join(a: Span, b: Span): Span {
  return { start: a.start, end: b.end };
}

export function parse(src: string): Node {
  const p = new Parser(tokenize(src));
  const node = p.expression(0);
  p.expect("eof", "end of input");
  return node;
}

class Parser {
  private pos = 0;

  constructor(private readonly tokens: Token[]) {}

  peek(): Token {
    return this.tokens[this.pos];
  }

  next(): Token {
    const t = this.tokens[this.pos];
    if (t.type !== "eof") this.pos++;
    return t;
  }

  expect(type: TokenType, what = `'${type}'`): Token {
    const t = this.peek();
    if (t.type !== type) throw this.unexpected(t, what);
    return this.next();
  }

  unexpected(t: Token, expected: string): DslError {
    const found = t.type === "eof" ? "end of input" : `'${t.text}'`;
    return new DslError("syntax", `expected ${expected}, found ${found}`, {
      start: t.start,
      end: Math.max(t.end, t.start + 1),
    });
  }

  expression(minBp: number): Node {
    let left = this.prefix();
    while (true) {
      const t = this.peek();
      const bp = INFIX[t.type];
      if (bp === undefined || bp <= minBp) break;
      this.next();
      const right = this.expression(bp);
      const span = join(left.span, right.span);
      left =
        t.type === "|"
          ? { type: "Pipe", left, right, span }
          : { type: "Binary", op: t.type as BinaryOp, left, right, span };
    }
    return left;
  }

  prefix(): Node {
    const t = this.next();
    const span = { start: t.start, end: t.end };
    switch (t.type) {
      case "num":
      case "str":
        return { type: "Literal", value: t.value!, span };
      case "true":
        return { type: "Literal", value: true, span };
      case "false":
        return { type: "Literal", value: false, span };
      case "null":
        return { type: "Literal", value: null, span };
      case "ident":
        return { type: "Ident", name: t.text, span };
      case "(": {
        const inner = this.expression(0);
        this.expect(")");
        return inner;
      }
      case "-":
      case "not": {
        const operand = this.expression(PREFIX_BP);
        return { type: "Unary", op: t.type, operand, span: join(span, operand.span) };
      }
      default:
        throw this.unexpected(t, "an expression");
    }
  }
}
