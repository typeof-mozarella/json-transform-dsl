import { StreamLanguage, type StreamParser } from '@codemirror/language';
import { BUILTINS } from '../../src/index.js';

// Token-level highlighting only; the real parser is too strict to run on half-typed code.

const KEYWORDS = new Set(['let', 'in', 'if', 'then', 'else', 'and', 'or', 'not']);
const ATOMS = new Set(['true', 'false', 'null']);

export const dslTokens: StreamParser<unknown> = {
  name: 'json-transform-dsl',
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'(?:[^'\\]|\\.)*'?/)) return 'string';
    // templates as one token, interpolations included; good enough for a single line
    if (stream.match(/^`(?:[^`\\]|\\.)*`?/)) return 'string.special';
    if (stream.match(/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/)) return 'number';
    // .field right after a dot
    if (stream.match(/^\.[A-Za-z_][A-Za-z0-9_]*/)) return 'propertyName';
    const word = stream.match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (word && typeof word === 'object') {
      const w = word[0];
      if (KEYWORDS.has(w)) return 'keyword';
      if (ATOMS.has(w)) return 'atom';
      if (BUILTINS.has(w)) return 'variableName.standard';
      return 'variableName';
    }
    if (stream.match(/^(?:=>|==|!=|<=|>=|\?\?|\.\.\.|[|+\-*/%<>=])/)) return 'operator';
    stream.next();
    return null;
  },
  languageData: {
    commentTokens: { line: '//' },
  },
};

export const dslLanguage = StreamLanguage.define(dslTokens);

export const jsonTokens: StreamParser<unknown> = {
  name: 'json',
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) {
      // a string followed by a colon is a key
      return stream.match(/^\s*:/, false) ? 'propertyName' : 'string';
    }
    if (stream.match(/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/)) return 'number';
    if (stream.match(/^(?:true|false|null)\b/)) return 'atom';
    stream.next();
    return null;
  },
};

export const jsonLanguage = StreamLanguage.define(jsonTokens);
