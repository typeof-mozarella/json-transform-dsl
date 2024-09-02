import { DslError } from "./errors.js";

export type TokenType =
  | "num"
  | "str"
  | "ident"
  | "eof"
  | "."
  | "["
  | "]"
  | "("
  | ")"
  | "{"
  | "}"
  | ","
  | ":"
  | "|"
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "<"
  | ">"
  | "=";

export interface Token {
  type: TokenType;
  text: string;
  start: number;
  end: number;
}

const SINGLE = ".[](){},:|+-*/%<>=";

function isDigit(c: string | undefined): boolean {
  return c !== undefined && c >= "0" && c <= "9";
}

function isIdentStart(c: string | undefined): boolean {
  return c !== undefined && ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_");
}

function isIdentPart(c: string | undefined): boolean {
  return isIdentStart(c) || isDigit(c);
}

export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
      continue;
    }
    const start = i;
    if (isDigit(c)) {
      while (isDigit(src[i])) i++;
      if (src[i] === "." && isDigit(src[i + 1])) {
        i++;
        while (isDigit(src[i])) i++;
      }
      out.push({ type: "num", text: src.slice(start, i), start, end: i });
      continue;
    }
    if (isIdentStart(c)) {
      while (isIdentPart(src[i])) i++;
      out.push({ type: "ident", text: src.slice(start, i), start, end: i });
      continue;
    }
    if (c === '"') {
      i++;
      while (i < src.length && src[i] !== '"') i++;
      if (i >= src.length) throw new DslError("syntax", "unterminated string", { start, end: i });
      i++;
      out.push({ type: "str", text: src.slice(start, i), start, end: i });
      continue;
    }
    if (SINGLE.includes(c)) {
      i++;
      out.push({ type: c as TokenType, text: c, start, end: i });
      continue;
    }
    throw new DslError("syntax", `unexpected character '${c}'`, { start, end: start + 1 });
  }
  out.push({ type: "eof", text: "", start: i, end: i });
  return out;
}
