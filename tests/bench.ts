import loadHighs from 'highs';
// 샘플 데이터로 2교대·3교대의 시간과 벌점을 잰다: node tests/bench.ts
import { defaultConstraints, baseDuties, need, sameNeeds, sampleConfig } from '../src/core/defaults.ts';
import { generate } from '../src/engine/generate.ts';
for (const shift of [2, 3]) for (const kind of ['heuristic', 'milp', 'auto'] as const) for (const timeLimit of [10, 20]) {
  const cfg = sampleConfig(), s = cfg.settings;
  if (shift === 3) {
  s.shiftMode = 3; s.duties = [...baseDuties(3), s.duties[2]]; s.constraints = defaultConstraints(3);
  for (const d of ['D', 'E', 'N']) s.needs[d] = sameNeeds(need(5, 6, [1, 2, 2]));
  for (const n of cfg.nurses.slice(1)) if (n.minDays) { n.minDays = 14; n.maxDays = 20; }
  for (const n of cfg.nurses.slice(1)) n.weekly = [{ code: 'OFF', op: 'min', count: 2, mode: 'soft' }];
  }
  s.engine = { kind, timeLimit, candidates: 1 };
  const t = performance.now(), r = await generate({ cfg, seed: timeLimit }, () => loadHighs());
  console.log(`${shift}교대`, kind, timeLimit, r.ok ? `${r.penalty} ${r.note}` : `실패 ${r.proved} ${r.issues[0]} ${r.violations.slice(0, 3).map((v) => v.label + v.message + v.dates)}`, ((performance.now() - t) / 1000).toFixed(1));
}
