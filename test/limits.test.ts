import { describe, expect, it } from "vitest";
import { evaluate } from "../src/interpreter.js";
import { parse } from "../src/parser.js";
import { DslError } from "../src/errors.js";

function limitError(fn: () => unknown): DslError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DslError);
    expect((e as DslError).kind).toBe("limit");
    return e as DslError;
  }
  throw new Error("expected a limit error");
}

describe("limits", () => {
  it("runs out of fuel on big inputs", () => {
    const big = Array.from({ length: 1000 }, (_, i) => i);
    expect(evaluate("map(., x => x + 1)", big, { fuel: 10_000 })).toHaveLength(1000);
    const e = limitError(() => evaluate("map(., x => x + 1)", big, { fuel: 500 }));
    expect(e.message).toBe("fuel exhausted");
  });

  it("stops runaway self application", () => {
    // no recursion by name, but self application still loops forever
    const e = limitError(() => evaluate("let f = g => g(g) in f(f)", null));
    expect(e.message).toMatch(/maximum depth/);
  });

  it("respects a custom depth", () => {
    limitError(() => evaluate("[[[[[[1]]]]]]", null, { maxDepth: 4 }));
    expect(evaluate("[[[[[[1]]]]]]", null, { maxDepth: 10 })).toEqual([[[[[[1]]]]]]);
  });

  it("refuses absurdly nested source", () => {
    const src = "(".repeat(10_000) + "1" + ")".repeat(10_000);
    expect(() => parse(src)).toThrow(/nested too deeply/);
  });
});
