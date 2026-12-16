import type { Config, Constraints, DayType, Duty, LeaveType, Nurse, Settings, StaffNeed } from './types.ts';

export const baseDuties = (mode: 2 | 3): Duty[] =>
  mode === 2
    ? [
        { id: 'D', name: '데이', short: 'D', start: '07:00', end: '19:00', hours: 12, color: '#fff3c4', custom: false },
        { id: 'N', name: '나이트', short: 'N', start: '19:00', end: '07:00', hours: 12, color: '#c9d8f5', custom: false },
      ]
    : [
        { id: 'D', name: '데이', short: 'D', start: '07:00', end: '15:00', hours: 8, color: '#fff3c4', custom: false },
        { id: 'E', name: '이브닝', short: 'E', start: '15:00', end: '23:00', hours: 8, color: '#f9d9c0', custom: false },
        { id: 'N', name: '나이트', short: 'N', start: '23:00', end: '07:00', hours: 8, color: '#c9d8f5', custom: false },
      ];

export const ONCALL: LeaveType = { id: 'oncall', name: '당직', label: '당직', hours: 8, countsAsOff: false, oncall: true };

export const defaultLeaves = (): LeaveType[] => [
  { id: 'annual', name: '연차', label: '년차', hours: 8, countsAsOff: false },
  { id: 'edu', name: '교육', label: '교육', hours: 8, countsAsOff: false },
  { id: 'sick', name: '병가', label: '병가', hours: 0, countsAsOff: false },
  { id: 'family', name: '경조', label: '경조', hours: 0, countsAsOff: false },
  { id: 'union', name: '노조', label: '노조', hours: 8, countsAsOff: false },
  { id: 'maternity', name: '출산휴가', label: '출산', hours: 0, countsAsOff: false },
  { id: 'parental', name: '육아휴직', label: '육휴', hours: 0, countsAsOff: false },
  { ...ONCALL },
];

export const defaultConstraints = (mode: 2 | 3): Constraints => ({
  rules: {
    staffing: { mode: 'hard', weight: 100 },
    sectorNeed: { mode: 'hard', weight: 80 },
    sectorEven: { mode: 'soft', weight: 8 },
    crewEven: { mode: 'soft', weight: 8 },
    subSeat: { mode: 'soft', weight: 10 },
    chiefMax: { mode: 'soft', weight: 8 },
    sectorCover: { mode: 'soft', weight: 1 },
    sectorException: { mode: 'soft', weight: 8 },
    charge: { mode: 'hard', weight: 60 },
    trainee: { mode: 'soft', weight: 10 },
    noviceMax: { mode: 'soft', weight: 15 },
    noviceOver: { mode: 'soft', weight: 2 },
    noviceOff: { mode: 'soft', weight: 20 },
    staffBase: { mode: 'soft', weight: 30 },
    offGoal: { mode: 'soft', weight: 3 },
    offEven: { mode: 'soft', weight: 6 },
    fairOff: { mode: 'soft', weight: 15 },
    offGap: { mode: 'hard', weight: 60 },
    dutyMix: { mode: 'soft', weight: 6 },
    maxConsecDuty: { mode: 'hard', weight: 30 },
    maxConsecTotal: { mode: 'hard', weight: 40 },
    transition: { mode: 'hard', weight: 50 },
    minRest: { mode: 'hard', weight: 50 },
    nightOff: { mode: 'hard', weight: 20 },
    pattern: { mode: 'soft', weight: 3 },
    workdays: { mode: 'hard', weight: 20 },
    fairNight: { mode: 'soft', weight: 10 },
    fairWeekend: { mode: 'soft', weight: 6 },
    fairHoliday: { mode: 'soft', weight: 4 },
  },
  weights: { mentor: 15, avoid: 10, wish: 15, weekly: 10 },
  maxConsecDuty: mode === 2 ? { D: 3, N: 3 } : { D: 5, E: 4, N: 3 },
  maxConsecTotal: 5,
  forbiddenTransitions: mode === 2
    ? [{ from: 'N', to: 'D' }]
    : [{ from: 'N', to: 'D' }, { from: 'N', to: 'E' }, { from: 'E', to: 'D' }],
  minRestHours: 11,
  nightOffDays: mode === 2 ? 1 : 2,
  patterns: [['N', 'OFF', 'N'], ['D', 'OFF', 'D']],
  wishOffCap: 4,
  novicePerDuty: 1,
  noviceExtra: 1,
  offGap: 2,
});

export const need = (min: number, max: number | null, sectors: number[], base = min): StaffNeed => ({ min, base, max, charge: 1, sectors });
export const sameNeeds = (n: StaffNeed): Record<DayType, StaffNeed> => ({
  weekday: structuredClone(n), weekend: structuredClone(n), holiday: structuredClone(n),
});

export const newNurse = (p: Partial<Nurse> = {}): Nurse => ({
  id: crypto.randomUUID(), group: '', manager: false, title: '간호사', name: '새 근무자', sector: 1, exceptions: [],
  charge: 'no', trainFrom: '', trainTo: '', preceptor: null, novice: null, counted: null, prefer: null, allowed: [], randomOff: 0, wishMode: 'hard', entries: {}, longLeaves: [],
  partTimeMax: null, minDays: null, maxDays: null, weekly: [], fairExclude: false, remark: '', ...p,
});

export const defaultSettings = (mode: 2 | 3): Settings => ({
  dept: '', start: '2026-12-16', end: '2027-01-15', shiftMode: mode, duties: baseDuties(mode), weekStart: 1,
  refOff: 10, refHours: 168, sectors: ['섹터 1', '섹터 2', '섹터 3'], chargeSeat: 'shared', groups: [],
  needs: Object.fromEntries(baseDuties(mode).map((d) => [d.id, sameNeeds(need(5, null, [1, 2, 2], 6))])),
  leaveTypes: defaultLeaves(), constraints: defaultConstraints(mode), holidayOverrides: {}, memos: {},
  pdf: { leaveColumns: ['annual'], remarkTitle: '노휴 사용', confirmDate: '11/26' },
  engine: { kind: 'auto', candidates: 3, timeLimit: 20 },
});

/** 처음 열었을 때의 예시. 바로 생성해 볼 수 있도록 관리자 한 명과 근무자 네 명, 섹터 1개를 두고 그룹은 나누지 않는다. */
export function starterConfig(): Config {
  const s = defaultSettings(2);
  s.dept = '예시 병동';
  s.sectors = ['섹터 1'];
  s.duties.push({ id: 'P', name: '상근', short: 'P', start: '08:30', end: '17:30', hours: 8, color: '#d5ecd2', custom: true });
  s.needs = { D: sameNeeds(need(1, null, [1])), N: sameNeeds(need(1, null, [1])) };
  const head = newNurse({ id: 'n1', manager: true, title: '수간호사', name: '이범호', allowed: ['P'] });
  const staff = ['양현종', '김도영', '윤석민', '김다운대로'].map((name, i) => newNurse({ id: `n${i + 2}`, name, charge: 'yes' }));
  return { settings: s, nurses: [head, ...staff], mentors: [], avoids: [], carry: {} };
}

/** 새 근무자의 기본값. 마지막 사람과 비슷하게 두되, 상근처럼 듀티가 고정된 사람의 직책과 그룹은 따라가지 않는다. */
export function likeLast(nurses: Nurse[]): Partial<Nurse> {
  const last = nurses.at(-1);
  return last && !last.allowed.length ? { group: last.group, title: last.title, sector: last.sector, minDays: last.minDays, maxDays: last.maxDays } : {};
}

/** 가상 인물 30명의 예시 데이터. 테스트와 속도 측정에 쓴다 */
export function sampleConfig(): Config {
  const s = defaultSettings(2);
  s.dept = '내과계 중환자실';
  s.groups = ['관리', 'A팀', 'B팀'];
  s.duties.push({ id: 'P', name: '상근', short: 'P', start: '08:30', end: '17:30', hours: 8, color: '#d5ecd2', custom: true });
  s.needs = {
    D: { weekday: need(7, 8, [2, 2, 3]), weekend: need(6, 7, [2, 2, 2]), holiday: need(6, 7, [2, 2, 2]) },
    N: sameNeeds(need(6, 6, [2, 2, 2])),
  };
  s.memos = { '2026-12-24': '송년 행사', '2027-01-06': 'CPR 교육' };

  const names = [
    '한가온', '서다온', '윤새벽', '남도담', '오라온', '문마루', '배보람', '신아라', '임가람', '권나래',
    '조하늘', '백이든', '허솔비', '유단비', '노은별', '하늘봄', '곽초롱', '성미르', '차여울', '주한별',
    '우다솜', '민들샘', '나윤슬', '지온유', '엄바다', '채은솔', '원해솔', '방누리', '공아람', '변시내',
  ];
  const nurses = names.map((name, i) => {
    const team = i === 0 ? '관리' : i <= 14 ? 'A팀' : 'B팀';
    const pos = i === 0 ? 0 : (i - 1) % 14;
    const title = i === 0 ? '수간호사' : pos < 2 ? '책임간호사' : '간호사';
    const sector = i === 0 ? 1 : pos < 5 ? 1 : pos < 9 ? 2 : 3;
    return newNurse({
      id: `n${String(i + 1).padStart(2, '0')}`, group: team, title, name, sector,
      exceptions: sector === 3 && pos < 12 ? [2] : sector === 2 && pos === 5 ? [1] : [],
      charge: i > 0 && pos < 6 ? 'yes' : 'no', minDays: i === 0 ? null : 11, maxDays: i === 0 ? null : 16, remark: '해당없음',
    });
  });
  const at = (i: number) => nurses[i - 1];
  at(1).manager = true;
  at(1).allowed = ['P'];
  // 상근자는 주말·공휴일을 쉰다
  for (const d of ['2026-12-19', '2026-12-20', '2026-12-25', '2026-12-26', '2026-12-27', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-09', '2027-01-10'])
    at(1).entries[d] = { code: 'OFF', wish: false };
  at(1).entries['2027-01-04'] = { code: 'annual', wish: true };
  at(1).minDays = 20;
  at(1).remark = '3월 9일';
  at(14).allowed = ['N']; at(14).minDays = 10; at(14).maxDays = 15;
  at(30).title = '간호사'; at(30).charge = 'no';
  at(27).partTimeMax = 8; at(27).minDays = null; at(27).maxDays = null;
  at(29).longLeaves = [{ type: 'maternity', start: '2026-11-23', end: '2027-02-20' }];
  at(30).longLeaves = [
    { type: 'maternity', start: '2026-07-10', end: '2026-10-07' },
    { type: 'parental', start: '2026-10-08', end: '2027-08-15' },
  ];
  const wish = (i: number, code: string, mode: 'hard' | 'soft', ...ds: string[]) =>
    ds.forEach((d) => (at(i).entries[d] = { code, wish: true, mode }));
  wish(3, 'OFF', 'hard', '2026-12-24', '2026-12-25');
  wish(5, 'annual', 'hard', '2027-01-07');
  wish(7, 'OFF', 'soft', '2026-12-31', '2027-01-01');
  wish(10, 'OFF', 'hard', '2026-12-20');
  wish(12, 'annual', 'hard', '2026-12-28', '2026-12-29');
  wish(17, 'OFF', 'soft', '2026-12-25', '2026-12-26');
  wish(20, 'OFF', 'hard', '2027-01-10', '2027-01-11');
  wish(24, 'union', 'hard', '2027-01-13');
  for (const d of ['2026-12-21', '2026-12-22', '2026-12-23']) at(22).entries[d] = { code: 'family', wish: false };
  at(6).randomOff = 2; at(19).randomOff = 2; at(25).randomOff = 3;

  return {
    settings: s, nurses,
    mentors: [{ junior: 'n13', senior: 'n04', mode: 'soft' }],
    avoids: [{ a: 'n08', b: 'n11', mode: 'hard' }, { a: 'n18', b: 'n23', mode: 'soft' }],
    carry: {},
  };
}
