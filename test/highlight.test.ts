import { StringStream, type StreamParser } from '@codemirror/language';
import { describe, expect, it } from 'vitest';
import { dslTokens, jsonTokens } from '../playground/src/language.js';

function tokens(parser: StreamParser<unknown>, line: string): string[] {
  const stream = new StringStream(line, 2, 2);
  const state = parser.startState?.(2) ?? null;
  const out: string[] = [];
  while (!stream.eol()) {
    stream.start = stream.pos;
    const style = parser.token(stream, state);
    if (style) out.push(`${style}:${stream.current()}`);
  }
  return out;
}

describe('highlighting', () => {
  it('tokenizes the dsl', () => {
    expect(tokens(dslTokens, 'let n = .items | map(x => x.qty) in n // hi')).toEqual([
      'keyword:let',
      'variableName:n',
      'operator:=',
      'propertyName:.items',
      'operator:|',
      'variableName.standard:map',
      'variableName:x',
      'operator:=>',
      'variableName:x',
      'propertyName:.qty',
      'keyword:in',
      'variableName:n',
      'comment:// hi',
    ]);
  });

  it('handles strings, numbers and atoms', () => {
    expect(tokens(dslTokens, '"a\\"b" 1.5e3 null ?? \'x')).toEqual([
      'string:"a\\"b"',
      'number:1.5e3',
      'atom:null',
      'operator:??',
      "string:'x",
    ]);
  });

  it('treats a template as one token', () => {
    expect(tokens(dslTokens, '`a ${x} b` + 1')).toEqual([
      'string.special:`a ${x} b`',
      'operator:+',
      'number:1',
    ]);
  });

  it('tells json keys from values', () => {
    expect(tokens(jsonTokens, '{"a": "b", "n": -1.5, "ok": true}')).toEqual([
      'propertyName:"a"',
      'string:"b"',
      'propertyName:"n"',
      'number:-1.5',
      'propertyName:"ok"',
      'atom:true',
    ]);
  });
});
