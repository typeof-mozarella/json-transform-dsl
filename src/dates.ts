import { DslError, type Span } from './errors.js';
import { Builtin, typeOf, type Value } from './values.js';

// Dates are plain ISO 8601 strings in and out. Everything is computed in UTC;
// a timestamp without an offset is taken as UTC. No locale data on purpose.

export interface DateValue {
  ms: number;
  // "2024-10-21" stays a date-only value through day/week/month/year arithmetic
  dateOnly: boolean;
}

const ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/i;

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y: number, month: number): number {
  return [31, isLeapYear(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

export function utc(y: number, month: number, d: number, h = 0, mi = 0, s = 0, ms = 0): number {
  // not Date.UTC: it maps years 0-99 to 1900-1999
  const date = new Date(0);
  date.setUTCFullYear(y, month - 1, d);
  date.setUTCHours(h, mi, s, ms);
  return date.getTime();
}

export function parseIso(text: string): DateValue | null {
  const m = ISO_RE.exec(text);
  if (!m) return null;
  const [, ys, mos, ds, hs, mis, ss, frac, zone] = m;
  const y = Number(ys);
  const mo = Number(mos);
  const d = Number(ds);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  if (hs === undefined) return { ms: utc(y, mo, d), dateOnly: true };

  const h = Number(hs);
  const mi = Number(mis);
  const s = ss === undefined ? 0 : Number(ss);
  if (h > 23 || mi > 59 || s > 59) return null;
  // anything below milliseconds is dropped
  const ms = frac === undefined ? 0 : Number(frac.padEnd(3, '0').slice(0, 3));
  let t = utc(y, mo, d, h, mi, s, ms);
  if (zone !== undefined && zone.toUpperCase() !== 'Z') {
    const digits = zone.slice(1).replace(':', '');
    const oh = Number(digits.slice(0, 2));
    const om = Number(digits.slice(2));
    if (oh > 23 || om > 59) return null;
    t -= (zone[0] === '-' ? -1 : 1) * (oh * 60 + om) * 60_000;
  }
  return { ms: t, dateOnly: false };
}

export function formatIso(v: DateValue): string | null {
  const d = new Date(v.ms);
  const y = d.getUTCFullYear();
  if (Number.isNaN(y) || y < 0 || y > 9999) return null;
  const iso = d.toISOString();
  return v.dateOnly ? iso.slice(0, 10) : iso;
}

function fail(message: string, span: Span): never {
  throw new DslError('runtime', message, span);
}

export function dateArg(name: string, v: Value, span: Span): DateValue {
  if (typeof v !== 'string') fail(`${name}() expects an ISO date string, got ${typeOf(v)}`, span);
  const d = parseIso(v);
  if (!d) fail(`${name}(): ${JSON.stringify(v)} is not a valid ISO date`, span);
  return d;
}

export function dateResult(name: string, v: DateValue, span: Span): string {
  const s = formatIso(v);
  if (s === null) fail(`${name}(): date out of range (years 0000-9999)`, span);
  return s;
}

export const DATE_BUILTINS = [
  new Builtin('parse_date', 1, 1, ([v]) => {
    if (typeof v !== 'string') return null;
    const d = parseIso(v);
    return d && formatIso(d);
  }),
  new Builtin('now', 0, 0, (_args, rt, span) =>
    dateResult('now', { ms: rt.now(), dateOnly: false }, span),
  ),
  new Builtin('to_epoch_ms', 1, 1, ([v], _rt, span) => dateArg('to_epoch_ms', v, span).ms),
  new Builtin('from_epoch_ms', 1, 1, ([v], _rt, span) => {
    if (typeof v !== 'number') fail(`from_epoch_ms() expects a number, got ${typeOf(v)}`, span);
    return dateResult('from_epoch_ms', { ms: Math.trunc(v), dateOnly: false }, span);
  }),
];
