import type { FairItem } from '../core/evaluate.ts';
import { dayCost, fairCost, fairItems, rowCost } from '../core/evaluate.ts';
import type { Problem } from '../core/problem.ts';
import { C } from '../core/problem.ts';
import { assignSectors, sectorCosts } from '../core/sectors.ts';
import type { Grid, Rng } from './common.ts';
import { pickRoles } from '../core/roles.ts';
import { evenCost, sectorNeed, shortCost } from './common.ts';

/** 부분 비용을 들고 있다가 바뀐 행·날짜만 다시 계산하는 평가기 */
export class Evaluator {
  p: Problem; x: Grid; off: Uint8Array[];
  row: Float64Array; day: Float64Array; fair: Float64Array; items: FairItem[]; cnt: Int32Array[]; total = 0;
  private prof: Int16Array[] = []; private costs: number[][] = []; private cache = new Map<string, number>(); private short: number; private even: number;

  constructor(p: Problem, x: Grid) {
    this.p = p; this.x = x; this.short = shortCost(p); this.even = evenCost(p);
    this.off = p.nurses.map((_, n) => { const o = new Uint8Array(C + p.T); o.set(p.carryOff[n]); o.set(p.offCount[n], C); return o; });
    const ids = new Map<string, number>();
    p.nurses.forEach((_, n) => this.prof.push(Int16Array.from({ length: p.T }, (_, t) => {
      const c = sectorCosts(p, n, t), key = c.join();
      if (!ids.has(key)) { ids.set(key, this.costs.length); this.costs.push(c); }
      return ids.get(key)!;
    })));
    this.row = new Float64Array(p.nurses.length); this.day = new Float64Array(p.T);
    this.items = fairItems(p); this.fair = new Float64Array(this.items.length);
    this.cnt = this.items.map(() => new Int32Array(p.nurses.length));
    for (let n = 0; n < p.nurses.length; n++) {
      this.row[n] = rowCost(p, n, x[n], this.off[n]);
      for (let t = 0; t < p.T; t++) this.items.forEach((k, i) => { if (k.hit(t, x[n][C + t], p.offCount[n][t])) this.cnt[i][n]++; });
    }
    for (let t = 0; t < p.T; t++) this.day[t] = this.dayTotal(t);
    this.items.forEach((_, i) => { this.fair[i] = this.fairOf(i); });
    this.total = this.sum();
  }
  sum() { return [this.row, this.day, this.fair].reduce((a, v) => a + v.reduce((b, c) => b + c, 0), 0); }
  /** 편차 벌점은 최다·최소인 사람만 보므로, 탐색 방향을 잡기 위해 분산을 조금 더한다(결과 점수에는 넣지 않는다). */
  guide() { let g = 0; for (let i = 0; i < this.items.length; i++) g += this.guideOf(i); return g; }
  private guideOf(i: number) {
    const { pool, rule } = this.items[i], w = this.p.cfg.settings.constraints.rules[rule];
    if (w.mode === 'off') return 0;
    let s = 0, q = 0;
    for (const n of pool) { const c = this.cnt[i][n]; s += c; q += c * c; }
    return 0.15 * (w.mode === 'hard' ? 20 : w.weight) * (q - (s * s) / pool.length);
  }
  fairOf(i: number) { const c = this.cnt[i]; return fairCost(this.p, this.items[i], (n) => c[n]); }

  dayTotal(t: number): number {
    const { p, x } = this, i = C + t;
    let cost = dayCost(p, t, (n) => x[n][i]);
    if (!this.short && !this.even) return cost;
    for (let k = 1; k <= p.S; k++) {
      const need = p.need[t][k];
      if (!need) continue;
      const count = new Uint8Array(this.costs.length);
      for (let n = 0; n < x.length; n++) if (x[n][i] === k && !p.shadow[n][t]) count[this.prof[n][t]]++;
      let training = false;
      if (p.separate && need.charge) {
        const r = pickRoles(p, t, k, (n) => x[n][i] === k);
        for (const n of r.seats) count[this.prof[n][t]]--;
        if (r.trainee >= 0) { training = true; count[this.prof[r.trainee][t]]--; count[this.prof[r.mentor][t]]--; }
      }
      const key = `${p.types[t]}${k}/${p.goal[t][k].join()}/${training}:${count.join()}`;
      let v = this.cache.get(key);
      if (v === undefined) {
        const rows: number[][] = [];
        count.forEach((c, g) => { for (let j = 0; j < c; j++) rows.push(this.costs[g]); });
        v = assignSectors(rows, sectorNeed(p, t, k, training), this.short, sectorNeed(p, t, k, training, p.goal[t][k]), this.even).cost;
        if (this.cache.size > 200000) this.cache.clear();
        this.cache.set(key, v);
      }
      cost += v;
    }
    return cost;
  }
}

function initial(p: Problem, rng: Rng): Grid {
  const x = p.nurses.map((_, n) => {
    const r = new Int8Array(C + p.T);
    r.set(p.carry[n]);
    for (let t = 0; t < p.T; t++) r[C + t] = Math.max(0, p.fixed[n][t]);
    return r;
  });
  const load = p.nurses.map(() => 0);
  const off = p.nurses.map((_, n) => { const o = new Uint8Array(C + p.T); o.set(p.offCount[n], C); return o; });
  for (let t = 0; t < p.T; t++) for (let k = p.S; k >= 1; k--) {
    const need = p.need[t][k];
    if (!need) continue;
    let have = x.filter((r, n) => !p.shadow[n][t] && (r[C + t] === k || (k === p.day && p.asDay[n] && r[C + t] > 0))).length;
    const cand = p.nurses.map((_, n) => n).filter((n) => p.fixed[n][t] === -1 && !p.shadow[n][t] && !x[n][C + t] && p.allowed[n][k]).map((n) => {
      const a = rowCost(p, n, x[n], off[n]); x[n][C + t] = k;
      const b = rowCost(p, n, x[n], off[n]); x[n][C + t] = 0;
      return { n, v: b - a + load[n] * 8 + rng() * 5 };
    }).sort((a, b) => a.v - b.v);
    for (const { n } of cand) { if (have >= Math.max(need.min, need.base)) break; x[n][C + t] = k; load[n]++; have++; }
  }
  for (const f of p.follows) for (let t = 0; t < p.T; t++) {
    const s = x[f.b][C + t];
    if (f.days[t] && p.fixed[f.a][t] === -1 && p.allowed[f.a][s]) x[f.a][C + t] = s;
  }
  return x;
}

export interface SaOptions { rng: Rng; ms?: number; iterations?: number; start?: Grid; onProgress?: (cost: number, frac: number) => void }

/** 시뮬레이티드 어닐링. Hard 위반도 큰 벌점으로 세므로 항상 결과를 돌려준다. */
export function anneal(p: Problem, o: SaOptions): { x: Grid; cost: number } {
  const { rng } = o, T = p.T;
  const x = o.start ? o.start.map((r) => r.slice()) : initial(p, rng);
  const ev = new Evaluator(p, x);
  let best = x.map((r) => r.slice()), bestCost = ev.total;
  const options = p.nurses.map((_, n) => p.allowed[n].flatMap((a, s) => (a ? [s] : [])));
  const movable = p.nurses.map((_, n) => n).filter((n) => p.fixed[n].some((f) => f === -1) && options[n].length > 1);
  if (!movable.length) return { x: best, cost: bestCost };
  const hot = o.start ? 8 : 40, cold = 0.4;
  const t0 = performance.now();
  let guide = ev.guide();
  let temp = hot, frac = 0, lastReport = 0;
  const ri = (n: number) => Math.floor(rng() * n);
  const cn: number[] = [], ct: number[] = [], cs: number[] = [];
  const put = (n: number, t: number, s: number) => { if (x[n][C + t] !== s) { cn.push(n); ct.push(t); cs.push(s); } };
  const free = (n: number, t: number, s: number) => p.fixed[n][t] === -1 && p.allowed[n][s];
  const oldRow = new Map<number, number>(), oldDay = new Map<number, number>();

  for (let it = 0; bestCost > 0; it++) {
    if ((it & 127) === 0) {
      frac = o.iterations ? it / o.iterations : (performance.now() - t0) / (o.ms ?? 3000);
      if (frac >= 1) break;
      temp = hot * Math.pow(cold / hot, frac);
      if (o.onProgress && frac - lastReport > 0.05) { lastReport = frac; o.onProgress(bestCost, frac); }
    }
    cn.length = ct.length = cs.length = 0;
    const n = movable[ri(movable.length)], t = ri(T), u = rng();
    if (u < 0.3) {
      const s = options[n][ri(options[n].length)];
      if (!free(n, t, s)) continue;
      put(n, t, s);
    } else if (u < 0.45) {
      // 한 사람의 이틀을 맞바꾼다
      const t2 = Math.min(T - 1, t + 1 + ri(6)), a = x[n][C + t], b = x[n][C + t2];
      if (!free(n, t, b) || !free(n, t2, a)) continue;
      put(n, t, b); put(n, t2, a);
    } else {
      const m = movable[ri(movable.length)], len = u < 0.7 ? 1 : 2 + ri(6);
      if (m === n) continue;
      for (let d = t; d < Math.min(T, t + len); d++) {
        const a = x[n][C + d], b = x[m][C + d];
        if (a !== b && free(n, d, b) && free(m, d, a)) { put(n, d, b); put(m, d, a); }
      }
    }
    // 프리셉터의 근무가 바뀌면 프리셉티도 같이 바꾼다
    if (p.follows.length) for (let i = 0, m = cn.length; i < m; i++) for (const f of p.follows)
      if (f.b === cn[i] && f.days[ct[i]] && free(f.a, ct[i], cs[i]) && !cn.some((a, j) => a === f.a && ct[j] === ct[i])) put(f.a, ct[i], cs[i]);
    if (!cn.length) continue;

    oldRow.clear(); oldDay.clear();
    const oldFair = ev.fair.slice(), oldGuide = guide;
    const apply = (dir: 1 | -1) => {
      for (let i = 0; i < cn.length; i++) {
        const r = x[cn[i]], j = C + ct[i], prev = r[j];
        const o = p.offCount[cn[i]][ct[i]];
        for (let f = 0; f < ev.items.length; f++) ev.cnt[f][cn[i]] += +ev.items[f].hit(ct[i], cs[i], o) - +ev.items[f].hit(ct[i], prev, o);
        r[j] = cs[i]; cs[i] = prev;
        if (dir === 1) { oldRow.set(cn[i], ev.row[cn[i]]); oldDay.set(ct[i], ev.day[ct[i]]); }
      }
    };
    apply(1);
    let delta = 0;
    for (const [k, v] of oldRow) { ev.row[k] = rowCost(p, k, x[k], ev.off[k]); delta += ev.row[k] - v; }
    const limit = -temp * Math.log(rng() + 1e-12);
    for (const [k, v] of oldDay) { ev.day[k] = ev.dayTotal(k); delta += ev.day[k] - v; }
    for (let f = 0; f < ev.items.length; f++) { ev.fair[f] = ev.fairOf(f); delta += ev.fair[f] - oldFair[f]; }
    guide = ev.guide();
    if (delta + guide - oldGuide <= limit) {
      ev.total += delta;
      if (ev.total < bestCost - 1e-9) { bestCost = ev.total; best = x.map((r) => r.slice()); }
    } else {
      apply(-1);
      guide = oldGuide;
      for (const [k, v] of oldRow) ev.row[k] = v;
      for (const [k, v] of oldDay) ev.day[k] = v;
      ev.fair.set(oldFair);
    }
  }
  return { x: best, cost: bestCost };
}
