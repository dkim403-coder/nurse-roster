import { describe, expect, it } from 'vitest';
import { need, sameNeeds } from '../src/core/defaults.ts';
import { check } from '../src/core/evaluate.ts';
import { compile } from '../src/core/problem.ts';
import { summarize } from '../src/core/summary.ts';
import { toRoster } from '../src/engine/common.ts';
import { ensureRoles, lineup } from '../src/core/roles.ts';
import { counts, on, run, sheet, tiny } from './helpers.ts';

describe('인원·섹터', () => {
  it('듀티당 최소·최대 인원', () => {
    const c = on(tiny([{}, {}, {}], 1), 'staffing');
    c.settings.needs.D = sameNeeds(need(2, 2, [0, 0, 0]));
    expect(counts(c, 'D', 'D', '.')).toEqual({});
    expect(counts(c, 'D', '.', '.')).toEqual({ staffing: 1 });
    expect(counts(c, 'D', 'D', 'D')).toEqual({ staffing: 1 });
  });
  it('평일·주말·공휴일 기준을 따로 쓰고, 주말과 겹치면 공휴일이 우선한다', () => {
    const c = on(tiny([{}], 14), 'staffing'); // 12/14(월)~12/27(일), 12/25 공휴일
    c.settings.needs.D.weekday = need(0, 0, [0, 0, 0]);
    c.settings.needs.D.weekend = need(1, 1, [0, 0, 0]);
    c.settings.needs.D.holiday = need(1, 1, [0, 0, 0]);
    expect(counts(c, '. . . . . D D . . . . D D D')).toEqual({});
    expect(counts(c, '. . . . . D D . . . . . D D')).toEqual({ staffing: 1 });
    c.settings.holidayOverrides['2026-12-19'] = { on: true, name: '임시' };
    c.settings.needs.D.holiday = need(0, 0, [0, 0, 0]);
    expect(counts(c, '. . . . . . D . . . . . D D')).toEqual({});
  });
  it('섹터 필요 인원과 계층형 커버', () => {
    const c = on(on(on(tiny([{ sector: 1 }, { sector: 3, exceptions: [2] }], 1), 'sectorNeed'), 'sectorCover', 'soft'), 'sectorException', 'soft');
    c.settings.needs.D = sameNeeds(need(0, 9, [1, 1, 0]));
    expect(counts(c, 'D/1', 'D/2')).toEqual({ sectorException: 1 });
    expect(counts(c, 'D/1', 'D/3')).toEqual({ sectorNeed: 1 });
    expect(counts(c, 'D/3', 'D/2')).toEqual({ sectorNeed: 1, sectorCover: 1, sectorException: 1 });
    expect(counts(c, 'D/1', 'D/1')).toEqual({ sectorNeed: 1, sectorBan: 1 }); // 하위는 상위를 커버할 수 없다
  });
  it('예외 섹터는 우선순위가 낮을수록 페널티가 크다', () => {
    const c = on(tiny([{ sector: 3, exceptions: [2, 1] }], 1), 'sectorException', 'soft');
    expect(run(c, 'D/1').penalty).toBe(2 * run(c, 'D/2').penalty);
  });
});

describe('역할·쌍', () => {
  it('듀티마다 차지 최소 1명', () => {
    const c = on(tiny([{ charge: 'yes' }, {}], 2), 'charge');
    expect(counts(c, 'D D', 'D N')).toEqual({ charge: 1 });
  });
  it('듀티별로 필요한 차지 인원을 정하고 0이면 두지 않는다', () => {
    const c = on(tiny([{ charge: 'yes' }, { charge: 'yes' }], 1), 'charge');
    c.settings.needs.D = sameNeeds({ ...need(0, 9, [0, 0, 0]), charge: 2 });
    c.settings.needs.N = sameNeeds({ ...need(0, 9, [0, 0, 0]), charge: 0 });
    expect(counts(c, 'D/1/C', 'D/1/C')).toEqual({});
    expect(counts(c, 'D/1/C', 'N')).toEqual({ charge: 1 });
  });
  it('트레이닝 중이면 혼자 차지를 볼 수 없다', () => {
    const c = on(tiny([{ charge: 'yes' }, { charge: 'train' }, { charge: 'train', trainTo: '2026-12-13' }], 1), 'charge');
    expect(counts(c, 'D/1/S', 'D/1/T', '.')).toEqual({});
    expect(counts(c, '.', 'D/1/T', '.')).toMatchObject({ charge: 1, role: 2 });
    expect(counts(c, 'D/1/S', '.', 'D/1/T')).toMatchObject({ role: 1 }); // 기간이 지난 사람
  });
  it('한 듀티에 트레이닝은 1명까지', () => {
    const c = on(tiny([{ charge: 'yes' }, { charge: 'train' }, { charge: 'train' }], 1), 'trainee', 'soft');
    expect(counts(c, 'D/1/S', 'D/1/T', 'D')).toEqual({ trainee: 1 });
  });
  it('날짜 박스는 차지, 서브, 3, 4 순으로 적고 트레이닝이면 받는 사람을 차지로 적는다', () => {
    const c = tiny([{ charge: 'yes' }, {}, { sector: 3 }, { sector: 2 }, { charge: 'train', sector: 2 }, { preceptor: { id: 'n1', from: '', to: '', mode: 'hard' } }], 2);
    const p = compile(c), r = ensureRoles(p, sheet(c, 'D D', 'D D', 'D D', 'D D', '. D', 'D .'));
    const show = (t: number) => lineup(p, t, 1, (n) => r[p.nurses[n].id][t]).map((x) => `${x.label}:${x.name.slice(-1)}`);
    expect(show(0)).toEqual(['차지:0', '서브:1', '3:3', '4:2', '프리셉터 기간:5']);
    expect(show(1)).toEqual(['차지:4', '서브:0', '3:1', '4:3', '5:2']);
    expect(lineup(p, 0, 2, (n) => r[p.nurses[n].id][0])).toEqual([]);
    const q = ensureRoles(p, sheet(c, 'D .', '. .', 'D .', 'D .', '. .', '. .')); // 섹터 1에 차지뿐이면 다음 자리가 서브
    expect(lineup(p, 0, 1, (n) => q[p.nurses[n].id][0]).map((x) => x.label + x.name.slice(-1))).toEqual(['차지0', '서브3', '32']);
  });
  it('섹터 1의 윗사람이 섹터 2를 커버해도 서브는 윗사람이고, 커버는 아랫사람이 간다', () => {
    const c = tiny([{ charge: 'yes' }, {}, {}, { sector: 3 }], 1), p = compile(c);
    const show = (r: ReturnType<typeof sheet>) => lineup(p, 0, 1, (n) => r[p.nurses[n].id][0]).map((x) => x.label + x.name.slice(-1));
    // 예전에 저장한 표: 윗사람(1)이 섹터 2에 있고 아랫사람(2)이 서브로 적혀 있다
    expect(show(ensureRoles(p, sheet(c, 'D/1/C', 'D/2', 'D/1/S', 'D/3')))).toEqual(['차지0', '서브1', '32', '43']);
    on(c, 'sectorNeed'); c.settings.needs.D = sameNeeds(need(4, null, [2, 1, 1]));
    const q = compile(c), out = toRoster(q, q.nurses.map(() => Int8Array.from([0, 0, 0, 0, 0, 0, 0, 1])));
    expect(q.nurses.map((n) => out[n.id][0].s)).toEqual([1, 1, 2, 3]);
    expect(show(out)).toEqual(['차지0', '서브1', '32', '43']);
  });
  it('관리자 당직은 시간만 더하고 연속 근무와 인원에는 세지 않는다', () => {
    const c = on(on(tiny([{ manager: true, allowed: ['P'] }], 14), 'maxConsecTotal'), 'staffing');
    c.settings.duties.push({ id: 'P', name: '상근', short: 'P', start: '08:30', end: '17:30', hours: 8, color: '#fff', custom: true });
    c.nurses[0].entries['2026-12-19'] = { code: 'oncall', wish: false }; // 월~금 근무 뒤 토요일 당직
    const p = compile(c), r = toRoster(p, p.nurses.map((_, n) => Int8Array.from([...p.carry[n], ...p.fixed[n]])));
    expect(r.n0.map((x) => x.c).join(' ')).toBe('P P P P P oncall OFF P P P P OFF OFF OFF'); // 12/25는 공휴일
    expect(check(p, r).hard).toBe(0);
    expect(summarize(r.n0, c.settings)).toMatchObject({ off: 4, hours: 80, leave: { oncall: 1 } });
  });
  it('별도 차지 자리는 섹터 인원에 세지 않고, 서브차지는 섹터 1을 채운다', () => {
    const c = on(tiny([{ charge: 'yes', sector: 2 }, { charge: 'train', sector: 2 }, { sector: 2 }], 1), 'sectorNeed');
    c.settings.chargeSeat = 'separate';
    c.settings.needs.D = sameNeeds(need(0, 9, [1, 1, 0]));
    expect(counts(c, 'D/0/S', 'D/0/T', 'D/2')).toMatchObject({ sectorBan: 1 });
    expect(counts(c, 'D/1/S', 'D/0/T', 'D/2')).toEqual({});
    expect(counts(c, 'D/0/C', '.', 'D/2')).toEqual({ sectorNeed: 1 });
  });
  it('프리셉터 기간에는 인원에 세지 않고 프리셉터와 같은 근무를 한다', () => {
    const c = on(tiny([{ charge: 'yes' }, { charge: 'yes', preceptor: { id: 'n0', from: '2026-12-14', to: '2026-12-15', mode: 'hard' } }], 3), 'staffing');
    c.settings.needs.D = sameNeeds(need(0, 1, [0, 0, 0]));
    expect(counts(c, 'D N .', 'D N D')).toEqual({});
    expect(counts(c, 'D . D', 'N D D')).toEqual({ preceptor: 2, staffing: 1 });
    expect(counts(c, 'D . .', '. . .')).toEqual({ preceptor: 1 });
    c.nurses[1].entries['2026-12-14'] = { code: 'annual', wish: false };
    expect(counts(c, 'D . .', 'annual . .')).toEqual({});
  });
  it('독립 초기인 사람은 최소 인원에 세고 최대 인원에는 세지 않는다', () => {
    const c = on(on(tiny([{}, {}, {}, { novice: { from: '2026-12-14', to: '2026-12-14' } }], 2), 'staffing'), 'noviceOver', 'soft');
    c.settings.needs.D = sameNeeds(need(2, 2, [0, 0, 0]));
    expect(counts(c, 'D D', '. D', '. .', 'D .')).toEqual({}); // 기존 1 + 신규 1
    expect(counts(c, 'D D', 'D D', '. .', 'D .')).toEqual({ noviceOver: 1 }); // 기존 2 + 신규 1
    expect(counts(c, 'D D', 'D D', '. .', '. D')).toEqual({ staffing: 1 }); // 기간이 끝난 뒤에는 일반 인원
    expect(counts(c, 'D D', 'D D', 'D .', '. .')).toEqual({ staffing: 1, noviceOver: 1 }); // 기존만 3
    expect(counts(c, '. D', '. D', '. .', 'D .')).toEqual({ staffing: 1 }); // 모자람
  });
  it('독립 초기 초과 허용 인원과 듀티당 인원을 지킨다', () => {
    const c = on(on(tiny([{}, { novice: { from: '', to: '' } }, { novice: { from: '', to: '' } }], 1), 'staffing'), 'noviceMax', 'soft');
    c.settings.needs.D = sameNeeds(need(1, 1, [0, 0, 0]));
    expect(counts(c, 'D', 'D', '.')).toEqual({});
    expect(counts(c, 'D', 'D', 'D')).toEqual({ staffing: 1, noviceMax: 1 });
    c.settings.constraints.noviceExtra = 2; c.settings.constraints.novicePerDuty = 2;
    expect(counts(c, 'D', 'D', 'D')).toEqual({});
  });
  it('독립 초기인 사람의 근무일수를 기준 OFF 수와 근무시간에 맞춘다', () => {
    const c = on(tiny([{ novice: { from: '2026-12-16', to: '' }, entries: { '2026-12-20': { code: 'annual', wish: false } } }], 7, 3), 'noviceOff', 'soft');
    c.settings.refOff = 2; c.settings.refHours = 168;
    expect(counts(c, 'D D . D . D annual')).toEqual({});
    expect(counts(c, 'D D . . . D annual')).toEqual({ noviceOff: 1 });
    c.settings.refHours = 32; // 연차 8시간 + 3일
    expect(counts(c, 'D D . . . D annual')).toEqual({});
  });
  it('기본 인원과 다른 만큼 벌점, 최대를 비우면 기본 인원이 상한', () => {
    const c = on(on(tiny([{}, {}, {}], 1), 'staffing'), 'staffBase', 'soft');
    c.settings.needs.D = sameNeeds(need(1, 3, [0, 0, 0], 2));
    expect(counts(c, 'D', 'D', '.')).toEqual({});
    expect(counts(c, 'D', '.', '.')).toEqual({ staffBase: 1 });
    expect(counts(c, 'D', 'D', 'D')).toEqual({ staffBase: 1 });
    c.settings.needs.D = sameNeeds(need(1, null, [0, 0, 0], 2));
    expect(counts(c, 'D', 'D', 'D')).toEqual({ staffing: 1, staffBase: 1 });
  });
  it('OFF를 기준에 맞추고 섹터 안의 차이를 제한한다', () => {
    const c = on(tiny([{ sector: 1 }, { sector: 1 }, { sector: 2 }], 5), 'offGoal', 'soft');
    c.settings.refOff = 2;
    expect(counts(c, 'D D D . .', 'D D . . .', 'D D D . .')).toEqual({ offGoal: 1 });
    c.settings.constraints.rules.offGoal.mode = 'off';
    on(on(c, 'fairOff', 'soft'), 'offGap');
    expect(counts(c, 'D D D D .', 'D D D . .', '. . . . .')).toEqual({}); // 다른 섹터와는 비교하지 않는다
    expect(counts(c, 'D D D D .', 'D D . . .', '. . . . .')).toEqual({ fairOff: 1 });
    expect(counts(c, 'D D D D .', 'D . . . .', '. . . . .')).toEqual({ fairOff: 2, offGap: 1 });
  });
  it('듀티 비율: 균일, 선호, 전담', () => {
    const c = on(tiny([{}], 6), 'dutyMix', 'soft');
    expect(counts(c, 'D D N N N .')).toEqual({});
    expect(counts(c, 'D N N N N .')).toEqual({ dutyMix: 2 });
    c.nurses[0].prefer = { duty: 'N', gap: 3 };
    expect(counts(c, 'D N N N N .')).toEqual({});
    expect(counts(c, 'D D N N N .')).toEqual({ dutyMix: 1 });
    c.nurses[0].prefer = null; c.nurses[0].allowed = ['N'];
    expect(counts(c, 'N N N N . .')).toEqual({});
    expect(counts(c, 'D N N N . .')).toEqual({ fixedDuty: 1 });
  });
  it('인원에서 제외하거나, 상근을 데이 인원에 넣는다', () => {
    const c = on(tiny([{}, {}], 1), 'staffing');
    c.settings.needs.D = sameNeeds(need(1, 1, [0, 0, 0]));
    c.settings.duties.push({ id: 'P', name: '상근', short: 'P', start: '08:30', end: '17:30', hours: 8, color: '#fff', custom: true });
    expect(counts(c, 'D', 'D')).toEqual({ staffing: 1 });
    c.nurses[1].counted = false;
    expect(counts(c, 'D', 'D')).toEqual({});
    c.nurses[1].counted = null; c.nurses[1].allowed = ['P'];
    expect(counts(c, 'D', 'P')).toEqual({});
    expect(counts(c, '.', 'P')).toEqual({ staffing: 1 });
    c.nurses[1].counted = true;
    expect(counts(c, '.', 'P')).toEqual({});
    expect(counts(c, 'D', 'P')).toEqual({ staffing: 1 });
  });
  it('섹터 인원이 평소보다 모자라면 벌점', () => {
    const c = on(tiny([{ sector: 1 }, { sector: 2 }, { sector: 2 }, { sector: 2 }], 2), 'sectorEven', 'soft');
    c.settings.needs.D = sameNeeds(need(2, null, [1, 1, 0], 3)); // 남는 한 자리는 사람이 많은 섹터 2로
    expect(compile(c).goal.map((g) => g[1])).toEqual([[1, 2, 0], [1, 2, 0]]);
    expect(counts(c, 'D/1 D/1', 'D/2 D/2', 'D/2 D/2', '. .')).toEqual({});
    expect(counts(c, 'D/1 D/1', 'D/2 D/2', 'D/2 .', '. .')).toEqual({ sectorEven: 1 });
  });
  it('섹터가 달라도 OFF를 고르게 나누고, 줄일 수 없는 차이는 따로 계산한다', () => {
    const c = on(tiny([{ sector: 1 }, { sector: 1 }, { sector: 2 }, { sector: 2 }], 4), 'offEven', 'soft');
    c.settings.needs.D = sameNeeds(need(2, null, [0, 2, 0])); c.settings.needs.N = sameNeeds(need(0, null, [0, 0, 0]));
    // 하위 섹터 일이 많으면 상위가 나눠 맡아 모두 2개씩 쉰다
    expect(compile(c).sectorOff.slice(0, 2)).toEqual([2, 2]);
    expect(counts(c, 'D D . .', '. . D D', 'D D . .', '. . D D')).toEqual({});
    expect(counts(c, '. . . .', '. . . .', 'D D D D', 'D D D D')).toEqual({ offEven: 8 });
    // 상위 섹터 일이 많으면 하위가 대신할 수 없다. 예외 섹터를 주면 나눠 맡는다
    c.settings.needs.D = sameNeeds(need(2, null, [2, 0, 0]));
    expect(compile(c).sectorOff.slice(0, 2)).toEqual([0, 4]);
    c.nurses[2].exceptions = c.nurses[3].exceptions = [1];
    expect(compile(c).sectorOff.slice(0, 2)).toEqual([2, 2]);
  });
  it('근무마다 차지 가능자와 섹터별 사람이 고르게 섞이고, 서브는 섹터 1이 본다', () => {
    const c = tiny([{ charge: 'yes' }, { charge: 'yes' }, {}, {}, { sector: 2 }, { sector: 2 }], 2);
    c.settings.needs.D = sameNeeds(need(3, null, [1, 1, 0])); c.settings.needs.N = sameNeeds(need(0, null, [0, 0, 0]));
    expect(counts(on(c, 'crewEven', 'soft'), 'D .', '. D', 'D .', '. D', 'D .', '. D')).toEqual({});
    expect(counts(c, 'D .', '. D', 'D .', 'D .', '. D', '. D')).toEqual({ crewEven: 4 });
    const d = on(structuredClone(c), 'subSeat', 'soft'); d.settings.constraints.rules.crewEven.mode = 'off';
    expect(counts(d, 'D .', '. D', 'D .', '. .', '. D', '. D')).toEqual({ subSeat: 1 });
    d.nurses[4].exceptions = [1];
    expect(counts(d, 'D .', '. D', 'D .', '. .', '. D', '. D')).toEqual({});
  });
  it('차지 가능자는 차지와 서브까지만 들어가고, 트레이닝 중인 사람도 함께 센다', () => {
    const c = on(tiny([{ charge: 'yes' }, { charge: 'yes' }, { charge: 'yes' }, { charge: 'train' }, {}], 3), 'chiefMax', 'soft');
    expect(counts(c, 'D D D', 'D . D', '. . D', '. D .', 'D D D')).toEqual({ chiefMax: 1 });
    expect(counts(c, 'D N .', 'D N .', '. . .', 'D . .', '. . .')).toEqual({ chiefMax: 1 });
    const p = compile(c), r = ensureRoles(p, sheet(c, 'D . .', '. . .', 'D . .', '. . .', 'D . .'));
    expect(lineup(p, 0, 1, (n) => r[p.nurses[n].id][0]).map((x) => x.label + x.name.slice(-1))).toEqual(['차지0', '서브2', '34']);
  });
  it('동반 지정: 신규가 일하는 날에는 선임이 같은 듀티에 있다', () => {
    const c = tiny([{}, {}], 3);
    c.mentors = [{ junior: 'n0', senior: 'n1', mode: 'hard' }];
    expect(counts(c, 'D . N', 'D D N')).toEqual({});
    const r = run(c, 'D D N', 'D . D');
    expect(r.hard).toBe(2);
    expect(r.violations[0].nurses).toEqual(['n0', 'n1']);
    c.mentors[0].mode = 'soft';
    expect(run(c, 'D D N', 'D . D')).toMatchObject({ hard: 0, penalty: 2 * c.settings.constraints.weights.mentor });
  });
  it('기피 쌍', () => {
    const c = tiny([{}, {}], 3);
    c.avoids = [{ a: 'n0', b: 'n1', mode: 'hard' }];
    expect(counts(c, 'D D .', 'N D .')).toEqual({ avoid: 1 });
    c.avoids[0].mode = 'soft';
    expect(run(c, 'D D .', 'N D .')).toMatchObject({ hard: 0, penalty: c.settings.constraints.weights.avoid });
  });
});

describe('고정 근무자', () => {
  it('배정 가능한 듀티만 허용하고, 추가 유형은 지정된 사람만 한다', () => {
    const c = tiny([{ allowed: ['N'] }, {}], 1);
    c.settings.duties.push({ id: 'P', name: '상근', short: 'P', start: '08:30', end: '17:30', hours: 8, color: '#fff', custom: true });
    expect(counts(c, 'D', 'P')).toEqual({ fixedDuty: 2 });
    expect(counts(c, 'N', 'D')).toEqual({});
  });
  it('파트타임 최대 근무일수', () => {
    expect(counts(tiny([{ partTimeMax: 2 }], 4), 'D D D D')).toEqual({ partTime: 2 });
  });
});

describe('연속 근무·전환', () => {
  it('듀티별 최대 연속', () => {
    const c = on(tiny([{}], 5), 'maxConsecDuty');
    c.settings.constraints.maxConsecDuty = { D: 2, N: 0 };
    expect(counts(c, 'D D . D D')).toEqual({});
    expect(counts(c, 'D D D D .')).toEqual({ maxConsecDuty: 2 });
    expect(counts(c, 'N N N N N')).toEqual({});
  });
  it('복합 최대 연속은 듀티 종류와 상관없이 센다', () => {
    const c = on(tiny([{}], 5), 'maxConsecTotal', 'soft');
    c.settings.constraints.maxConsecTotal = 3;
    expect(run(c, 'D D N N .')).toMatchObject({ hard: 0, penalty: c.settings.constraints.rules.maxConsecTotal.weight });
  });
  it('듀티 전환 금지', () => {
    const c = on(tiny([{}], 4, 3), 'transition');
    expect(counts(c, 'N D . .')).toEqual({ transition: 1 });
    expect(counts(c, 'E D N E')).toEqual({ transition: 2 });
    expect(counts(c, 'D E N .')).toEqual({});
  });
  it('최소 휴식시간은 시각으로 계산하고 하루 건너서도 본다', () => {
    const c = on(tiny([{}], 4), 'minRest');
    c.settings.constraints.minRestHours = 12;
    expect(counts(c, 'D D N N')).toEqual({}); // 19시 → 다음 날 07시 = 12시간
    expect(counts(c, 'N D . .')).toEqual({ minRest: 1 });
    expect(counts(c, 'N . D .')).toEqual({}); // 24시간
    c.settings.constraints.minRestHours = 30;
    expect(counts(c, 'N . D .')).toEqual({ minRest: 1 });
  });
  it('나이트 후 필수 오프', () => {
    const c = on(tiny([{}], 6), 'nightOff');
    c.settings.constraints.nightOffDays = 2;
    expect(counts(c, 'N N . . D D')).toEqual({});
    expect(counts(c, 'N N . D D D')).toEqual({ nightOff: 1 });
    expect(counts(c, 'D D D D D N')).toEqual({}); // 기간 끝은 다음 달에 판정
  });
  it('징검다리 패턴', () => {
    const c = on(tiny([{}], 5), 'pattern', 'soft');
    expect(counts(c, 'N . N . N')).toEqual({ pattern: 2 });
    c.settings.constraints.patterns = [['D', 'N']];
    expect(counts(c, 'D N . D N')).toEqual({ pattern: 2 });
  });
});

describe('오프·휴가·근무일수', () => {
  it('희망 오프는 근무자별 또는 날짜별로 Hard/Soft', () => {
    const c = tiny([{ wishMode: 'soft', entries: { '2026-12-14': { code: 'OFF', wish: true }, '2026-12-15': { code: 'annual', wish: true, mode: 'hard' } } }], 2);
    expect(run(c, 'D .')).toMatchObject({ hard: 0, penalty: c.settings.constraints.weights.wish });
    expect(run(c, '. D')).toMatchObject({ hard: 1, penalty: 0 });
  });
  it('확정 휴가와 일부만 겹치는 장기휴가는 항상 지킨다', () => {
    const c = tiny([{ entries: { '2026-12-14': { code: 'family', wish: false } }, longLeaves: [{ type: 'sick', start: '2026-12-16', end: '2027-01-30' }] }], 3);
    expect(counts(c, 'D D D')).toEqual({ leave: 2 });
  });
  it('희망 오프 상한', () => {
    const entries = Object.fromEntries(['14', '15', '16'].map((d) => [`2026-12-${d}`, { code: 'OFF', wish: true }]));
    const c = tiny([{ entries }], 3);
    c.settings.constraints.wishOffCap = 2;
    expect(counts(c, '. . .')).toEqual({ wishCap: 1 });
  });
  it('주간 갯수: 이상·이하·정확히, 잘린 주는 이하만 본다', () => {
    const c = tiny([{ weekly: [{ code: 'OFF', op: 'min', count: 2, mode: 'hard' }, { code: 'N', op: 'max', count: 1, mode: 'soft' }] }], 9);
    expect(counts(c, 'D D D D D D . N N')).toEqual({ weekly: 2 }); // 첫 주 OFF 1개 부족 + 둘째 주 N 1개 초과
    c.nurses[0].weekly = [{ code: 'D', op: 'exact', count: 3, mode: 'hard' }];
    expect(counts(c, 'D D D D D . . . .')).toEqual({ weekly: 2 });
  });
  it('주 시작 요일을 바꾸면 주 경계가 바뀐다', () => {
    const c = tiny([{ weekly: [{ code: 'OFF', op: 'min', count: 1, mode: 'hard' }] }], 7);
    c.settings.weekStart = 0; // 일요일 시작이면 월~일 7일은 두 주로 잘린다
    expect(counts(c, 'D D D D D D D')).toEqual({});
  });
  it('휴가의 OFF 집계 포함 여부가 주간 OFF에 반영된다', () => {
    const c = tiny([{ weekly: [{ code: 'OFF', op: 'min', count: 1, mode: 'hard' }], entries: { '2026-12-14': { code: 'annual', wish: false } } }], 7);
    expect(counts(c, 'annual D D D D D D')).toEqual({ weekly: 1 });
    c.settings.leaveTypes.find((l) => l.id === 'annual')!.countsAsOff = true;
    expect(counts(c, 'annual D D D D D D')).toEqual({});
  });
  it('최소·최대 근무일수', () => {
    const c = on(tiny([{ minDays: 2, maxDays: 3 }], 5), 'workdays');
    expect(counts(c, 'D . . . .')).toEqual({ workdays: 1 });
    expect(counts(c, 'D D D D D')).toEqual({ workdays: 2 });
  });
});

describe('공정성', () => {
  it('나이트·주말·공휴일 편차가 1을 넘는 만큼 벌점', () => {
    const c = on(on(on(tiny([{}, {}], 14), 'fairNight', 'soft'), 'fairWeekend', 'soft'), 'fairHoliday', 'soft');
    expect(counts(c, 'N N N . . D D . . . . . D D', 'N . . . . . . . . . . . . D'.replace(/D$/, '.'))).toEqual({ fairNight: 1, fairWeekend: 3 });
    expect(counts(c, 'N N . . . . . . . . . D . .', 'N . . . . . . . . . . . . .')).toEqual({});
    c.settings.holidayOverrides['2026-12-24'] = { on: true, name: '임시' };
    expect(counts(c, '. . . . . . . . . . D D . .', '. . . . . . . . . . . . . .')).toEqual({ fairHoliday: 1 });
  });
  it('공정성 제외·파트타임은 비교하지 않는다', () => {
    const c = on(tiny([{}, { fairExclude: true }, { partTimeMax: 1 }], 4), 'fairNight', 'soft');
    expect(counts(c, 'N N N N', '. . . .', '. . . .')).toEqual({});
  });
});

describe('전월 이월', () => {
  const carry = (...codes: string[]) => ({ n0: Object.fromEntries(codes.map((c, i) => [`2026-12-${String(14 - codes.length + i).padStart(2, '0')}`, c])) });
  it('연속 근무·전환·나이트 후 오프에 반영된다', () => {
    const c = on(on(on(tiny([{}], 3), 'maxConsecTotal'), 'transition'), 'nightOff');
    c.settings.constraints.maxConsecTotal = 3;
    c.settings.constraints.nightOffDays = 2;
    c.carry = carry('D', 'D');
    expect(counts(c, 'D D .')).toEqual({ maxConsecTotal: 1 });
    c.carry = carry('N');
    expect(counts(c, 'D . .')).toEqual({ transition: 1, nightOff: 1 });
    c.carry = carry('N', 'OFF');
    expect(counts(c, 'D . .')).toEqual({ nightOff: 1 });
  });
});
