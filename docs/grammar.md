# Grammar

The parser is a hand-written Pratt parser (`src/parser.ts`). This is the same language written
down as EBNF, which is easier to read than the code but says nothing about error messages.

## Lexical structure

```ebnf
whitespace = " " | "\t" | "\r" | "\n" ;
comment    = "//" { any character except "\n" } ;

ident      = letter { letter | digit } ;          (* not a keyword *)
letter     = "a".."z" | "A".."Z" | "_" ;
keyword    = "let" | "in" | "if" | "then" | "else" | "and" | "or" | "not"
           | "true" | "false" | "null" ;

number     = digits [ "." digits ] [ ( "e" | "E" ) [ "+" | "-" ] digits ] ;
digits     = digit { digit } ;

string     = '"' { char | escape } '"' | "'" { char | escape } "'" ;
template   = "`" { char | newline | escape | "${" expr "}" } "`" ;
escape     = "\" ( '"' | "'" | "`" | "$" | "\" | "/" | "b" | "f" | "n" | "r" | "t"
                  | "u" hex hex hex hex ) ;
```

Strings can't contain a raw line break; templates can. Inside a template, `${` starts an
interpolation that runs to the matching `}` (the lexer actually tokenizes what's inside, so
braces in strings or nested templates don't confuse it); write `\${` for a literal `${`. Numbers have no sign; `-1` is unary minus applied to
`1`. The longest operator wins, so `=>` is one token and `a=>b` is a lambda.

## Expressions

```ebnf
program    = expr ;

expr       = pipe ;
pipe       = coalesce { "|" coalesce } ;
coalesce   = or { "??" or } ;
or         = and { "or" and } ;
and        = equality { "and" equality } ;
equality   = compare { ( "==" | "!=" ) compare } ;
compare    = additive { ( "<" | "<=" | ">" | ">=" ) additive } ;
additive   = term { ( "+" | "-" ) term } ;
term       = unary { ( "*" | "/" | "%" ) unary } ;
unary      = ( "-" | "not" ) unary | postfix ;

postfix    = primary { segment | call } ;
segment    = "." name | ".*" | "[" "*" "]" | "[" expr "]" | "[" [ expr ] ":" [ expr ] "]" ;
call       = "(" [ expr { "," expr } [ "," ] ] ")" ;
name       = ident | keyword | string ;

primary    = number | string | template | "true" | "false" | "null"
           | input
           | ident
           | "(" expr ")"
           | array
           | object
           | lambda
           | let
           | if ;

input      = "." [ name | "*" ] ;          (* the name has to touch the dot *)

array      = "[" [ item { "," item } [ "," ] ] "]" ;
item       = "..." expr | expr ;

object     = "{" [ entry { "," entry } [ "," ] ] "}" ;
entry      = "..." expr
           | name ":" expr
           | ident                         (* shorthand for ident: ident *)
           | "[" expr "]" ":" expr ;

lambda     = ident "=>" expr
           | "(" [ ident { "," ident } ] ")" "=>" expr ;
let        = "let" binding { "," binding } "in" expr ;
binding    = ident "=" expr ;
if         = "if" expr "then" expr "else" expr ;
```

All binary operators are left associative: `a - b - c` is `(a - b) - c` and `x | f | g` is
`(x | f) | g`.

## Precedence

From loosest to tightest:

| level | operators                  |
| ----- | -------------------------- |
| 1     | `\|`                       |
| 2     | `??`                       |
| 3     | `or`                       |
| 4     | `and`                      |
| 5     | `==` `!=`                  |
| 6     | `<` `<=` `>` `>=`          |
| 7     | `+` `-`                    |
| 8     | `*` `/` `%`                |
| 9     | prefix `-` `not`           |
| 10    | `.field` `[index]` `(args)` |

`not` binds as tightly as unary minus, so `not a == b` is `(not a) == b`. Write `not (a == b)`
or `a != b`.

## Things that are easy to trip over

**Open-ended forms.** `let`, `if` and lambdas don't have a closing token; their last part
extends as far to the right as it can:

```
xs | map(x => x.price) | sum     // the lambda ends at ")", sum gets the mapped array
xs | (x => x.price) | sum        // same idea, the parentheses end the lambda
xs | x => x.price | sum          // the lambda body is `x.price | sum`
```

and `1 + if c then 2 else 3 * 4` adds `1` to `if c then 2 else 12`. The printer adds
parentheses around these forms whenever they aren't last.

**The bare dot.** `.` on its own is the input. `.name` is a field of the input, but only when
nothing separates the dot from the name: `if c then . else d` returns the input in the `then`
branch, and `. * 2` multiplies it.

**Paths and parentheses.** Segments written one after another form a single path, which
matters for wildcards (see [semantics.md](semantics.md#paths-and-wildcards)). Parentheses end a
path: `(.items[*]).name` reads `name` from the array itself and is an error.

**Lambda or grouping.** `(a, b) => ...` is told apart from `(a, b)` (which is a syntax error
anyway) by looking ahead for `=>` after the closing parenthesis. `(x) + 1` is just `x + 1`.

## Limits

Nesting deeper than 256 levels is rejected with "expression is nested too deeply" so that a
hostile program can't overflow the JS stack while being parsed.
