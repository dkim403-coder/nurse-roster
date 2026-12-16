/** 앱 전체 데이터 모델. 날짜는 모두 'YYYY-MM-DD' 문자열이다. */

export type Mode = 'hard' | 'soft' | 'off';
export interface Rule { mode: Mode; weight: number }

/** 기본 듀티 id는 D, E, N으로 고정이고 이름·약자·시간만 바뀐다. 추가 유형은 custom=true. */
export interface Duty {
  id: string; name: string; short: string;
  start: string; end: string; hours: number;
  color: string; custom: boolean;
}

export interface LeaveType { id: string; name: string; label: string; hours: number; countsAsOff: boolean; /** 관리자에게만 넣는 당직 근무. 시간만 더하고 듀티 인원과 연속 근무에는 세지 않는다 */ oncall?: boolean }

export type DayType = 'weekday' | 'weekend' | 'holiday';
export interface StaffNeed { min: number; /** 평소에 맞추는 기본 인원 */ base: number; /** 비우면 기본 인원이 상한 */ max: number | null; /** 꼭 있어야 하는 차지 인원 */ charge: number; /** 섹터별 필요 인원 */ sectors: number[] }

export const RULE_KEYS = [
  'staffing', 'sectorNeed', 'sectorEven', 'crewEven', 'subSeat', 'chiefMax', 'sectorCover', 'sectorException', 'charge', 'trainee', 'noviceMax', 'noviceOver', 'noviceOff', 'staffBase', 'offGoal', 'offEven', 'fairOff', 'offGap', 'dutyMix', 'maxConsecDuty', 'maxConsecTotal',
  'transition', 'minRest', 'nightOff', 'pattern', 'workdays', 'fairNight', 'fairWeekend', 'fairHoliday',
] as const;
export type RuleKey = (typeof RULE_KEYS)[number];
/** 근무자·쌍·항목마다 Hard/Soft를 정하는 제약. 여기서는 Soft일 때의 가중치만 가진다. */
export const ITEM_WEIGHT_KEYS = ['mentor', 'avoid', 'wish', 'weekly'] as const;
export type ItemWeightKey = (typeof ITEM_WEIGHT_KEYS)[number];

export interface Constraints {
  rules: Record<RuleKey, Rule>;
  weights: Record<ItemWeightKey, number>;
  /** 듀티 id → 최대 연속 횟수. 0이면 제한 없음 */
  maxConsecDuty: Record<string, number>;
  maxConsecTotal: number;
  forbiddenTransitions: { from: string; to: string }[];
  minRestHours: number;
  nightOffDays: number;
  /** 토큰은 듀티 id 또는 'OFF' */
  patterns: string[][];
  wishOffCap: number;
  /** 한 듀티에 들어가는 독립 초기 인원 상한 */
  novicePerDuty: number;
  /** 독립 초기인 사람이 있을 때 최대 인원을 넘겨도 되는 수 */
  noviceExtra: number;
  /** 같은 섹터 안에서 허용하는 OFF 수의 최대 차이 */
  offGap: number;
}

export interface Settings {
  dept: string;
  start: string;
  end: string;
  shiftMode: 2 | 3;
  duties: Duty[];
  weekStart: number; // 0=일 … 6=토
  refOff: number;
  refHours: number;
  sectors: string[];
  /** separate: 차지는 섹터를 맡지 않는 별도 자리. shared: 차지도 섹터를 맡는다 */
  chargeSeat: 'separate' | 'shared';
  /** 근무자 그룹 이름. 빈 배열이면 그룹을 나누지 않는다 */
  groups: string[];
  needs: Record<string, Record<DayType, StaffNeed>>;
  leaveTypes: LeaveType[];
  constraints: Constraints;
  holidayOverrides: Record<string, { on: boolean; name: string }>;
  memos: Record<string, string>;
  pdf: { leaveColumns: string[]; remarkTitle: string; confirmDate: string };
  engine: { kind: 'auto' | 'milp' | 'heuristic'; candidates: number; timeLimit: number };
}

/** 달력에 입력한 오프·휴가. wish=true면 희망(빨간 배경), false면 관리자가 확정한 것(항상 Hard). */
export interface DayEntry { code: string; wish: boolean; mode?: 'hard' | 'soft' }
export interface LongLeave { type: string; start: string; end: string }
export interface WeeklyTarget { code: string; op: 'min' | 'max' | 'exact'; count: number; mode: 'hard' | 'soft' }

/** no: 불가, train: 트레이닝 중(단독 차지 불가), yes: 가능 */
export type ChargeLevel = 'no' | 'train' | 'yes';

export interface Preceptor { id: string; from: string; to: string; mode: 'hard' | 'soft' }

export interface Nurse {
  id: string;
  group: string;
  /** 관리자(여러 명 가능). 표에서 따로 묶고 당직 근무를 넣을 수 있다 */
  manager: boolean;
  title: string;
  name: string;
  sector: number; // 1부터
  /** 예외 섹터. 앞에 있을수록 우선순위가 높다 */
  exceptions: number[];
  charge: ChargeLevel;
  /** 차지 트레이닝 기간. 비우면 근무표 기간 전체 */
  trainFrom: string;
  trainTo: string;
  /** 프리셉터 기간. 이 동안 근무표에는 나오지만 인원·섹터·차지에는 세지 않고, 프리셉터와 같은 근무를 한다 */
  preceptor: Preceptor | null;
  /** 독립 초기 기간. 최소 인원에는 세고 최대 인원에는 세지 않는다. 날짜를 비우면 근무표 기간 전체 */
  novice: { from: string; to: string } | null;
  /** 듀티 인원에 셀지. null이면 기본(기본 듀티는 세고 상근 같은 추가 유형은 세지 않음). 추가 유형을 세면 데이 인원에 더한다 */
  counted: boolean | null;
  /** 선호 듀티. 다른 듀티보다 gap개 더 많게 맞춘다. null이면 균일 */
  prefer: { duty: string; gap: number } | null;
  /** 배정 가능한 듀티. 빈 배열이면 기본 듀티 전체 */
  allowed: string[];
  randomOff: number;
  wishMode: 'hard' | 'soft';
  entries: Record<string, DayEntry>;
  longLeaves: LongLeave[];
  partTimeMax: number | null;
  minDays: number | null;
  maxDays: number | null;
  weekly: WeeklyTarget[];
  fairExclude: boolean;
  remark: string;
}

/** 동반 쌍: junior가 근무하는 날에는 senior가 반드시 같은 듀티에 있다. */
export interface MentorPair { junior: string; senior: string; mode: 'hard' | 'soft' }
export interface AvoidPair { a: string; b: string; mode: 'hard' | 'soft' }

export interface Config {
  settings: Settings;
  nurses: Nurse[];
  mentors: MentorPair[];
  avoids: AvoidPair[];
  /** 근무자 id → 날짜 → 코드. 시작일 직전 7일만 쓴다 */
  carry: Record<string, Record<string, string>>;
}

/** c: 듀티 id, 'OFF', 휴가 종류 id */
export interface Cell { c: string; s?: number; /** 역할. C: 차지, T: 차지 트레이닝, S: 서브차지 */ r?: 'C' | 'T' | 'S'; lock?: boolean; rnd?: boolean }
export type Roster = Record<string, Cell[]>;

export interface Result {
  id: string; name: string; createdAt: string; batch: string; kept: boolean;
  start: string; end: string;
  roster: Roster;
  engineNote: string;
  /** 생성 당시 설정. 설정의 기간이 바뀐 뒤에도 이 결과를 그대로 보여주기 위한 사본 */
  snapshot: Config;
}

export interface AppData { version: 1; config: Config; results: Result[]; currentId: string | null }

export interface Violation {
  rule: string; label: string; hard: boolean;
  nurses: string[]; dates: string[];
  count: number; penalty: number; message: string;
}

export const OFF = 'OFF';
