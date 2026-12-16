import { addDays, dow, isDate, minutes, range } from './dates.ts';
import { dayType } from './holidays.ts';
import type { Config, DayType, LongLeave, Nurse, Roster, StaffNeed } from './types.ts';
import { OFF } from './types.ts';

/** 전월 이월 일수. 상태 배열은 [이월 7일][기간 T일]로 이어진다. */
export const C = 7;
export const REST = 0;

export interface Week { from: number; to: number; /** 기간 안이거나 이월 자료가 있는 날만으로 7일이 채워지는지는 근무자별로 다르다 */ complete: boolean }

/** 설정을 배열·정수로 풀어 놓은 것. 검사기와 두 엔진이 함께 쓴다. 상태 0=쉼, k=k번째 듀티(1부터) */
export interface Problem {
  cfg: Config;
  days: string[];
  T: number;
  types: DayType[];
  nurses: Nurse[];
  index: Map<string, number>;
  excluded: Nurse[];
  S: number; // 듀티 수
  dutyIds: string[];
  base: boolean[]; // [상태]
  night: number; // 나이트 상태 번호 (없으면 -1)
  allowed: boolean[][]; // [n][상태]
  /** 엔진이 바꿀 수 없는 칸. -1=자유 */
  fixed: Int8Array[];
  fixedSector: Int8Array[]; // 0=자유
  random: Set<number>[]; // 무작위 오프로 고정한 날
  restCode: string[][]; // 쉬는 날일 때 칸에 들어갈 코드
  offCount: Uint8Array[]; // 쉬는 날일 때 OFF 집계 여부
  carry: Int8Array[]; // 길이 C
  carryOff: Uint8Array[];
  carryKnown: boolean[][];
  need: (StaffNeed | null)[][]; // [d][상태]
  K: number; // 섹터 수
  weeks: Week[];
  badNext: boolean[][]; // 전환 금지 [a][b]
  badRest: boolean[][][]; // [간격 1|2][a][b]
  patterns: number[][];
  maxDuty: number[];
  mentors: { a: number; b: number; hard: boolean }[];
  avoids: { a: number; b: number; hard: boolean }[];
  pools: { night: number[]; weekend: number[]; holiday: number[] };
}

export const covers = (ls: LongLeave[], d: string) => ls.find((l) => l.start <= d && d <= l.end);
export const isExcluded = (n: Nurse, days: string[]) => days.length > 0 && days.every((d) => covers(n.longLeaves, d));

export function compile(cfg: Config, opt: { locks?: Roster; random?: Set<number>[]; /** 희망을 고정하지 않고 벌점으로 다룬다(해가 없을 때의 진단용) */ relax?: boolean } = {}): Problem {
  const { settings: s } = cfg;
  const c = s.constraints;
  const days = range(s.start, s.end);
  const T = days.length;
  const nurses = cfg.nurses.filter((n) => !isExcluded(n, days));
  const excluded = cfg.nurses.filter((n) => isExcluded(n, days));
  const index = new Map(nurses.map((n, i) => [n.id, i]));
  const dutyIds = s.duties.map((d) => d.id);
  const S = dutyIds.length;
  const st = (code: string) => dutyIds.indexOf(code) + 1; // 듀티가 아니면 0
  const base = [false, ...s.duties.map((d) => !d.custom)];
  const offLeave = new Set(s.leaveTypes.filter((l) => l.countsAsOff).map((l) => l.id));
  const isOff = (code: string) => (code === OFF || offLeave.has(code) ? 1 : 0);
  const types = days.map((d) => dayType(d, s.holidayOverrides));

  const allowed = nurses.map((n) => [true, ...s.duties.map((d) => (n.allowed.length ? n.allowed.includes(d.id) : !d.custom))]);
  const random = nurses.map((_, i) => opt.random?.[i] ?? new Set<number>());
  const fixed: Int8Array[] = [], fixedSector: Int8Array[] = [], restCode: string[][] = [], offCount: Uint8Array[] = [];
  nurses.forEach((n, i) => {
    const f = new Int8Array(T).fill(-1), fs = new Int8Array(T), rc: string[] = [];
    const locked = opt.locks?.[n.id];
    days.forEach((d, t) => {
      let code = OFF;
      const long = covers(n.longLeaves, d), e = n.entries[d];
      if (long) { code = long.type; f[t] = REST; }
      else if (e) {
        code = e.code;
        if (!e.wish || (!opt.relax && (e.mode ?? n.wishMode) === 'hard')) f[t] = REST;
      } else if (random[i].has(t)) f[t] = REST;
      const L = locked?.[t];
      if (L?.lock) { f[t] = st(L.c); fs[t] = L.s ?? 0; if (!st(L.c)) code = L.c; }
      rc.push(code);
    });
    fixed.push(f); fixedSector.push(fs); restCode.push(rc);
    offCount.push(Uint8Array.from(rc, isOff));
  });

  const carryDays = isDate(s.start) ? range(addDays(s.start, -C), addDays(s.start, -1)) : [];
  const codes = nurses.map((n) => carryDays.map((d) => cfg.carry[n.id]?.[d]));

  const weeks: Week[] = [];
  for (let t = 0; t < T; ) {
    const back = (dow(days[t]) - s.weekStart + 7) % 7;
    const from = t - back, to = from + 6;
    weeks.push({ from, to, complete: to < T });
    t = to + 1;
  }

  const bad = () => Array.from({ length: S + 1 }, () => Array<boolean>(S + 1).fill(false));
  const badNext = bad();
  for (const f of c.forbiddenTransitions) if (st(f.from) && st(f.to)) badNext[st(f.from)][st(f.to)] = true;
  const badRest = [1, 2].map((gap) => {
    const m = bad();
    s.duties.forEach((a, i) => s.duties.forEach((b, j) => {
      const end = minutes(a.end) + (minutes(a.end) <= minutes(a.start) ? 1440 : 0);
      m[i + 1][j + 1] = gap * 1440 + minutes(b.start) - end < c.minRestHours * 60;
    }));
    return m;
  });

  const pair = (a: string, b: string, mode: string) =>
    index.has(a) && index.has(b) && a !== b ? [{ a: index.get(a)!, b: index.get(b)!, hard: mode === 'hard' }] : [];

  // 공정성 비교 대상: 파트타임, 공정성 제외, 휴가로 기간의 30% 이상을 비우는 사람은 뺀다
  const bases = dutyIds.map((_, k) => k + 1).filter((k) => base[k]);
  const pool = nurses.flatMap((n, i) => {
    const away = days.filter((d) => covers(n.longLeaves, d) || (n.entries[d] && n.entries[d].code !== OFF)).length;
    return n.partTimeMax == null && !n.fairExclude && away < T * 0.3 ? [i] : [];
  });
  const rotating = pool.filter((i) => bases.every((k) => allowed[i][k]));

  return {
    cfg, days, T, types, nurses, index, excluded, S, dutyIds, base, night: st('N') || -1, allowed, fixed, fixedSector, random,
    restCode, offCount, K: s.sectors.length, weeks, badNext, badRest,
    carry: codes.map((r) => Int8Array.from({ length: C }, (_, i) => (r[i] ? st(r[i]!) : 0))),
    carryOff: codes.map((r) => Uint8Array.from({ length: C }, (_, i) => (r[i] ? isOff(r[i]!) : 0))),
    carryKnown: codes.map((r) => Array.from({ length: C }, (_, i) => !!r[i])),
    need: types.map((ty) => [null, ...s.duties.map((d) => (d.custom ? null : s.needs[d.id]?.[ty] ?? null))]),
    patterns: c.patterns.filter((p) => p.length > 1 && p.every((x) => x === OFF || st(x))).map((p) => p.map(st)),
    maxDuty: [0, ...dutyIds.map((id) => c.maxConsecDuty[id] ?? 0)],
    mentors: cfg.mentors.flatMap((m) => pair(m.junior, m.senior, m.mode)),
    avoids: cfg.avoids.flatMap((m) => pair(m.a, m.b, m.mode)),
    pools: { night: rotating, weekend: rotating, holiday: rotating },
  };
}

/** 이 근무자에게 주간 갯수를 판정할 수 있는 주인지. 앞쪽은 이월 자료가 있어야 하고 뒤쪽이 잘린 주는 '이하'만 본다. */
export function weekStatus(p: Problem, n: number, w: Week): 'full' | 'partial' {
  if (!w.complete) return 'partial';
  for (let t = w.from; t < 0; t++) if (!p.carryKnown[n][C + t]) return 'partial';
  return 'full';
}

/** 섹터 배치 비용. null이면 배치할 수 없다. */
export type SectorKind = 'home' | 'cover' | 'exception';
export function sectorKind(n: Nurse, k: number): { kind: SectorKind; rank: number } | null {
  if (k === n.sector) return { kind: 'home', rank: 0 };
  if (k > n.sector) return { kind: 'cover', rank: 1 };
  const r = n.exceptions.indexOf(k);
  return r >= 0 ? { kind: 'exception', rank: r + 1 } : null;
}
