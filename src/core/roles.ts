import type { Problem } from './problem.ts';
import type { Cell, Roster } from './types.ts';

/**
 * 한 근무조의 차지 자리를 정한다.
 * - 평소: 목록에서 가장 위에 있는 차지 가능자부터 차지 자리에 앉는다.
 * - 트레이닝: 트레이닝 받는 사람이 차지 자리에 앉고, 가장 위의 차지 가능자는 서브차지(섹터 1)가 된다.
 * 차지 가능자가 없으면 트레이닝도 하지 않으므로 혼자 차지를 보는 일은 없다.
 */
export function pickRoles(p: Problem, t: number, k: number, on: (n: number) => boolean): { seats: number[]; trainee: number; mentor: number } {
  const c = p.need[t][k]?.charge ?? 0, tops: number[] = [];
  if (c) for (const n of p.seatOrder[t]) if (on(n)) { tops.push(n); if (tops.length === c) break; }
  const trainee = tops.length ? p.trainOrder[t].find(on) ?? -1 : -1;
  return trainee >= 0 ? { seats: tops.slice(1), trainee, mentor: tops[0] } : { seats: tops, trainee: -1, mentor: -1 };
}

/** 상위 인원부터: 본래 섹터가 위인 사람, 같은 섹터면 목록에서 위인 사람. 그날 어느 섹터를 커버하는지는 보지 않는다 */
const senior = (p: Problem) => (a: number, b: number) => p.nurses[a].sector - p.nurses[b].sector || a - b;

/** 차지 자리를 뺀 사람 중 서브를 볼 사람: 차지 가능자, 섹터 1, 예외 섹터 1, 나머지 순으로 맨 위 */
function pickSub(p: Problem, rest: number[]): number | undefined {
  const rank = (n: number) => (p.nurses[n].charge === 'yes' ? 0 : p.nurses[n].sector === 1 ? 1 : p.upper.has[n] ? 2 : 3), by = senior(p);
  return [...rest].sort((a, b) => rank(a) - rank(b) || by(a, b))[0];
}

/** 섹터가 정해진 근무조에 역할 표시를 붙인다. */
export function markRoles(p: Problem, t: number, k: number, cell: (n: number) => Cell) {
  const all = p.nurses.map((_, n) => n).filter((n) => cell(n).c === p.dutyIds[k - 1]);
  // 프리셉터 기간인 사람은 섹터와 역할이 없다
  for (const n of all) if (p.shadow[n][t]) { delete cell(n).s; delete cell(n).r; }
  const who = all.filter((n) => !p.shadow[n][t]);
  const set = new Set(who), { seats, trainee, mentor } = pickRoles(p, t, k, (n) => set.has(n));
  for (const n of who) delete cell(n).r;
  for (const n of seats) cell(n).r = 'C';
  if (trainee >= 0) { cell(trainee).r = 'T'; cell(mentor).r = 'S'; }
  if (p.separate) {
    for (const n of seats) delete cell(n).s;
    if (trainee >= 0) { delete cell(trainee).s; cell(mentor).s = 1; }
    for (const n of who) if (!cell(n).s && cell(n).r !== 'C' && cell(n).r !== 'T') cell(n).s = p.nurses[n].sector;
  }
  if (trainee < 0 && seats.length) { const sub = pickSub(p, who.filter((n) => !cell(n).r)); if (sub !== undefined) cell(sub).r = 'S'; }
}

/**
 * 한 근무조를 자리 순서대로 적는다: 차지, 서브, 그다음은 상위 인원부터 3, 4, …
 * 차지 트레이닝이면 트레이닝 받는 사람이 차지, 원래 차지가 서브다. 인원에 세지 않는 사람은 맨 뒤에 따로 적는다.
 */
export function lineup(p: Problem, t: number, k: number, cell: (n: number) => Cell): { label: string; name: string }[] {
  const all = p.nurses.map((_, n) => n).filter((n) => cell(n).c === p.dutyIds[k - 1]), who = all.filter((n) => !p.shadow[n][t]);
  const rank = (n: number) => ({ T: 0, C: 1, S: 2 })[cell(n).r!] ?? 3, by = senior(p);
  who.sort((a, b) => rank(a) - rank(b) || by(a, b));
  const top = who.filter((n) => rank(n) < 2).length;
  return [
    ...who.map((n, i) => ({ label: i < top ? '차지' : top && i === top ? '서브' : `${i + 1}`, name: p.nurses[n].name })),
    ...all.filter((n) => p.shadow[n][t]).map((n) => ({ label: p.training[n][t] ? '프리셉터 기간' : '인원 제외', name: p.nurses[n].name })),
  ];
}

/** 저장한 근무표에 빠진 역할을 채우고, 트레이닝이 없는 근무조의 서브는 지금 기준으로 다시 정한다. */
export function ensureRoles(p: Problem, roster: Roster): Roster {
  const out = structuredClone(roster);
  for (let t = 0; t < p.T; t++) for (let k = 1; k <= p.S; k++) {
    if (!p.need[t][k]?.charge) continue;
    const cells = p.nurses.map((n) => out[n.id]?.[t] ?? { c: '' });
    const who = p.nurses.map((_, n) => n).filter((n) => cells[n].c === p.dutyIds[k - 1] && !p.shadow[n][t]);
    if (!who.some((n) => cells[n].r)) markRoles(p, t, k, (n) => cells[n]);
    else if (!who.some((n) => cells[n].r === 'T')) {
      for (const n of who) if (cells[n].r === 'S') delete cells[n].r;
      const sub = pickSub(p, who.filter((n) => !cells[n].r));
      if (sub !== undefined) cells[sub].r = 'S';
    }
  }
  return out;
}
