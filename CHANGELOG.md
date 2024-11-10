# Changelog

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
