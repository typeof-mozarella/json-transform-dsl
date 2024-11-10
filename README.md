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
- optional static checking against a JSON Schema: unknown fields, wrong types, possibly-null
  values

## Usage

```ts
import { evaluate, formatError } from 'json-transform-dsl';

const src = '.users | filter(u => u.active) | map(u => u.email)';
try {
  const emails = evaluate(src, input, { fuel: 100_000 });
} catch (e) {
  console.error(formatError(src, e));
}
```

## Static checks

Give `check` a JSON Schema for the input and it tells you what will go wrong before anything
runs:

```ts
import { check, formatDiagnostic } from 'json-transform-dsl';

const src = '.items | map(i => i.price * i.qyt)';
for (const d of check(src, orderSchema).diagnostics) {
  console.log(formatDiagnostic(src, d));
}
```

```
warning: field 'qyt' is not declared in the schema
 --> 1:30
  |
1 | .items | map(i => i.price * i.qyt)
  |                              ^^^^
  = hint: did you mean 'qty'?
```

See [docs/types.md](docs/types.md) for the supported schema subset and the full list of checks.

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
sort_by group_by range sum min max avg round floor ceil abs keys values entries from_entries has
merge pick omit length upper lower trim split join replace starts_with ends_with contains
pad_start pad_end to_string to_number type parse_date now date_add date_diff date_format
date_part to_epoch_ms from_epoch_ms`.

## Development

```
npm install
npm test
```
