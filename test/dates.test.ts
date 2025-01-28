import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/interpreter.js';
import { parseIso } from '../src/stdlib/dates.js';

const ev = (src: string, input: unknown = null) =>
  evaluate(src, input, { now: () => Date.UTC(2024, 9, 21, 12, 0, 0) });

describe('iso parsing', () => {
  it('accepts dates and timestamps', () => {
    expect(parseIso('2024-10-21')).toEqual({ ms: Date.UTC(2024, 9, 21), dateOnly: true });
    expect(parseIso('2024-10-21T10:30')?.ms).toBe(Date.UTC(2024, 9, 21, 10, 30));
    expect(parseIso('2024-10-21T10:30:15.5Z')?.ms).toBe(Date.UTC(2024, 9, 21, 10, 30, 15, 500));
    expect(parseIso('2024-10-21 10:30:15.123456Z')?.ms).toBe(
      Date.UTC(2024, 9, 21, 10, 30, 15, 123),
    );
  });

  it('applies offsets', () => {
    expect(parseIso('2024-10-21T10:00:00+02:00')?.ms).toBe(Date.UTC(2024, 9, 21, 8));
    expect(parseIso('2024-10-21T10:00:00-0530')?.ms).toBe(Date.UTC(2024, 9, 21, 15, 30));
  });

  it('rejects invalid dates', () => {
    for (const s of [
      '2024-13-01',
      '2023-02-29',
      '2024-04-31',
      '2024-10-21T24:00',
      '2024-10-21T10:60',
      '21-10-2024',
      '2024-1-1',
      'yesterday',
      '2024-10-21T10:00+25:00',
    ]) {
      expect(parseIso(s), s).toBe(null);
    }
    expect(parseIso('2024-02-29')).not.toBe(null);
  });

  it('handles years below 100', () => {
    expect(ev('parse_date("0099-01-01")')).toBe('0099-01-01');
  });
});

describe('date builtins', () => {
  it('normalizes with parse_date', () => {
    expect(ev('parse_date("2024-10-21T10:00:00+02:00")')).toBe('2024-10-21T08:00:00.000Z');
    expect(ev('parse_date("nope")')).toBe(null);
    expect(ev('parse_date(5)')).toBe(null);
  });

  it('uses the injected clock', () => {
    expect(ev('now()')).toBe('2024-10-21T12:00:00.000Z');
  });

  it('converts epoch milliseconds', () => {
    expect(ev('to_epoch_ms("1970-01-02")')).toBe(86_400_000);
    expect(ev('from_epoch_ms(0)')).toBe('1970-01-01T00:00:00.000Z');
  });

  it('adds fixed units', () => {
    expect(ev('date_add("2024-10-21", 10, "days")')).toBe('2024-10-31');
    expect(ev('date_add("2024-10-21", -3, "week")')).toBe('2024-09-30');
    expect(ev('date_add("2024-10-21", 36, "hours")')).toBe('2024-10-22T12:00:00.000Z');
    expect(ev('date_add("2024-10-21T23:59:59Z", 1, "second")')).toBe('2024-10-22T00:00:00.000Z');
  });

  it('adds months and years', () => {
    expect(ev('date_add("2024-10-15", 3, "months")')).toBe('2025-01-15');
    expect(ev('date_add("2024-10-15", -1, "year")')).toBe('2023-10-15');
  });

  it('clamps to the end of the month', () => {
    expect(ev('date_add("2024-01-31", 1, "month")')).toBe('2024-02-29');
    expect(ev('date_add("2023-01-31", 1, "month")')).toBe('2023-02-28');
    expect(ev('date_add("2024-03-31", -1, "month")')).toBe('2024-02-29');
    expect(ev('date_add("2024-02-29", 1, "year")')).toBe('2025-02-28');
    expect(ev('date_add("2024-01-31T10:00:00Z", 1, "month")')).toBe('2024-02-29T10:00:00.000Z');
  });

  it('diffs months consistently with date_add', () => {
    expect(ev('date_diff("2024-01-31", "2024-02-29", "months")')).toBe(1);
    expect(ev('date_diff("2024-01-31", "2024-02-28", "months")')).toBe(0);
    expect(ev('date_diff("2024-02-29", "2024-01-31", "months")')).toBe(0);
    expect(ev('date_diff("2024-10-21T10:00Z", "2024-10-21T09:30Z", "hours")')).toBe(0);
    expect(ev('date_diff("2024-03-31", "2024-02-29", "months")')).toBe(-1);
  });

  it('diffs', () => {
    expect(ev('date_diff("2024-10-01", "2024-10-21", "days")')).toBe(20);
    expect(ev('date_diff("2024-10-21", "2024-10-01", "days")')).toBe(-20);
    expect(ev('date_diff("2024-10-21T00:00Z", "2024-10-21T05:59Z", "hours")')).toBe(5);
    expect(ev('date_diff("2024-01-15", "2024-03-14", "months")')).toBe(1);
    expect(ev('date_diff("2024-01-15", "2024-03-15", "months")')).toBe(2);
    expect(ev('date_diff("2000-06-01", "2024-05-31", "years")')).toBe(23);
  });

  it('formats', () => {
    const d = '"2024-10-06T09:05:03.042Z"';
    expect(ev(`date_format(${d}, "YYYY-MM-DD HH:mm:ss.SSS")`)).toBe('2024-10-06 09:05:03.042');
    expect(ev(`date_format(${d}, "ddd, D MMM YY")`)).toBe('Sun, 6 Oct 24');
    expect(ev(`date_format(${d}, "dddd D MMMM [at] H")`)).toBe('Sunday 6 October at 9');
  });

  it('extracts parts', () => {
    expect(ev('date_part("2024-10-21T10:30:00Z", "hour")')).toBe(10);
    expect(ev('date_part("2024-10-20", "weekday")')).toBe(7);
    expect(ev('date_part("2024-10-21", "weekday")')).toBe(1);
    expect(() => ev('date_part("2024-10-21", "fortnight")')).toThrow(/part must be one of/);
  });

  it('explains bad arguments', () => {
    expect(() => ev('date_add("21.10.2024", 1, "day")')).toThrow(/is not a valid ISO date/);
    expect(() => ev('date_add("2024-10-21", 1, "decade")')).toThrow(/unknown unit "decade"/);
    expect(() => ev('date_add("2024-10-21", 1.5, "day")')).toThrow(/integer amount/);
    expect(() => ev('date_add("9999-12-31", 1, "day")')).toThrow(/out of range/);
  });
});

describe('date_trunc and iso_week', () => {
  it('truncates', () => {
    const t = '"2025-01-29T13:45:12.345Z"';
    expect(ev(`date_trunc(${t}, "year")`)).toBe('2025-01-01T00:00:00.000Z');
    expect(ev(`date_trunc(${t}, "month")`)).toBe('2025-01-01T00:00:00.000Z');
    expect(ev(`date_trunc(${t}, "week")`)).toBe('2025-01-27T00:00:00.000Z');
    expect(ev(`date_trunc(${t}, "days")`)).toBe('2025-01-29T00:00:00.000Z');
    expect(ev(`date_trunc(${t}, "hour")`)).toBe('2025-01-29T13:00:00.000Z');
    expect(ev(`date_trunc(${t}, "minute")`)).toBe('2025-01-29T13:45:00.000Z');
    expect(ev(`date_trunc(${t}, "second")`)).toBe('2025-01-29T13:45:12.000Z');
  });

  it('keeps date-only values date-only', () => {
    expect(ev('date_trunc("2025-01-29", "month")')).toBe('2025-01-01');
    expect(ev('date_trunc("2025-01-26", "week")')).toBe('2025-01-20');
    expect(ev('date_trunc("2025-01-29", "hour")')).toBe('2025-01-29T00:00:00.000Z');
  });

  it('rejects unknown units', () => {
    expect(() => ev('date_trunc("2025-01-29", "decade")')).toThrow(/unit must be/);
  });

  it('numbers ISO weeks', () => {
    const cases: [string, number][] = [
      ['2025-01-01', 1],
      ['2024-12-30', 1], // belongs to 2025-W01
      ['2024-12-29', 52],
      ['2021-01-03', 53], // still 2020-W53
      ['2020-12-31', 53],
      ['2026-01-01', 1],
      ['2027-01-01', 53],
      ['2025-06-15', 24],
    ];
    for (const [d, w] of cases) expect(ev(`iso_week("${d}")`), d).toBe(w);
  });
});
