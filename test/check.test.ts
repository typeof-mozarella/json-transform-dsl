import { describe, expect, it } from 'vitest';
import { check } from '../src/types/check.js';
import { show } from '../src/types/types.js';

const schema = {
  type: 'object',
  required: ['id', 'customer', 'items', 'status'],
  properties: {
    id: { type: 'string' },
    status: { enum: ['draft', 'paid', 'shipped'] },
    note: { type: ['string', 'null'] },
    customer: {
      type: 'object',
      additionalProperties: false,
      required: ['name'],
      properties: {
        name: { type: 'string' },
        email: { type: 'string' },
      },
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['sku', 'qty', 'price'],
        properties: {
          sku: { type: 'string' },
          qty: { type: 'integer' },
          price: { type: 'number' },
          discount: { type: 'number' },
        },
      },
    },
  },
};

function diags(src: string) {
  return check(src, schema).diagnostics.map((d) => `${d.severity}: ${d.message}`);
}

function typeOf(src: string) {
  return show(check(src, schema).type);
}

describe('check', () => {
  it('accepts a correct program', () => {
    const src = `{
      id: .id,
      who: upper(.customer.name),
      total: .items | map(i => i.qty * i.price) | sum,
      skus: .items[*].sku | join(",")
    }`;
    expect(diags(src)).toEqual([]);
    expect(typeOf(src)).toBe('{ id: string, who: string, total: number, skus: string }');
  });

  it('infers path types', () => {
    expect(typeOf('.items[*].price')).toBe('number[]');
    expect(typeOf('.items[0].discount')).toBe('number | null');
    expect(typeOf('.customer.email')).toBe('string | null');
    expect(typeOf('.status')).toBe('"draft" | "paid" | "shipped"');
  });

  it('reports unknown fields with a suggestion', () => {
    const r = check('.customer.nmae', schema);
    expect(r.diagnostics).toEqual([
      {
        severity: 'error',
        message: "unknown field 'nmae'",
        span: { start: 9, end: 14 },
        hint: "did you mean 'name'?",
      },
    ]);
  });

  it('only warns about undeclared fields on open objects', () => {
    expect(diags('.itme')).toEqual(["warning: field 'itme' is not declared in the schema"]);
  });

  it('points at [*] for fields of arrays', () => {
    const r = check('.items.sku', schema);
    expect(r.diagnostics[0].message).toMatch(/cannot read field 'sku' of/);
    expect(r.diagnostics[0].hint).toBe('use [*].sku to read it from every element');
  });

  it('reports wrong types', () => {
    expect(diags('.id * 2')).toEqual(["error: '*' expects number, got string"]);
    expect(diags('.id + 1')).toEqual(["error: cannot apply '+' to string and number"]);
    expect(diags('upper(.items)')).toEqual([
      expect.stringMatching(/^error: upper\(\) expects string, got \{ sku: string/),
    ]);
    expect(diags('.items[0].qty < "3"')).toEqual(['error: cannot compare number | null with "3"']);
  });

  it('warns about possibly null values and accepts a default', () => {
    expect(diags('upper(.note)')).toEqual(['warning: possibly null: upper() expects string']);
    expect(diags('upper(.note ?? "")')).toEqual([]);
    expect(diags('.items | map(i => i.price - i.discount)')).toEqual([
      "warning: possibly null: '-' expects number",
    ]);
    expect(diags('.items | map(i => i.price - (i.discount ?? 0))')).toEqual([]);
  });

  it('notices pointless defaults', () => {
    expect(diags('.id ?? "x"')).toEqual(['warning: left side of ?? is never null']);
  });

  it('checks builtin arity and argument types', () => {
    expect(diags('map(.items)')).toEqual(['error: map() takes 2 argument(s), got 1']);
    expect(diags('sum(.items[*].sku)')).toEqual([
      'error: sum() expects an array of numbers, got string[]',
    ]);
    expect(check('upper()', schema).diagnostics[0].hint).toBe('upper(s): upper case');
  });

  it('types lambda parameters from the array', () => {
    expect(diags('.items | filter(i => i.qyt > 1)')).toEqual([
      "warning: field 'qyt' is not declared in the schema",
    ]);
    expect(typeOf('.items | sort_by(i => i.price) | first')).toMatch(/^\{ sku: string/);
    expect(typeOf('group_by(.items, i => i.sku)')).toMatch(/^\{ \[key: string\]: \{ sku/);
  });

  it('handles builtins passed by name', () => {
    expect(typeOf('.items[*].sku | map(upper)')).toBe('string[]');
    expect(diags('.items[*].qty | map(upper)')).toEqual([
      'error: upper() expects string, got number',
    ]);
  });

  it('reports unknown variables', () => {
    const r = check('let total = 1 in totl', schema);
    expect(r.diagnostics.find((d) => d.severity === 'error')).toMatchObject({
      message: "unknown variable 'totl'",
      hint: "did you mean 'total'?",
    });
  });

  it('turns syntax errors into diagnostics', () => {
    expect(check('.a +', schema).diagnostics).toEqual([
      {
        severity: 'error',
        message: 'expected an expression, found end of input',
        span: { start: 4, end: 5 },
      },
    ]);
  });

  it('knows nothing without a schema and complains about nothing', () => {
    expect(check('.whatever.you.like[0] | map(x => x.y)').diagnostics).toEqual([]);
  });

  it('keeps value types of closed objects', () => {
    expect(typeOf('.customer.*')).toBe('string[]');
    expect(typeOf('values(.customer)')).toBe('string[]');
    expect(typeOf('.*')).toBe('any[]');
  });

  it('catches comparisons with values an enum never has', () => {
    const r = check('filter(.items, i => .status == "piad")', schema);
    expect(r.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'warning',
        message: 'this is always false: the value is "draft" | "paid" | "shipped"',
        hint: 'did you mean "paid"?',
      }),
    ]);
    expect(diags('"cancelled" != .status')).toEqual([
      'warning: this is always true: the value is "draft" | "paid" | "shipped"',
    ]);
    expect(diags('.status == "paid"')).toEqual([]);
    expect(diags('.id == "x"')).toEqual([]);
  });

  it('checks literal option arguments', () => {
    const r = check('date_add("2024-11-10", 1, "dayz")', schema);
    expect(r.diagnostics).toEqual([
      {
        severity: 'error',
        message: 'date_add(): unknown unit "dayz"',
        span: { start: 26, end: 32 },
        hint: 'did you mean "day"?',
      },
    ]);
    expect(diags('date_part("2024-11-10", "yaer")')).toEqual([
      'error: date_part(): unknown part "yaer"',
    ]);
    expect(diags('sort_by(.items, i => i.price, "dsc")')).toEqual([
      'error: sort_by(): unknown order "dsc"',
    ]);
    expect(diags('date_diff(.id, .id, "weeks")')).toEqual([]);
  });

  it('warns about unused bindings', () => {
    expect(diags('let a = 1, b = 2 in a')).toEqual(["warning: 'b' is never used"]);
    expect(diags('let a = 1, b = a in b')).toEqual([]);
    expect(diags('let a = 1 in let a = 2 in a')).toEqual(["warning: 'a' is never used"]);
    expect(diags('let a = 1 in map([1], a => a)')).toEqual(["warning: 'a' is never used"]);
    expect(diags('let a = 1 in map([1], x => a)')).toEqual([]);
    expect(diags('let _a = 1 in 2')).toEqual([]);
  });

  it('types slices', () => {
    expect(typeOf('.items[1:]')).toMatch(/^\{ sku: string.*\}\[\]$/);
    expect(typeOf('.id[:3]')).toBe('string');
    expect(diags('.items[0].qty[1:]')).toEqual([
      'error: slice expects array or string, got number | null',
    ]);
    expect(diags('.items["a":]')).toEqual(['error: slice expects number, got "a"']);
  });
});
