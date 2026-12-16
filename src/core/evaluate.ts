import { md } from './dates.ts';
import type { Problem } from './problem.ts';
import { C, REST, cap, covers, sectorKind, weekStatus } from './problem.ts';
import { HARD } from './sectors.ts';
import type { ItemWeightKey, Roster, RuleKey, Violation } from './types.ts';
import { OFF } from './types.ts';

export const LABEL: Record<RuleKey | ItemWeightKey | 'fixedDuty' | 'partTime' | 'leave' | 'sectorBan' | 'wishCap' | 'empty' | 'role' | 'preceptor', string> = {
  staffing: '듀티당 인원', sectorNeed: '섹터 필요 인원', sectorEven: '섹터 인원 균등', crewEven: '근무조 구성 균등', subSeat: '서브 자리', chiefMax: '차지 가능자 겹침', sectorCover: '하위 섹터 커버', sectorException: '예외 섹터 배치',
  charge: '차지 인원', trainee: '차지 트레이닝 겹침', noviceMax: '독립 초기 겹침', noviceOver: '독립 초기 인원 초과', noviceOff: '독립 초기 오프 맞춤', staffBase: '기본 인원', offGoal: '기준 OFF 수', offEven: '전체 OFF 균등', fairOff: '섹터 내 OFF 균등', offGap: '섹터 내 OFF 최대 차이', dutyMix: '데이·나이트 비율', role: '차지 자리', preceptor: '프리셉터 동행', maxConsecDuty: '듀티별 최대 연속', maxConsecTotal: '복합 최대 연속', transition: '듀티 전환 금지',
  minRest: '최소 휴식시간', nightOff: '나이트 후 필수 오프', pattern: '징검다리 패턴', workdays: '근무일수',
  fairNight: '나이트 공정성', fairWeekend: '주말 공정성', fairHoliday: '공휴일 공정성',
  mentor: '동반 지정', avoid: '기피 쌍', wish: '희망 오프·휴가', weekly: '주간 갯수',
  fixedDuty: '고정 듀티', partTime: '파트타임 최대 근무', leave: '확정 휴가·오프', sectorBan: '배치 불가 섹터',
  wishCap: '희망 오프 상한', empty: '빈 칸',
};

/** 위반 하나를 받는다. cost는 단위 위반의 비용이고 message는 보고서를 만들 때만 계산한다. */
export type Sink = (rule: keyof typeof LABEL, hard: boolean, weight: number, count: number, nurses: number[], days: number[], message: () => string) => void;

/** 근무자 한 명의 행 비용. r은 길이 C+T의 상태 배열, off는 쉬는 날의 OFF 집계 여부. */
export function rowCost(p: Problem, n: number, r: Int8Array, off: Uint8Array, sink?: Sink): number {
  const c = p.cfg.settings.constraints, R = c.rules, N = p.nurses[n], T = p.T, end = C + T;
  let cost = 0;
  const hit = (rule: keyof typeof LABEL, mode: string, w: number, count: number, days: () => number[], msg: () => string) => {
    if (mode === 'off' || count <= 0) return;
    const hard = mode === 'hard';
    cost += count * (hard ? HARD : w);
    sink?.(rule, hard, w, count, [n], days(), msg);
  };
  const span = (a: number, b: number) => () => Array.from({ length: b - a + 1 }, (_, i) => a + i - C).filter((x) => x >= 0);
  const short = (s: number) => (s ? p.cfg.settings.duties[s - 1].short : 'OFF');

  // 연속 근무
  for (let i = 0; i < end; ) {
    const s = r[i];
    let j = i;
    while (j + 1 < end && r[j + 1] === s) j++;
    const M = p.maxDuty[s];
    if (s && M) {
      const over = j - Math.max(i + M, C) + 1;
      if (over > 0) { const a = i, b = j; hit('maxConsecDuty', R.maxConsecDuty.mode, R.maxConsecDuty.weight, over, span(a, b), () => `${short(s)} ${b - a + 1}일 연속 (최대 ${M}일)`); }
    }
    i = j + 1;
  }
  if (c.maxConsecTotal) for (let i = 0; i < end; ) {
    if (!r[i]) { i++; continue; }
    let j = i;
    while (j + 1 < end && r[j + 1]) j++;
    const over = j - Math.max(i + c.maxConsecTotal, C) + 1;
    if (over > 0) { const a = i, b = j; hit('maxConsecTotal', R.maxConsecTotal.mode, R.maxConsecTotal.weight, over, span(a, b), () => `오프 없이 ${b - a + 1}일 연속 근무 (최대 ${c.maxConsecTotal}일)`); }
    i = j + 1;
  }

  for (let i = C - 2; i < end; i++) {
    const a = r[i];
    if (!a) continue;
    const b = i + 1 < end ? r[i + 1] : 0;
    if (b && i + 1 >= C) {
      if (p.badNext[a][b]) hit('transition', R.transition.mode, R.transition.weight, 1, span(i, i + 1), () => `${short(a)} 다음 날 ${short(b)}`);
      if (p.badRest[0][a][b]) hit('minRest', R.minRest.mode, R.minRest.weight, 1, span(i, i + 1), () => `${short(a)} 후 ${short(b)}까지 휴식 ${c.minRestHours}시간 미만`);
    }
    if (!b && i + 2 < end && i + 2 >= C && r[i + 2] && p.badRest[1][a][r[i + 2]])
      hit('minRest', R.minRest.mode, R.minRest.weight, 1, span(i, i + 2), () => `${short(a)} 후 ${short(r[i + 2])}까지 휴식 ${c.minRestHours}시간 미만`);
  }

  // 나이트 블록이 끝난 뒤의 오프
  if (c.nightOffDays && p.night > 0 && R.nightOff.mode !== 'off') for (let i = 0; i + 1 < end; i++) {
    if (r[i] !== p.night || r[i + 1] === p.night) continue;
    let worked = 0;
    for (let j = 1; j <= c.nightOffDays && i + j < end; j++) if (i + j >= C && r[i + j]) worked++;
    if (worked) hit('nightOff', R.nightOff.mode, R.nightOff.weight, worked, span(i, Math.min(end - 1, i + c.nightOffDays)), () => `나이트 후 연속 오프 ${c.nightOffDays}일을 채우지 못함`);
  }

  if (R.pattern.mode !== 'off') for (const pt of p.patterns) for (let i = Math.max(0, C - pt.length + 1); i + pt.length <= end; i++) {
    let ok = true;
    for (let j = 0; j < pt.length; j++) if (r[i + j] !== pt[j]) { ok = false; break; }
    if (ok) hit('pattern', 'soft', R.pattern.weight, 1, span(i, i + pt.length - 1), () => `${pt.map(short).join('-')} 패턴`);
  }

  // 희망·확정 오프, 배정 가능 듀티
  let worked = 0;
  for (let t = 0; t < T; t++) {
    const s = r[C + t];
    if (!s) continue;
    worked++;
    if (!p.allowed[n][s]) hit('fixedDuty', 'hard', 0, 1, () => [t], () => `배정할 수 없는 듀티 ${short(s)}`);
    const d = p.days[t];
    if (covers(N.longLeaves, d)) { hit('leave', 'hard', 0, 1, () => [t], () => '장기휴가 중 근무'); continue; }
    const e = N.entries[d];
    if (!e) continue;
    if (e.wish) hit('wish', e.mode ?? N.wishMode, c.weights.wish, 1, () => [t], () => '희망한 날에 근무');
    else hit('leave', 'hard', 0, 1, () => [t], () => '확정된 오프·휴가일에 근무');
  }

  if (N.weekly.length) for (const w of p.weeks) {
    const full = weekStatus(p, n, w) === 'full';
    for (const it of N.weekly) {
      if (!full && it.op !== 'max') continue;
      const code = it.code === OFF ? REST : p.dutyIds.indexOf(it.code) + 1;
      if (it.code !== OFF && !code) continue;
      let k = 0;
      for (let t = Math.max(w.from, -C); t <= w.to && t < T; t++)
        if (r[C + t] === code && (code || off[C + t])) k++;
      const diff = it.op === 'min' ? it.count - k : it.op === 'max' ? k - it.count : Math.abs(k - it.count);
      const name = it.code === OFF ? 'OFF' : short(code);
      hit('weekly', it.mode, c.weights.weekly, diff, span(Math.max(w.from + C, 0), Math.min(w.to, T - 1) + C), () =>
        `주간 ${name} ${k}개 (기준 ${it.count}개 ${{ min: '이상', max: '이하', exact: '정확히' }[it.op]})`);
    }
  }

  if (N.minDays != null) hit('workdays', R.workdays.mode, R.workdays.weight, N.minDays - worked, () => [], () => `근무 ${worked}일 (최소 ${N.minDays}일)`);
  if (N.maxDays != null) hit('workdays', R.workdays.mode, R.workdays.weight, worked - N.maxDays, () => [], () => `근무 ${worked}일 (최대 ${N.maxDays}일)`);
  const want = p.offGoal[n], range = p.offRange[n];
  if (want != null || range) {
    let k = 0;
    for (let i = C; i < end; i++) if (!r[i] && off[i]) k++;
    if (want != null) hit('offGoal', R.offGoal.mode, R.offGoal.weight, Math.abs(k - want), () => [], () => `OFF ${k}개 (기준 ${want}개)`);
    if (range) hit('offEven', R.offEven.mode, R.offEven.weight, Math.max(range[0] - k, k - range[1]), () => [], () => `OFF ${k}개 (고르게 나누면 ${range[0] === range[1] ? range[0] : `${range[0]}~${range[1]}`}개)`);
  }
  const mix = p.mix[n];
  if (mix && R.dutyMix.mode !== 'off') {
    const k = new Int16Array(p.S + 1);
    for (let i = C; i < end; i++) k[r[i]]++;
    const text = () => mix.duties.map((s) => `${short(s)} ${k[s]}`).join(', ');
    let lo = Infinity, hi = -Infinity;
    for (const s of mix.duties) {
      if (s === mix.pref) continue;
      const v = mix.pref ? k[mix.pref] - k[s] - mix.gap : k[s];
      lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    hit('dutyMix', R.dutyMix.mode, R.dutyMix.weight, (mix.pref ? Math.max(hi, -lo) : hi - lo) - 1, () => [], () => (mix.pref ? `${text()} (${short(mix.pref)} ${mix.gap}개 더 선호)` : `${text()} (균일)`));
  }
  const goal = p.target[n];
  if (goal != null) hit('noviceOff', R.noviceOff.mode, R.noviceOff.weight, Math.abs(worked - goal), () => [], () => `근무 ${worked}일 (기준 OFF 수와 근무시간에 맞춘 ${goal}일)`);
  if (N.partTimeMax != null) hit('partTime', 'hard', 0, worked - N.partTimeMax, () => [], () => `근무 ${worked}일 (파트타임 최대 ${N.partTimeMax}일)`);
  return cost;
}

/** 최대 인원을 넘긴 수. 독립 초기인 사람은 세지 않되, 전체는 '초과 허용 인원'까지만 넘길 수 있다. */
export const overMax = (p: Problem, all: number, novices: number, max: number) =>
  Math.max(0, all - novices - max, novices ? all - max - p.cfg.settings.constraints.noviceExtra : 0);

/** 하루치 비용(섹터 제외): 인원, 차지, 동반, 기피. state(n)은 그날의 상태. */
export function dayCost(p: Problem, t: number, state: (n: number) => number, sink?: Sink): number {
  const c = p.cfg.settings.constraints, R = c.rules;
  let cost = 0;
  const hit = (rule: keyof typeof LABEL, mode: string, w: number, count: number, ns: number[], msg: () => string) => {
    if (mode === 'off' || count <= 0) return;
    cost += count * (mode === 'hard' ? HARD : w);
    sink?.(rule, mode === 'hard', w, count, ns, [t], msg);
  };
  const cnt = new Int16Array(p.S + 1), ch = new Int16Array(p.S + 1), tr = new Int16Array(p.S + 1), nv = new Int16Array(p.S + 1);
  let office = 0; // 데이 인원에 더하는 상근
  for (let n = 0; n < p.nurses.length; n++) { if (p.shadow[n][t]) continue; const s = state(n); if (s && p.asDay[n]) office++; cnt[s]++; if (p.novice[n][t]) nv[s]++; if (p.capable[n][t]) ch[s]++; else if (p.train[n][t]) tr[s]++; }
  for (let s = 1; s <= p.S; s++) {
    const need = p.need[t][s];
    if (!need) continue;
    const name = p.cfg.settings.duties[s - 1].short, own = cnt[s], k = own + (s === p.day ? office : 0), max = cap(need);
    hit('staffing', R.staffing.mode, R.staffing.weight, need.min - k, [], () => `${name} ${k}명 (최소 ${need.min}명)`);
    hit('staffing', R.staffing.mode, R.staffing.weight, overMax(p, k, nv[s], max), [], () => `${name} ${k}명 (최대 ${max}명${nv[s] ? `, 독립 초기 ${nv[s]}명 포함` : ''})`);
    hit('staffBase', R.staffBase.mode, R.staffBase.weight, Math.max(need.base - k, k - nv[s] - need.base), [], () => `${name} ${k}명 (기본 ${need.base}명)`);
    if (p.noviceDay[t]) {
      hit('noviceOver', R.noviceOver.mode, R.noviceOver.weight, k - Math.min(need.base, max), [], () => `${name} ${k}명 (기본 ${need.base}명보다 ${k - need.base}명 많음)`);
      hit('noviceMax', R.noviceMax.mode, R.noviceMax.weight, nv[s] - c.novicePerDuty, [], () => `${name} 독립 초기 ${nv[s]}명 (${c.novicePerDuty}명까지)`);
    }
    if (own > 0 || need.min > 0) hit('charge', R.charge.mode, R.charge.weight, need.charge - ch[s], [], () => `${name} 차지 가능자 ${ch[s]}명 (필요 ${need.charge}명)`);
    const here = (has: boolean[]) => { let c = 0; for (let n = 0; n < has.length; n++) if (has[n] && !p.shadow[n][t] && state(n) === s) c++; return c; };
    if (R.crewEven.mode !== 'off') for (const g of p.crews) {
      const [lo, hi] = g.range[t][s]!, c = here(g.has);
      hit('crewEven', R.crewEven.mode, R.crewEven.weight, Math.max(lo - c, c - hi), [], () => `${name} 근무에 ${g.name} ${c}명 (고르게 나누면 ${lo === hi ? lo : `${lo}~${hi}`}명)`);
    }
    if (R.subSeat.mode !== 'off' && p.upper.want[t][s]) {
      const c = here(p.upper.has);
      hit('subSeat', R.subSeat.mode, R.subSeat.weight, p.upper.want[t][s] - c, [], () => `${name} 차지와 서브를 볼 사람 ${c}명 (필요 ${p.upper.want[t][s]}명)`);
    }
    if (need.charge) hit('chiefMax', R.chiefMax.mode, R.chiefMax.weight, ch[s] + tr[s] - need.charge - 1, [], () => `${name} 차지를 보는 사람 ${ch[s] + tr[s]}명 (차지와 서브 ${need.charge + 1}명까지)`);
    if (need.charge) hit('trainee', R.trainee.mode, R.trainee.weight, tr[s] - 1, [], () => `${name} 차지 트레이닝 ${tr[s]}명 (1명까지)`);
  }
  for (const m of p.mentors) {
    const s = state(m.a);
    if (s && state(m.b) !== s) hit('mentor', m.hard ? 'hard' : 'soft', c.weights.mentor, 1, [m.a, m.b], () => '신규와 선임이 같은 듀티가 아님');
  }
  for (const f of p.follows) {
    const d = f.days[t];
    if (!d) continue;
    const a = state(f.a), b = state(f.b);
    if (a !== b && (a || d === 'same')) hit('preceptor', f.hard ? 'hard' : 'soft', c.weights.mentor, 1, [f.a, f.b], () => '프리셉터와 근무가 다름');
  }
  for (const m of p.avoids) {
    const s = state(m.a);
    if (s && state(m.b) === s) hit('avoid', m.hard ? 'hard' : 'soft', c.weights.avoid, 1, [m.a, m.b], () => `같은 ${p.cfg.settings.duties[s - 1].short} 근무에 배치됨`);
  }
  return cost;
}

/** 여러 사람의 횟수를 견주는 항목. hit은 t일의 상태 s(쉬는 날이면 off=OFF로 세는지)가 세어지는지 */
export interface FairItem { rule: RuleKey; off: boolean; pool: number[]; hit: (t: number, s: number, off: number) => boolean }
const cache = new WeakMap<Problem, FairItem[]>();
export function fairItems(p: Problem): FairItem[] {
  let v = cache.get(p);
  if (!v) {
    const weekend = p.days.map((d) => { const w = new Date(d + 'T00:00:00Z').getUTCDay(); return w === 0 || w === 6; });
    v = [
      { rule: 'fairNight', off: false, pool: p.pools.night, hit: (_, s) => s > 0 && s === p.night },
      { rule: 'fairWeekend', off: false, pool: p.pools.weekend, hit: (t, s) => s > 0 && weekend[t] },
      { rule: 'fairHoliday', off: false, pool: p.pools.holiday, hit: (t, s) => s > 0 && p.types[t] === 'holiday' },
      ...p.offPools.map((pool): FairItem => ({ rule: 'fairOff', off: true, pool, hit: (_, s, off) => !s && off > 0 })),
    ];
    const R = p.cfg.settings.constraints.rules;
    v = v.filter((x) => x.pool.length > 1 && (R[x.rule].mode !== 'off' || (x.off && R.offGap.mode !== 'off')));
    cache.set(p, v);
  }
  return v;
}

/** 편차 1까지는 나누어떨어지지 않아 생길 수 있으므로, 그보다 큰 만큼만 벌점을 준다. OFF는 허용 차이를 넘는 만큼을 따로 한 번 더 센다. */
export function fairCost(p: Problem, item: FairItem, count: (n: number) => number, sink?: Sink): number {
  const c = p.cfg.settings.constraints, { pool } = item;
  let lo = pool[0], hi = pool[0];
  for (const n of pool) { if (count(n) < count(lo)) lo = n; if (count(n) > count(hi)) hi = n; }
  const gap = count(hi) - count(lo);
  let cost = 0;
  const hit = (key: RuleKey, over: number, tail: string) => {
    const rule = c.rules[key], hard = rule.mode === 'hard';
    if (rule.mode === 'off' || over <= 0) return;
    cost += over * (hard ? HARD : rule.weight);
    const unit = item.off ? '개' : '회';
    sink?.(key, hard, rule.weight, over, [hi, lo], [], () => `${item.off ? `${p.cfg.settings.sectors[p.nurses[pool[0]].sector - 1]} OFF ` : ''}최다 ${count(hi)}${unit}, 최소 ${count(lo)}${unit}${tail}`);
  };
  hit(item.rule, gap - 1, '');
  if (item.off) hit('offGap', gap - c.offGap, ` (차이 ${c.offGap}개까지)`);
  return cost;
}

export interface Report { violations: Violation[]; hard: number; penalty: number }

/** 근무표를 받아 위반 목록을 돌려준다. 생성 결과와 직접 수정한 표에 똑같이 쓴다. */
export function check(p: Problem, roster: Roster): Report {
  const violations: Violation[] = [];
  const s = p.cfg.settings, R = s.constraints.rules;
  const sink: Sink = (rule, hard, weight, count, nurses, days, message) => violations.push({
    rule, label: LABEL[rule], hard, count, penalty: hard ? 0 : count * weight,
    nurses: nurses.map((n) => p.nurses[n].id), dates: days.map((d) => p.days[d]), message: message(),
  });
  const cells = p.nurses.map((n) => Array.from({ length: p.T }, (_, t) => roster[n.id]?.[t] ?? { c: '' }));
  const offLeave = new Set(s.leaveTypes.filter((l) => l.countsAsOff).map((l) => l.id));
  const rows = cells.map((row, n) => {
    const r = new Int8Array(C + p.T), off = new Uint8Array(C + p.T);
    r.set(p.carry[n]); off.set(p.carryOff[n]);
    row.forEach((c, t) => { r[C + t] = p.dutyIds.indexOf(c.c) + 1; off[C + t] = c.c === OFF || offLeave.has(c.c) ? 1 : 0; });
    return { r, off };
  });

  rows.forEach(({ r, off }, n) => {
    rowCost(p, n, r, off, sink);
    const empty = cells[n].flatMap((c, t) => (c.c ? [] : [t]));
    if (empty.length) sink('empty', true, 0, empty.length, [n], empty, () => `배정되지 않은 칸 ${empty.length}개`);
    const cap = s.constraints.wishOffCap;
    const wishes = p.days.flatMap((d, t) => { const e = p.nurses[n].entries[d]; return e?.wish && e.code === OFF ? [t] : []; });
    if (wishes.length > cap) sink('wishCap', true, 0, wishes.length - cap, [n], wishes, () => `희망 오프 ${wishes.length}개 (상한 ${cap}개)`);
  });

  for (let t = 0; t < p.T; t++) {
    dayCost(p, t, (n) => rows[n].r[C + t], sink);
    for (let k = 1; k <= p.S; k++) {
      const need = p.need[t][k];
      if (!need) continue;
      const got = Array<number>(p.K + 1).fill(0);
      const short = s.duties[k - 1].short;
      const who = p.nurses.map((_, n) => n).filter((n) => rows[n].r[C + t] === k && !p.shadow[n][t]);
      const roleOf = (n: number) => (need.charge ? cells[n][t].r : undefined);
      const trainee = who.some((n) => roleOf(n) === 'T');
      if (need.charge) {
        const bad = who.filter((n) => (roleOf(n) === 'C' && !p.capable[n][t]) || (roleOf(n) === 'T' && !p.train[n][t]));
        if (bad.length) sink('role', true, 0, bad.length, bad, [t], () => `${short} 차지를 볼 수 없는 사람이 차지 자리에 있음`);
        if (trainee && !who.some((n) => roleOf(n) === 'S' && p.capable[n][t])) sink('role', true, 0, 1, who.filter((n) => roleOf(n) === 'T'), [t], () => `${short} 트레이닝 중인 사람이 단독으로 차지`);
        const seats = who.filter((n) => roleOf(n) === 'C' || roleOf(n) === 'T').length, want = Math.min(need.charge, who.filter((n) => p.capable[n][t]).length);
        if (R.charge.mode !== 'off' && seats !== want) sink('role', true, 0, Math.abs(want - seats), [], [t], () => `${short} 차지 자리 ${seats}명 (${want}명이어야 함)`);
      }
      for (const n of who) {
        const sec = cells[n][t].s ?? 0, role = roleOf(n);
        if (p.separate && (role === 'C' || role === 'T')) continue; // 차지 자리는 섹터가 없다
        if (p.separate && trainee && role === 'S' && sec === 1) { got[1]++; continue; }
        const kind = sec ? sectorKind(p.nurses[n], sec) : null;
        if (sec <= p.K) got[sec]++;
        if (!kind || sec > p.K) sink('sectorBan', true, 0, 1, [n], [t], () => (sec ? `${short} 근무에 배치할 수 없는 섹터 ${sec}` : `${short} 근무의 섹터가 비어 있음`));
        else if (kind.kind !== 'home') {
          const key = kind.kind === 'cover' ? 'sectorCover' as const : 'sectorException' as const, rule = R[key];
          if (rule.mode !== 'off') sink(key, rule.mode === 'hard', rule.weight * kind.rank, 1, [n], [t], () => `${short} 근무 중 본래 섹터 ${p.nurses[n].sector} → 섹터 ${sec}`);
        }
      }
      if (R.sectorNeed.mode !== 'off') for (let x = 1; x <= p.K; x++) {
        const want = need.sectors[x - 1] ?? 0;
        if (got[x] < want) sink('sectorNeed', R.sectorNeed.mode === 'hard', R.sectorNeed.weight, want - got[x], [], [t], () => `${short} ${s.sectors[x - 1]} ${got[x]}명 (필요 ${want}명)`);
      }
      if (R.sectorEven.mode !== 'off') for (let x = 1; x <= p.K; x++) {
        const want = p.goal[t][k][x - 1];
        if (got[x] < want) sink('sectorEven', R.sectorEven.mode === 'hard', R.sectorEven.weight, want - got[x], [], [t], () => `${short} ${s.sectors[x - 1]} ${got[x]}명 (평소 ${want}명)`);
      }
    }
  }

  for (const item of fairItems(p)) fairCost(p, item, (n) => {
    let c = 0;
    for (let t = 0; t < p.T; t++) if (item.hit(t, rows[n].r[C + t], rows[n].off[C + t])) c++;
    return c;
  }, sink);

  return {
    violations: violations.sort((a, b) => +b.hard - +a.hard || b.penalty - a.penalty),
    hard: violations.reduce((x, v) => x + (v.hard ? v.count : 0), 0),
    penalty: violations.reduce((x, v) => x + v.penalty, 0),
  };
}

export const describe = (p: Pick<Problem, 'cfg'>, v: Violation) => {
  const names = v.nurses.map((id) => p.cfg.nurses.find((n) => n.id === id)?.name ?? '?').join(', ');
  const dates = v.dates.length > 2 ? `${md(v.dates[0])}~${md(v.dates[v.dates.length - 1])}` : v.dates.map(md).join(', ');
  return { names, dates };
};
