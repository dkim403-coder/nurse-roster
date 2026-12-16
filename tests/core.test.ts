import { describe, expect, it } from 'vitest';
import { defaultLeaves, newNurse, sampleConfig } from '../src/core/defaults.ts';
import { addDays, diffDays, dow, range } from '../src/core/dates.ts';
import { dayType, exportHolidays, holidayName, importHolidays, missingYears, toggleHoliday } from '../src/core/holidays.ts';
import { inputErrors } from '../src/core/precheck.ts';
import { compile } from '../src/core/problem.ts';
import { assignSectors } from '../src/core/sectors.ts';
import { parseAppData } from '../src/ui/store.ts';
import { blocks, summarize } from '../src/core/summary.ts';

const cells = (spec: Record<string, number>) => Object.entries(spec).flatMap(([c, n]) => Array.from({ length: n }, () => ({ c })));
const sum = (spec: Record<string, number>) => summarize(cells(spec), { duties: sampleConfig().settings.duties, leaveTypes: defaultLeaves() });

describe('근무시간 검산 (명세 14절)', () => {
  it('D 20 + 년차 1 = 248시간', () => expect(sum({ D: 20, annual: 1 }).hours).toBe(248));
  it('P 20 + 년차 1 = 168시간', () => expect(sum({ P: 20, annual: 1 }).hours).toBe(168));
  it('D 2 + N 8 + 경조 8 = 120시간', () => expect(sum({ D: 2, N: 8, family: 8 }).hours).toBe(120));
  it('OFF에 포함하는 휴가만 OFF 갯수에 더한다', () => {
    const leaveTypes = defaultLeaves();
    leaveTypes[0].countsAsOff = true;
    expect(summarize(cells({ OFF: 3, annual: 2, sick: 1 }), { duties: [], leaveTypes }).off).toBe(5);
  });
});

describe('날짜·공휴일', () => {
  it('연도를 넘는 기간', () => {
    expect(range('2026-12-16', '2027-01-15')).toHaveLength(31);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(diffDays('2027-02-28', '2027-03-01')).toBe(1);
    expect(dow('2026-12-16')).toBe(3);
  });
  it('패키지 데이터와 직접 편집의 우선순위', () => {
    expect(holidayName('2026-12-25', {})).toBeTruthy();
    const off = toggleHoliday('2026-12-25', '', {});
    expect(dayType('2026-12-25', off)).toBe('weekday');
    expect(toggleHoliday('2026-12-25', '', off)).toEqual({});
    expect(holidayName('2026-12-28', toggleHoliday('2026-12-28', '임시공휴일', {}))).toBe('임시공휴일');
  });
  it('데이터가 없는 연도를 알린다', () => {
    expect(missingYears(range('2026-12-16', '2027-01-15'))).toEqual([]);
    expect(missingYears(['2099-01-01'])).toEqual(['2099']);
  });
  it('내보낸 공휴일을 다시 불러오면 같다', () => {
    const ov = toggleHoliday('2026-12-25', '', toggleHoliday('2026-12-28', '임시', {}));
    const back = importHolidays(JSON.parse(JSON.stringify(exportHolidays(['2026'], ov))), {});
    for (const d of range('2026-01-01', '2026-12-31')) expect(holidayName(d, back)).toBe(holidayName(d, ov));
    expect(() => importHolidays({ x: 1 }, {})).toThrow();
  });
});

describe('표의 묶음', () => {
  it('마지막 차지 가능자까지 한 묶음, 그 아래는 섹터별이며 상근은 앞 묶음에 넣는다', () => {
    const c = sampleConfig(), mk = (sector: number, charge: 'yes' | 'no' | 'train' = 'no', allowed: string[] = []) => newNurse({ sector, charge, allowed });
    const show = (list: ReturnType<typeof mk>[]) => blocks(list, c.settings).map((b) => `${b.id}${b.name}`);
    expect(show([mk(1, 'no', ['P']), mk(1, 'yes'), mk(2), mk(1, 'yes'), mk(1), mk(2, 'train'), mk(1, 'no', ['P']), mk(3)])).toEqual(['0차지', '0차지', '0차지', '0차지', '1섹터 1', '2섹터 2', '2섹터 2', '3섹터 3']);
    expect(show([mk(1, 'no', ['P']), mk(2)])).toEqual(['0섹터 2', '0섹터 2']);
    const boss = { ...mk(1, 'yes', ['P']), manager: true };
    expect(show([boss, boss, mk(1, 'yes'), mk(1), mk(2)])).toEqual(['0관리자', '0관리자', '1차지', '2섹터 1', '3섹터 2']);
    expect(show([boss, mk(1, 'no', ['P']), mk(2)])).toEqual(['0관리자', '1섹터 2', '1섹터 2']);
  });
  it('관리자와 당직이 없던 때의 자료를 불러온다', () => {
    const old = JSON.parse(JSON.stringify({ version: 1, config: sampleConfig(), results: [], currentId: null }));
    for (const n of old.config.nurses) delete n.manager;
    old.config.settings.leaveTypes = old.config.settings.leaveTypes.filter((l: { oncall?: boolean }) => !l.oncall);
    const c = parseAppData(old).config;
    expect(c.nurses.filter((n) => n.manager).map((n) => n.title)).toEqual(['수간호사']);
    expect(c.settings.leaveTypes.filter((l) => l.oncall)).toHaveLength(1);
  });
});

describe('섹터 배정', () => {
  it('필요 자리를 먼저 채우고 남는 사람은 본래 섹터로', () => {
    const r = assignSectors([[0, 1, 1], [0, 1, 1], [Infinity, 8, 0]], [1, 1, 1], 1000);
    expect(r.cost).toBe(1);
    expect([...r.sector].sort()).toEqual([1, 2, 3]);
    expect(assignSectors([[0, 1], [0, 1]], [1, 0], 1000)).toEqual({ sector: [1, 1], cost: 0 });
  });
  it('채울 수 없는 자리는 부족으로 센다', () => {
    expect(assignSectors([[Infinity, 0]], [1, 1], 1000)).toEqual({ sector: [2], cost: 1000 });
    // 필요 인원은 1명씩이어도 평소 인원(1, 2)에 맞춰 한 명을 내려보낸다
    expect(assignSectors([[0, 1], [0, 1], [Infinity, 0]], [1, 1], 1000, [1, 2], 8)).toMatchObject({ cost: 1 });
    expect(assignSectors([[0, 1]], [1, 1], 1000, [1, 2], 8)).toMatchObject({ cost: 1016 });
  });
});

describe('샘플 데이터', () => {
  const c = sampleConfig();
  it('명세의 구성을 갖춘다', () => {
    const p = compile(c);
    expect(c.nurses).toHaveLength(30);
    expect(c.settings.sectors).toHaveLength(3);
    expect(p.excluded).toHaveLength(2);
    expect(c.nurses.filter((n) => n.allowed.includes('P'))).toHaveLength(1);
    expect(inputErrors(c)).toEqual([]);
  });
  it('입력 오류를 찾는다', () => {
    const bad = structuredClone(c);
    bad.settings.needs.D.weekday.min = 99;
    bad.settings.constraints.wishOffCap = 0;
    expect(inputErrors(bad).length).toBeGreaterThan(1);
  });
});
