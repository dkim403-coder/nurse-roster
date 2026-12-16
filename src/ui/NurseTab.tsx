import { useState } from 'react';
import { likeLast, newNurse } from '../core/defaults.ts';
import { addDays, isDate, md, range } from '../core/dates.ts';
import { dayType, holidayName } from '../core/holidays.ts';
import { isExcluded } from '../core/problem.ts';
import { cellLabel, groupOf } from '../core/summary.ts';
import type { ChargeLevel, Config, DayEntry, Nurse, Settings, WeeklyTarget } from '../core/types.ts';
import { OFF } from '../core/types.ts';
import { BulkDialog } from './BulkDialog.tsx';
import { CHARGE, Calendar, Check, Field, ModePick, Num, Section } from './parts.tsx';
import type { Store } from './store.ts';

/** 그룹을 나눌지, 몇 개로 나눌지, 이름은 무엇인지 */
function Groups({ store }: { store: Store }) {
  const { config, edit } = store, g = config.settings.groups;
  const free = (list: string[]) => { let i = 0; while (list.includes(`${String.fromCharCode(65 + i)}팀`)) i++; return `${String.fromCharCode(65 + i)}팀`; };
  const resize = (k: number) => edit((c) => { const t = c.settings; t.groups = t.groups.slice(0, k); while (t.groups.length < k) t.groups.push(free(t.groups)); });
  const rename = (i: number, to: string) => edit((c) => {
    const from = c.settings.groups[i];
    c.settings.groups[i] = to;
    for (const n of c.nurses) if (n.group === from) n.group = to;
  });
  return <div className="set groups">
    <span className="cap">그룹</span>
    <span className="seg" role="group" aria-label="그룹 나누기">
      <button type="button" className={g.length ? '' : 'on'} aria-pressed={!g.length} onClick={() => edit((c) => { c.settings.groups = []; })}>나누지 않음</button>
      <button type="button" className={g.length ? 'on' : ''} aria-pressed={g.length > 0} onClick={() => { if (!g.length) edit((c) => { const had = [...new Set(c.nurses.map((n) => n.group).filter(Boolean))]; c.settings.groups = had.length ? had : ['A팀', 'B팀']; }); }}>나누기</button>
    </span>
    {g.length > 0 && <><Num label="그룹 개수" min={1} max={20} value={g.length} onChange={(v) => resize(v!)} /> 개 {g.map((x, i) => <GroupName key={`${i}${x}`} label={`그룹 ${i + 1} 이름`} value={x} taken={g} onSave={(v) => rename(i, v)} />)}</>}
  </div>;
}
/** 입력을 마칠 때 저장한다. 글자마다 저장하면 잠깐 같은 이름이 된 두 그룹이 합쳐질 수 있다. 빈 이름과 겹치는 이름은 되돌린다. */
function GroupName({ value, taken, label, onSave }: { value: string; taken: string[]; label: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value), v = text.trim(), bad = v !== value && (!v || taken.includes(v));
  return <input className={`short${bad ? ' bad' : ''}`} aria-label={label} title={bad ? '비어 있거나 이미 있는 이름입니다' : label} value={text} onChange={(e) => setText(e.target.value)}
    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={() => { if (bad || v === value) setText(value); else onSave(v); }} />;
}

const bases = (s: Settings) => s.duties.filter((d) => !d.custom);
/** 기본 듀티 하나만 하는 사람 */
const dedicated = (n: Nurse, s: Settings) => n.allowed.length === 1 && bases(s).some((d) => d.id === n.allowed[0]);
/** 상근처럼 추가 유형만 하는 사람 */
const office = (n: Nurse, s: Settings) => n.allowed.length > 0 && !bases(s).some((d) => n.allowed.includes(d.id));
const nextDay = (d?: string) => (d && isDate(d) ? addDays(d, 1) : '');

const HS = ['hard', 'soft'] as const;

/** 관리자로 정하면 목록 맨 위의 관리자들 다음으로 옮기고, 해제하면 넣어 둔 당직을 지운다 */
function setManager(c: Config, id: string, on: boolean) {
  const i = c.nurses.findIndex((x) => x.id === id), n = c.nurses[i];
  n.manager = on;
  if (on) { c.nurses.splice(i, 1); const at = c.nurses.findIndex((x) => !x.manager); c.nurses.splice(at < 0 ? c.nurses.length : at, 0, n); }
  else for (const [d, e] of Object.entries(n.entries)) if (c.settings.leaveTypes.find((l) => l.id === e.code)?.oncall) delete n.entries[d];
}
/** 이 사람에게 넣을 수 있는 휴가 종류. 당직은 관리자에게만 */
const kinds = (n: Nurse, s: Settings) => s.leaveTypes.filter((l) => !l.oncall || n.manager);

/** 근무자를 지우고 이월·동반·기피 쌍에서도 뺀다 */
function removeNurses(c: Config, ids: Set<string>) {
  c.nurses = c.nurses.filter((n) => !ids.has(n.id));
  for (const id of ids) delete c.carry[id];
  c.mentors = c.mentors.filter((m) => !ids.has(m.junior) && !ids.has(m.senior));
  c.avoids = c.avoids.filter((m) => !ids.has(m.a) && !ids.has(m.b));
  for (const n of c.nurses) if (n.preceptor && ids.has(n.preceptor.id)) n.preceptor.id = '';
}

export function NurseTab({ store }: { store: Store }) {
  const { config, edit } = store, s = config.settings, days = range(s.start, s.end);
  const [sel, setSel] = useState(config.nurses[0]?.id ?? '');
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState(false);
  const [view, setView] = useState<'list' | 'carry'>('list');
  const idx = config.nurses.findIndex((n) => n.id === sel), nurse = config.nurses[idx];
  const picked = config.nurses.filter((n) => marked.has(n.id));
  const mark = (id: string, on: boolean) => setMarked((m) => { const x = new Set(m); if (on) x.add(id); else x.delete(id); return x; });
  const removePicked = () => {
    const names = picked.slice(0, 5).map((n) => n.name).join(', ') + (picked.length > 5 ? ` 외 ${picked.length - 5}명` : '');
    if (!confirm(`선택한 근무자 ${picked.length}명을 삭제할까요?\n${names}\n\n기피·동반 쌍에서도 빠집니다.`)) return;
    edit((c) => removeNurses(c, new Set(picked.map((n) => n.id))));
    setMarked(new Set());
  };
  const move = (i: number, by: number) => edit((c) => { const [n] = c.nurses.splice(i, 1); c.nurses.splice(i + by, 0, n); });

  return (
    <>
      <div className="seg big" role="group" aria-label="보기">
        <button type="button" className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => setView('list')}>근무자</button>
        <button type="button" className={view === 'carry' ? 'on' : ''} aria-pressed={view === 'carry'} onClick={() => setView('carry')}>직전 근무 입력</button>
      </div>
      {view === 'carry' ? <Carry store={store} /> : <div className="split">
        <Section title={`근무자 ${config.nurses.length}명`} actions={<>{picked.length > 0 && <button type="button" className="danger" onClick={removePicked}>선택한 {picked.length}명 삭제</button>}<button type="button" onClick={() => {
          const n = newNurse(likeLast(config.nurses));
          edit((c) => { c.nurses.push(n); }); setSel(n.id);
        }}>근무자 추가</button><button type="button" onClick={() => setBulk(true)}>여러 명 추가</button></>}>
          <Groups store={store} />
          <div className="scroll list"><table className="people"><thead><tr><th><input type="checkbox" aria-label="모두 선택" title="모두 선택" disabled={!config.nurses.length} checked={picked.length > 0 && picked.length === config.nurses.length}
            ref={(el) => { if (el) el.indeterminate = picked.length > 0 && picked.length < config.nurses.length; }} onChange={(e) => setMarked(new Set(e.target.checked ? config.nurses.map((n) => n.id) : []))} /></th><th>순서</th><th title="관리자는 표에서 따로 묶고 당직 근무를 넣을 수 있습니다">관리자</th>{s.groups.length > 0 && <th>그룹</th>}<th>직책</th><th>이름</th><th>섹터</th><th>차지</th><th>비고</th></tr></thead><tbody>
            {config.nurses.map((n, i) => {
              const set = (fn: (n: Nurse) => void) => edit((c) => fn(c.nurses[i]));
              return <tr key={n.id} className={`${n.id === sel ? 'sel' : ''}${i > 0 && groupOf(config.nurses[i - 1], s) !== groupOf(n, s) ? ' first' : ''}`} onClick={() => setSel(n.id)} onFocus={() => setSel(n.id)}>
                <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`${n.name} 선택`} checked={marked.has(n.id)} onChange={(e) => mark(n.id, e.target.checked)} /></td>
                <td className="order"><button type="button" aria-label={`${n.name} 위로`} disabled={i === 0} onClick={(e) => { e.stopPropagation(); move(i, -1); }}>↑</button><button type="button" aria-label={`${n.name} 아래로`} disabled={i === config.nurses.length - 1} onClick={(e) => { e.stopPropagation(); move(i, 1); }}>↓</button></td>
                <td><input type="checkbox" aria-label={`${n.name} 관리자`} checked={n.manager} onChange={(e) => {
                  const on = e.target.checked, duty = Object.values(n.entries).filter((x) => s.leaveTypes.find((l) => l.id === x.code)?.oncall).length;
                  if (on || !duty || confirm(`${n.name}에게 넣어 둔 당직 ${duty}개도 지워집니다. 관리자를 해제할까요?`)) edit((c) => setManager(c, n.id, on));
                }} /></td>
                {s.groups.length > 0 && <td><select aria-label={`${n.name} 그룹`} value={groupOf(n, s)} onChange={(e) => set((x) => { x.group = e.target.value; })}><option value="">없음</option>{s.groups.map((g) => <option key={g} value={g}>{g}</option>)}</select></td>}
                <td><input aria-label="직책" value={n.title} onChange={(e) => set((x) => { x.title = e.target.value; })} /></td>
                <td><input aria-label="이름" className="short" value={n.name} onChange={(e) => set((x) => { x.name = e.target.value; })} /></td>
                <td><select aria-label="본래 섹터" value={n.sector} onChange={(e) => set((x) => { x.sector = +e.target.value; x.exceptions = x.exceptions.filter((k) => k < x.sector); })}>{s.sectors.map((_, k) => <option key={k} value={k + 1}>{k + 1}</option>)}</select></td>
                <td><select aria-label={`${n.name} 차지`} value={n.charge} onChange={(e) => set((x) => { x.charge = e.target.value as ChargeLevel; })}>{Object.entries(CHARGE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                <td className="flags">{isExcluded(n, days) ? '장기휴가' : [n.allowed.length ? n.allowed.map((c) => cellLabel(c, s)).join('·') + (dedicated(n, s) ? ' 전담' : ' 고정') : n.prefer ? `${cellLabel(n.prefer.duty, s)} 선호 +${n.prefer.gap}` : '', n.counted === false ? '인원 제외' : n.counted && office(n, s) ? '데이 인원 포함' : '', n.partTimeMax != null ? `파트 ${n.partTimeMax}일` : '', n.preceptor ? '프리셉터 기간' : '', n.novice ? '독립 초기' : ''].filter(Boolean).join(', ')}</td>
              </tr>;
            })}
          </tbody></table></div>
        </Section>
        {nurse ? <Detail key={nurse.id} store={store} nurse={nurse} idx={idx} /> : <Section title="상세"><p className="hint">목록에서 근무자를 선택하세요.</p></Section>}
      </div>}
      {bulk && <BulkDialog store={store} onClose={() => setBulk(false)} onAdded={() => setMarked(new Set())} />}
    </>
  );
}

function Detail({ store, nurse: n, idx }: { store: Store; nurse: Nurse; idx: number }) {
  const { config, edit } = store, s = config.settings, cap = s.constraints.wishOffCap;
  const set = (fn: (n: Nurse, c: Config) => void) => edit((c) => fn(c.nurses[idx], c));
  const [kind, setBrush] = useState(OFF);
  const [asWish, setWish] = useState(true);
  // 당직은 관리자에게만, 언제나 확정으로 넣는다
  const brush = kind === OFF || kinds(n, s).some((l) => l.id === kind) ? kind : OFF, oncall = !!s.leaveTypes.find((l) => l.id === brush)?.oncall, wish = asWish && !oncall;
  const [mode, setMode] = useState<'' | 'hard' | 'soft'>('');
  const [msg, setMsg] = useState('');
  const days = range(s.start, s.end);
  const wishOffs = days.filter((d) => n.entries[d]?.wish && n.entries[d].code === OFF).length;
  const others = config.nurses.filter((x) => x.id !== n.id);
  const share = dedicated(n, s) ? 'only' : n.prefer ? 'prefer' : 'even';
  const upper = s.sectors.map((_, i) => i + 1).filter((k) => k < n.sector);
  const person = (value: string, onChange: (id: string) => void, label: string) =>
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{others.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>;

  const period = (a: string, b: string, label: string, onChange: (a: string, b: string) => void) => <>
    <input type="date" aria-label={`${label} 시작일`} value={a} onChange={(e) => onChange(e.target.value, b)} /> ~ <input type="date" aria-label={`${label} 종료일`} value={b} onChange={(e) => onChange(a, e.target.value)} /></>;

  const pick = (d: string) => {
    const cur = n.entries[d];
    setMsg('');
    if (cur && cur.code === brush && cur.wish === wish && (cur.mode ?? '') === (wish ? mode : '')) { set((x) => { delete x.entries[d]; }); return; }
    if (brush === OFF && wish && !(cur?.wish && cur.code === OFF) && wishOffs >= cap) { setMsg(`희망 오프는 ${cap}개까지 넣을 수 있습니다.`); return; }
    const e: DayEntry = { code: brush, wish };
    if (wish && mode) e.mode = mode;
    set((x) => { x.entries[d] = e; });
  };

  return (
    <Section title={`${n.name} 상세`} actions={<button type="button" className="quiet danger" onClick={() => {
      if (confirm(`${n.name} 근무자를 삭제할까요? 기피·동반 쌍에서도 빠집니다.`)) edit((c) => removeNurses(c, new Set([n.id])));
    }}>근무자 삭제</button>}>
      <h3>{n.manager ? '희망 오프·휴가·당직' : '희망 오프·휴가'}</h3>
      <div className="set">
        <div className="seg" role="group" aria-label="종류">{[[OFF, 'OFF'], ...kinds(n, s).map((l) => [l.id, l.label])].map(([id, l]) => <button type="button" key={id} className={brush === id ? 'on' : ''} aria-pressed={brush === id} onClick={() => setBrush(id)}>{l}</button>)}</div>
        {!oncall && <div className="seg" role="group" aria-label="구분"><button type="button" className={wish ? 'on' : ''} aria-pressed={wish} onClick={() => setWish(true)}>희망</button><button type="button" title="관리자가 정한 오프·휴가. 항상 지킴" className={wish ? '' : 'on'} aria-pressed={!wish} onClick={() => setWish(false)}>확정</button></div>}
        {wish && <select aria-label="이 날짜의 방식" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}><option value="">근무자 기본값</option><option value="hard">이 날짜만 Hard</option><option value="soft">이 날짜만 Soft</option></select>}
        <button type="button" title="상근자처럼 주말과 공휴일을 모두 쉬는 사람에게 씁니다. 이미 입력한 날은 그대로 둡니다." onClick={() => set((x) => { for (const d of days) if (!x.entries[d] && dayType(d, s.holidayOverrides) !== 'weekday') x.entries[d] = { code: OFF, wish: false }; })}>주말·공휴일 확정 OFF</button>
      </div>
      <p className="hint">종류를 고른 뒤 날짜를 누르면 들어가고, 다시 누르면 지워집니다. 희망 오프 {wishOffs}/{cap}개</p>
      {n.manager && <p className="hint">당직은 근무시간에 더하고, 데이·나이트 인원과 연속 근무에는 세지 않습니다. 당직 시간은 기본 설정의 휴가 종류에서 바꿉니다.{!office(n, s) && ' 지금은 교대근무로 배정됩니다. 상근이면 아래 고정 듀티에서 상근을 선택하세요.'}</p>}
      {msg && <p className="error">{msg}</p>}
      <Calendar start={s.start} end={s.end} weekStart={s.weekStart} onPick={pick} render={(d) => {
        const e = n.entries[d], long = n.longLeaves.find((l) => l.start <= d && d <= l.end), h = holidayName(d, s.holidayOverrides);
        const m = e?.wish ? e.mode ?? n.wishMode : null;
        return { title: [h, e && `${e.wish ? '희망' : '확정'} ${cellLabel(e.code, s)}${m ? ` ${m}` : ''}`].filter(Boolean).join(' / '), className: `${h ? 'holiday' : ''}${new Date(d).getUTCDay() === 0 ? ' sun' : ''}${e?.wish ? ' wish' : e || long ? ' fixed' : ''}`,
          body: <>{(long || e) && <em>{cellLabel(long?.type ?? e.code, s)}</em>}{m === 'soft' && <small>Soft</small>}</> };
      }} />
      <div className="fields">
        <Field label="희망 기본 방식"><ModePick label="희망 기본 방식" value={n.wishMode} options={HS} onChange={(m) => set((x) => { x.wishMode = m; })} /></Field>
        <Field label="랜덤 오프 개수"><Num label="랜덤 오프 개수" max={31} value={n.randomOff} onChange={(v) => set((x) => { x.randomOff = v!; })} /></Field>
        <Field label={`비고 (${s.pdf.remarkTitle})`}><input value={n.remark} onChange={(e) => set((x) => { x.remark = e.target.value; })} /></Field>
      </div>

      <h3>직전 7일 근무</h3>
      <div className="fields">{before(s).map((d) => <Field key={d} label={md(d)}><CarryPick store={store} nurse={n} day={d} /></Field>)}</div>
      <p className="hint">근무표 시작 전에 실제로 한 근무입니다. 연속 근무와 나이트 후 오프를 이어서 계산합니다. 모두 한 번에 넣으려면 위쪽의 '직전 근무 입력'을 누르세요.</p>

      <h3>장기휴가</h3>
      <div className="stack">
        {n.longLeaves.map((l, i) => <div className="set" key={i}>
          <select aria-label="장기휴가 종류" value={l.type} onChange={(e) => set((x) => { x.longLeaves[i].type = e.target.value; })}>{s.leaveTypes.filter((t) => !t.oncall).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          <input aria-label="장기휴가 시작일" type="date" value={l.start} onChange={(e) => { const v = e.target.value; if (isDate(v)) set((x) => { x.longLeaves[i].start = v; }); }} /> ~
          <input aria-label="장기휴가 종료일" type="date" value={l.end} onChange={(e) => { const v = e.target.value; if (isDate(v)) set((x) => { x.longLeaves[i].end = v; }); }} />
          <button type="button" className="quiet" onClick={() => set((x) => { x.longLeaves.splice(i, 1); })}>삭제</button>
          {l.end < l.start && <span className="error">종료일이 시작일보다 빠릅니다.</span>}
        </div>)}
        <button type="button" onClick={() => set((x) => { x.longLeaves.push({ type: s.leaveTypes[0]?.id ?? OFF, start: s.start, end: s.end }); })}>기간 추가</button>
      </div>

      <h3>차지와 교육</h3>
      <div className="stack">
        <div className="set"><span className="cap">차지</span>
          <span className="seg" role="group" aria-label="차지">{(Object.keys(CHARGE) as ChargeLevel[]).map((k) => <button type="button" key={k} className={n.charge === k ? 'on' : ''} aria-pressed={n.charge === k} onClick={() => set((x) => { x.charge = k; })}>{CHARGE[k]}</button>)}</span>
          {n.charge === 'train' && <>트레이닝 기간 {period(n.trainFrom, n.trainTo, '트레이닝', (a, b) => set((x) => { x.trainFrom = a; x.trainTo = b; }))}</>}
        </div>
        {n.charge === 'train' && <p className="hint">이 기간에는 차지 가능자와 함께 차지 자리에 섭니다. 원래 차지는 서브차지(섹터 1)가 되고, 혼자 차지를 보지는 않습니다. 날짜를 비우면 근무표 전체 기간입니다.</p>}
        <div className="set"><Check checked={!!n.preceptor} onChange={(b) => set((x) => { x.preceptor = b ? { id: '', from: '', to: '', mode: 'hard' } : null; })}>프리셉터 기간</Check>
          {n.preceptor && <>
            <select aria-label="프리셉터" value={n.preceptor.id} onChange={(e) => set((x) => { x.preceptor!.id = e.target.value; })}><option value="">프리셉터 선택</option>{others.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            {period(n.preceptor.from, n.preceptor.to, '프리셉터 기간', (a, b) => set((x) => {
              // 독립 초기 시작일을 따로 고치지 않았으면 프리셉터 종료 다음 날을 따라간다
              if (x.novice && x.novice.from === nextDay(x.preceptor!.to)) x.novice.from = nextDay(b);
              x.preceptor!.from = a; x.preceptor!.to = b;
            }))}
            <ModePick label="프리셉터 동행 방식" value={n.preceptor.mode} options={HS} onChange={(m) => set((x) => { x.preceptor!.mode = m; })} /></>}
        </div>
        {n.preceptor && <p className="hint">이 기간에는 근무표와 근무시간에는 나오지만 듀티 인원, 섹터, 차지에는 세지 않습니다. 프리셉터와 같은 날 같은 듀티로 근무하고, 본인 휴가나 희망 오프가 있는 날만 쉽니다. 날짜를 비우면 근무표 전체 기간입니다.</p>}
        <div className="set"><Check checked={!!n.novice} onChange={(b) => set((x) => { x.novice = b ? { from: nextDay(x.preceptor?.to), to: '' } : null; })}>독립 초기</Check>
          {n.novice && period(n.novice.from, n.novice.to, '독립 초기', (a, b) => set((x) => { x.novice = { from: a, to: b }; }))}
        </div>
        {n.novice && <p className="hint">이 기간에는 최소 인원에는 세고 최대 인원에는 세지 않습니다. 오프가 기준 OFF 수({s.refOff}개)보다 많아지면 근무를 더 넣고, 이때 듀티 최대 인원(비웠으면 기본 인원)을 {s.constraints.noviceExtra}명까지 넘길 수 있습니다. 근무시간은 기준({s.refHours}시간)을 넘기지 않습니다. 날짜를 비우면 근무표 전체 기간입니다.</p>}
      </div>

      <h3>듀티와 섹터</h3>
      <div className="stack">
        <div className="set"><span className="cap">고정 듀티</span>{s.duties.map((d) => <Check key={d.id} checked={n.allowed.includes(d.id)} onChange={(b) => set((x) => { x.allowed = s.duties.map((t) => t.id).filter((t) => (t === d.id ? b : x.allowed.includes(t))); })}>{d.name}</Check>)}<span className="muted">{n.allowed.length ? '선택한 듀티에만 배정' : '선택이 없으면 기본 듀티 전체'}</span></div>
        {!office(n, s) && <div className="set"><span className="cap">{bases(s).map((d) => d.name).join('·')}</span>
          <span className="seg" role="group" aria-label="듀티 비율">{([['even', '균일'], ['prefer', '선호'], ['only', '전담']] as const).map(([k, l]) => <button type="button" key={k} className={share === k ? 'on' : ''} aria-pressed={share === k} onClick={() => set((x) => {
            const duty = x.prefer?.duty ?? (dedicated(x, s) ? x.allowed[0] : 'N');
            if (k === 'only') x.allowed = [duty]; else if (dedicated(x, s)) x.allowed = [];
            x.prefer = k === 'prefer' ? { duty, gap: 4 } : null;
          })}>{l}</button>)}</span>
          {share !== 'even' && <select aria-label="선호 듀티" value={n.prefer?.duty ?? n.allowed[0]} onChange={(e) => set((x) => { if (x.prefer) x.prefer.duty = e.target.value; else x.allowed = [e.target.value]; })}>{bases(s).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}
          {n.prefer && share === 'prefer' && <>다른 듀티보다 <Num label="선호 차이" min={1} max={31} value={n.prefer.gap} onChange={(v) => set((x) => { x.prefer!.gap = v!; })} /> 개 더</>}
        </div>}
        <div className="set"><span className="cap">인원 계산</span><Check checked={office(n, s) ? n.counted !== true : n.counted === false} onChange={(b) => set((x) => { x.counted = office(x, s) ? (b ? null : true) : b ? false : null; })}>그날 근무 인원에서 제외</Check>
          <span className="muted">{office(n, s) ? (n.counted ? '데이 인원수에 포함 (섹터와 차지에는 세지 않음)' : '데이 인원수에 세지 않음') : n.counted === false ? '인원, 섹터, 차지에 세지 않음' : '맡은 듀티 인원에 포함'}</span></div>
        <div className="set"><span className="cap">예외 섹터</span>
          {n.exceptions.map((k, i) => <span className="tag" key={k}>{i + 1}순위 {s.sectors[k - 1]}
            {i > 0 && <button type="button" className="x" aria-label="우선순위 올리기" onClick={() => set((x) => { x.exceptions.splice(i, 1); x.exceptions.splice(i - 1, 0, k); })}>↑</button>}
            <button type="button" className="x" aria-label="예외 섹터 삭제" onClick={() => set((x) => { x.exceptions.splice(i, 1); })}>×</button></span>)}
          {upper.filter((k) => !n.exceptions.includes(k)).map((k) => <button type="button" key={k} onClick={() => set((x) => { x.exceptions.push(k); })}>+ {s.sectors[k - 1]}</button>)}
          {!upper.length && <span className="muted">최상위 섹터라 예외가 필요 없습니다.</span>}</div>
      </div>

      <h3>근무일수와 주간 갯수</h3>
      <div className="fields">
        <Field label="최소 근무일수"><Num label="최소 근무일수" empty="없음" max={92} value={n.minDays} onChange={(v) => set((x) => { x.minDays = v; })} /></Field>
        <Field label="최대 근무일수"><Num label="최대 근무일수" empty="없음" max={92} value={n.maxDays} onChange={(v) => set((x) => { x.maxDays = v; })} /></Field>
        <Field label="파트타임 최대 일수"><Num label="파트타임 최대 일수" empty="해당 없음" max={92} value={n.partTimeMax} onChange={(v) => set((x) => { x.partTimeMax = v; })} /></Field>
        <Check checked={n.fairExclude} onChange={(b) => set((x) => { x.fairExclude = b; })}>공정성 비교 제외</Check>
      </div>
      <div className="stack">
        {n.weekly.map((w, i) => <div className="set" key={i}>
          <span>한 주에</span>
          <select aria-label="주간 항목" value={w.code} onChange={(e) => set((x) => { x.weekly[i].code = e.target.value; })}>{[OFF, ...s.duties.map((d) => d.id)].map((c) => <option key={c} value={c}>{cellLabel(c, s)}</option>)}</select>
          <Num label="주간 갯수" max={7} value={w.count} onChange={(v) => set((x) => { x.weekly[i].count = v!; })} />
          <select aria-label="비교" value={w.op} onChange={(e) => set((x) => { x.weekly[i].op = e.target.value as WeeklyTarget['op']; })}><option value="min">개 이상</option><option value="exact">개 정확히</option><option value="max">개 이하</option></select>
          <ModePick label="주간 갯수 방식" value={w.mode} options={HS} onChange={(m) => set((x) => { x.weekly[i].mode = m; })} />
          <button type="button" className="quiet" onClick={() => set((x) => { x.weekly.splice(i, 1); })}>삭제</button>
        </div>)}
        <div className="set">
          <button type="button" onClick={() => set((x) => { x.weekly.push({ code: OFF, op: 'min', count: 2, mode: 'soft' }); })}>주간 갯수 추가</button>
          {n.weekly.length > 0 && <button type="button" onClick={() => {
            const target = config.nurses.filter((x) => x.id !== n.id && !x.allowed.length && x.partTimeMax == null);
            if (confirm(`고정 듀티와 파트타임을 뺀 ${target.length}명의 주간 갯수를 이 설정으로 덮어쓸까요?`)) edit((c) => { for (const x of c.nurses) if (target.some((t) => t.id === x.id)) x.weekly = structuredClone(n.weekly); });
          }}>다른 근무자에게도 적용</button>}
        </div>
        <p className="hint">기간 양 끝에서 잘린 주는 '이하'만 판정합니다. 첫 주는 직전 근무를 입력하면 모두 판정합니다.</p>
      </div>

      <h3>동반·기피 쌍</h3>
      <div className="stack">
        {config.mentors.map((m, i) => (m.junior === n.id || m.senior === n.id) && <div className="set" key={`m${i}`}>
          <span className="cap">동반</span>
          <select aria-label="역할" value={m.junior === n.id ? 'j' : 's'} onChange={() => edit((c) => { const x = c.mentors[i]; [x.junior, x.senior] = [x.senior, x.junior]; })}><option value="j">신규 본인, 선임</option><option value="s">선임 본인, 신규</option></select>
          {person(m.junior === n.id ? m.senior : m.junior, (id) => edit((c) => { const x = c.mentors[i]; if (x.junior === n.id) x.senior = id; else x.junior = id; }), '동반 상대')}
          <ModePick label="동반 방식" value={m.mode} options={HS} onChange={(v) => edit((c) => { c.mentors[i].mode = v; })} />
          <button type="button" className="quiet" onClick={() => edit((c) => { c.mentors.splice(i, 1); })}>삭제</button>
        </div>)}
        {config.avoids.map((m, i) => (m.a === n.id || m.b === n.id) && <div className="set" key={`a${i}`}>
          <span className="cap">기피</span>
          {person(m.a === n.id ? m.b : m.a, (id) => edit((c) => { const x = c.avoids[i]; if (x.a === n.id) x.b = id; else x.a = id; }), '기피 상대')}
          <ModePick label="기피 방식" value={m.mode} options={HS} onChange={(v) => edit((c) => { c.avoids[i].mode = v; })} />
          <button type="button" className="quiet" onClick={() => edit((c) => { c.avoids.splice(i, 1); })}>삭제</button>
        </div>)}
        {others.length > 0 && <div className="set">
          <button type="button" onClick={() => edit((c) => { c.mentors.push({ junior: n.id, senior: others[0].id, mode: 'hard' }); })}>동반 쌍 추가</button>
          <button type="button" onClick={() => edit((c) => { c.avoids.push({ a: n.id, b: others[0].id, mode: 'hard' }); })}>기피 쌍 추가</button>
        </div>}
      </div>
    </Section>
  );
}

/** 시작일 직전 7일 */
const before = (s: Settings) => range(addDays(s.start, -7), addDays(s.start, -1));

function CarryPick({ store, nurse: n, day: d }: { store: Store; nurse: Nurse; day: string }) {
  const { config, edit } = store, s = config.settings;
  return <select aria-label={`${n.name} ${md(d)} 직전 근무`} value={config.carry[n.id]?.[d] ?? ''} onChange={(e) => edit((c) => { const r = (c.carry[n.id] ??= {}); if (e.target.value) r[d] = e.target.value; else delete r[d]; })}>
    <option value="">-</option>{[...s.duties.map((x) => x.id), OFF, ...kinds(n, s).map((x) => x.id)].map((c) => <option key={c} value={c}>{cellLabel(c, s)}</option>)}
  </select>;
}

function Carry({ store }: { store: Store }) {
  const { config, data, edit } = store, s = config.settings;
  const days = before(s);
  const usable = data.results.filter((r) => r.start <= days[6] && r.end >= days[0] && r.start < s.start);
  const [from, setFrom] = useState('');
  const source = usable.find((r) => r.id === from) ?? usable[0];
  return (
    <Section title="직전 7일 근무" hint="이 앱으로 만들지 않은 근무표도 아래 칸에 직접 넣으면 됩니다. 연속 근무, 듀티 전환, 나이트 후 오프, 첫 주의 주간 갯수를 판정할 때 씁니다. 비워 둔 날은 쉰 것으로 봅니다."
      actions={<>
        {source ? <><select aria-label="이전 결과" value={source.id} onChange={(e) => setFrom(e.target.value)}>{usable.map((r) => <option key={r.id} value={r.id}>{r.name} ({md(r.start)}~{md(r.end)})</option>)}</select>
          <button type="button" onClick={() => edit((c) => {
            const list = range(source.start, source.end);
            for (const n of c.nurses) for (const d of days) { const cell = source.roster[n.id]?.[list.indexOf(d)]; if (cell?.c) (c.carry[n.id] ??= {})[d] = cell.c; }
          })}>이전 결과에서 불러오기</button></> : <span className="muted">불러올 이전 결과가 없습니다. 아래에 직접 입력하세요.</span>}
        <button type="button" className="quiet" onClick={() => { if (confirm('직전 근무 입력을 모두 지울까요?')) edit((c) => { c.carry = {}; }); }}>모두 지우기</button>
      </>}>
      <div className="scroll"><table className="form"><thead><tr><th>이름</th>{days.map((d) => <th key={d}>{md(d)}</th>)}</tr></thead><tbody>
        {config.nurses.map((n) => <tr key={n.id}><th scope="row">{n.name}</th>{days.map((d) => <td key={d}><CarryPick store={store} nurse={n} day={d} /></td>)}</tr>)}
      </tbody></table></div>
    </Section>
  );
}
