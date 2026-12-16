import type { Problem } from '../core/problem.ts';
import { markRoles, pickRoles } from '../core/roles.ts';
import { C, covers } from '../core/problem.ts';
import { HARD, assignSectors, sectorCosts } from '../core/sectors.ts';
import type { Cell, Config, Roster } from '../core/types.ts';

/** 해: 근무자별 [이월 7일 + 기간] 상태 배열 */
export type Grid = Int8Array[];
export type Rng = () => number;

export function mulberry(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const shortCost = (p: Problem) => {
  const r = p.cfg.settings.constraints.rules.sectorNeed;
  return r.mode === 'off' ? 0 : r.mode === 'hard' ? HARD : r.weight;
};

/** 평소 섹터 인원보다 한 명 모자랄 때의 벌점 */
export const evenCost = (p: Problem) => {
  const r = p.cfg.settings.constraints.rules.sectorEven;
  return r.mode === 'off' ? 0 : r.mode === 'hard' ? HARD : r.weight;
};

/** 별도 차지 자리에서 트레이닝이 있으면 원래 차지가 섹터 1의 한 자리를 채운다. */
export const sectorNeed = (p: Problem, t: number, k: number, training: boolean, from = p.need[t][k]!.sectors) =>
  from.slice(0, p.K).map((v, i) => (i === 0 && training && p.separate ? Math.max(0, v - 1) : v));

/** 섹터를 배정해 화면에서 쓰는 근무표로 바꾼다. 잠금 표시는 그대로 옮긴다. */
export function toRoster(p: Problem, x: Grid, locks?: Roster): Roster {
  const out: Roster = {};
  p.nurses.forEach((n, i) => {
    out[n.id] = p.days.map((_, t) => {
      const s = x[i][C + t];
      const c: Cell = { c: s ? p.dutyIds[s - 1] : p.restCode[i][t] };
      if (!s && p.random[i].has(t)) c.rnd = true;
      const L = locks?.[n.id]?.[t];
      if (L?.lock) { c.lock = true; if (L.rnd && c.c === L.c) c.rnd = true; }
      return c;
    });
  });
  for (let t = 0; t < p.T; t++) for (let k = 1; k <= p.S; k++) {
    const need = p.need[t][k];
    if (!need) continue;
    const r = pickRoles(p, t, k, (i) => x[i][C + t] === k);
    const who = p.nurses.map((_, i) => i).filter((i) => x[i][C + t] === k && !p.shadow[i][t] && !(p.separate && (r.seats.includes(i) || i === r.trainee || i === r.mentor)));
    const costs = who.map((i) => sectorCosts(p, i, t));
    const { sector } = assignSectors(costs, sectorNeed(p, t, k, r.mentor >= 0), shortCost(p), sectorNeed(p, t, k, r.mentor >= 0, p.goal[t][k]), evenCost(p));
    // 조건이 같은 사람끼리는 누가 어디로 가도 벌점이 같으므로 목록에서 위인 사람이 상위 섹터를 맡는다
    const alike = new Map<string, number[]>();
    costs.forEach((c, j) => { const key = c.join(); alike.set(key, [...alike.get(key) ?? [], j]); });
    for (const js of alike.values()) { const seats = js.map((j) => sector[j]).sort((a, b) => a - b); js.forEach((j, q) => { sector[j] = seats[q]; }); }
    who.forEach((i, j) => { out[p.nurses[i].id][t].s = sector[j]; });
    markRoles(p, t, k, (i) => out[p.nurses[i].id][t]);
  }
  return out;
}

/** 랜덤 오프 날짜를 뽑는다. 여유 인원이 많은 날이 뽑힐 확률이 높다. */
export function drawRandomOff(cfg: Config, p: Problem, rng: Rng, locks?: Roster): Set<number>[] {
  const slack = p.days.map((_, t) => {
    const min = p.need[t].reduce((a, n) => a + (n?.base ?? 0), 0);
    return p.nurses.filter((_, i) => p.fixed[i][t] !== 0 && !p.shadow[i][t] && p.base.some((b, k) => b && p.allowed[i][k])).length - min;
  });
  return p.nurses.map((n, i) => {
    const pick = new Set<number>();
    const open = p.days.map((_, t) => t).filter((t) => !p.training[i][t] && !n.entries[p.days[t]] && !covers(n.longLeaves, p.days[t]) && !locks?.[n.id]?.[t]?.lock && p.fixed[i][t] === -1);
    // 잠가 둔 랜덤 오프는 이미 뽑힌 것으로 센다
    const want = n.randomOff - (locks?.[n.id]?.filter((c) => c.lock && c.rnd).length ?? 0);
    while (pick.size < want && open.length) {
      const w = open.map((t) => Math.max(0.05, slack[t]));
      let r = rng() * w.reduce((a, b) => a + b, 0), j = 0;
      while (j < open.length - 1 && (r -= w[j]) > 0) j++;
      const t = open.splice(j, 1)[0];
      pick.add(t); slack[t]--;
    }
    return pick;
  });
}
