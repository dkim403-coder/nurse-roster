import type { Highs } from 'highs';
import { fairItems } from '../core/evaluate.ts';
import type { Problem } from '../core/problem.ts';
import { C, REST, cap, weekStatus } from '../core/problem.ts';
import { HARD, sectorCosts } from '../core/sectors.ts';
import { OFF } from '../core/types.ts';
import type { Grid } from './common.ts';

/** 선형식: 상수 + Σ 계수·변수 */
class Expr {
  c = 0; m = new Map<number, number>();
  add(v: number, k = 1) { this.m.set(v, (this.m.get(v) ?? 0) + k); return this; }
  plus(e: Expr, k = 1) { this.c += e.c * k; for (const [v, a] of e.m) this.add(v, a * k); return this; }
}

class Lp {
  cost: number[] = []; ub: number[] = []; int: (0 | 1)[] = [];
  starts = [0]; idx: number[] = []; val: number[] = []; rhs: number[] = []; offset = 0;
  elastic: boolean;
  constructor(elastic: boolean) { this.elastic = elastic; }
  col(cost: number, ub: number, int: 0 | 1 = 0) { this.cost.push(cost); this.ub.push(ub); this.int.push(int); return this.cost.length - 1; }
  /** e ≤ rhs. 변수를 최대로 올려도 지켜지면 생략한다. */
  row(e: Expr, rhs: number) {
    let max = e.c;
    for (const [v, a] of e.m) if (a > 0) max += a * this.ub[v];
    if (max <= rhs + 1e-9) return;
    for (const [v, a] of e.m) if (a) { this.idx.push(v); this.val.push(a); }
    this.starts.push(this.idx.length); this.rhs.push(rhs - e.c);
  }
  /** 제약 모드에 따라 그대로 넣거나, 여유 변수에 벌점을 매겨 넣는다. */
  le(es: Expr | Expr[], rhs: number, mode: string, weight: number) {
    if (mode === 'off') return;
    const list = Array.isArray(es) ? es : [es];
    if (mode === 'hard' && !this.elastic) { for (const e of list) this.row(e, rhs); return; }
    const before = this.rhs.length;
    const v = this.col(mode === 'hard' ? HARD : weight, Infinity);
    for (const e of list) this.row(e.add(v, -1), rhs);
    if (this.rhs.length === before) { this.cost.pop(); this.ub.pop(); this.int.pop(); }
  }
}

export interface MilpModel { lp: Lp; vars: { n: number; t: number; s: number; v: number }[] }

/**
 * 변수 x[n,t,s]∈{0,1}: 근무자 n이 t일에 듀티 s.
 * 섹터는 배치 성향이 같은 사람끼리 묶은 흐름 변수로 둔다(수송 문제라 x가 정수면 정수해가 있다).
 * 벌점 정의는 core/evaluate.ts와 같아야 하며, tests/engine.test.ts가 두 값을 대조한다.
 */
export function buildModel(p: Problem, elastic = false): MilpModel {
  const lp = new Lp(elastic), N = p.nurses.length, T = p.T, S = p.S, end = C + T;
  const c = p.cfg.settings.constraints, R = c.rules;
  const vars: MilpModel['vars'] = [];
  const id = p.nurses.map(() => new Int32Array(T * (S + 1)).fill(-1));
  for (let n = 0; n < N; n++) for (let t = 0; t < T; t++) {
    if (p.fixed[n][t] !== -1) continue;
    const one = new Expr();
    for (let s = 1; s <= S; s++) if (p.allowed[n][s]) {
      const v = lp.col(0, 1, 1);
      id[n][t * (S + 1) + s] = v; vars.push({ n, t, s, v }); one.add(v);
    }
    lp.row(one, 1);
  }
  /** i는 이월 구간을 포함한 위치(0…C+T-1) */
  const is = (n: number, i: number, s: number) => {
    const e = new Expr();
    if (i < C) e.c = +(p.carry[n][i] === s);
    else if (p.fixed[n][i - C] !== -1) e.c = +(p.fixed[n][i - C] === s);
    else { const v = id[n][(i - C) * (S + 1) + s]; if (v >= 0) e.add(v); }
    return e;
  };
  const work = (n: number, i: number) => { const e = new Expr(); for (let s = 1; s <= S; s++) e.plus(is(n, i, s)); return e; };
  const rest = (n: number, i: number) => { const e = new Expr(); e.c = 1; return e.plus(work(n, i), -1); };

  for (let n = 0; n < N; n++) {
    const nurse = p.nurses[n];
    for (let s = 1; s <= S; s++) {
      const M = p.maxDuty[s];
      if (M) for (let i = C; i < end; i++) if (i - M >= 0) {
        const e = new Expr();
        for (let j = i - M; j <= i; j++) e.plus(is(n, j, s));
        lp.le(e, M, R.maxConsecDuty.mode, R.maxConsecDuty.weight);
      }
    }
    const M = c.maxConsecTotal;
    if (M) for (let i = C; i < end; i++) if (i - M >= 0) {
      const e = new Expr();
      for (let j = i - M; j <= i; j++) e.plus(work(n, j));
      lp.le(e, M, R.maxConsecTotal.mode, R.maxConsecTotal.weight);
    }
    for (let i = C - 1; i + 1 < end; i++) for (let a = 1; a <= S; a++)
      for (const [bad, rule] of [[p.badNext, R.transition], [p.badRest[0], R.minRest]] as const) {
        const e = is(n, i, a);
        let any = false;
        for (let b = 1; b <= S; b++) if (bad[a][b]) { e.plus(is(n, i + 1, b)); any = true; }
        if (any) lp.le(e, 1, rule.mode, rule.weight);
      }
    for (let i = C - 2; i + 2 < end; i++) for (let a = 1; a <= S; a++) {
      const e = is(n, i, a);
      let any = false;
      for (let b = 1; b <= S; b++) if (p.badRest[1][a][b]) { e.plus(is(n, i + 2, b)); any = true; }
      if (any) lp.le(e.plus(work(n, i + 1), -1), 1, R.minRest.mode, R.minRest.weight);
    }
    if (p.night > 0) for (let i = 0; i + 1 < end; i++) for (let j = 1; j <= c.nightOffDays; j++) if (i + j < end && i + j >= C)
      lp.le(is(n, i, p.night).plus(is(n, i + 1, p.night), -1).plus(work(n, i + j)), 1, R.nightOff.mode, R.nightOff.weight);
    for (const pt of p.patterns) for (let i = Math.max(0, C - pt.length + 1); i + pt.length <= end; i++) {
      const e = new Expr();
      pt.forEach((s, j) => e.plus(s ? is(n, i + j, s) : rest(n, i + j)));
      lp.le(e, pt.length - 1, R.pattern.mode === 'off' ? 'off' : 'soft', R.pattern.weight);
    }
    for (let t = 0; t < T; t++) {
      const e = nurse.entries[p.days[t]];
      if (e?.wish && p.fixed[n][t] === -1) lp.le(work(n, C + t), 0, e.mode ?? nurse.wishMode, c.weights.wish);
    }
    for (const w of nurse.weekly.length ? p.weeks : []) {
      const full = weekStatus(p, n, w) === 'full';
      for (const it of nurse.weekly) {
        if (!full && it.op !== 'max') continue;
        const s = it.code === OFF ? REST : p.dutyIds.indexOf(it.code) + 1;
        if (it.code !== OFF && !s) continue;
        const sum = () => {
          const e = new Expr();
          for (let t = Math.max(w.from, -C); t <= w.to && t < T; t++) {
            if (s) e.plus(is(n, C + t, s));
            else if (t < 0 ? p.carryOff[n][C + t] : p.offCount[n][t]) e.plus(rest(n, C + t));
          }
          return e;
        };
        if (it.op !== 'min') lp.le(sum(), it.count, it.mode, c.weights.weekly);
        if (it.op !== 'max') lp.le(new Expr().plus(sum(), -1), -it.count, it.mode, c.weights.weekly);
      }
    }
    const total = () => { const e = new Expr(); for (let t = 0; t < T; t++) e.plus(work(n, C + t)); return e; };
    if (nurse.minDays != null) lp.le(new Expr().plus(total(), -1), -nurse.minDays, R.workdays.mode, R.workdays.weight);
    if (nurse.maxDays != null) lp.le(total(), nurse.maxDays, R.workdays.mode, R.workdays.weight);
    const want = p.offGoal[n], range = p.offRange[n];
    const offs = (shift: number, sign = 1) => {
      const e = new Expr(); e.c = -shift;
      for (let t = 0; t < T; t++) if (p.offCount[n][t]) e.plus(rest(n, C + t));
      return new Expr().plus(e, sign);
    };
    if (want != null) lp.le([offs(want), offs(want, -1)], 0, R.offGoal.mode, R.offGoal.weight);
    if (range) lp.le([offs(range[1]), offs(range[0], -1)], 0, R.offEven.mode, R.offEven.weight);
    const mix = p.mix[n];
    if (mix) {
      const k = (s: number) => { const e = new Expr(); for (let t = 0; t < T; t++) e.plus(is(n, C + t, s)); return e; };
      const es: Expr[] = [];
      for (const a of mix.pref ? [mix.pref] : mix.duties) for (const b of mix.duties) if (a !== b) {
        const e = k(a).plus(k(b), -1); e.c -= mix.gap;
        es.push(e);
        if (mix.pref) es.push(new Expr().plus(e, -1));
      }
      lp.le(es, 1, R.dutyMix.mode, R.dutyMix.weight);
    }
    const goal = p.target[n];
    if (goal != null) lp.le([total(), new Expr().plus(total(), -1).plus(Object.assign(new Expr(), { c: 2 * goal }))], goal, R.noviceOff.mode, R.noviceOff.weight);
    if (nurse.partTimeMax != null) lp.le(total(), nurse.partTimeMax, 'hard', 0);
  }

  for (let t = 0; t < T; t++) {
    for (let s = 1; s <= S; s++) {
      const need = p.need[t][s];
      if (!need) continue;
      const all = new Expr(), ch = new Expr(), nv = new Expr();
      for (let n = 0; n < N; n++) { if (p.shadow[n][t]) continue; if (s === p.day && p.asDay[n]) all.plus(work(n, C + t)); all.plus(is(n, C + t, s)); if (p.novice[n][t]) nv.plus(is(n, C + t, s)); if (p.capable[n][t]) ch.plus(is(n, C + t, s)); }
      const max = cap(need);
      lp.le([new Expr().plus(all, -1).plus(Object.assign(new Expr(), { c: 2 * need.base })), new Expr().plus(all).plus(nv, -1)], need.base, R.staffBase.mode, R.staffBase.weight);
      if (p.noviceDay[t]) {
        const extra = new Expr().plus(all);
        extra.c -= c.noviceExtra;
        lp.le([new Expr().plus(all).plus(nv, -1), extra], max, R.staffing.mode, R.staffing.weight);
        lp.le(new Expr().plus(all), Math.min(need.base, max), R.noviceOver.mode, R.noviceOver.weight);
        lp.le(new Expr().plus(nv), c.novicePerDuty, R.noviceMax.mode, R.noviceMax.weight);
      } else lp.le(new Expr().plus(all), max, R.staffing.mode, R.staffing.weight);
      lp.le(new Expr().plus(all, -1), -need.min, R.staffing.mode, R.staffing.weight);
      if (need.min > 0) lp.le(new Expr().plus(ch, -1), -need.charge, R.charge.mode, R.charge.weight);
      else if (need.charge) lp.le(p.nurses.map((_, n) => n).filter((n) => !p.shadow[n][t]).map((n) => new Expr().plus(is(n, C + t, s), need.charge).plus(ch, -1)), 0, R.charge.mode, R.charge.weight);

      if (need.charge) {
        const tr = new Expr();
        for (const n of p.trainOrder[t]) tr.plus(is(n, C + t, s));
        lp.le(new Expr().plus(tr).plus(ch), need.charge + 1, R.chiefMax.mode, R.chiefMax.weight);
        lp.le(tr, 1, R.trainee.mode, R.trainee.weight);
      }

      const here = (has: boolean[]) => { const e = new Expr(); for (let n = 0; n < N; n++) if (has[n] && !p.shadow[n][t]) e.plus(is(n, C + t, s)); return e; };
      if (R.crewEven.mode !== 'off') for (const g of p.crews) {
        const [lo, hi] = g.range[t][s]!, up = here(g.has), down = new Expr().plus(up, -1);
        up.c -= hi; down.c += lo;
        lp.le([up, down], 0, R.crewEven.mode, R.crewEven.weight);
      }
      if (p.upper.want[t][s]) lp.le(new Expr().plus(here(p.upper.has), -1), -p.upper.want[t][s], R.subSeat.mode, R.subSeat.weight);

      if (R.sectorNeed.mode === 'off' && R.sectorEven.mode === 'off') continue;
      const usual = p.goal[t][s], want = need.sectors.slice(0, p.K).map((v, k) => Math.max(v, usual[k]));
      // 차지 자리에 앉아 섹터를 맡지 않는 사람. core/roles.ts의 pickRoles와 같은 규칙이다.
      const seated = new Map<number, number>(), training = new Expr();
      if (p.separate && need.charge) {
        const c = need.charge, above = new Expr(), sum = new Expr(), any = lp.col(0, 1);
        for (const n of p.seatOrder[t]) {
          const x = is(n, C + t, s);
          if (!x.c && !x.m.size) continue;
          const q = lp.col(0, 1, c > 1 ? 1 : 0);
          lp.row(new Expr().plus(x, -1).add(q), 0);
          lp.row(new Expr().plus(x, c).plus(above, -1).add(q, -c), 0);
          lp.row(new Expr().add(q).add(any, -1), 0);
          above.plus(x); sum.add(q); seated.set(n, q);
        }
        lp.row(new Expr().plus(sum), c);
        const before = new Expr();
        for (const n of p.trainOrder[t]) {
          const x = is(n, C + t, s);
          if (!x.c && !x.m.size) continue;
          const h = lp.col(0, 1);
          lp.row(new Expr().plus(x, -1).add(h), 0);
          lp.row(new Expr().plus(x).plus(before, -1).add(h, -1).add(any), 1);
          before.plus(x); training.add(h); seated.set(n, h);
        }
        if (training.m.size) { lp.row(new Expr().plus(training), 1); lp.row(new Expr().plus(training).plus(sum, -1), 0); }
      }
      const groups = new Map<string, { cost: number[]; who: Expr }>();
      for (let n = 0; n < N; n++) {
        const e = is(n, C + t, s);
        if (p.shadow[n][t]) continue;
        if (!e.c && !e.m.size) continue;
        const cost = sectorCosts(p, n, t), key = cost.join();
        if (!groups.has(key)) groups.set(key, { cost, who: new Expr() });
        const q = seated.get(n);
        groups.get(key)!.who.plus(q === undefined ? e : e.add(q, -1));
      }
      const got = Array.from({ length: p.K }, () => new Expr());
      got[0].plus(training); // 트레이닝이 있으면 원래 차지가 섹터 1로 간다
      for (const { cost, who } of groups.values()) {
        const b = cost.reduce((m, x, k) => (x < cost[m] ? k : m), 0);
        if (cost[b] === Infinity) continue;
        if (cost[b]) { lp.offset += cost[b] * who.c; for (const [v, a] of who.m) lp.cost[v] += a * cost[b]; }
        got[b].plus(who);
        const moved = new Expr();
        cost.forEach((x, k) => {
          if (k === b || x === Infinity || !(want[k] > 0)) return;
          const z = lp.col(x - cost[b], want[k]);
          got[k].add(z); got[b].add(z, -1); moved.add(z);
        });
        if (moved.m.size) lp.row(moved.plus(who, -1), 0);
      }
      got.forEach((g, k) => { if (need.sectors[k] > 0) lp.le(new Expr().plus(g, -1), -need.sectors[k], R.sectorNeed.mode, R.sectorNeed.weight); });
      got.forEach((g, k) => { if (usual[k] > 0) lp.le(new Expr().plus(g, -1), -usual[k], R.sectorEven.mode, R.sectorEven.weight); });
    }
    for (const m of p.mentors) lp.le(Array.from({ length: S }, (_, k) => is(m.a, C + t, k + 1).plus(is(m.b, C + t, k + 1), -1)), 0, m.hard ? 'hard' : 'soft', c.weights.mentor);
    for (const f of p.follows) if (f.days[t]) lp.le(Array.from({ length: S }, (_, k) => k + 1).flatMap((k) => {
      const a = is(f.a, C + t, k), b = is(f.b, C + t, k), diff = () => new Expr().plus(a).plus(b, -1);
      return f.days[t] === 'same' ? [diff(), new Expr().plus(diff(), -1)] : [diff()];
    }), 0, f.hard ? 'hard' : 'soft', c.weights.mentor);
    for (const m of p.avoids) lp.le(Array.from({ length: S }, (_, k) => is(m.a, C + t, k + 1).plus(is(m.b, C + t, k + 1))), 1, m.hard ? 'hard' : 'soft', c.weights.avoid);
  }

  for (const item of fairItems(p)) {
    const hi = lp.col(0, T), lo = lp.col(0, T), gap = () => new Expr().add(hi).add(lo, -1);
    for (const n of item.pool) {
      const e = new Expr();
      for (let t = 0; t < T; t++) {
        if (item.off) { if (p.offCount[n][t]) e.plus(rest(n, C + t)); continue; }
        for (let s = 1; s <= S; s++) if (item.hit(t, s, 0)) e.plus(is(n, C + t, s));
      }
      lp.row(new Expr().plus(e).add(hi, -1), 0);
      lp.row(new Expr().plus(e, -1).add(lo), 0);
    }
    lp.le(gap(), 1, R[item.rule].mode, R[item.rule].weight);
    if (item.off) lp.le(gap(), c.offGap, R.offGap.mode, R.offGap.weight);
  }
  return { lp, vars };
}

export interface MilpResult { status: 'optimal' | 'feasible' | 'infeasible' | 'unknown'; x?: Grid; objective?: number; gap?: number }

export function solveMilp(h: Highs, p: Problem, o: { seconds: number; seed: number; start?: Grid; elastic?: boolean; onProgress?: (best: number, bound: number, sec: number) => void }): MilpResult {
  const { lp, vars } = buildModel(p, o.elastic);
  const cols = lp.cost.length, rows = lp.rhs.length, K = h.constants, inf = h.infinity;
  return h.withModel({
    numCols: cols, numRows: rows, offset: lp.offset,
    colCost: lp.cost, colLower: new Float64Array(cols), colUpper: lp.ub.map((u) => (u === Infinity ? inf : u)),
    rowLower: new Float64Array(rows).fill(-inf), rowUpper: lp.rhs,
    matrix: { format: 'csr', numRows: rows, numCols: cols, starts: lp.starts, indices: lp.idx, values: lp.val },
    integrality: lp.int,
  }, (m): MilpResult => {
    m.options.set({ output_flag: false, time_limit: o.seconds, random_seed: o.seed % 2147483647, mip_rel_gap: 0.0001 });
    if (o.start) m.setSolution({ indices: vars.map((v) => v.v), values: vars.map((v) => +(o.start![v.n][C + v.t] === v.s)) });
    let best = Infinity, bound = -Infinity;
    m.run({ [K.callbackType.mipLogging]: (e: { data: { mip_primal_bound?: number; mip_dual_bound?: number; running_time?: number } }) => {
      best = e.data.mip_primal_bound ?? best; bound = e.data.mip_dual_bound ?? bound;
      o.onProgress?.(best, bound, e.data.running_time ?? 0);
      return undefined;
    } });
    const st = m.getModelStatus();
    if (st === K.modelStatus.infeasible) return { status: 'infeasible' };
    // 시간 제한으로 끝나면 해가 없을 수 있고, 그때 해를 읽으면 오류가 나므로 먼저 확인한다
    if (!Number.isFinite(m.getObjectiveValue()) || Number(m.info.get('primal_solution_status')) !== 2) return { status: 'unknown' };
    const col = m.getSolution().colValue;
    const x = p.nurses.map((_, n) => {
      const r = new Int8Array(C + p.T);
      r.set(p.carry[n]);
      for (let t = 0; t < p.T; t++) r[C + t] = Math.max(0, p.fixed[n][t]);
      return r;
    });
    for (const v of vars) if (col[v.v] > 0.5) x[v.n][C + v.t] = v.s;
    return { status: st === K.modelStatus.optimal ? 'optimal' : 'feasible', x, objective: m.getObjectiveValue(), gap: Number(m.info.get('mip_gap')) };
  });
}
