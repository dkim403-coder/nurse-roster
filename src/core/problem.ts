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
  /** [d][상태][섹터] 평소 섹터 인원. 날마다 이 수에 맞춰 섹터 인원이 들쭉날쭉하지 않게 한다 */
  goal: number[][][];
  weeks: Week[];
  badNext: boolean[][]; // 전환 금지 [a][b]
  badRest: boolean[][][]; // [간격 1|2][a][b]
  patterns: number[][];
  maxDuty: number[];
  /** [n][d] 인원·섹터·차지에 세지 않는 날(프리셉터 기간, 인원 제외) */
  shadow: boolean[][];
  training: boolean[][]; // [n][d] 프리셉터 기간
  /** 추가 유형으로 일해도 데이 인원에 더하는 사람 */
  asDay: boolean[];
  day: number; // 데이 상태 번호
  /** 맞출 OFF 수. 해당 없으면 null */
  offGoal: (number | null)[];
  /** 듀티 비율. duties끼리 같게 맞추거나, pref를 다른 듀티보다 gap개 많게 맞춘다 */
  mix: ({ duties: number[]; pref: number; gap: number } | null)[];
  offPools: number[][]; // 섹터별 OFF 비교 대상
  /** 프리셉티 a가 프리셉터 b의 근무를 따라간다. days[d]: 'same'=똑같이, 'within'=휴가·오프 입력이 있어 쉬어도 됨, null=기간 밖 */
  follows: { a: number; b: number; hard: boolean; days: ('same' | 'within' | null)[] }[];
  /** [n][d] 독립 초기라 최대 인원에 세지 않는 날 */
  novice: boolean[][];
  noviceDay: boolean[]; // 독립 초기인 사람이 한 명이라도 있는 날
  /** 독립 초기인 사람이 채울 근무일수. 해당 없으면 null */
  target: (number | null)[];
  capable: boolean[][]; // [n][d] 차지 가능
  train: boolean[][]; // [n][d] 그날 차지 트레이닝 중
  /** 날짜별로 차지 자리에 앉는 우선순위 */
  seatOrder: number[][];
  trainOrder: number[][];
  separate: boolean;
  mentors: { a: number; b: number; hard: boolean }[];
  avoids: { a: number; b: number; hard: boolean }[];
  pools: { night: number[]; weekend: number[]; holiday: number[] };
}

/** 넘길 수 없는 인원. 최대를 비우면 기본 인원이다. */
export const cap = (n: StaffNeed) => n.max ?? Math.max(n.min, n.base);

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
    // 상근처럼 추가 유형 하나만 하는 사람은 필요 인원이 없으므로 평일 근무, 주말·공휴일 OFF로 정한다.
    // 근무일수·주간 갯수·랜덤 오프를 따로 정했으면 그 값에 맞춰 엔진이 배정한다.
    const office = n.allowed.length === 1 && s.duties.some((d) => d.custom && d.id === n.allowed[0])
      && n.minDays == null && n.maxDays == null && n.partTimeMax == null && !n.randomOff && !n.weekly.length;
    days.forEach((d, t) => {
      let code = OFF;
      const long = covers(n.longLeaves, d), e = n.entries[d];
      if (long) { code = long.type; f[t] = REST; }
      else if (e) {
        code = e.code;
        if (!e.wish || (!opt.relax && (e.mode ?? n.wishMode) === 'hard')) f[t] = REST;
      } else if (random[i].has(t)) f[t] = REST;
      else if (office) f[t] = types[t] === 'weekday' ? st(n.allowed[0]) : REST;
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

  const training = nurses.map((n) => days.map((d) => !!n.preceptor && (!n.preceptor.from || d >= n.preceptor.from) && (!n.preceptor.to || d <= n.preceptor.to)));
  const canBase = nurses.map((_, i) => base.some((b, k) => b && allowed[i][k]));
  const shadow = nurses.map((n, i) => training[i].map((x) => x || (canBase[i] && n.counted === false)));

  const novice = nurses.map((n, i) => days.map((d, t) => !shadow[i][t] && !!n.novice && (!n.novice.from || d >= n.novice.from) && (!n.novice.to || d <= n.novice.to)));
  // 기준 OFF 수를 남기고 모두 근무하되, 휴가 인정 시간을 포함해 기준 근무시간은 넘기지 않는다(12시간 근무에서 지나치게 많아지지 않도록).
  const target = nurses.map((n, i) => {
    if (!novice[i].some(Boolean)) return null;
    let leave = 0, credit = 0;
    restCode[i].forEach((code, t) => { if (!offCount[i][t]) { leave++; credit += s.leaveTypes.find((l) => l.id === code)?.hours ?? 0; } });
    const hours = Math.max(0, ...s.duties.filter((_, k) => allowed[i][k + 1]).map((d) => d.hours));
    const byHours = s.refHours > 0 && hours > 0 ? Math.floor((s.refHours - credit) / hours) : Infinity;
    const want = Math.max(n.minDays ?? 0, Math.min(T - leave - s.refOff, byHours));
    return Math.max(0, Math.min(want, n.maxDays ?? Infinity, n.partTimeMax ?? Infinity));
  });

  // 공정성 비교 대상: 파트타임, 공정성 제외, 휴가와 프리셉터 기간으로 기간의 30% 이상을 비우는 사람은 뺀다
  const bases = dutyIds.map((_, k) => k + 1).filter((k) => base[k]);
  const pool = nurses.flatMap((n, i) => {
    const away = days.filter((d, t) => training[i][t] || covers(n.longLeaves, d) || (n.entries[d] && n.entries[d].code !== OFF)).length;
    return n.partTimeMax == null && !n.fairExclude && away < T * 0.3 ? [i] : [];
  });
  const capable = nurses.map((n, i) => days.map((_, t) => n.charge === 'yes' && !shadow[i][t]));
  const train = nurses.map((n, i) => days.map((d, t) => !shadow[i][t] && n.charge === 'train' && (!n.trainFrom || d >= n.trainFrom) && (!n.trainTo || d <= n.trainTo)));
  // 목록 순서가 기본이고, 잠근 칸의 역할은 그대로 지키도록 앞으로 당긴다. 역할 없이 잠근 사람은 맨 뒤로 보낸다.
  const order = (t: number, ok: (n: number) => boolean) => {
    const at = (n: number) => opt.locks?.[nurses[n].id]?.[t];
    const rank = (n: number) => {
      const c = at(n);
      if (!c?.lock || !st(c.c)) return 2;
      if (c.r === 'T' || (c.r === 'S' && nurses.some((_, m) => at(m)?.c === c.c && at(m)?.r === 'T'))) return 0;
      return c.r === 'C' ? 1 : 3;
    };
    return nurses.map((_, n) => n).filter(ok).map((n) => ({ n, r: rank(n) })).sort((a, b) => a.r - b.r || a.n - b.n).map((x) => x.n);
  };
  const part = (i: number, f: (d: string, t: number) => unknown) => days.filter((d, t) => f(d, t)).length;
  const follower = nurses.map((_, i) => part(i, (_d, t) => training[i][t]) >= T * 0.3);
  const offGoal = nurses.map((n, i) => {
    if (!s.refOff || !canBase[i] || n.partTimeMax != null || target[i] != null || follower[i]) return null;
    const away = part(i, (d) => covers(n.longLeaves, d) || (n.entries[d] && !isOff(n.entries[d].code)));
    return away < T * 0.3 ? s.refOff : Math.round((s.refOff * (T - away)) / T);
  });
  const mix = nurses.map((n, i) => {
    const duties = dutyIds.map((_, k) => k + 1).filter((k) => base[k] && allowed[i][k]);
    if (duties.length < 2 || follower[i]) return null;
    const pref = n.prefer ? st(n.prefer.duty) : 0;
    return duties.includes(pref) ? { duties, pref, gap: n.prefer!.gap } : { duties, pref: 0, gap: 0 };
  });
  const offPools = s.sectors.map((_, k) => pool.filter((i) => canBase[i] && nurses[i].sector === k + 1));
  const needOf = days.map((_, t) => [null, ...s.duties.map((d) => (d.custom ? null : s.needs[d.id]?.[types[t]] ?? null))]);
  const asDay = nurses.map((n, i) => n.counted === true && !canBase[i]);
  const goal = sectorGoals();

  /**
   * 기본 인원에서 섹터 필요 인원을 채우고 남는 자리를 섹터에 나눈다.
   * 설정이 같은 날은 모두 같은 수가 되고, 남는 자리는 본래 인원에 견주어 일이 적은 섹터에 준다.
   */
  function sectorGoals(): number[][][] {
    const K = s.sectors.length, seat = s.chargeSeat === 'separate';
    const avail = nurses.map((n, i) => (canBase[i] ? Math.min(part(i, (_d, t) => fixed[i][t] !== 0 && !shadow[i][t]), n.partTimeMax ?? Infinity) : 0));
    const room = s.sectors.map((_, k) => nurses.reduce((a, n, i) => a + (n.sector === k + 1 ? avail[i] : 0), 0));
    const chief = s.sectors.map((_, k) => nurses.reduce((a, n, i) => a + (n.sector === k + 1 && n.charge === 'yes' ? avail[i] : 0), 0));
    const load = room.map(() => 0);
    // 필요 인원이 같은 날끼리 묶는다. 남는 자리 수가 달라도(주말, 상근 포함 등) 같은 순서로 늘려 섹터가 엇갈리지 않게 한다
    const same = new Map<string, { at: { t: number; k: number; extra: number }[]; need: number[]; seats: number }>();
    days.forEach((_, t) => needOf[t].forEach((n, k) => {
      if (!n) return;
      const office = k === st('D') ? nurses.filter((_x, i) => asDay[i] && (fixed[i][t] > 0 || (fixed[i][t] < 0 && types[t] === 'weekday'))).length : 0;
      const g = Array.from({ length: K }, (_x, j) => n.sectors[j] ?? 0), seats = seat ? n.charge : 0, key = [k, seats, ...g].join();
      if (!same.has(key)) same.set(key, { at: [], need: g, seats });
      same.get(key)!.at.push({ t, k, extra: n.base - office - seats - g.reduce((a, b) => a + b, 0) });
    }));
    const groups = [...same.values()].sort((a, b) => b.at.length - a.at.length), chiefs = chief.reduce((a, b) => a + b, 0);
    for (const g of groups) load.forEach((_, j) => { load[j] += g.at.length * (g.need[j] + (chiefs ? (g.seats * chief[j]) / chiefs : 0)); });
    const out = days.map(() => Array.from({ length: S + 1 }, () => Array<number>(K).fill(0)));
    for (const g of groups) {
      for (const { t, k } of g.at) out[t][k] = [...g.need];
      for (let x = 0; ; x++) {
        const more = g.at.filter((d) => d.extra > x);
        if (!more.length) break;
        let best = 0, low = Infinity;
        room.forEach((r, j) => { const v = r ? (load[j] + more.length) / r : Infinity; if (v < low - 1e-9) { low = v; best = j; } });
        load[best] += more.length;
        for (const { t, k } of more) out[t][k][best]++;
      }
    }
    return out;
  }
  const rotating = pool.filter((i) => bases.every((k) => allowed[i][k]));

  return {
    cfg, days, T, types, nurses, index, excluded, S, dutyIds, base, night: st('N') || -1, allowed, fixed, fixedSector, random,
    restCode, offCount, K: s.sectors.length, weeks, badNext, badRest,
    carry: codes.map((r) => Int8Array.from({ length: C }, (_, i) => (r[i] ? st(r[i]!) : 0))),
    carryOff: codes.map((r) => Uint8Array.from({ length: C }, (_, i) => (r[i] ? isOff(r[i]!) : 0))),
    carryKnown: codes.map((r) => Array.from({ length: C }, (_, i) => !!r[i])),
    need: needOf, goal,
    shadow, training, asDay, day: st('D'), offGoal, mix, offPools, novice, noviceDay: days.map((_, t) => novice.some((r) => r[t])), target, capable, train,
    follows: nurses.flatMap((n, a) => {
      const b = n.preceptor ? index.get(n.preceptor.id) : undefined;
      return b === undefined || b === a ? [] : [{ a, b, hard: n.preceptor!.mode === 'hard', days: days.map((d, t) => (!shadow[a][t] ? null : n.entries[d] || covers(n.longLeaves, d) ? 'within' as const : 'same' as const)) }];
    }),
    separate: s.chargeSeat === 'separate',
    seatOrder: days.map((_, t) => order(t, (n) => capable[n][t])),
    trainOrder: days.map((_, t) => order(t, (n) => train[n][t])),
    patterns: c.patterns.filter((p) => p.length > 1 && p.every((x) => x === OFF || st(x))).map((p) => p.map(st)),
    maxDuty: [0, ...dutyIds.map((id) => c.maxConsecDuty[id] ?? 0)],
    mentors: cfg.mentors.flatMap((m) => pair(m.junior, m.senior, m.mode)),
    avoids: cfg.avoids.flatMap((m) => pair(m.a, m.b, m.mode)),
    pools: { night: rotating.filter((i) => !mix[i]?.pref), weekend: rotating, holiday: rotating },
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
