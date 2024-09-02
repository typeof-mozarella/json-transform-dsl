export interface Span {
  start: number;
  end: number;
}

export type ErrorKind = "syntax" | "runtime" | "limit";

export class DslError extends Error {
  readonly kind: ErrorKind;
  readonly span: Span | undefined;

  constructor(kind: ErrorKind, message: string, span?: Span) {
    super(message);
    this.name = "DslError";
    this.kind = kind;
    this.span = span;
  }
}
