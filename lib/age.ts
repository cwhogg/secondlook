/**
 * Patient age travels through the app as a string. Whole years are a bare
 * number ("34") — unchanged from before, so prompts, stored cases and
 * benchmark payloads keep their shape. Under one year the string carries
 * its unit ("6 weeks", "8 months"), because an infant recorded as "1"
 * reaches every stage as a one-year-old.
 */
export type AgeUnit = 'years' | 'months' | 'weeks';

export const AGE_LIMITS: Record<AgeUnit, { min: number; max: number }> = {
  years: { min: 1, max: 120 },
  months: { min: 1, max: 23 },
  weeks: { min: 1, max: 51 },
};

export function isAgeUnit(v: unknown): v is AgeUnit {
  return v === 'years' || v === 'months' || v === 'weeks';
}

/** The age string sent to the pipeline: "34", "8 months", "1 week". */
export function composeAge(value: string | number | null | undefined, unit?: unknown): string {
  const typed = String(value ?? '').trim();
  if (!typed) return '';
  // Number inputs keep what was typed ("06"); normalize whole numbers.
  const v = /^\d+$/.test(typed) ? String(parseInt(typed, 10)) : typed;
  if (unit === 'months' || unit === 'weeks') {
    return `${v} ${Number(v) === 1 ? unit.slice(0, -1) : unit}`;
  }
  return v;
}

/** Age in years as a number, for demographic matching. NaN when unparseable. */
export function ageInYears(age: string | number | null | undefined): number {
  const s = String(age ?? '').trim().toLowerCase();
  const n = parseFloat(s);
  if (Number.isNaN(n)) return NaN;
  if (/\bweeks?\b/.test(s)) return n / 52;
  if (/\bmonths?\b/.test(s)) return n / 12;
  if (/\bdays?\b/.test(s)) return n / 365;
  return parseInt(s, 10); // plain years: same result as the parseInt this replaced
}

/** One-line form: "34yo" for whole years (as before), "6 weeks old" otherwise. */
export function ageShort(age: string | number | null | undefined): string {
  const s = String(age ?? '').trim();
  return /^\d+(\.\d+)?$/.test(s) ? `${s}yo` : `${s} old`;
}

/** Sentence form: "34-year-old", "6-week-old". */
export function ageAdjective(age: string | number | null | undefined): string {
  const s = String(age ?? '').trim();
  if (/^\d+(\.\d+)?$/.test(s)) return `${s}-year-old`;
  const m = s.match(/^(\d+(?:\.\d+)?)\s*(week|month|day)s?$/i);
  return m ? `${m[1]}-${m[2].toLowerCase()}-old` : s;
}
