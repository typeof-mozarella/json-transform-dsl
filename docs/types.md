# Types and static checks

`check(src, schema?)` parses a program and walks it with the type of the input taken from a
JSON Schema. It never runs anything. The result is the inferred type of the output and a list
of diagnostics:

```ts
interface Diagnostic {
  severity: 'error' | 'warning';
  message: string;
  span: { start: number; end: number }; // offsets into src
  hint?: string;
}
```

Errors mean the program will fail (or certainly do something pointless) on any input that
matches the schema. Warnings mean it can fail for some inputs. Without a schema the input is
`any` and the checker only catches things like unknown variables, wrong arity and `"a" * 2`.

`formatDiagnostic(src, d)` renders one with a code frame:

```
warning: possibly null: upper() expects string
 --> 1:7
  |
1 | upper(.customer.email)
  |       ^^^^^^^^^^^^^^^
  = hint: give it a default with ?? or check for null first
```

## Types

| written as            | meaning                                                         |
| --------------------- | --------------------------------------------------------------- |
| `any`                 | unknown, never complained about                                 |
| `null`, `boolean`, `number`, `string` | the JSON scalars                                |
| `"paid"`, `3`, `true` | literal types, from `enum`/`const` and string literals          |
| `T[]`                 | array of `T`                                                    |
| `{ a: T, b?: U }`     | closed object, `b` is optional                                  |
| `{ a: T, ... }`       | open object: other keys may exist, their type is unknown        |
| `{ [key: string]: T }` | every key has type `T` (`additionalProperties` with a schema)  |
| `A \| B`              | either                                                          |
| `(A) => B`            | a lambda                                                        |

Unions are normalized: duplicates go away, `"a" | string` is `string`, anything with `any` in
it is `any`.

## From JSON Schema

| schema                                  | type                                           |
| --------------------------------------- | ---------------------------------------------- |
| `{}` or `true`                          | `any`                                          |
| `false`                                 | `never`                                        |
| `{"type": "integer"}`                   | `number`                                       |
| `{"type": ["string", "null"]}`          | `string \| null`                               |
| `{"enum": ["a", "b", null]}`            | `"a" \| "b" \| null`                           |
| `{"const": 3}`                          | `3`                                            |
| `{"anyOf": [...]}`, `{"oneOf": [...]}`  | union of the alternatives                      |
| `{"type": "array", "items": S}`         | `S[]` (tuple-style `items` becomes a union)    |
| `{"type": "object", "properties": ..., "required": [...]}` | object, fields not in `required` are optional |
| `"additionalProperties": false`         | closed object                                  |
| `"additionalProperties": S`             | other keys have type `S`                       |

Objects with `properties` but no `type` are still objects, same for arrays with `items`.
Everything else (`$ref`, `allOf`, `not`, `if`/`then`, `patternProperties`, formats, numeric
ranges) is ignored and turns into `any`. That keeps the checker quiet rather than wrong.

## How expressions are typed

Paths follow the runtime rules:

- reading a missing field gives `null`, so an optional field `b?: number` reads as
  `number | null`;
- a field on `null` is `null`, so `.a.b.c` on a nullable `a` stays quiet and the result just
  picks up `null`;
- array indexing gives the element type, **not** `T | null`, even though an index out of range
  gives `null` at runtime. Checking every `[0]` would be too noisy to be useful;
- `[*]` and `.*` turn the rest of the path into an array of whatever it reads.

Operators want the same types the interpreter does: numbers for arithmetic, `+` on two numbers,
two strings or two arrays, comparisons on two numbers or two strings. `and`, `or`, `not`, `==`
and `!=` accept anything.

Builtins have their own rules (`src/types/builtins.ts`). The useful part is that callbacks get
typed parameters: in `map(.items, i => i.price)` the checker knows `i` is an item, so typos in
`i.prise` are caught. The same goes for `filter`, `find`, `any`, `all`, `reduce`, `sort_by`,
`group_by` and builtins passed by name (`map(.tags, upper)`).

Lambdas bound with `let` and called later are checked with `any` parameters.

## Diagnostics

| message                                   | severity | when                                              |
| ----------------------------------------- | -------- | ------------------------------------------------- |
| `unknown field 'x'`                       | error    | the object is closed and has no `x`               |
| `field 'x' is not declared in the schema` | warning  | the object is open but lists its fields           |
| `cannot read field 'x' of T[]`            | error    | field access on an array; the hint suggests `[*]` |
| `upper() expects string, got number`      | error    | wrong type for every possible input               |
| `... but this can be number`              | warning  | wrong type for some inputs                        |
| `possibly null: ...`                      | warning  | a value that can be null goes where null fails    |
| `left side of ?? is never null`           | warning  | a default that can't kick in                      |
| `map() takes 2 argument(s), got 1`        | error    | arity, the hint shows the signature               |
| `unknown variable 'x'`                    | error    | with a suggestion for typos                       |

Field, variable and enum value typos get a "did you mean" hint when something is close enough
(one edit per three characters, rounded up; case-only differences first).

## Narrowing

Null checks narrow types in the code they guard:

```
if .note != null then upper(.note) else ""      // no warning
.note == null or upper(.note) == "X"            // no warning
if .customer.email then send(.customer.email) else null
```

What counts as a check: `x == null`, `x != null` (either order), a plain truthiness test
(`if x then ...`), `not`, and combinations with `and` / `or`. What can be narrowed:
variables and simple paths, meaning fields and literal indices starting from the input or
from a variable (`.a.b[0]`, `x.a`). Rebinding a variable with `let` or a lambda parameter
forgets what was learned about it.

Not tracked: wildcards and computed indices, checks hidden inside function calls
(`filter(xs, x => x != null)` still has the old element type), and `has()`.

## Not done (yet)

- no recursive types, no `$ref`
- the accumulator in `reduce` is `any`
