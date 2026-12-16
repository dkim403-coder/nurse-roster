import type { Problem } from './problem.ts';
import { sectorKind } from './problem.ts';

export const HARD = 1000;

/** 근무자 n이 d일에 각 섹터로 갈 때의 비용(불가=Infinity) */
export function sectorCosts(p: Problem, n: number, d: number): number[] {
  const r = p.cfg.settings.constraints.rules;
  const cost = (x: { mode: string; weight: number }) => (x.mode === 'off' ? 0 : x.mode === 'hard' ? HARD : x.weight);
  const out: number[] = [];
  for (let k = 1; k <= p.K; k++) {
    const lock = p.fixedSector[n][d];
    const s = sectorKind(p.nurses[n], k);
    if (lock ? lock !== k : !s) out.push(Infinity);
    else if (!s) out.push(HARD);
    else out.push(s.kind === 'home' ? 0 : s.kind === 'cover' ? cost(r.sectorCover) : cost(r.sectorException) * (r.sectorException.mode === 'hard' ? 1 : s.rank));
  }
  return out;
}

/**
 * 한 근무조의 섹터 배치를 최소 비용으로 정한다(헝가리안 알고리즘).
 * 열 = 섹터별 필요 자리 + 평소 인원까지의 자리 + 사람마다 '여분' 한 자리. 자리를 채우면 그 부족 페널티만큼 이득이다.
 */
export function assignSectors(costs: number[][], need: number[], shortCost: number, goal: number[] = need, evenCost = 0): { sector: number[]; cost: number } {
  const m = costs.length;
  const slots = need.flatMap((c, k) => Array.from({ length: Math.max(0, c, evenCost ? goal[k] : 0) }, (_, i) => ({ k, gain: (i < c ? shortCost : 0) + (i < goal[k] ? evenCost : 0) })));
  const empty = slots.reduce((a, x) => a + x.gain, 0);
  if (!m) return { sector: [], cost: empty };
  const best = costs.map((c) => c.reduce((b, x, k) => (x < c[b] ? k : b), 0));
  const W = slots.length + m, BIG = 1e7;
  const a = costs.map((c, i) => [
    ...slots.map(({ k, gain }) => (c[k] === Infinity ? BIG : c[k] - gain)),
    ...costs.map(() => Math.min(c[best[i]], BIG)),
  ]);
  const u = new Float64Array(m + 1), v = new Float64Array(W + 1), match = new Int32Array(W + 1), way = new Int32Array(W + 1);
  for (let i = 1; i <= m; i++) {
    match[0] = i;
    let j0 = 0;
    const minv = new Float64Array(W + 1).fill(Infinity), used = new Uint8Array(W + 1);
    do {
      used[j0] = 1;
      const i0 = match[j0];
      let delta = Infinity, j1 = 0;
      for (let j = 1; j <= W; j++) {
        if (used[j]) continue;
        const cur = a[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= W; j++) if (used[j]) { u[match[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      j0 = j1;
    } while (match[j0]);
    do { const j1 = way[j0]; match[j0] = match[j1]; j0 = j1; } while (j0);
  }
  const sector = Array<number>(m).fill(0);
  let cost = empty;
  for (let j = 1; j <= W; j++) {
    const i = match[j] - 1;
    if (i < 0) continue;
    cost += a[i][j - 1];
    sector[i] = (j <= slots.length ? slots[j - 1].k : best[i]) + 1;
  }
  return { sector, cost };
}
