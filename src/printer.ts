import type { BinaryOp, Node, Segment } from './ast.js';
import { isIdentifier } from './lexer.js';

// Turns an AST back into source. Output is normalized (spacing, quotes, parens only where
// needed), so print(parse(print(ast))) === print(ast).

const BINARY_PREC: Record<BinaryOp, number> = {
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

const PIPE_PREC = 10;
const UNARY_PREC = 90;
const ATOM_PREC = 100;

function prec(node: Node): number {
  switch (node.type) {
    case 'Pipe':
      return PIPE_PREC;
    case 'Binary':
      return BINARY_PREC[node.op];
    case 'Unary':
      return UNARY_PREC;
    // these extend as far right as they can, so they always need parens inside operators
    case 'If':
    case 'Let':
    case 'Lambda':
      return 0;
    default:
      return ATOM_PREC;
  }
}

function wrap(node: Node, min: number): string {
  const s = print(node);
  return prec(node) < min ? `(${s})` : s;
}

function key(name: string): string {
  return isIdentifier(name) ? name : JSON.stringify(name);
}

function segment(seg: Segment): string {
  switch (seg.kind) {
    case 'field':
      return `.${key(seg.name)}`;
    case 'index':
      return `[${print(seg.index)}]`;
    case 'wildcard':
      return '[*]';
    case 'slice':
      return `[${seg.start ? print(seg.start) : ''}:${seg.end ? print(seg.end) : ''}]`;
  }
}

export function print(node: Node): string {
  switch (node.type) {
    case 'Literal':
      return typeof node.value === 'string' ? JSON.stringify(node.value) : String(node.value);
    case 'Input':
      return '.';
    case 'Ident':
      return node.name;
    case 'Path': {
      const segs = node.segments.map(segment).join('');
      if (node.base.type === 'Input') {
        return node.segments[0].kind === 'field' ? segs : `.${segs}`;
      }
      // a path base needs parens too, otherwise the two paths would merge
      const base =
        node.base.type === 'Path' || prec(node.base) < ATOM_PREC
          ? `(${print(node.base)})`
          : print(node.base);
      return base + segs;
    }
    case 'Call':
      return `${wrap(node.callee, ATOM_PREC)}(${node.args.map(print).join(', ')})`;
    case 'Unary':
      return node.op === 'not'
        ? `not ${wrap(node.operand, UNARY_PREC)}`
        : `-${wrap(node.operand, UNARY_PREC)}`;
    // everything is left associative, so a right operand at the same level needs parens:
    // a - (b - c) must not come out as a - b - c
    case 'Binary': {
      const p = BINARY_PREC[node.op];
      return `${wrap(node.left, p)} ${node.op} ${wrap(node.right, p + 1)}`;
    }
    case 'Pipe':
      return `${wrap(node.left, PIPE_PREC)} | ${wrap(node.right, PIPE_PREC + 1)}`;
    case 'If':
      return `if ${print(node.cond)} then ${print(node.then)} else ${print(node.else)}`;
    case 'Let': {
      const bindings = node.bindings.map((b) => `${b.name} = ${print(b.value)}`).join(', ');
      return `let ${bindings} in ${print(node.body)}`;
    }
    case 'Lambda': {
      const params =
        node.params.length === 1
          ? node.params[0].name
          : `(${node.params.map((p) => p.name).join(', ')})`;
      return `${params} => ${print(node.body)}`;
    }
    case 'Array':
      return `[${node.items
        .map((i) => (i.kind === 'spread' ? `...${print(i.value)}` : print(i.value)))
        .join(', ')}]`;
    case 'Template':
      return `\`${node.parts
        .map((p) =>
          typeof p === 'string'
            ? p.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${')
            : `\${${print(p)}}`,
        )
        .join('')}\``;
    case 'Object': {
      const entries = node.entries.map((e) => {
        switch (e.kind) {
          case 'pair':
            return `${key(e.key)}: ${print(e.value)}`;
          case 'computed':
            return `[${print(e.key)}]: ${print(e.value)}`;
          case 'spread':
            return `...${print(e.value)}`;
        }
      });
      return entries.length ? `{${entries.join(', ')}}` : '{}';
    }
  }
}
