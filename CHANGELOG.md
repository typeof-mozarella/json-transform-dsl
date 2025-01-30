# Changelog

## 0.4.0 - 2025-01-31

### Added

- template strings: `` `Order ${.id}: ${length(.items)} items` ``
- slices on arrays and strings: `.items[1:3]`, `.name[:-1]`
- the checker narrows types after null checks: `if .note != null then upper(.note) else ""`
  and `.note == null or ...` no longer warn
- `date_trunc` and `iso_week`
- `evaluateWithStats` / `runWithStats` report how much fuel a program used; the playground
  shows it next to the output

### Changed

- React 19, Vite 6, Vitest 3, TypeScript 5.7 for development and the playground
- CI uploads the coverage report

### Fixed

- code frames put the carets in the wrong place when the line contained tabs

Tried and dropped: typing `xs[0]` as `T | null`. Correct, but far too noisy.

## 0.3.0 - 2024-12-10

The playground.

- `playground/`: Vite + React + CodeMirror 6. Programs are linted against the input schema as
  you type, with completions for builtins, keywords and schema fields
- share links: the program, input and schema go into the URL hash (deflate-raw + base64url);
  decoding is capped at 2 MB so a small link can't expand into something huge
- a few examples, including one that never terminates on its own
- docs: grammar, semantics, a language reference in the README
- CI: lint, format check, typecheck, tests with coverage, build
- `BUILTINS` is exported, with signatures and one-line docs
- "did you mean" also covers enum values, and accepts two edits on longer words

## 0.2.0 - 2024-11-11

Static checking against a JSON Schema.

- `check(src, schema)` infers types from a subset of JSON Schema (type, properties,
  required, additionalProperties, items, enum, const, anyOf, oneOf) and reports unknown
  fields, wrong types and possibly-null values, with "did you mean" hints
- lambdas passed to builtins get typed parameters
- literal date units, date parts and sort orders are checked
- warnings for pointless `??`, impossible enum comparisons and unused `let` bindings
- `formatDiagnostic()` renders diagnostics with code frames
- `sort_by` (stable, multi-key, asc/desc) and `group_by`
- date builtins: `parse_date`, `now`, `date_add`, `date_diff`, `date_format`, `date_part`,
  `to_epoch_ms`, `from_epoch_ms` (ISO 8601, UTC, no locale data)
- `print()` turns an AST back into source
- property tests (fast-check): print/parse round trip, evaluation only throws `DslError`,
  every program stops within its fuel

### Fixed

- a bare `.` followed by a keyword (`if c then . else d`) was read as a field access
- printer dropped parentheses in `a - (b - c)`
- `date_add("2024-01-31", 1, "month")` gave March 2nd
- string and array doubling in `reduce` ran out of memory instead of fuel
- `sum`/`avg`/`round`/`to_number` could produce `Infinity` or `NaN`

## 0.1.0 - 2024-09-29

First version that does something useful.

- lexer and Pratt parser with source spans
- paths with wildcards, let, lambdas, pipes, if/then/else, `??`, array/object construction
- interpreter with fuel and depth limits
- only own properties of plain JSON values are visible
- code frames for errors
- builtins for arrays, strings, numbers and objects
