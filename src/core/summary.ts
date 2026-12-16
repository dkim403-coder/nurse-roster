import type { Cell, Nurse, Settings } from './types.ts';
import { OFF } from './types.ts';

export interface RowSummary { duty: Record<string, number>; leave: Record<string, number>; off: number; hours: number }

/** 근무시간 = Σ(배정 듀티 근무시간) + Σ(휴가 종류별 인정 시간) */
export function summarize(cells: Cell[], s: Pick<Settings, 'duties' | 'leaveTypes'>): RowSummary {
  const r: RowSummary = { duty: {}, leave: {}, off: 0, hours: 0 };
  for (const { c } of cells) {
    if (c === OFF) { r.off++; continue; }
    const d = s.duties.find((x) => x.id === c);
    if (d) { r.duty[c] = (r.duty[c] ?? 0) + 1; r.hours += d.hours; continue; }
    const l = s.leaveTypes.find((x) => x.id === c);
    if (l) { r.leave[c] = (r.leave[c] ?? 0) + 1; r.hours += l.hours; if (l.countsAsOff) r.off++; }
  }
  return r;
}

/** 표에서 구분선을 긋는 데 쓰는 그룹. 그룹을 나누지 않거나 없어진 그룹이면 빈 글자 */
export const groupOf = (n: Pick<Nurse, 'group'>, s: Pick<Settings, 'groups'>) => (s.groups.includes(n.group) ? n.group : '');

export const cellLabel = (c: string, s: Pick<Settings, 'duties' | 'leaveTypes'>) =>
  c === OFF ? OFF : s.duties.find((d) => d.id === c)?.short ?? s.leaveTypes.find((l) => l.id === c)?.label ?? c;
