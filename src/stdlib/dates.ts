import { DslError, type Span } from '../errors.js';
import { Builtin, typeOf, type Value } from '../values.js';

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

const FIXED_UNITS: Record<string, number> = {
  millisecond: 1,
  second: 1000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 7 * 86_400_000,
};

type Unit = 'year' | 'month' | keyof typeof FIXED_UNITS;

// as accepted by date_add / date_diff, singular or plural
export const DATE_UNITS = ['year', 'month', ...Object.keys(FIXED_UNITS)].flatMap((u) => [
  u,
  `${u}s`,
]);

function unitArg(name: string, v: Value, span: Span): Unit {
  if (typeof v !== 'string') fail(`${name}() expects a unit name, got ${typeOf(v)}`, span);
  const u = v.endsWith('s') ? v.slice(0, -1) : v;
  if (u === 'year' || u === 'month' || u in FIXED_UNITS) return u;
  return fail(
    `${name}(): unknown unit ${JSON.stringify(v)} (use year, month, week, day, hour, minute, second or millisecond)`,
    span,
  );
}

function intArg(name: string, v: Value, span: Span): number {
  if (typeof v !== 'number' || !Number.isInteger(v)) {
    fail(`${name}() expects an integer amount, got ${typeOf(v)}`, span);
  }
  return v;
}

function addMonths(v: DateValue, months: number): DateValue {
  const d = new Date(v.ms);
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + months;
  const y = Math.floor(total / 12);
  const m = total - y * 12 + 1;
  // Jan 31 + 1 month is the last day of February, not March 2nd
  const day = Math.min(d.getUTCDate(), daysInMonth(y, m));
  const ms = utc(
    y,
    m,
    day,
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds(),
    d.getUTCMilliseconds(),
  );
  return { ms, dateOnly: v.dateOnly };
}

export function addToDate(v: DateValue, amount: number, unit: Unit): DateValue {
  if (unit === 'month' || unit === 'year') {
    return addMonths(v, unit === 'year' ? amount * 12 : amount);
  }
  // adding hours to "2024-10-21" gives a timestamp, adding days keeps it a date
  const dateOnly = v.dateOnly && (unit === 'day' || unit === 'week');
  return { ms: v.ms + amount * FIXED_UNITS[unit], dateOnly };
}

// whole months from a to b: the largest n where a + n months doesn't pass b,
// so it always agrees with date_add
function monthDiff(a: DateValue, b: DateValue): number {
  const da = new Date(a.ms);
  const db = new Date(b.ms);
  let months =
    (db.getUTCFullYear() - da.getUTCFullYear()) * 12 + (db.getUTCMonth() - da.getUTCMonth());
  if (months > 0 && addMonths(a, months).ms > b.ms) months--;
  if (months < 0 && addMonths(a, months).ms < b.ms) months++;
  return months;
}

export function diffDates(a: DateValue, b: DateValue, unit: Unit): number {
  if (unit === 'month') return monthDiff(a, b);
  if (unit === 'year') return Math.trunc(monthDiff(a, b) / 12) || 0;
  // || 0 turns -0 into 0
  return Math.trunc((b.ms - a.ms) / FIXED_UNITS[unit]) || 0;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const FORMAT_RE = /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|mm|ss|SSS/g;

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function formatDate(v: DateValue, pattern: string): string {
  const d = new Date(v.ms);
  return pattern.replace(FORMAT_RE, (tok, literal: string | undefined) => {
    if (literal !== undefined) return literal;
    switch (tok) {
      case 'YYYY':
        return pad(d.getUTCFullYear(), 4);
      case 'YY':
        return pad(d.getUTCFullYear() % 100);
      case 'MMMM':
        return MONTHS[d.getUTCMonth()];
      case 'MMM':
        return MONTHS[d.getUTCMonth()].slice(0, 3);
      case 'MM':
        return pad(d.getUTCMonth() + 1);
      case 'M':
        return String(d.getUTCMonth() + 1);
      case 'DD':
        return pad(d.getUTCDate());
      case 'D':
        return String(d.getUTCDate());
      case 'dddd':
        return WEEKDAYS[d.getUTCDay()];
      case 'ddd':
        return WEEKDAYS[d.getUTCDay()].slice(0, 3);
      case 'HH':
        return pad(d.getUTCHours());
      case 'H':
        return String(d.getUTCHours());
      case 'mm':
        return pad(d.getUTCMinutes());
      case 'ss':
        return pad(d.getUTCSeconds());
      default:
        return pad(d.getUTCMilliseconds(), 3);
    }
  });
}

export const DATE_PARTS = [
  'year',
  'month',
  'day',
  'hour',
  'minute',
  'second',
  'millisecond',
  'weekday',
];

function datePart(v: DateValue, part: string): number {
  const d = new Date(v.ms);
  switch (part) {
    case 'year':
      return d.getUTCFullYear();
    case 'month':
      return d.getUTCMonth() + 1;
    case 'day':
      return d.getUTCDate();
    case 'hour':
      return d.getUTCHours();
    case 'minute':
      return d.getUTCMinutes();
    case 'second':
      return d.getUTCSeconds();
    case 'millisecond':
      return d.getUTCMilliseconds();
    default:
      // ISO weekday, Monday = 1 ... Sunday = 7
      return d.getUTCDay() || 7;
  }
}

export const TRUNC_UNITS = ['year', 'month', 'week', 'day', 'hour', 'minute', 'second'].flatMap(
  (u) => [u, `${u}s`],
);

// start of the year/month/ISO week/... that v falls in
export function truncDate(v: DateValue, unit: string): DateValue {
  const u = unit.endsWith('s') ? unit.slice(0, -1) : unit;
  const d = new Date(v.ms);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const keepsDate = u === 'year' || u === 'month' || u === 'week' || u === 'day';
  let ms: number;
  switch (u) {
    case 'year':
      ms = utc(y, 1, 1);
      break;
    case 'month':
      ms = utc(y, m, 1);
      break;
    case 'week':
      // ISO weeks start on Monday
      ms = utc(y, m, day) - ((d.getUTCDay() + 6) % 7) * FIXED_UNITS.day;
      break;
    case 'day':
      ms = utc(y, m, day);
      break;
    case 'hour':
      ms = utc(y, m, day, d.getUTCHours());
      break;
    case 'minute':
      ms = utc(y, m, day, d.getUTCHours(), d.getUTCMinutes());
      break;
    default:
      ms = utc(y, m, day, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
  }
  return { ms, dateOnly: v.dateOnly && keepsDate };
}

// ISO 8601 week number: the week with the year's first Thursday is week 1
export function isoWeek(v: DateValue): number {
  const d = new Date(v.ms);
  const weekday = (d.getUTCDay() + 6) % 7; // Monday = 0
  const thursday =
    utc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) + (3 - weekday) * FIXED_UNITS.day;
  const jan1 = utc(new Date(thursday).getUTCFullYear(), 1, 1);
  return Math.floor((thursday - jan1) / FIXED_UNITS.week) + 1;
}

export const DATE_BUILTINS = [
  new Builtin(
    'parse_date',
    ['s'],
    "normalized ISO string, or null if s isn't a valid ISO date",
    ([v]) => {
      if (typeof v !== 'string') return null;
      const d = parseIso(v);
      return d && formatIso(d);
    },
  ),
  new Builtin('now', [], 'current time as an ISO timestamp', (_args, rt, span) =>
    dateResult('now', { ms: rt.now(), dateOnly: false }, span),
  ),
  new Builtin(
    'to_epoch_ms',
    ['d'],
    'milliseconds since 1970-01-01T00:00:00Z',
    ([v], _rt, span) => dateArg('to_epoch_ms', v, span).ms,
  ),
  new Builtin(
    'from_epoch_ms',
    ['ms'],
    'ISO timestamp from epoch milliseconds',
    ([v], _rt, span) => {
      if (typeof v !== 'number') fail(`from_epoch_ms() expects a number, got ${typeOf(v)}`, span);
      return dateResult('from_epoch_ms', { ms: Math.trunc(v), dateOnly: false }, span);
    },
  ),
  new Builtin(
    'date_add',
    ['d', 'amount', 'unit'],
    'adds whole years, months, weeks, days, hours, minutes, seconds or milliseconds',
    ([d, n, u], _rt, span) => {
      const v = dateArg('date_add', d, span);
      const out = addToDate(v, intArg('date_add', n, span), unitArg('date_add', u, span));
      return dateResult('date_add', out, span);
    },
  ),
  new Builtin(
    'date_diff',
    ['from', 'to', 'unit'],
    'whole units between two dates, truncated toward zero',
    ([a, b, u], _rt, span) =>
      diffDates(
        dateArg('date_diff', a, span),
        dateArg('date_diff', b, span),
        unitArg('date_diff', u, span),
      ),
  ),
  new Builtin(
    'date_format',
    ['d', 'pattern'],
    'YYYY YY MMMM MMM MM M DD D dddd ddd HH H mm ss SSS; [text] is literal',
    ([d, p], rt, span) => {
      const v = dateArg('date_format', d, span);
      if (typeof p !== 'string')
        fail(`date_format() expects a pattern string, got ${typeOf(p)}`, span);
      rt.tick(p.length, span);
      return formatDate(v, p);
    },
  ),
  new Builtin(
    'date_part',
    ['d', 'part'],
    'year, month, day, hour, minute, second, millisecond or weekday (Monday = 1)',
    ([d, p], _rt, span) => {
      const v = dateArg('date_part', d, span);
      if (typeof p !== 'string' || !DATE_PARTS.includes(p)) {
        fail(`date_part(): part must be one of ${DATE_PARTS.join(', ')}`, span);
      }
      return datePart(v, p);
    },
  ),
  new Builtin(
    'date_trunc',
    ['d', 'unit'],
    'start of the year, month, ISO week (Monday), day, hour, minute or second',
    ([d, u], _rt, span) => {
      const v = dateArg('date_trunc', d, span);
      if (typeof u !== 'string' || !TRUNC_UNITS.includes(u)) {
        fail('date_trunc(): unit must be year, month, week, day, hour, minute or second', span);
      }
      return dateResult('date_trunc', truncDate(v, u), span);
    },
  ),
  new Builtin('iso_week', ['d'], 'ISO 8601 week number, 1-53', ([d], _rt, span) =>
    isoWeek(dateArg('iso_week', d, span)),
  ),
];
