import { md, range } from './dates.ts';
import type { Problem } from './problem.ts';
import { cap, compile, sectorKind } from './problem.ts';
import type { Config, StaffNeed } from './types.ts';
import { OFF } from './types.ts';

/** 입력만 보고 알 수 있는 오류. 하나라도 있으면 생성하지 않는다. */
export function inputErrors(cfg: Config): string[] {
  const s = cfg.settings, out: string[] = [];
  const days = range(s.start, s.end);
  if (!days.length) return ['근무표 시작일과 종료일을 확인하세요.'];
  if (days.length > 92) return ['근무표 기간은 92일까지 설정할 수 있습니다.'];
  const bases = s.duties.filter((d) => !d.custom).map((d) => d.id);
  if (!cfg.nurses.some((n) => !n.allowed.length || n.allowed.some((a) => bases.includes(a))))
    return [`${s.duties.filter((d) => !d.custom).map((d) => d.name).join('·')} 근무를 할 근무자가 없습니다. 근무자 관리에서 '여러 명 추가'로 이름을 넣어 주세요.`];
  for (const d of s.duties.filter((x) => !x.custom)) for (const [ty, label] of [['weekday', '평일'], ['weekend', '주말'], ['holiday', '공휴일']] as const) {
    const n = s.needs[d.id]?.[ty];
    if (!n) { out.push(`${d.name} ${label} 인원이 설정되지 않았습니다.`); continue; }
    const sum = n.sectors.reduce((a, b) => a + b, 0);
    const max = cap(n), top = n.max == null ? '기본' : '최대';
    if (n.min > n.base) out.push(`${d.name} ${label}: 최소 인원(${n.min})이 기본 인원(${n.base})보다 많습니다.`);
    if (n.max != null && n.base > n.max) out.push(`${d.name} ${label}: 기본 인원(${n.base})이 최대 인원(${n.max})보다 많습니다.`);
    const seat = s.chargeSeat === 'separate' ? n.charge : 0;
    if (n.charge > max) out.push(`${d.name} ${label}: 차지 인원(${n.charge})이 ${top} 인원(${max})보다 많습니다.`);
    if (seat && sum + seat > max) out.push(`${d.name} ${label}: 차지 ${seat}명과 섹터 필요 인원 ${sum}명의 합이 ${top} 인원(${max})보다 많습니다.`);
    else if (sum > max) out.push(`${d.name} ${label}: 섹터 필요 인원 합(${sum})이 ${top} 인원(${max})보다 많습니다.`);
  }
  for (const n of cfg.nurses) {
    const w = days.filter((d) => n.entries[d]?.wish && n.entries[d].code === OFF).length;
    if (w > s.constraints.wishOffCap) out.push(`${n.name}: 희망 오프 ${w}개가 상한(${s.constraints.wishOffCap}개)을 넘습니다.`);
    if (n.minDays != null && n.maxDays != null && n.minDays > n.maxDays) out.push(`${n.name}: 최소 근무일수가 최대보다 많습니다.`);
    const pr = n.preceptor;
    if (pr && !cfg.nurses.some((x) => x.id === pr.id && x.id !== n.id)) out.push(`${n.name}: 프리셉터 기간을 함께할 프리셉터를 고르세요.`);
    if (pr && pr.from && pr.to && pr.to < pr.from) out.push(`${n.name}: 프리셉터 기간의 종료일이 시작일보다 빠릅니다.`);
    if (n.novice?.from && n.novice.to && n.novice.to < n.novice.from) out.push(`${n.name}: 독립 초기 기간의 종료일이 시작일보다 빠릅니다.`);
    if (n.charge === 'train' && n.trainFrom && n.trainTo && n.trainTo < n.trainFrom) out.push(`${n.name}: 트레이닝 기간의 종료일이 시작일보다 빠릅니다.`);
    if (n.sector > s.sectors.length) out.push(`${n.name}: 본래 섹터 ${n.sector}이(가) 없는 섹터입니다.`);
  }
  return out;
}

/** 해가 없을 때 원인을 좁히기 위한 수급 분석. 확실히 모자란 날과 사람만 적는다. */
export function capacityIssues(p: Problem): string[] {
  const s = p.cfg.settings, R = s.constraints.rules, out: string[] = [];
  const free = (n: number, t: number, k: number) => (p.fixed[n][t] === -1 ? p.allowed[n][k] : p.fixed[n][t] === k);
  for (let t = 0; t < p.T; t++) {
    const off = p.nurses.filter((_, n) => p.fixed[n][t] === 0).map((n) => n.name);
    const who = off.length ? ` 이날 쉬는 사람: ${off.join(', ')}` : '';
    let need = 0;
    const any = new Set<number>();
    for (let k = 1; k <= p.S; k++) {
      const nd = p.need[t][k];
      if (!nd) continue;
      const av = p.nurses.map((_, n) => n).filter((n) => free(n, t, k) && !p.shadow[n][t]);
      av.forEach((n) => any.add(n));
      need += Math.max(0, nd.min - (k === p.day ? p.nurses.filter((_, n) => p.asDay[n] && p.fixed[n][t] !== 0).length : 0));
      const name = s.duties[k - 1].name;
      const extra = k === p.day ? p.nurses.filter((_, n) => p.asDay[n] && p.fixed[n][t] !== 0).length : 0;
      if (R.staffing.mode === 'hard' && av.length + extra < nd.min) out.push(`${md(p.days[t])} ${name}: 가능 인원 ${av.length + extra}명 < 최소 ${nd.min}명.${who}`);
      const ch = av.filter((n) => p.capable[n][t]).length;
      if (R.charge.mode === 'hard' && nd.min > 0 && ch < nd.charge) out.push(`${md(p.days[t])} ${name}: 근무할 수 있는 차지 ${ch}명 < 필요 ${nd.charge}명.${who}`);
      if (R.sectorNeed.mode === 'hard') for (let x = 1; x <= p.K; x++) {
        const c = av.filter((n) => sectorKind(p.nurses[n], x)).length, w = nd.sectors[x - 1] ?? 0;
        if (c < w) out.push(`${md(p.days[t])} ${name} ${s.sectors[x - 1]}: 배치 가능 ${c}명 < 필요 ${w}명.${who}`);
      }
    }
    if (R.staffing.mode === 'hard' && any.size < need) out.push(`${md(p.days[t])}: 근무 가능 인원 ${any.size}명 < 모든 듀티의 최소 합 ${need}명.${who}`);
  }
  if (R.workdays.mode === 'hard' && R.staffing.mode === 'hard') {
    let sup = 0, dem = 0;
    p.nurses.forEach((n, i) => {
      if (!p.base.some((b, k) => b && p.allowed[i][k])) return;
      const open = Array.from(p.fixed[i]).filter((f) => f !== 0).length;
      sup += Math.min(Array.from(p.fixed[i]).filter((f, t) => f !== 0 && !p.shadow[i][t]).length, n.maxDays ?? Infinity, n.partTimeMax ?? Infinity);
      if (n.minDays != null && open < n.minDays) out.push(`${n.name}: 근무 가능한 날 ${open}일 < 최소 근무일수 ${n.minDays}일`);
    });
    dem = demand(p, (n) => n.min);
    if (sup < dem) out.push(`기간 전체: 최대 근무일수 합 ${sup}일 < 필요한 근무 ${dem}일`);
  }
  return out;
}


/** 기간 전체에 필요한 근무 수. 데이에 세는 상근이 채우는 몫은 뺀다. */
function demand(p: Problem, f: (n: StaffNeed) => number) {
  let sum = 0;
  for (let t = 0; t < p.T; t++) for (let k = 1; k <= p.S; k++) {
    const n = p.need[t][k];
    if (n) sum += Math.max(0, f(n) - (k === p.day ? p.nurses.filter((_, i) => p.asDay[i] && p.fixed[i][t] !== 0).length : 0));
  }
  return sum;
}

/** 기본 인원을 채울 때 한 사람에게 돌아가는 평균 OFF 수. 기준 OFF 수가 지킬 만한 값인지 보여주는 데 쓴다. */
export function averageOff(cfg: Config): number | null {
  const p = compile(cfg);
  const full = p.nurses.map((_, i) => i).filter((i) => p.nurses[i].partTimeMax == null && p.base.some((b, k) => b && p.allowed[i][k]) && p.shadow[i].some((x) => !x));
  if (!full.length) return null;
  const part = p.nurses.reduce((a, n, i) => a + (n.partTimeMax != null && !p.shadow[i][0] ? n.partTimeMax : 0), 0);
  const open = full.reduce((a, i) => a + p.days.filter((_, t) => !p.shadow[i][t] && (p.fixed[i][t] !== 0 || p.offCount[i][t])).length, 0);
  return (open - Math.max(0, demand(p, (n) => n.base) - part)) / full.length;
}
