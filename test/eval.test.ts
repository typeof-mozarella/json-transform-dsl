import { describe, expect, it } from "vitest";
import { evaluate } from "../src/eval.js";

const input = {
  name: "Ada",
  age: 36,
  tags: ["x", "y"],
  orders: [
    { id: 1, total: 10, items: [{ sku: "a" }, { sku: "b" }] },
    { id: 2, total: 25, items: [{ sku: "c" }] },
  ],
  meta: { a: 1, b: 2 },
};

describe("evaluate", () => {
  it("returns literals", () => {
    expect(evaluate("1", null)).toBe(1);
    expect(evaluate('"s"', null)).toBe("s");
    expect(evaluate("null", null)).toBe(null);
  });

  it("reads paths", () => {
    expect(evaluate(".", input)).toBe(input);
    expect(evaluate(".name", input)).toBe("Ada");
    expect(evaluate(".orders[1].total", input)).toBe(25);
    expect(evaluate('.meta["b"]', input)).toBe(2);
  });

  it("returns null for missing fields", () => {
    expect(evaluate(".nope", input)).toBe(null);
    expect(evaluate(".nope.deeper", input)).toBe(null);
    expect(evaluate(".orders[9]", input)).toBe(null);
  });

  it("projects wildcards", () => {
    expect(evaluate(".orders[*].id", input)).toEqual([1, 2]);
    expect(evaluate(".orders[*].items[*].sku", input)).toEqual(["a", "b", "c"]);
    expect(evaluate(".meta.*", input)).toEqual([1, 2]);
  });

  it("does arithmetic", () => {
    expect(evaluate("1 + 2 * 3", null)).toBe(7);
    expect(evaluate(".age - 6", input)).toBe(30);
    expect(evaluate("-.age", input)).toBe(-36);
  });

  it("compares", () => {
    expect(evaluate(".age > 30 and .name == \"Ada\"", input)).toBe(true);
    expect(evaluate(".tags == [\"x\", \"y\"]", input)).toBe(true);
    expect(evaluate("not (.age < 18)", input)).toBe(true);
  });

  it("falls back with ??", () => {
    expect(evaluate('.nickname ?? .name', input)).toBe("Ada");
  });

  it("evaluates if", () => {
    expect(evaluate('if .age >= 18 then "adult" else "minor"', input)).toBe("adult");
    expect(evaluate("if null then 1 else 2", input)).toBe(2);
  });

  it("builds arrays and objects", () => {
    expect(evaluate("[.name, ...(.tags), 3]", input)).toEqual(["Ada", "x", "y", 3]);
    expect(evaluate('{who: .name, n: .age + 1, ...(.meta), ["k" + "ey"]: true}', input)).toEqual({
      who: "Ada",
      n: 37,
      a: 1,
      b: 2,
      key: true,
    });
  });
});
