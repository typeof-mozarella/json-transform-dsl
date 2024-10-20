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

export type TokenType = 'num' | 'str' | 'ident' | 'eof' | Keyword | Punct;

export interface Token {
  type: TokenType;
  // raw source text of the token
  text: string;
  // decoded value for strings and numbers
  value?: string | number;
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

export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;

  const fail = (msg: string, start: number, end = start + 1): never => {
    throw new DslError('syntax', msg, { start, end });
  };

  while (true) {
    // whitespace and // comments
    while (i < src.length) {
      const c = src[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
        i++;
      } else if (c === '/' && src[i + 1] === '/') {
        while (i < src.length && src[i] !== '\n') i++;
      } else {
        break;
      }
    }
    if (i >= src.length) break;

    const start = i;
    const c = src[i];

    if (isDigit(c)) {
      while (isDigit(src[i])) i++;
      if (src[i] === '.' && isDigit(src[i + 1])) {
        i++;
        while (isDigit(src[i])) i++;
      }
      if (src[i] === 'e' || src[i] === 'E') {
        let j = i + 1;
        if (src[j] === '+' || src[j] === '-') j++;
        if (!isDigit(src[j])) fail('malformed number exponent', start, j);
        i = j;
        while (isDigit(src[i])) i++;
      }
      const text = src.slice(start, i);
      out.push({ type: 'num', text, value: Number(text), start, end: i });
      continue;
    }

    if (isIdentStart(c)) {
      while (isIdentPart(src[i])) i++;
      const text = src.slice(start, i);
      out.push({ type: isKeyword(text) ? text : 'ident', text, start, end: i });
      continue;
    }

    if (c === '"' || c === "'") {
      const quote = c;
      let value = '';
      i++;
      while (true) {
        if (i >= src.length || src[i] === '\n') fail('unterminated string', start, i);
        const ch = src[i];
        if (ch === quote) {
          i++;
          break;
        }
        if (ch === '\\') {
          const esc = src[i + 1];
          if (esc === 'u') {
            const hex = src.slice(i + 2, i + 6);
            if (hex.length < 4 || ![...hex].every(isHex))
              fail('bad \\u escape', i, i + 2 + hex.length);
            value += String.fromCharCode(parseInt(hex, 16));
            i += 6;
          } else if (esc !== undefined && esc in ESCAPES) {
            value += ESCAPES[esc];
            i += 2;
          } else {
            fail(`unknown escape '\\${esc ?? ''}'`, i, i + 2);
          }
          continue;
        }
        value += ch;
        i++;
      }
      out.push({ type: 'str', text: src.slice(start, i), value, start, end: i });
      continue;
    }

    const three = src.slice(i, i + 3);
    if (PUNCT3.includes(three)) {
      i += 3;
      out.push({ type: three as Punct, text: three, start, end: i });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (PUNCT2.includes(two)) {
      i += 2;
      out.push({ type: two as Punct, text: two, start, end: i });
      continue;
    }
    if (PUNCT1.includes(c)) {
      i++;
      out.push({ type: c as Punct, text: c, start, end: i });
      continue;
    }
    fail(`unexpected character '${c}'`, start);
  }

  out.push({ type: 'eof', text: '', start: i, end: i });
  return out;
}
