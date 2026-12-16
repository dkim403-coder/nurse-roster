import { defaultSettings, need, newNurse, sameNeeds } from '../src/core/defaults.ts';
import { addDays, range } from '../src/core/dates.ts';
import { check } from '../src/core/evaluate.ts';
import { ensureRoles } from '../src/core/roles.ts';
import { compile } from '../src/core/problem.ts';
import type { Config, Nurse, Roster, RuleKey } from '../src/core/types.ts';
import { RULE_KEYS } from '../src/core/types.ts';

/** 모든 제약을 끈 작은 설정. 2026-12-14(월)부터 시작한다. */
export function tiny(nurses: Partial<Nurse>[], days: number, mode: 2 | 3 = 2): Config {
  const s = defaultSettings(mode);
  s.start = '2026-12-14'; s.end = addDays(s.start, days - 1);
  for (const k of RULE_KEYS) s.constraints.rules[k].mode = 'off';
  for (const d of s.duties) s.needs[d.id] = sameNeeds(need(0, 99, [0, 0, 0]));
  return { settings: s, nurses: nurses.map((n, i) => newNurse({ id: `n${i}`, name: `근무자${i}`, ...n })), mentors: [], avoids: [], carry: {} };
}
export const on = (c: Config, k: RuleKey, mode: 'hard' | 'soft' = 'hard') => { c.settings.constraints.rules[k].mode = mode; return c; };

/** 'D N . 년' 같은 줄을 근무표로. '.'은 OFF */
export function sheet(c: Config, ...rows: string[]): Roster {
  return Object.fromEntries(rows.map((r, i) => [c.nurses[i].id, r.split(' ').map((x) => {
    const [code, s, r] = x.split('/');
    return code === '.' ? { c: 'OFF' } : { c: code, s: s === '0' ? undefined : s ? +s : c.nurses[i].sector, ...(r ? { r: r as 'C' } : {}) };
  })]));
}
export const run = (c: Config, ...rows: string[]) => { const p = compile(c), s = sheet(c, ...rows); return check(p, rows.some((r) => r.includes('/')) ? s : ensureRoles(p, s)); };
export const days = (c: Config) => range(c.settings.start, c.settings.end);
/** rule → 위반 횟수 */
export const counts = (c: Config, ...rows: string[]) => {
  const o: Record<string, number> = {};
  for (const v of run(c, ...rows).violations) o[v.rule] = (o[v.rule] ?? 0) + v.count;
  return o;
};
