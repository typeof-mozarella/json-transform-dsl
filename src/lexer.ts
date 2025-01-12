import { DslError } from './errors.js';

export const KEYWORDS = [
  'let',
  'in',
  'if',
  'then',
  'else',
  'and',
  'or',
  'not',
  'true',
  'false',
  'null',
] as const;

export type Keyword = (typeof KEYWORDS)[number];

export type Punct =
  | '.'
  | '...'
  | '['
  | ']'
  | '('
  | ')'
  | '{'
  | '}'
  | ','
  | ':'
  | '|'
  | '=>'
  | '='
  | '=='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'
  | '??';

export type TokenType = 'num' | 'str' | 'template' | 'ident' | 'eof' | Keyword | Punct;

// a piece of a `template ${string}`: literal text, or the source range of an interpolation
export type TemplatePart =
  | { kind: 'text'; value: string }
  | { kind: 'expr'; start: number; end: number };

export interface Token {
  type: TokenType;
  // raw source text of the token
  text: string;
  // decoded value for strings and numbers
  value?: string | number;
  parts?: TemplatePart[];
  start: number;
  end: number;
}

const PUNCT3 = ['...'];
const PUNCT2 = ['=>', '==', '!=', '<=', '>=', '??'];
const PUNCT1 = '.[](){},:|=<>+-*/%';

const keywordSet = new Set<string>(KEYWORDS);

const ESCAPES: Record<string, string> = {
  '"': '"',
  "'": "'",
  '`': '`',
  $: '$',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
};

function isDigit(c: string | undefined): boolean {
  return c !== undefined && c >= '0' && c <= '9';
}

function isHex(c: string | undefined): boolean {
  return c !== undefined && /^[0-9a-fA-F]$/.test(c);
}

function isIdentStart(c: string | undefined): boolean {
  return c !== undefined && ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_');
}

function isIdentPart(c: string | undefined): boolean {
  return isIdentStart(c) || isDigit(c);
}

export function isIdentifier(s: string): boolean {
  if (!isIdentStart(s[0])) return false;
  for (let i = 1; i < s.length; i++) if (!isIdentPart(s[i])) return false;
  return true;
}

export function isKeyword(s: string): s is Keyword {
  return keywordSet.has(s);
}

// Tokenizes src[from, to). Offsets in the tokens are always offsets into the whole src, which
// is what lets template interpolations be parsed in place.
export function tokenize(src: string, from = 0, to = src.length): Token[] {
  const out: Token[] = [];
  let i = from;
  for (;;) {
    const tok = lexToken(src, i, to);
    out.push(tok);
    if (tok.type === 'eof') return out;
    i = tok.end;
  }
}

function fail(msg: string, start: number, end = start + 1): never {
  throw new DslError('syntax', msg, { start, end });
}

// reads one escape sequence at src[i] (the backslash), returns [decoded, length]
function escape(src: string, i: number, to: number): [string, number] {
  const esc = i + 1 < to ? src[i + 1] : undefined;
  if (esc === 'u') {
    const hex = src.slice(i + 2, Math.min(i + 6, to));
    if (hex.length < 4 || ![...hex].every(isHex)) fail('bad \\u escape', i, i + 2 + hex.length);
    return [String.fromCharCode(parseInt(hex, 16)), 6];
  }
  if (esc !== undefined && esc in ESCAPES) return [ESCAPES[esc], 2];
  return fail(`unknown escape '\\${esc ?? ''}'`, i, i + 2);
}

// finds the '}' closing an interpolation that starts at i, by lexing what's inside
function closingBrace(src: string, i: number, to: number, open: number): number {
  let depth = 0;
  for (;;) {
    const tok = lexToken(src, i, to);
    if (tok.type === 'eof') fail('unterminated ${ in template', open, open + 2);
    if (tok.type === '{') depth++;
    if (tok.type === '}') {
      if (depth === 0) return tok.start;
      depth--;
    }
    i = tok.end;
  }
}

function lexToken(src: string, i: number, to: number): Token {
  // whitespace and // comments
  while (i < to) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
    } else if (c === '/' && i + 1 < to && src[i + 1] === '/') {
      while (i < to && src[i] !== '\n') i++;
    } else {
      break;
    }
  }
  if (i >= to) return { type: 'eof', text: '', start: i, end: i };

  const start = i;
  const c = src[i];
  const at = (j: number) => (j < to ? src[j] : undefined);

  if (isDigit(c)) {
    while (isDigit(at(i))) i++;
    if (at(i) === '.' && isDigit(at(i + 1))) {
      i++;
      while (isDigit(at(i))) i++;
    }
    if (at(i) === 'e' || at(i) === 'E') {
      let j = i + 1;
      if (at(j) === '+' || at(j) === '-') j++;
      if (!isDigit(at(j))) fail('malformed number exponent', start, j);
      i = j;
      while (isDigit(at(i))) i++;
    }
    const text = src.slice(start, i);
    return { type: 'num', text, value: Number(text), start, end: i };
  }

  if (isIdentStart(c)) {
    while (isIdentPart(at(i))) i++;
    const text = src.slice(start, i);
    return { type: isKeyword(text) ? text : 'ident', text, start, end: i };
  }

  if (c === '"' || c === "'") {
    let value = '';
    i++;
    for (;;) {
      if (i >= to || src[i] === '\n') fail('unterminated string', start, i);
      const ch = src[i];
      if (ch === c) {
        i++;
        break;
      }
      if (ch === '\\') {
        const [decoded, len] = escape(src, i, to);
        value += decoded;
        i += len;
        continue;
      }
      value += ch;
      i++;
    }
    return { type: 'str', text: src.slice(start, i), value, start, end: i };
  }

  if (c === '`') {
    const parts: TemplatePart[] = [];
    let text = '';
    i++;
    for (;;) {
      if (i >= to) fail('unterminated template', start, i);
      const ch = src[i];
      if (ch === '`') {
        i++;
        break;
      }
      if (ch === '\\') {
        const [decoded, len] = escape(src, i, to);
        text += decoded;
        i += len;
      } else if (ch === '$' && at(i + 1) === '{') {
        if (text) parts.push({ kind: 'text', value: text });
        text = '';
        const close = closingBrace(src, i + 2, to, i);
        parts.push({ kind: 'expr', start: i + 2, end: close });
        i = close + 1;
      } else {
        // templates may span lines
        text += ch;
        i++;
      }
    }
    if (text) parts.push({ kind: 'text', value: text });
    return { type: 'template', text: src.slice(start, i), parts, start, end: i };
  }

  for (const op of [...PUNCT3, ...PUNCT2]) {
    if (src.startsWith(op, i) && i + op.length <= to) {
      return { type: op as Punct, text: op, start, end: i + op.length };
    }
  }
  if (PUNCT1.includes(c)) return { type: c as Punct, text: c, start, end: i + 1 };
  return fail(`unexpected character '${c}'`, start);
}
