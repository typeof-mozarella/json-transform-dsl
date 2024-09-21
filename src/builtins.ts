import { DslError, type Span } from "./errors.js";
import { Builtin, isFunction, truthy, typeOf, type Value } from "./values.js";

function fail(message: string, span: Span): never {
  throw new DslError("runtime", message, span);
}

function array(name: string, v: Value, span: Span): Value[] {
  if (!Array.isArray(v)) fail(`${name}() expects an array, got ${typeOf(v)}`, span);
  return v;
}

function fn(name: string, v: Value, span: Span): Value {
  if (!isFunction(v)) fail(`${name}() expects a function, got ${typeOf(v)}`, span);
  return v;
}

const defs = [
  new Builtin("map", 2, 2, ([xs, f], rt, span) => {
    const items = array("map", xs, span);
    fn("map", f, span);
    rt.tick(items.length, span);
    return items.map((x, i) => rt.call(f, [x, i], span));
  }),
  new Builtin("filter", 2, 2, ([xs, f], rt, span) => {
    const items = array("filter", xs, span);
    fn("filter", f, span);
    rt.tick(items.length, span);
    return items.filter((x, i) => truthy(rt.call(f, [x, i], span)));
  }),
  new Builtin("reduce", 3, 3, ([xs, f, init], rt, span) => {
    const items = array("reduce", xs, span);
    fn("reduce", f, span);
    rt.tick(items.length, span);
    let acc = init;
    items.forEach((x, i) => {
      acc = rt.call(f, [acc, x, i], span);
    });
    return acc;
  }),
];

export const BUILTINS: ReadonlyMap<string, Builtin> = new Map(defs.map((b) => [b.name, b]));
