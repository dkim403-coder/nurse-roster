import { useMemo, useRef, useState } from 'react';
import { DOW, dow, md, range } from '../core/dates.ts';
import { check, describe, overMax } from '../core/evaluate.ts';
import { holidayName } from '../core/holidays.ts';
import { inputErrors } from '../core/precheck.ts';
import { lineup, markRoles } from '../core/roles.ts';
import { cap, compile, sectorKind } from '../core/problem.ts';
import { blocks, cellLabel, groupOf, summarize } from '../core/summary.ts';
import type { Cell, Config, Result, Violation } from '../core/types.ts';
import { OFF } from '../core/types.ts';
import { toRoster } from '../engine/common.ts';
import type { GenerateOutput } from '../engine/generate.ts';
import { Field, Num, Section } from './parts.tsx';
import { PdfDialog } from './PdfDialog.tsx';
import type { Store } from './store.ts';
import type { useGenerator } from './useGenerator.ts';

type Failure = Extract<GenerateOutput, { ok: false }>;
export interface GenState { gen: ReturnType<typeof useGenerator>; failures: Failure[]; generate: () => void }

/** 결과의 기간이 지금 설정과 같으면 현재 설정으로, 다르면 생성 당시 설정으로 다룬다. */
export const configOf = (r: Result, c: Config) => (r.start === c.settings.start && r.end === c.settings.end ? c : r.snapshot);

export function ResultTab({ store, gs }: { store: Store; gs: GenState }) {
  const { config, data, current, edit } = store, e = config.settings.engine;
  const errors = useMemo(() => inputErrors(config), [config]);
  const { gen, failures } = gs;
  const reports = useMemo(() => new Map(data.results.map((r) => [r.id, check(compile(configOf(r, config)), r.roster)])), [data.results, config]);
  const locks = current && configOf(current, config) === config ? Object.values(current.roster).flat().filter((c) => c.lock).length : 0;

  return (
    <>
      <Section title="근무표 생성" hint={locks > 0 ? `선택한 근무표에서 고정한 ${locks}칸을 그대로 두고 나머지를 다시 만듭니다.` : undefined}>
        <div className="fields">
          <Field label="엔진"><select value={e.kind} onChange={(ev) => edit((c) => { c.settings.engine.kind = ev.target.value as typeof e.kind; })}><option value="auto">자동 (휴리스틱 후 MILP)</option><option value="milp">MILP만</option><option value="heuristic">휴리스틱만</option></select></Field>
          <Field label="후보안 개수"><Num label="후보안 개수" min={1} max={10} value={e.candidates} onChange={(v) => edit((c) => { c.settings.engine.candidates = v!; })} /></Field>
          <Field label="후보안당 제한 시간(초)"><Num label="제한 시간" min={2} max={600} value={e.timeLimit} onChange={(v) => edit((c) => { c.settings.engine.timeLimit = v!; })} /></Field>
          {gen.running ? <button type="button" onClick={gen.stop}>중지</button>
            : <button type="button" className="primary" disabled={errors.length > 0} onClick={gs.generate}>{locks > 0 ? '고정 칸 빼고 다시 생성' : '근무표 생성'}</button>}
        </div>
        {errors.length > 0 && <div className="error"><b>생성하기 전에 고쳐야 할 설정</b><ul>{errors.map((x) => <li key={x}>{x}</li>)}</ul></div>}
        {gen.jobs.length > 0 && <div className="jobs" aria-live="polite">{gen.jobs.map((j) => <div key={j.n} className={j.state}>
          <span>후보 {j.n + 1}</span><progress max={1} value={j.state === 'ok' || j.state === 'fail' || j.state === 'error' ? 1 : j.frac} aria-label={`후보 ${j.n + 1} 진행률`} />
          <span>{{ wait: '대기', run: j.stage, ok: '완료', fail: '해 없음', error: `오류: ${j.message}` }[j.state]}</span></div>)}</div>}
        {failures.length > 0 && <FailurePanel f={failures.find((x) => x.proved) ?? failures[0]} config={config} count={failures.length} />}
      </Section>

      {data.results.length > 0 && <Section title="후보안 비교" hint="보관하지 않은 후보는 다음에 생성할 때 지워집니다. 다음 근무표의 직전 근무로 불러올 근무표는 보관해 두세요.">
        <Compare store={store} reports={reports} />
      </Section>}
      {current ? <RosterView key={current.id} store={store} result={current} cfg={configOf(current, config)} report={reports.get(current.id)!} />
        : !data.results.length && !gen.running && <p className="empty">아직 만든 근무표가 없습니다. 위에서 근무표를 생성하세요.</p>}
    </>
  );
}

function FailurePanel({ f, config, count }: { f: Failure; config: Config; count: number }) {
  return <div className="error">
    <b>{f.proved ? '지금 Hard 제약을 모두 지키는 근무표는 없습니다.' : '제한 시간 안에 Hard 제약을 모두 지키는 근무표를 찾지 못했습니다.'}</b> (후보 {count}개)
    {!f.proved && <p>해가 없다고 확인된 것은 아닙니다. 제한 시간을 늘려 다시 해볼 수 있습니다.</p>}
    {f.issues.length > 0 && <><h4>인원이 모자란 곳</h4><ul>{f.issues.slice(0, 20).map((x) => <li key={x}>{x}</li>)}{f.issues.length > 20 && <li>외 {f.issues.length - 20}건</li>}</ul></>}
    {f.violations.length > 0 && <><h4>가장 덜 어기는 근무표에서도 남는 위반</h4><ul>{f.violations.slice(0, 20).map((v, i) => { const d = describe({ cfg: config }, v); return <li key={i}><b>{v.label}</b> {[d.names, d.dates].filter(Boolean).join(' ')}: {v.message}</li>; })}{f.violations.length > 20 && <li>외 {f.violations.length - 20}건</li>}</ul></>}
    <p>위 항목의 제약을 Soft로 바꾸거나, 해당 날짜의 휴가·희망 오프 또는 필요 인원을 조정하세요.</p>
  </div>;
}

function Compare({ store, reports }: { store: Store; reports: Map<string, ReturnType<typeof check>> }) {
  const { data, setResults, config } = store;
  const labels = [...new Set([...reports.values()].flatMap((r) => r.violations.map((v) => v.label)))];
  return <div className="scroll"><table className="compare"><thead><tr><th>근무표</th><th>기간</th><th>총 벌점</th><th>Hard 위반</th>{labels.map((l) => <th key={l}>{l}</th>)}<th>생성 방법</th><th>보관</th><th /></tr></thead><tbody>
    {data.results.map((r) => {
      const rep = reports.get(r.id)!, best = Math.min(...data.results.filter((x) => x.batch === r.batch && !reports.get(x.id)!.hard).map((x) => reports.get(x.id)!.penalty));
      return <tr key={r.id} className={r.id === data.currentId ? 'sel' : ''}>
        <td><label className="check"><input type="radio" name="result" checked={r.id === data.currentId} onChange={() => setResults((d) => ({ ...d, currentId: r.id }))} />{r.name}</label></td>
        <td>{md(r.start)}~{md(r.end)}{configOf(r, config) !== config && <small className="muted"> 이전 기간</small>}</td>
        <td className="n"><b>{rep.penalty}</b>{!rep.hard && rep.penalty === best && data.results.filter((x) => x.batch === r.batch).length > 1 && <small> 최저</small>}</td>
        <td className={`n${rep.hard ? ' over' : ''}`}>{rep.hard}</td>
        {labels.map((l) => { const vs = rep.violations.filter((v) => v.label === l), c = vs.reduce((a, v) => a + v.count, 0); return <td className="n" key={l}>{c || <span className="muted">0</span>}</td>; })}
        <td><small>{r.engineNote}</small></td>
        <td><input type="checkbox" aria-label={`${r.name} 보관`} checked={r.kept} onChange={(e) => setResults((d) => ({ ...d, results: d.results.map((x) => (x.id === r.id ? { ...x, kept: e.target.checked } : x)) }))} /></td>
        <td><button type="button" className="quiet" onClick={() => { if (!r.kept || confirm(`보관한 ${r.name}을(를) 지울까요?`)) setResults((d) => ({ results: d.results.filter((x) => x.id !== r.id), currentId: d.currentId === r.id ? null : d.currentId })); }}>삭제</button></td>
      </tr>;
    })}
  </tbody></table></div>;
}

function RosterView({ store, result, cfg, report }: { store: Store; result: Result; cfg: Config; report: ReturnType<typeof check> }) {
  const s = cfg.settings, days = range(result.start, result.end);
  const p = useMemo(() => compile(cfg), [cfg]);
  const [sel, setSel] = useState<{ n: string; t: number } | null>(null);
  const [focus, setFocus] = useState<Violation | null>(null);
  const [pdf, setPdf] = useState(false);
  const [tip, setTip] = useState<{ t: number; box: DOMRect } | null>(null);
  const table = useRef<HTMLTableElement>(null);
  const red = days.map((d) => dow(d) === 0 || !!holidayName(d, s.holidayOverrides));
  const row = (id: string) => result.roster[id] ?? days.map(() => ({ c: '' }));

  const marks = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const v of report.violations) for (const n of v.nurses) for (const d of v.dates) { const k = `${n}|${d}`; m.set(k, m.get(k) || v.hard); }
    return m;
  }, [report]);

  const write = (fn: (roster: Result['roster']) => void) => store.setResults((d) => ({ ...d, results: d.results.map((r) => {
    if (r.id !== result.id) return r;
    const roster = structuredClone(r.roster);
    for (const n of p.nurses) roster[n.id] ??= days.map(() => ({ c: '' }));
    fn(roster);
    return { ...r, roster };
  }) }));
  const put = (code: string) => { if (!sel) return; write((r) => {
    const old = r[sel.n][sel.t], duty = s.duties.find((d) => d.id === code), nurse = p.nurses[p.index.get(sel.n)!];
    const c: Cell = { c: code };
    if (duty && !duty.custom) c.s = old.s ?? nurse.sector;
    if (old.lock) c.lock = true;
    r[sel.n][sel.t] = c;
    // 바뀐 근무조의 차지 자리를 다시 정한다
    const q = compile(cfg, { locks: r });
    for (const k of new Set([p.dutyIds.indexOf(old.c) + 1, p.dutyIds.indexOf(code) + 1])) if (k && q.need[sel.t][k]?.charge) markRoles(q, sel.t, k, (n) => r[p.nurses[n].id][sel.t]);
  }); };
  const lockAll = (filter: (n: string, t: number) => boolean, on: boolean) => write((r) => {
    for (const n of p.nurses) r[n.id].forEach((c, t) => { if (c.c && filter(n.id, t)) { if (on) c.lock = true; else delete c.lock; } });
  });
  /** 그날 차지와 섹터를 다시 정한다. first를 주면 그 사람이 차지를 맡는다. */
  const resector = (t: number, first?: string) => write((r) => {
    const locks = Object.fromEntries(p.nurses.map((n) => [n.id, r[n.id].map((c, i): Cell => (n.id === first && i === t ? { c: c.c, r: 'C', lock: true } : c.lock && (first === undefined || c.c !== r[first][t].c || !c.r) ? c : { c: c.c }))]));
    const q = compile(cfg, { locks }), x = p.nurses.map((n) => Int8Array.from([...Array<number>(7).fill(0), ...r[n.id].map((c) => p.dutyIds.indexOf(c.c) + 1)]));
    const out = toRoster(q, x);
    for (const n of p.nurses) { const c = r[n.id][t], o = out[n.id][t]; delete c.s; delete c.r; if (o.s) c.s = o.s; if (o.r) c.r = o.r; }
  });

  const selNurse = sel && p.nurses[p.index.get(sel.n) ?? -1];
  const cell = selNurse ? row(sel!.n)[sel!.t] : null;
  const selShadow = !!sel && !!selNurse && p.shadow[p.index.get(sel.n)!][sel.t];
  const seat = !!cell && p.separate && (cell.r === 'C' || cell.r === 'T');
  const selDuty = cell && !selShadow && !seat && s.duties.find((d) => d.id === cell.c && !d.custom);

  const key = (e: React.KeyboardEvent) => {
    if (!sel || e.metaKey || e.ctrlKey || e.altKey) return;
    const i = p.index.get(sel.n)!, step: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const go = step[e.key];
    if (go) {
      const n = p.nurses[i + go[0]], t = sel.t + go[1];
      if (n && t >= 0 && t < days.length) { setSel({ n: n.id, t }); table.current?.querySelector<HTMLElement>(`[data-k="${n.id}|${t}"]`)?.focus(); }
      e.preventDefault(); return;
    }
    const k = e.key.toUpperCase(), duty = s.duties.find((d) => d.short.toUpperCase() === k);
    if (duty) put(duty.id);
    else if (k === 'O') put(OFF);
    else if (k === 'L') write((r) => { const c = r[sel.n][sel.t]; if (c.lock) delete c.lock; else c.lock = true; });
    else if (/^[1-9]$/.test(k) && +k <= s.sectors.length && selDuty) write((r) => { r[sel.n][sel.t].s = +k; });
  };

  const leaveCols = s.leaveTypes.filter((l) => s.pdf.leaveColumns.includes(l.id));
  const base = s.duties.filter((d) => !d.custom);
  const hi = (n: string, t: number) => focus && focus.dates.includes(days[t]) && (!focus.nurses.length || focus.nurses.includes(n));
  const total = report.penalty, boxes = blocks(p.nurses, s);
  // 날짜에 마우스를 올리거나 초점을 두면 그날 배치를 보여준다
  const hover = (t: number) => ({ onMouseEnter: (e: React.MouseEvent) => setTip({ t, box: e.currentTarget.getBoundingClientRect() }), onMouseLeave: () => setTip(null) });

  return (
    <Section title={result.name} actions={<>
      <span className={`badge ${report.hard ? 'hard' : 'ok'}`}>{report.hard ? `Hard 위반 ${report.hard}건` : 'Hard 위반 없음'}</span><span className="badge">벌점 {total}</span>
      <button type="button" onClick={() => lockAll(() => true, false)}>고정 모두 해제</button>
      <button type="button" className="primary" onClick={() => setPdf(true)}>PDF 출력</button></>}>
      {cfg !== store.config && <p className="warn">지금 설정한 기간과 다른 근무표입니다. 생성 당시 설정으로 보여줍니다.</p>}
      <div className="editbar">
        {selNurse && cell ? <>
          <b>{selNurse.name} {md(days[sel!.t])}</b>
          <span className="seg" role="group" aria-label="듀티">{[...s.duties.map((d) => d.id), OFF].map((c) => <button type="button" key={c} className={cell.c === c ? 'on' : ''} aria-pressed={cell.c === c} onClick={() => put(c)}>{cellLabel(c, s)}</button>)}</span>
          <select aria-label="휴가" value={s.leaveTypes.some((l) => l.id === cell.c) ? cell.c : ''} onChange={(e) => e.target.value && put(e.target.value)}><option value="">{selNurse.manager ? '휴가·당직' : '휴가'}</option>{s.leaveTypes.filter((l) => !l.oncall || selNurse.manager).map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select>
          {selDuty && <span className="seg" role="group" aria-label="섹터">{s.sectors.map((x, i) => { const k = sectorKind(selNurse, i + 1); return <button type="button" key={i} disabled={!k} title={k ? `${x} (${{ home: '본래', cover: '커버', exception: '예외' }[k.kind]})` : `${x} 배치 불가`} className={cell.s === i + 1 ? 'on' : ''} aria-pressed={cell.s === i + 1} onClick={() => write((r) => { r[sel!.n][sel!.t].s = i + 1; })}>{i + 1}</button>; })}</span>}
          {selShadow && <span className="badge">{p.training[p.index.get(sel!.n)!][sel!.t] ? '프리셉터 기간, ' : ''}인원에 세지 않음</span>}
          {p.novice[p.index.get(sel!.n)!][sel!.t] && <span className="badge">독립 초기</span>}
          {cell.r && <span className="badge">{ROLE[cell.r]}</span>}
          {!selShadow && p.capable[p.index.get(sel!.n)!][sel!.t] && cell.r !== 'C' && s.duties.some((d) => d.id === cell.c && !d.custom) && <button type="button" onClick={() => resector(sel!.t, sel!.n)}>차지로 지정</button>}
          <label className="check"><input type="checkbox" checked={!!cell.lock} onChange={(e) => lockAll((n, t) => n === sel!.n && t === sel!.t, e.target.checked)} />고정</label>
          <button type="button" onClick={() => lockAll((n) => n === sel!.n, true)}>이 사람 모두 고정</button>
          <button type="button" onClick={() => lockAll((_, t) => t === sel!.t, true)}>이날 모두 고정</button>
          <button type="button" onClick={() => resector(sel!.t)}>이날 차지·섹터 다시 배정</button>
        </> : <span className="muted">칸을 누르면 수정하거나 고정할 수 있습니다. 화살표로 이동하고 듀티 약자, O(오프), 숫자(섹터), L(고정) 키로 입력합니다.</span>}
      </div>
      <div className="result">
        <div className="scroll roster"><table ref={table} onKeyDown={key}>
          <thead>
            <tr><th className="who" rowSpan={2}>이름</th>{days.map((d, t) => <th key={d} className={red[t] ? 'red' : ''} {...hover(t)}><button type="button" aria-label={`${md(d)} 배치 보기`} aria-describedby={tip?.t === t ? 'day-tip' : undefined} onFocus={(e) => setTip({ t, box: e.currentTarget.getBoundingClientRect() })} onBlur={() => setTip(null)}>{+d.slice(8)}</button></th>)}
              {s.duties.map((d) => <th className="sum" rowSpan={2} key={d.id}>{d.short}</th>)}{leaveCols.map((l) => <th className="sum" rowSpan={2} key={l.id}>{l.label}</th>)}<th className="sum">기준 {s.refOff}</th><th className="sum red">{s.refHours}</th></tr>
            <tr>{days.map((d, t) => <th key={d} className={red[t] ? 'red' : ''} {...hover(t)}>{DOW[dow(d)]}</th>)}<th className="sum">OFF</th><th className="sum">근무시간</th></tr>
          </thead>
          <tbody>
            {p.nurses.map((n, i) => {
              const cells = row(n.id), sum = summarize(cells, s);
              return <tr key={n.id} className={[boxes[i - 1]?.id !== boxes[i].id ? 'boxtop' : groupOf(p.nurses[i - 1], s) !== groupOf(n, s) && 'group', boxes[i + 1]?.id !== boxes[i].id && 'boxend', 'box'].filter(Boolean).join(' ')}>
                <th className="who" scope="row" title={[groupOf(n, s), n.title, `본래 ${s.sectors[n.sector - 1]}`, n.charge === 'yes' ? '차지 가능' : n.charge === 'train' ? '차지 트레이닝' : ''].filter(Boolean).join(', ')}>{n.name}</th>
                {cells.map((c, t) => {
                  const d = s.duties.find((x) => x.id === c.c), en = n.entries[days[t]], wish = en?.wish && en.code === c.c, mark = marks.get(`${n.id}|${days[t]}`);
                  const cls = [red[t] && 'redcol', wish && 'wish', c.lock && 'lock', c.rnd && 'rnd', mark !== undefined && (mark ? 'vh' : 'vs'), hi(n.id, t) && 'hi', s.leaveTypes.some((l) => l.oncall && l.id === c.c) && 'oncall', sel?.n === n.id && sel.t === t && 'cur'].filter(Boolean).join(' ');
                  return <td key={t} className={cls} style={d && !wish ? { background: d.color } : undefined}>
                    <button type="button" data-k={`${n.id}|${t}`} tabIndex={sel ? (sel.n === n.id && sel.t === t ? 0 : -1) : i === 0 && t === 0 ? 0 : -1} aria-label={`${n.name} ${md(days[t])} ${c.c ? cellLabel(c.c, s) : '빈 칸'}${c.s ? ` 섹터 ${c.s}` : ''}${c.r ? ` ${ROLE[c.r]}` : ''}${p.shadow[i][t] && d ? (p.training[i][t] ? ' 프리셉터 기간' : ' 인원 제외') : ''}${p.novice[i][t] && d ? ' 독립 초기' : ''}${c.lock ? ' 고정됨' : ''}`} onClick={() => setSel({ n: n.id, t })}>
                      {c.c ? cellLabel(c.c, s) : '?'}</button></td>;
                })}
                {s.duties.map((d) => <td className="sum" key={d.id}>{sum.duty[d.id] ?? 0}</td>)}{leaveCols.map((l) => <td className="sum" key={l.id}>{sum.leave[l.id] ?? 0}</td>)}<td className="sum">{sum.off}</td><td className="sum">{sum.hours}</td>
              </tr>;
            })}
            {p.excluded.map((n) => <tr key={n.id} className="away"><th className="who" scope="row">{n.name}</th><td colSpan={days.length}>{n.longLeaves.filter((l) => l.start <= result.end && l.end >= result.start).map((l) => cellName(l.type, cfg)).join(', ')}</td><td className="sum" colSpan={s.duties.length + leaveCols.length + 2} /></tr>)}
          </tbody>
          <tfoot>
            {base.map((d) => {
              const si = p.dutyIds.indexOf(d.id) + 1;
              const cnt = (t: number, k?: number) => p.nurses.filter((n) => { const c = row(n.id)[t]; const i = p.index.get(n.id)!; return !p.shadow[i][t] && (c?.c === d.id ? k === undefined || c.s === k : k === undefined && si === p.day && p.asDay[i] && p.dutyIds.includes(c?.c)); }).length;
              const line = (label: string, k?: number) => <tr key={d.id + (k ?? '')} className={k === undefined ? 'first total' : ''}><th className="who" scope="row">{label}</th>
                {days.map((x, t) => { const nd = p.need[t][si], c = cnt(t, k), lo = k === undefined ? nd?.min ?? 0 : nd?.sectors[k - 1] ?? 0, up = k === undefined ? (nd ? cap(nd) : 99) : 99, base = k === undefined ? nd?.base ?? c : c; const nv = k === undefined ? p.nurses.filter((n, i) => p.novice[i][t] && row(n.id)[t]?.c === d.id).length : 0; return <td key={x} className={c < lo || overMax(p, c, nv, up) > 0 ? 'over' : c < base || c - nv > base ? 'offbase' : ''} title={k === undefined ? `${d.short} ${c}명 (최소 ${lo}, 기본 ${base}, 최대 ${up}${nv ? `, 독립 초기 ${nv}명 포함` : ''})` : `${d.short} ${s.sectors[k - 1]} ${c}명 (필요 ${lo})`}>{c}</td>; })}
                <td className="sum" colSpan={s.duties.length + leaveCols.length + 2} /></tr>;
              const seats = s.needs[d.id] && Object.values(s.needs[d.id]).some((x) => x.charge > 0);
              const chargeLine = <tr key={`${d.id}c`}><th className="who" scope="row">{d.short} 차지</th>{days.map((x, t) => { const c = p.nurses.filter((n) => { const e = row(n.id)[t]; return e?.c === d.id && (e.r === 'C' || e.r === 'T'); }).length, w = p.need[t][si]?.charge ?? 0; return <td key={x} className={c < w ? 'over' : ''} title={`${d.short} 차지 ${c}명 (필요 ${w})`}>{c}</td>; })}<td className="sum" colSpan={s.duties.length + leaveCols.length + 2} /></tr>;
              return [line(`${d.short} 합계`), seats && chargeLine, ...s.sectors.map((x, i) => line(`${d.short} ${x}`, i + 1))];
            })}
          </tfoot>
        </table></div>
        <aside className="report">
          <h3>위반 리포트</h3>
          <p className="hint">항목을 누르면 표에서 해당 칸을 강조합니다.</p>
          {!report.violations.length && <p>위반이 없습니다.</p>}
          {[...new Set(report.violations.map((v) => `${+v.hard}${v.label}`))].map((g) => {
            const vs = report.violations.filter((v) => `${+v.hard}${v.label}` === g), hard = vs[0].hard;
            return <details key={g} open={hard || vs.length <= 5}><summary><span className={`badge ${hard ? 'hard' : 'soft'}`}>{hard ? 'Hard' : 'Soft'}</span> {vs[0].label} {vs.reduce((a, v) => a + v.count, 0)}회{!hard && <b>벌점 {vs.reduce((a, v) => a + v.penalty, 0)}</b>}</summary>
              <ul>{vs.map((v, i) => { const d = describe(p, v); return <li key={i}><button type="button" aria-pressed={focus === v} className={focus === v ? 'on' : ''} onClick={() => setFocus(focus === v ? null : v)}>{(d.names || d.dates) && <b>{[d.names, d.dates].filter(Boolean).join(' ')}</b>} {v.message}</button></li>; })}</ul></details>;
          })}
        </aside>
      </div>
      <p className="legend"><i className="k wish" />희망 오프·휴가 <i className="k lock" />고정 <i className="k rnd" />랜덤 오프 <i className="k vh" />Hard 위반 <i className="k vs" />Soft 위반. 굵은 선은 위에서부터 관리자, 차지, 섹터 1, 섹터 2 순의 묶음입니다. 날짜에 마우스를 올리면 그날 차지와 자리 순서가 나옵니다. 합계 줄의 노란 칸은 기본 인원과 다른 날입니다.</p>
      {tip && days[tip.t] && <DayTip box={tip.box} title={[md(days[tip.t]), holidayName(days[tip.t], s.holidayOverrides), s.memos[days[tip.t]]].filter(Boolean).join(' / ')}
        oncall={p.nurses.filter((n) => s.leaveTypes.some((l) => l.oncall && l.id === row(n.id)[tip.t]?.c)).map((n) => n.name)}
        duties={base.map((d) => ({ name: d.name, color: d.color, list: lineup(p, tip.t, p.dutyIds.indexOf(d.id) + 1, (n) => row(p.nurses[n].id)[tip.t] ?? { c: '' }) }))} />}
      {pdf && <PdfDialog store={store} cfg={cfg} result={result} hard={report.hard} onClose={() => setPdf(false)} />}
    </Section>
  );
}

/** 그날 듀티마다 누가 어느 자리인지 보여주는 상자. 아래 자리가 모자라면 날짜 위쪽에 띄운다. */
function DayTip({ box, title, oncall, duties }: { box: DOMRect; title: string; oncall: string[]; duties: { name: string; color: string; list: { label: string; name: string }[] }[] }) {
  const up = box.bottom > window.innerHeight * 0.6;
  return <div id="day-tip" role="tooltip" className="daytip" style={{ left: `clamp(8px, ${box.left}px, calc(100vw - ${duties.length * 160 + 40}px))`, ...(up ? { bottom: window.innerHeight - box.top + 6 } : { top: box.bottom + 30 }) }}>
    <b>{title}</b>
    <div>{duties.map((d) => <section key={d.name}><h4 style={{ background: d.color }}>{d.name}</h4>
      {d.list.length ? <dl>{d.list.map((x, i) => <div key={i}><dt>{x.label}</dt><dd>{x.name}</dd></div>)}</dl> : <p className="muted">근무자 없음</p>}</section>)}</div>
    {oncall.length > 0 && <p><span className="muted">당직</span> <b>{oncall.join(', ')}</b></p>}
  </div>;
}
const ROLE = { C: '차지', S: '서브차지', T: '트레이닝 차지' } as const;
const cellName = (id: string, c: Config) => c.settings.leaveTypes.find((l) => l.id === id)?.name ?? id;
