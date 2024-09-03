import { describe, expect, it } from "vitest";
import { tokenize } from "../src/lexer.js";
import { DslError } from "../src/errors.js";

const types = (src: string) => tokenize(src).map((t) => t.type);

describe("lexer", () => {
  it("handles an empty source", () => {
    expect(types("")).toEqual(["eof"]);
    expect(types("   \n\t")).toEqual(["eof"]);
  });

  it("reads numbers", () => {
    const toks = tokenize("0 12 3.25 1e3 2E-2 7e+1");
    expect(toks.slice(0, -1).map((t) => t.value)).toEqual([0, 12, 3.25, 1000, 0.02, 70]);
  });

  it("does not eat a dot after an integer", () => {
    expect(types("1.foo")).toEqual(["num", ".", "ident", "eof"]);
  });

  it("rejects a bad exponent", () => {
    expect(() => tokenize("1e")).toThrow(DslError);
  });

  it("separates keywords from identifiers", () => {
    expect(types("let x in if then else and or not true false null lettuce")).toEqual([
      "let",
      "ident",
      "in",
      "if",
      "then",
      "else",
      "and",
      "or",
      "not",
      "true",
      "false",
      "null",
      "ident",
      "eof",
    ]);
  });

  it("decodes string escapes", () => {
    const [tok] = tokenize('"a\\"b\\n\\u0041\\\\"');
    expect(tok.type).toBe("str");
    expect(tok.value).toBe('a"b\nA\\');
  });

  it("supports single quotes", () => {
    expect(tokenize("'it\\'s'")[0].value).toBe("it's");
  });

  it("reports unterminated strings", () => {
    expect(() => tokenize('"abc')).toThrow(/unterminated string/);
    expect(() => tokenize('"abc\ndef"')).toThrow(/unterminated string/);
  });

  it("prefers longer operators", () => {
    expect(types("a => b == c != d <= e >= f ?? g ...h")).toEqual([
      "ident",
      "=>",
      "ident",
      "==",
      "ident",
      "!=",
      "ident",
      "<=",
      "ident",
      ">=",
      "ident",
      "??",
      "ident",
      "...",
      "ident",
      "eof",
    ]);
  });

  it("skips line comments", () => {
    expect(types("1 // one\n+ 2 // two")).toEqual(["num", "+", "num", "eof"]);
  });

  it("keeps a lone slash as division", () => {
    expect(types("4 / 2")).toEqual(["num", "/", "num", "eof"]);
  });

  it("tracks offsets", () => {
    const toks = tokenize("  .foo");
    expect(toks[0]).toMatchObject({ type: ".", start: 2, end: 3 });
    expect(toks[1]).toMatchObject({ type: "ident", text: "foo", start: 3, end: 6 });
  });

  it("points at unexpected characters", () => {
    try {
      tokenize("1 + @");
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DslError);
      expect((e as DslError).span).toEqual({ start: 4, end: 5 });
    }
  });
});
