import type { Node } from "./ast.js";
import { DslError } from "./errors.js";
import { parse } from "./parser.js";

export type Value = null | boolean | number | string | Value[] | { [key: string]: Value };

export function evaluate(src: string, input: unknown): Value {
  return evalNode(parse(src), input as Value, new Map());
}

function truthy(v: Value): boolean {
  return v !== null && v !== false;
}

function evalNode(node: Node, input: Value, env: Map<string, Value>): Value {
  switch (node.type) {
    case "Literal":
      return node.value;
    case "Input":
      return input;
    case "Ident": {
      if (!env.has(node.name)) {
        throw new DslError("runtime", `unknown variable '${node.name}'`, node.span);
      }
      return env.get(node.name)!;
    }
    case "Path": {
      let v = evalNode(node.base, input, env);
      for (const seg of node.segments) {
        if (v === null) return null;
        if (seg.kind === "field") {
          v = (v as any)[seg.name] ?? null;
        } else {
          const i = evalNode(seg.index, input, env);
          v = (v as any)[i as any] ?? null;
        }
      }
      return v;
    }
    case "Unary": {
      const v = evalNode(node.operand, input, env);
      if (node.op === "not") return !truthy(v);
      if (typeof v !== "number") throw new DslError("runtime", "can only negate numbers", node.span);
      return -v;
    }
    case "Binary": {
      if (node.op === "and") {
        return truthy(evalNode(node.left, input, env)) && truthy(evalNode(node.right, input, env));
      }
      if (node.op === "or") {
        return truthy(evalNode(node.left, input, env)) || truthy(evalNode(node.right, input, env));
      }
      if (node.op === "??") {
        return evalNode(node.left, input, env) ?? evalNode(node.right, input, env);
      }
      const a = evalNode(node.left, input, env) as any;
      const b = evalNode(node.right, input, env) as any;
      switch (node.op) {
        case "+":
          return a + b;
        case "-":
          return a - b;
        case "*":
          return a * b;
        case "/":
          return a / b;
        case "%":
          return a % b;
        case "==":
          return JSON.stringify(a) === JSON.stringify(b);
        case "!=":
          return JSON.stringify(a) !== JSON.stringify(b);
        case "<":
          return a < b;
        case "<=":
          return a <= b;
        case ">":
          return a > b;
        case ">=":
          return a >= b;
      }
      break;
    }
    case "If":
      return truthy(evalNode(node.cond, input, env))
        ? evalNode(node.then, input, env)
        : evalNode(node.else, input, env);
    case "Array": {
      const out: Value[] = [];
      for (const item of node.items) {
        const v = evalNode(item.value, input, env);
        if (item.kind === "spread") out.push(...(v as Value[]));
        else out.push(v);
      }
      return out;
    }
    case "Object": {
      const out: { [key: string]: Value } = {};
      for (const e of node.entries) {
        if (e.kind === "spread") Object.assign(out, evalNode(e.value, input, env));
        else if (e.kind === "pair") out[e.key] = evalNode(e.value, input, env);
        else out[String(evalNode(e.key, input, env))] = evalNode(e.value, input, env);
      }
      return out;
    }
  }
  throw new DslError("runtime", `${node.type} is not supported yet`, node.span);
}
