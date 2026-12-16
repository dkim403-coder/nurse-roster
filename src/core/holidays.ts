import * as pkg from '@hyunbinseo/holidays-kr/all';
import { dow, isDate } from './dates.ts';
import type { DayType, Settings } from './types.ts';

type Table = Record<string, readonly string[]>;
const tables = pkg as unknown as Record<string, Table>;

export const hasYear = (year: string) => !!tables[`y${year}`];
const fromPackage = (d: string): string | null => tables[`y${d.slice(0, 4)}`]?.[d]?.join(', ') ?? null;

type Overrides = Settings['holidayOverrides'];

/** 휴일 이름. 휴일이 아니면 null. 직접 편집한 내용이 패키지 데이터보다 우선한다. */
export function holidayName(d: string, ov: Overrides): string | null {
  const o = ov[d];
  if (o) return o.on ? o.name || '휴일' : null;
  return fromPackage(d);
}

export function dayType(d: string, ov: Overrides): DayType {
  if (holidayName(d, ov)) return 'holiday';
  const w = dow(d);
  return w === 0 || w === 6 ? 'weekend' : 'weekday';
}

/** 기간에 걸친 연도 중 패키지에 데이터가 없는 연도 */
export function missingYears(days: string[]): string[] {
  return [...new Set(days.map((d) => d.slice(0, 4)))].filter((y) => !hasYear(y));
}

export function toggleHoliday(d: string, name: string, ov: Overrides): Overrides {
  const next = { ...ov };
  const on = !holidayName(d, ov);
  delete next[d];
  const base = fromPackage(d);
  if (on !== !!base || (on && name && name !== base)) next[d] = { on, name: on ? name || '휴일' : base ?? '' };
  return next;
}

export interface HolidayFile { type: 'roster-holidays'; holidays: { date: string; name: string }[]; removed: string[] }

export function exportHolidays(years: string[], ov: Overrides): HolidayFile {
  const dates = new Set<string>(Object.keys(ov));
  for (const y of years) for (const d of Object.keys(tables[`y${y}`] ?? {})) dates.add(d);
  const list = [...dates].sort();
  return {
    type: 'roster-holidays',
    holidays: list.filter((d) => holidayName(d, ov)).map((d) => ({ date: d, name: holidayName(d, ov)! })),
    removed: list.filter((d) => !holidayName(d, ov)),
  };
}

export function importHolidays(data: unknown, ov: Overrides): Overrides {
  const f = data as Partial<HolidayFile> | null;
  if (!f || !Array.isArray(f.holidays)) throw new Error('공휴일 파일 형식이 아닙니다.');
  const next = { ...ov };
  for (const h of f.holidays) {
    if (!isDate(h?.date)) throw new Error(`날짜 형식이 잘못되었습니다: ${String(h?.date)}`);
    if (fromPackage(h.date) === h.name) delete next[h.date];
    else next[h.date] = { on: true, name: String(h.name ?? '휴일') };
  }
  for (const d of f.removed ?? []) if (isDate(d)) next[d] = { on: false, name: fromPackage(d) ?? '' };
  return next;
}
