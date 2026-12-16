import type { Highs } from 'highs';
import { check } from '../core/evaluate.ts';
import { capacityIssues } from '../core/precheck.ts';
import type { Problem } from '../core/problem.ts';
import { compile } from '../core/problem.ts';
import type { Config, Roster, Violation } from '../core/types.ts';
import type { Grid } from './common.ts';
import { drawRandomOff, mulberry, toRoster } from './common.ts';
import { anneal } from './heuristic.ts';
import { solveMilp } from './milp.ts';

export interface GenerateInput { cfg: Config; locks?: Roster; seed: number }
export type GenerateOutput =
  | { ok: true; roster: Roster; note: string; penalty: number }
  | { ok: false; /** MILP가 해 없음을 증명했는지 */ proved: boolean; issues: string[]; violations: Violation[]; roster: Roster };
export type Progress = (stage: string, frac: number) => void;

/**
 * 엔진 선택
 * - auto: 휴리스틱으로 출발해를 만든 뒤 MILP로 개선·증명
 * - milp: MILP만 사용
 * - heuristic: 시뮬레이티드 어닐링만 사용
 */
export async function generate({ cfg, locks, seed }: GenerateInput, loadSolver: () => Promise<Highs>, progress: Progress = () => {}): Promise<GenerateOutput> {
  const { kind, timeLimit } = cfg.settings.engine;
  const rng = mulberry(seed), t0 = performance.now();
  const left = () => timeLimit - (performance.now() - t0) / 1000;
  const hasRandom = cfg.nurses.some((n) => n.randomOff > 0);
  const h = kind === 'heuristic' ? null : await loadSolver();
  let proved = false, p!: Problem;

  // 랜덤 오프 날짜가 나빠서 해가 없을 수 있으므로 날짜를 바꿔 몇 번 더 시도한다
  for (let attempt = 0; attempt < (hasRandom ? 4 : 1) && (attempt === 0 || left() > 1); attempt++) {
    const free = compile(cfg, { locks });
    p = compile(cfg, { locks, random: drawRandomOff(cfg, free, rng, locks) });
    let best: { x: Grid; roster: Roster; penalty: number; note: string } | null = null;
    const offer = (x: Grid, note: string) => {
      const roster = toRoster(p, x, locks), r = check(p, roster);
      if (!r.hard && (!best || r.penalty < best.penalty - 1e-6)) best = { x, roster, penalty: r.penalty, note };
    };
    if (kind !== 'milp') {
      const ms = 1000 * (kind === 'heuristic' ? Math.max(1, left()) : Math.min(20, Math.max(0.5, left() * 0.4)));
      progress('휴리스틱 탐색', 0);
      offer(anneal(p, { rng, ms, onProgress: (_, f) => progress('휴리스틱 탐색', kind === 'heuristic' ? f : f * 0.4) }).x, '휴리스틱');
    }
    if (h) {
      progress('MILP 계산', kind === 'auto' ? 0.4 : 0);
      const seconds = Math.max(1, left());
      const r = solveMilp(h, p, { seconds, seed: seed + attempt, start: (best as { x: Grid } | null)?.x, onProgress: (_b, _d, s) => progress('MILP 계산', kind === 'auto' ? 0.4 + 0.6 * Math.min(1, s / seconds) : Math.min(1, s / seconds)) });
      proved = r.status === 'infeasible';
      if (r.x) {
        offer(r.x, '');
        const b = best as { note: string } | null;
        if (b) b.note = r.status === 'optimal' ? 'MILP (최적 증명)' : b.note ? `${b.note}, MILP로 개선 없음` : 'MILP (시간 제한까지 탐색)';
      }
    }
    const b = best as { roster: Roster; penalty: number; note: string } | null;
    if (b) return { ok: true, roster: b.roster, penalty: b.penalty, note: b.note };
  }

  // 해를 못 찾았다. 모든 Hard를 큰 벌점으로 바꿔 '가장 덜 어기는' 표를 구하고 무엇이 걸리는지 보고한다.
  progress('불가능 원인 분석', 0.9);
  const strict = compile(cfg, { locks });
  const q = compile(cfg, { locks, random: p.random, relax: true });
  let x = anneal(q, { rng, ms: 4000 }).x;
  if (h) x = solveMilp(h, q, { seconds: 10, seed, start: x, elastic: true }).x ?? x;
  const roster = toRoster(q, x, locks);
  // 원인을 찾다가 Hard를 모두 지키는 표가 나왔으면 그대로 쓴다
  const found = check(p, roster);
  if (!found.hard) return { ok: true, roster, penalty: found.penalty, note: '시간 초과 후 추가 탐색' };
  return { ok: false, proved, issues: capacityIssues(strict), violations: check(q, roster).violations.filter((v) => v.hard), roster };
}
