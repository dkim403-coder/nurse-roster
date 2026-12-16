import loadHighs from 'highs';
import { describe, expect, it } from 'vitest';
import { inputErrors } from '../src/core/precheck.ts';
import { likeLast, need, newNurse, sameNeeds, sampleConfig, defaultConstraints, starterConfig } from '../src/core/defaults.ts';
import { check } from '../src/core/evaluate.ts';
import { compile } from '../src/core/problem.ts';
import { HARD } from '../src/core/sectors.ts';
import type { Config, Roster } from '../src/core/types.ts';
import { mulberry, toRoster } from '../src/engine/common.ts';
import { generate } from '../src/engine/generate.ts';
import { Evaluator } from '../src/engine/heuristic.ts';
import { solveMilp } from '../src/engine/milp.ts';
import { on, tiny } from './helpers.ts';

/** 모든 종류의 제약이 Hard/Soft로 섞여 걸린 작은 3교대 설정 */
function messy(seed: number): Config {
  const r = mulberry(seed), hs = () => (r() < 0.5 ? 'hard' as const : 'soft' as const);
  const c = tiny(Array.from({ length: 9 }, (_, i) => ({ sector: 1 + (i % 3), exceptions: i % 3 === 2 ? [2, 1] : [], charge: i < 3 ? 'yes' as const : i === 3 || i === 7 ? 'train' as const : 'no' as const })), 12, 3);
  c.settings.chargeSeat = seed % 2 ? 'separate' : 'shared';
  c.nurses[7].trainFrom = '2026-12-18';
  c.nurses[8].preceptor = { id: 'n2', from: '2026-12-16', to: '2026-12-22', mode: hs() };
  c.nurses[8].novice = { from: '2026-12-23', to: '' };
  c.nurses[6].novice = { from: '', to: '2026-12-20' };
  c.settings.refOff = 4 + (seed % 5); c.settings.refHours = seed % 2 ? 168 : 40;
  const k = c.settings.constraints;
  for (const x of Object.values(k.rules)) x.mode = hs();
  k.rules.pattern.mode = 'soft';
  k.novicePerDuty = 1; k.noviceExtra = seed % 3;
  Object.assign(k, { maxConsecDuty: { D: 2, E: 2, N: 2 }, maxConsecTotal: 3, nightOffDays: 2, minRestHours: 26 });
  for (const d of c.settings.duties) c.settings.needs[d.id] = sameNeeds(need(2, seed % 5 ? 3 : null, [1, 1, 0], 2 + (seed % 2)));
  c.settings.duties.push({ id: 'P', name: '상근', short: 'P', start: '08:30', end: '17:30', hours: 8, color: '#fff', custom: true });
  c.nurses.push(newNurse({ id: 'n9', name: '상근', allowed: ['P'], counted: seed % 2 ? true : null }));
  c.nurses[4].counted = seed % 4 ? null : false;
  c.nurses[0].prefer = { duty: 'N', gap: seed % 4 };
  c.nurses[3].prefer = { duty: 'D', gap: 2 };
  c.nurses[5].allowed = ['D', 'N'];
  for (const n of c.nurses) n.sector = Math.min(n.sector, 1 + (seed % 3)); // 섹터별 비교 인원을 바꿔 본다
  k.offGap = 1 + (seed % 3);
  for (const x of Object.values(c.settings.needs.D)) x.charge = seed % 4 === 1 ? 2 : 1;
  for (const x of Object.values(c.settings.needs.N)) x.charge = seed % 3 === 0 ? 0 : 1;
  c.settings.needs.E.weekend = need(0, 3, [0, 1, 1]);
  c.nurses[0].weekly = [{ code: 'OFF', op: 'exact', count: 2, mode: hs() }, { code: 'N', op: 'max', count: 1, mode: 'soft' }];
  c.nurses[1].partTimeMax = 3;
  c.nurses[2].minDays = 5; c.nurses[2].maxDays = 6;
  c.mentors = [{ junior: 'n4', senior: 'n5', mode: hs() }];
  c.avoids = [{ a: 'n6', b: 'n7', mode: hs() }];
  c.carry = { n3: { '2026-12-12': 'N', '2026-12-13': 'N' }, n0: Object.fromEntries(['07', '08', '09', '10', '11', '12', '13'].map((d) => [`2026-12-${d}`, 'D'])) };
  return c;
}

describe('검사기와 엔진의 점수 일치', () => {
  it('무작위 근무표에서 검사기 = 휴리스틱 평가기 = MILP 목적함수', async () => {
    const h = await loadHighs();
    for (let seed = 1; seed <= 40; seed++) {
      const c = messy(seed), r = mulberry(seed + 100);
      const locks: Roster = Object.fromEntries(c.nurses.map((n) => [n.id, Array.from({ length: 12 }, () => ({ c: (n.id === 'n9' ? ['OFF', 'P', 'P', 'OFF', 'annual'] : ['OFF', r() < 0.2 ? 'annual' : 'OFF', 'D', n.id === 'n5' ? 'D' : 'E', 'N'])[Math.floor(r() * 5)], lock: true }))]));
      const p = compile(c, { locks });
      const x = p.nurses.map((_, n) => Int8Array.from([...p.carry[n], ...p.fixed[n]]));
      const rep = check(p, toRoster(p, x, locks)), want = rep.hard * HARD + rep.penalty;
      expect(new Evaluator(p, x).total).toBeCloseTo(want, 6);
      expect(solveMilp(h, p, { seconds: 10, seed: 1, elastic: true }).objective).toBeCloseTo(want, 4);
    }
  }, 60000);
});

describe('생성', () => {
  const solver = () => loadHighs();
  it.each(['auto', 'milp', 'heuristic'] as const)('%s 엔진이 샘플에서 Hard 위반 0인 표를 만든다', async (kind) => {
    const cfg = sampleConfig();
    cfg.settings.engine = { kind, candidates: 1, timeLimit: kind === 'milp' ? 20 : 6 };
    const out = await generate({ cfg, seed: 5 }, solver);
    expect(out.ok).toBe(true);
    const rep = check(compile(cfg), out.roster);
    expect(rep.hard).toBe(0);
    if (out.ok) expect(out.penalty).toBeCloseTo(rep.penalty, 6);
    const off = cfg.nurses.find((n) => n.randomOff === 3)!;
    expect(out.roster[off.id].filter((x) => x.rnd)).toHaveLength(3);
  }, 40000);

  it('처음 상태(관리자 1명, 근무자 4명) 그대로 근무표가 나온다', async () => {
    const cfg = starterConfig();
    expect(cfg.nurses.map((n) => n.name)).toEqual(['이범호', '양현종', '김도영', '윤석민', '김다운대로']);
    expect(cfg.settings.groups).toEqual([]);
    expect(newNurse(likeLast(cfg.nurses)).title).toBe('간호사');
    expect(newNurse(likeLast(cfg.nurses.slice(0, 1))).title).toBe('간호사');
    expect(inputErrors({ ...cfg, nurses: cfg.nurses.slice(0, 1) })[0]).toContain('여러 명 추가');
    expect(inputErrors(cfg)).toEqual([]);
    cfg.settings.engine = { kind: 'auto', candidates: 1, timeLimit: 5 };
    const out = await generate({ cfg, seed: 1 }, solver);
    expect(out.ok).toBe(true);
    const p = compile(cfg);
    expect(out.roster.n1.map((c) => c.c)).toEqual(p.types.map((x) => (x === 'weekday' ? 'P' : 'OFF')));
  }, 20000);

  it('랜덤 오프 날짜는 시드마다 다르다', async () => {
    const cfg = sampleConfig();
    cfg.settings.engine = { kind: 'heuristic', candidates: 1, timeLimit: 1.5 };
    const pick = async (seed: number) => JSON.stringify((await generate({ cfg, seed }, solver)).roster.n25.map((x) => !!x.rnd));
    expect(await pick(1)).not.toBe(await pick(2));
  }, 60000);

  it('잠근 칸은 듀티와 섹터를 그대로 둔다', async () => {
    const cfg = sampleConfig();
    cfg.settings.engine = { kind: 'auto', candidates: 1, timeLimit: 5 };
    const blank = () => Array.from({ length: 31 }, () => ({ c: 'OFF' })) as Roster[string];
    const locks: Roster = { n08: blank(), n09: blank() };
    locks.n08[4] = { c: 'N', s: 2, lock: true };
    locks.n09[6] = { c: 'OFF', lock: true };
    const out = await generate({ cfg, locks, seed: 3 }, solver);
    expect(out.ok).toBe(true);
    expect(out.roster.n08[4]).toEqual({ c: 'N', s: 2, lock: true });
    expect(out.roster.n09[6]).toEqual({ c: 'OFF', lock: true });
  }, 40000);

  it.each(['separate', 'shared'] as const)('차지 트레이닝과 프리셉터 기간이 있는 표를 만든다 (%s)', async (seat) => {
    const cfg = sampleConfig();
    cfg.settings.chargeSeat = seat;
    if (seat === 'separate') for (const d of ['D', 'N']) for (const x of Object.values(cfg.settings.needs[d])) x.sectors = [1, 2, 2];
    const train = cfg.nurses[7], junior = cfg.nurses[10];
    train.charge = 'train';
    junior.preceptor = { id: 'n04', from: '2026-12-20', to: '2027-01-05', mode: 'hard' };
    cfg.settings.engine = { kind: 'auto', candidates: 1, timeLimit: 10 };
    const p = compile(cfg), out = await generate({ cfg, seed: 4 }, solver);
    expect(out.ok).toBe(true);
    expect(check(p, out.roster).hard).toBe(0);
    for (let t = 0; t < p.T; t++) {
      const i = p.days[t] >= '2026-12-20' && p.days[t] <= '2027-01-05';
      if (i) { expect(out.roster.n11[t].c).toBe(out.roster.n04[t].c); expect(out.roster.n11[t].s).toBeUndefined(); }
      for (const d of ['D', 'N']) {
        const who = cfg.nurses.filter((n) => out.roster[n.id]?.[t].c === d), role = (r: string) => who.filter((n) => out.roster[n.id][t].r === r);
        const top = who.find((n) => n.charge === 'yes')!;
        if (who.includes(train)) { expect(role('T')).toEqual([train]); expect(role('S')).toEqual([top]); expect(role('C')).toEqual([]); if (seat === 'separate') expect(out.roster[top.id][t].s).toBe(1); }
        else expect(role('C')).toEqual([top]);
      }
    }
  }, 40000);

  it('막 독립한 사람은 기존 인원이 다 찬 날에도 넣어 근무일수를 채운다', async () => {
    const cfg = sampleConfig();
    for (const x of Object.values(cfg.settings.needs.D)) { x.base = x.min; x.max = null; }
    const nv = cfg.nurses[10];
    nv.preceptor = { id: 'n04', from: '2026-12-16', to: '2026-12-22', mode: 'hard' };
    nv.novice = { from: '2026-12-23', to: '' }; nv.minDays = nv.maxDays = null;
    cfg.settings.engine = { kind: 'auto', candidates: 1, timeLimit: 10 };
    const p = compile(cfg), out = await generate({ cfg, seed: 3 }, solver), rep = check(p, out.roster);
    expect(p.target[10]).toBe(14); // 168시간 / 12시간
    expect(p.offRange[10]).toBeNull(); // 근무일수 목표와 부딪히지 않게 전체 OFF 균등에서는 뺀다
    expect(out.ok).toBe(true);
    expect(rep.hard).toBe(0);
    expect(rep.violations.filter((v) => v.rule === 'noviceOff')).toEqual([]);
  }, 40000);

  it('평소에는 기본 인원으로 맞추고, 사람이 모자랄 때만 최소 인원까지 줄인다', async () => {
    const cfg = tiny(Array.from({ length: 6 }, () => ({})), 14);
    const s = cfg.settings;
    Object.assign(s, { refOff: 7 });
    s.needs.D = sameNeeds(need(1, null, [0, 0, 0], 2)); s.needs.N = sameNeeds(need(1, 3, [0, 0, 0], 1));
    s.constraints = defaultConstraints(2); s.constraints.rules.charge.mode = 'off';
    s.engine = { kind: 'auto', candidates: 1, timeLimit: 8 };
    const out = await generate({ cfg, seed: 1 }, solver);
    const per = (d: string) => compile(cfg).days.map((_, t) => cfg.nurses.filter((n) => out.roster[n.id][t].c === d).length);
    expect(out.ok).toBe(true);
    expect(new Set(per('D'))).toEqual(new Set([2]));
    expect(new Set(per('N'))).toEqual(new Set([1]));
    const offs = cfg.nurses.map((n) => out.roster[n.id].filter((c) => c.c === 'OFF').length);
    expect(Math.max(...offs) - Math.min(...offs)).toBeLessThanOrEqual(1);
    // 네 명이 8일까지만 일하면 기본 3명을 채울 수 없다
    cfg.nurses = cfg.nurses.slice(0, 4);
    for (const n of cfg.nurses) n.maxDays = 8;
    const few = await generate({ cfg, seed: 1 }, solver);
    expect(few.ok).toBe(true);
    expect(check(compile(cfg), few.roster).violations.filter((v) => v.rule === 'staffBase').length).toBeGreaterThan(0);
  }, 40000);

  it('하위 섹터 일이 많아도 섹터끼리 OFF가 벌어지지 않는다', async () => {
    const cfg = sampleConfig(), s = cfg.settings;
    s.refOff = 14;
    s.needs = { D: sameNeeds(need(6, null, [1, 2, 3], 7)), N: sameNeeds(need(5, null, [1, 1, 3], 6)) };
    s.engine = { kind: 'auto', candidates: 1, timeLimit: 10 };
    const out = await generate({ cfg, seed: 1 }, solver), p = compile(cfg);
    expect(out.ok).toBe(true);
    const mean = p.offPools.map((g) => g.reduce((a, i) => a + out.roster[p.nurses[i].id].filter((c) => c.c === 'OFF').length, 0) / g.length);
    expect(Math.max(...mean) - Math.min(...mean)).toBeLessThan(1.2);
  }, 40000);

  it('해가 없으면 증명하고 걸리는 날짜와 근무자를 알려준다', async () => {
    const cfg = on(tiny([{ charge: 'yes', entries: { '2026-12-15': { code: 'OFF', wish: true } } }, {}, {}], 3), 'charge');
    cfg.settings.needs.D = sameNeeds(need(1, 1, [0, 0, 0]));
    cfg.settings.engine = { kind: 'milp', candidates: 1, timeLimit: 5 };
    const out = await generate({ cfg, seed: 1 }, solver);
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.proved).toBe(true);
    expect(out.issues.join()).toContain('12/15(화) 데이: 근무할 수 있는 차지 0명 < 필요 1명. 이날 쉬는 사람: 근무자0');
    expect(out.violations).toHaveLength(1);
    expect(out.violations[0].dates).toEqual(['2026-12-15']);
  }, 40000);
});
