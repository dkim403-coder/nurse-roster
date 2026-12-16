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

/**
 * 표에서 굵은 선으로 묶는 칸막이. 같은 번호끼리 한 묶음이고 이름은 묶음의 이름이다.
 * 관리자는 따로 묶는다. 나머지는 맨 위부터 마지막 차지 가능자까지가 차지 묶음(사이에 낀 사람도 포함), 그 아래는 본래 섹터가 바뀔 때마다 나눈다. 관리자가 아닌 상근은 이웃 묶음에 넣는다.
 */
export function blocks(nurses: Nurse[], s: Pick<Settings, 'duties' | 'sectors'>): { id: number; name: string }[] {
  const last = nurses.findLastIndex((n) => n.charge === 'yes' && !n.manager), office = (n: Nurse) => n.allowed.length > 0 && n.allowed.every((c) => s.duties.find((d) => d.id === c)?.custom);
  const out: { id: number; name: string }[] = [];
  nurses.forEach((n, i) => {
    const prev = out[i - 1], lead = office(n) ? nurses.slice(i).find((x) => !office(x) && !x.manager) ?? n : n;
    const name = n.manager ? '관리자' : i <= last ? '차지' : office(n) && prev && !nurses[i - 1].manager ? prev.name : s.sectors[lead.sector - 1] ?? '';
    out.push(prev && prev.name === name ? prev : { id: (prev?.id ?? -1) + 1, name });
  });
  return out;
}

export const cellLabel = (c: string, s: Pick<Settings, 'duties' | 'leaveTypes'>) =>
  c === OFF ? OFF : s.duties.find((d) => d.id === c)?.short ?? s.leaveTypes.find((l) => l.id === c)?.label ?? c;
