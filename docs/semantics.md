# Semantics

How programs evaluate. The reference implementation is `src/interpreter.ts`; where this
document and the code disagree, the code wins and this file has a bug.

## Values

Programs see plain JSON values: `null`, booleans, numbers, strings, arrays and objects, plus
functions (lambdas and builtins) which can be passed around but never end up in the output.

The input is checked before anything runs. It has to be plain data: objects whose prototype
is `Object.prototype` or `null`, arrays, finite numbers, no getters/setters. Anything else is
rejected with `input is not plain JSON: $.path ...`. The output is checked the same way; a
function inside the result is an error.

**Truthiness.** `null` and `false` are falsy, everything else is truthy, including `0`, `""`
and `[]`. This applies to `if`, `and`, `or`, `not`, `filter`, `find`, `any` and `all`. `and`
and `or` short-circuit and always return a boolean.

## Paths and wildcards

`.` is the input everywhere in a program, including inside lambdas. Paths start from the input
(`.a.b`), from a variable (`x.a`) or from any expression in parentheses (`(f(x)).a`).

| step on      | null   | object                    | array                     | string        | other |
| ------------ | ------ | ------------------------- | ------------------------- | ------------- | ----- |
| `.name`      | `null` | own field or `null`       | error, hint `[*].name`    | error         | error |
| `[n]` number | `null` | error                     | element or `null`         | char or `null` | error |
| `["k"]`      | `null` | same as `.k`              | error                     | error         | error |
| `[*]`, `.*`  | nothing | all values               | all elements              | error         | error |

Negative indices count from the end: `.items[-1]` is the last item. Indices have to be
integers.

Slices work on arrays and strings like JS `slice`: `.items[1:3]`, `.items[2:]`, `.name[:-1]`.
Either bound can be left out, bounds are integers, a slice of `null` is `null`.

Only **own** properties are visible. `.constructor`, `.__proto__`, `.toString` are ordinary
field names: they read whatever the data has under that key, usually `null`.

After a wildcard the rest of the path runs on every element and the result is an array (a
*projection*):

```
.orders[*].id                 // [1, 2, 3]
.orders[*].items[*].sku       // every sku of every order, flattened into one array
.prices.*                     // all values of an object
```

Nested wildcards flatten. Missing fields inside a projection give `null` entries, they are not
dropped (`compact` drops them). Parentheses stop a projection: `(.orders[*]).id` is an error
because it reads `id` from the array.

## Operators

Nothing is coerced.

| operator              | operands                                         | result                     |
| --------------------- | ------------------------------------------------ | -------------------------- |
| `+`                   | two numbers, two strings or two arrays           | sum / concatenation        |
| `-` `*` `/` `%`       | two numbers                                      | number                     |
| `<` `<=` `>` `>=`     | two numbers or two strings (UTF-16 code unit order) | boolean                 |
| `==` `!=`             | anything                                         | deep equality              |
| `and` `or`            | anything                                         | boolean, short-circuits    |
| `not`                 | anything                                         | boolean                    |
| `-x`                  | number                                           | number                     |
| `a ?? b`              | anything                                         | `a` unless it is `null`    |

Division or modulo by zero is an error, and so is any arithmetic result that isn't a finite
number. Deep equality compares arrays element by element and objects by their own keys,
ignoring key order. Functions are only equal to themselves.

## Templates

`` `Hello ${.name}, you have ${length(.items)} items` `` evaluates each interpolation and
converts it the way `to_string` does: strings as they are, numbers, booleans and `null` as
their JSON text, arrays and objects as compact JSON. A function is an error. The result is
charged to fuel by its length. The checker warns when an interpolated value can be `null`,
since that prints as the text `null`.

## Bindings and functions

`let a = 1, b = a + 1 in ...` binds left to right; each value sees the bindings before it.
Bindings can shadow builtins and each other. There is no recursion by name: inside its own
value, `f` refers to whatever `f` meant outside.

Lambdas close over the variables in scope where they are written. Calling a lambda with fewer
arguments than parameters fills the rest with `null`; extra arguments are ignored. Calling a
builtin directly with the wrong number of arguments is an error, but when a builtin is used as
a callback (`map(xs, upper)`) the extra arguments that `map` passes (the index) are dropped.

## Pipes

`x | f(a, b)` is `f(x, a, b)`. `x | f` is `f(x)`. Anything else on the right has to evaluate
to a function, which is called with `x`: `x | (v => v * 2)`. The left side is evaluated
first.

## Objects

Keys are kept in the order they are written; a later key with the same name replaces the
value but keeps the original position (same as JS). `...o` copies own keys of `o` and skips
`null`. Computed keys must be strings. A `__proto__` key is just a key.

## Errors

Every failure is a `DslError` with a `kind`:

- `syntax` - the source doesn't parse
- `runtime` - wrong types, unknown variables, a builtin refusing its arguments
- `limit` - out of fuel or too deep

and, except for input validation, a `span` pointing into the source. `formatError(src, e)`
turns it into a code frame. The property tests check that nothing else (`TypeError`,
`RangeError`, ...) ever escapes from `evaluate`.

## Limits

Every program terminates. Two budgets are enforced:

- **fuel** (default 1,000,000): every evaluated node costs 1. Builtins charge for the work they
  do, roughly one unit per element or character they produce: `map` charges the array length,
  `range(n)` charges `n` before allocating anything, string and array concatenation charge the
  length of the result, `replace` and `join` the size of their output, `sort_by` about
  `n log n`.
- **depth** (default 500): nesting of evaluation, which covers both deeply nested expressions
  and calls. Self-application (`let f = g => g(g) in f(f)`) runs into this one.

Both can be set per call:

```ts
evaluate(src, input, { fuel: 50_000, maxDepth: 100 });
```

The parser has its own limit of 256 nested levels.

## Dates

Dates are ISO 8601 strings. Parsing accepts `YYYY-MM-DD` and `YYYY-MM-DDTHH:mm` with
optional seconds, fraction and a `Z` or `+HH:MM` offset (a space works instead of `T`).
Timestamps without an offset are UTC. Results are UTC (`...Z`); a date-only value stays
date-only through `date_add` with days, weeks, months or years. Adding months clamps to the
end of the month: `2024-01-31` plus one month is `2024-02-29`. Years 0000-9999 only. `now()`
reads the clock passed in the options (`{ now: () => Date.now() }` by default).

`date_trunc(d, "week")` goes back to Monday, as ISO 8601 weeks do, and `iso_week` numbers
weeks the ISO way: week 1 is the one with the year's first Thursday, so `2024-12-30` is in
week 1 (of 2025) and `2021-01-03` in week 53 (of 2020).
