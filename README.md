# json-transform-dsl

A small expression language for transforming JSON documents. The point is to let users write
their own transformations (webhook payload mapping, report shaping, that kind of thing) without
handing them `eval`, `new Function` or a JS sandbox.

```
.orders
  | filter(o => o.status == "paid")
  | map(o => {id: o.id, total: o.items[*].price | sum})
```

- hand-written lexer and Pratt parser, every AST node carries a source span
- tree-walking interpreter with a fuel budget and a depth limit, so every program terminates
- only plain JSON data in and out; field access only sees own properties (`.constructor` is just a
  missing field)
- errors come with code frames

## Usage

```ts
import { evaluate, formatError } from "json-transform-dsl";

const src = '.users | filter(u => u.active) | map(u => u.email)';
try {
  const emails = evaluate(src, input, { fuel: 100_000 });
} catch (e) {
  console.error(formatError(src, e));
}
```

## The language, briefly

| syntax                         | meaning                                              |
| ------------------------------ | ---------------------------------------------------- |
| `.`                            | the input document                                   |
| `.a.b[0]`, `.a["key"]`, `.a[-1]` | paths; missing fields and indices give `null`      |
| `.items[*].name`, `.obj.*`     | wildcards; the rest of the path runs on each element |
| `let x = 1, y = x + 1 in y`    | bindings                                             |
| `x => x + 1`, `(a, b) => a`    | lambdas                                              |
| `xs \| map(x => x * 2)`        | pipe: the left side becomes the first argument       |
| `if c then a else b`           | conditional (`null` and `false` are falsy)           |
| `a ?? b`                       | `b` when `a` is null                                 |
| `[1, ...xs]`, `{a, b: 1, ...o}` | array and object construction                       |

Operators don't coerce: `"a" + 1` is an error, use `to_string`.

Builtins: `map filter reduce find any all first last reverse slice compact unique flatten sort
range sum min max avg round floor ceil abs keys values entries from_entries has merge pick omit
length upper lower trim split join replace starts_with ends_with contains pad_start pad_end
to_string to_number type`.

## Development

```
npm install
npm test
```
