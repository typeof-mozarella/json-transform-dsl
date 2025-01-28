# json-transform-dsl

A small expression language for transforming JSON documents. The point is to let users write
their own transformations (webhook payload mapping, report shaping, that kind of thing) without
handing them `eval`, `new Function` or a JS sandbox.

```
.orders
  | filter(o => o.status == "paid")
  | map(o => {id: o.id, total: o.items | map(i => i.qty * i.price) | sum})
```

- hand-written lexer and Pratt parser, every AST node carries a source span
- tree-walking interpreter with a fuel budget and a depth limit, so every program terminates
- only plain JSON data in and out; field access only sees own properties (`.constructor` is just a
  missing field)
- errors come with code frames
- optional static checking against a JSON Schema: unknown fields, wrong types, possibly-null
  values
- a playground (Vite + React + CodeMirror) with inline diagnostics and share links

Docs: [grammar](docs/grammar.md), [semantics](docs/semantics.md), [types](docs/types.md).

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

| export                               | what it does                                                     |
| ------------------------------------ | ---------------------------------------------------------------- |
| `evaluate(src, input, options?)`     | parse and run; throws `DslError`                                 |
| `evaluateWithStats(src, input, options?)` | same, plus how much fuel the program used           |
| `parse(src)` / `run(ast, input, options?)` | the same in two steps, to reuse a parsed program           |
| `check(src, schema?)`                | static diagnostics and the inferred result type, never throws on bad source |
| `formatError(src, e)`, `formatDiagnostic(src, d)` | code frames                                         |
| `print(ast)`                         | back to (normalized) source                                      |
| `BUILTINS`                           | the builtin registry with signatures and one-line docs           |

Options: `fuel` (default 1,000,000), `maxDepth` (default 500), `now` (clock for `now()`, epoch
ms).

## Playground

```
npm install
npm run dev
```

Program on the left, input JSON and an optional JSON Schema on the right. The program is
checked against the schema as you type. "share" puts the whole state into the URL hash
(deflate + base64url), nothing is sent anywhere.

## Language reference

### Input and paths

| syntax                     | meaning                                                      |
| -------------------------- | ------------------------------------------------------------ |
| `.`                        | the input document                                           |
| `.a.b`, `x.a`              | fields; a missing field is `null`, a field of `null` is `null` |
| `."with spaces"`, `.a["k"]` | fields that aren't identifiers                              |
| `.items[0]`, `.items[-1]`  | indices, negative from the end, out of range is `null`       |
| `.items[1:3]`, `.name[:-1]` | slices of arrays and strings                               |
| `.items[*].name`           | wildcard: the rest of the path runs on every element         |
| `.prices.*`                | all values of an object                                      |

`.` always means the input, also inside lambdas. Reading a field of an array is an error (it
suggests `[*]`).

### Values

```
42  1.5e3  "text"  'text'  true  false  null
[1, 2, ...more]                      // arrays, with spread
{id: .id, "full name": n, total, ...extra, [key]: value}
`Order ${.id}: ${length(.items)} items`   // template strings
```

`{total}` is short for `{total: total}`. Computed keys (`[key]: value`) must be strings.

### Operators

| operator                  | notes                                                    |
| ------------------------- | -------------------------------------------------------- |
| `+`                       | numbers, or two strings, or two arrays; no coercion      |
| `-` `*` `/` `%`           | numbers; dividing by zero is an error                    |
| `==` `!=`                 | deep equality                                            |
| `<` `<=` `>` `>=`         | two numbers or two strings                               |
| `and` `or` `not`          | `null` and `false` are falsy, everything else is truthy  |
| `a ?? b`                  | `b` when `a` is `null`                                   |
| `x \| f(a)`               | pipe: same as `f(x, a)`                                  |

`"a" + 1` is an error; use `to_string`. Precedence is in [docs/grammar.md](docs/grammar.md).

### Bindings, functions, conditionals

```
let rate = 0.2, net = .price in net * (1 + rate)

x => x * 2
(acc, x) => acc + x

if .stock > 0 then "in stock" else "sold out"
```

Lambdas are closures; there's no recursion by name. Builtins are values too:
`map(.tags, upper)`.

Comments start with `//`.

### Builtins

Callbacks get `(item, index)`; `reduce` passes `(acc, item, index)`.

#### Arrays

| builtin | |
| --- | --- |
| `map(xs, f)` | f(item, index) for every item |
| `filter(xs, f)` | items where f(item, index) is truthy |
| `reduce(xs, f, init)` | folds with f(acc, item, index), starting from init |
| `find(xs, f)` | first item where f(item, index) is truthy, or null |
| `any(xs, f?)` | true if any item (or f(item)) is truthy |
| `all(xs, f?)` | true if every item (or f(item)) is truthy |
| `first(xs)` | first item or null |
| `last(xs)` | last item or null |
| `reverse(v)` | reverses an array or a string |
| `slice(v, start, end?)` | part of an array or string; negative indices count from the end |
| `compact(xs)` | drops nulls |
| `unique(xs)` | drops duplicates (deep equality), keeps the first one |
| `flatten(xs, depth?)` | flattens nested arrays, one level by default |
| `sort(xs)` | sorts an array of numbers or of strings |
| `sort_by(xs, f, order?)` | stable sort by f(item): numbers, strings or arrays of those; order is "asc" or "desc" |
| `group_by(xs, f)` | object of arrays keyed by f(item) |
| `range(a, b?, step?)` | range(n) is 0..n-1, range(a, b, step) counts from a up to b (exclusive) |

#### Numbers

| builtin | |
| --- | --- |
| `sum(xs)` | sum of numbers, nulls skipped |
| `min(xs)` | smallest number, null for an empty array |
| `max(xs)` | largest number, null for an empty array |
| `avg(xs)` | mean, null for an empty array |
| `round(x, digits?)` | rounds half up to digits decimals |
| `floor(x)` | rounds down |
| `ceil(x)` | rounds up |
| `abs(x)` | absolute value |

#### Objects

| builtin | |
| --- | --- |
| `keys(o)` | own keys in insertion order |
| `values(o)` | own values in insertion order |
| `entries(o)` | [{key, value}, ...] |
| `from_entries(xs)` | object from [key, value] pairs or {key, value} objects |
| `has(o, key)` | own key test |
| `merge(...objects)` | shallow merge, later keys win, nulls skipped |
| `pick(o, keys)` | only the given keys |
| `omit(o, keys)` | everything but the given keys |

#### Strings

| builtin | |
| --- | --- |
| `length(v)` | length of a string or array, number of keys of an object |
| `upper(s)` | upper case |
| `lower(s)` | lower case |
| `trim(s)` | strips leading and trailing whitespace |
| `split(s, sep)` | splits on a literal separator; "" splits into characters |
| `join(xs, sep)` | joins strings and numbers with sep |
| `replace(s, from, to)` | replaces every occurrence of the literal text from |
| `starts_with(s, prefix)` | prefix test |
| `ends_with(s, suffix)` | suffix test |
| `contains(hay, needle)` | substring test for strings, deep equality for arrays |
| `pad_start(s, len, fill?)` | pads on the left up to len characters |
| `pad_end(s, len, fill?)` | pads on the right up to len characters |
| `to_string(v)` | strings as they are, everything else as JSON |
| `to_number(v)` | parses a JSON number, null if the string isn't one |

#### Dates

| builtin | |
| --- | --- |
| `parse_date(s)` | normalized ISO string, or null if s isn't a valid ISO date |
| `now()` | current time as an ISO timestamp |
| `date_add(d, amount, unit)` | adds whole years, months, weeks, days, hours, minutes, seconds or milliseconds |
| `date_diff(from, to, unit)` | whole units between two dates, truncated toward zero |
| `date_format(d, pattern)` | YYYY YY MMMM MMM MM M DD D dddd ddd HH H mm ss SSS; [text] is literal |
| `date_part(d, part)` | year, month, day, hour, minute, second, millisecond or weekday (Monday = 1) |
| `date_trunc(d, unit)` | start of the year, month, ISO week (Monday), day, hour, minute or second |
| `iso_week(d)` | ISO 8601 week number, 1-53 |
| `to_epoch_ms(d)` | milliseconds since 1970-01-01T00:00:00Z |
| `from_epoch_ms(ms)` | ISO timestamp from epoch milliseconds |

#### Other

| builtin | |
| --- | --- |
| `type(v)` | "null", "boolean", "number", "string", "array", "object" or "function" |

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

## What "safe" means here

- no `eval`, no `Function`, no dynamic property access on host objects: the interpreter is a
  `switch` over the AST and values are plain data
- input has to be plain JSON (checked up front), output is plain JSON (checked at the end)
- field reads use `Object.hasOwn`, object construction uses `defineProperty`, so
  `__proto__`/`constructor` are just keys
- every program stops: fuel is charged per node and for every element or character a builtin
  produces, nesting is limited, and the parser refuses absurd nesting
- no regexes in the stdlib (`replace` and `split` are literal), so no catastrophic
  backtracking
- the only error that escapes is `DslError`; property tests with fast-check hammer on this

It doesn't limit wall-clock time directly: a program's cost is bounded by its fuel, so pick a
budget that fits your latency.

## Development

```
npm install
npm test               # vitest, including property tests
npm run test:coverage
npm run lint
npm run typecheck
npm run build          # library to dist/, playground to playground/dist/
```

## License

MIT
