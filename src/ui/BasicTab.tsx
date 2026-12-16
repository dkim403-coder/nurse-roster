import { useMemo, useState } from 'react';
import { baseDuties, defaultConstraints, need, sameNeeds } from '../core/defaults.ts';
import { DOW, isDate, md, range } from '../core/dates.ts';
import { exportHolidays, holidayName, importHolidays, missingYears, toggleHoliday } from '../core/holidays.ts';
import { averageOff } from '../core/precheck.ts';
import type { Config } from '../core/types.ts';
import { Calendar, Check, Field, FileButton, Num, Section } from './parts.tsx';
import type { Store } from './store.ts';
import { download } from './store.ts';

function switchMode(c: Config, mode: 2 | 3) {
  const s = c.settings, custom = s.duties.filter((d) => d.custom), k = s.constraints;
  const E = (id: string) => mode === 2 && id === 'E';
  s.shiftMode = mode;
  s.duties = [...baseDuties(mode), ...custom];
  for (const d of baseDuties(mode)) s.needs[d.id] ??= sameNeeds(need(3, null, s.sectors.map(() => 1), 4));
  if (mode === 2) delete s.needs.E;
  const base = defaultConstraints(mode);
  k.maxConsecDuty = { ...base.maxConsecDuty, ...Object.fromEntries(custom.map((d) => [d.id, k.maxConsecDuty[d.id] ?? 0])) };
  k.forbiddenTransitions = base.forbiddenTransitions;
  k.patterns = k.patterns.filter((p) => !p.some(E));
  k.nightOffDays = base.nightOffDays;
  for (const n of c.nurses) { n.allowed = n.allowed.filter((x) => !E(x)); n.weekly = n.weekly.filter((w) => !E(w.code)); }
}

export function BasicTab({ store }: { store: Store }) {
  const { config, edit } = store, s = config.settings;
  const days = range(s.start, s.end), missing = missingYears(days);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState('');
  const date = (key: 'start' | 'end') => (
    <input type="date" value={s[key]} onChange={(e) => { const v = e.target.value; if (isDate(v)) edit((c) => { c.settings[key] = v; }); }} />
  );
  const avg = useMemo(() => (days.length && days.length <= 92 ? averageOff(config) : null), [config]);
  const pick = picked && days.includes(picked) ? picked : null;
  const name = pick && holidayName(pick, s.holidayOverrides);

  return (
    <>
      <Section title="부서와 기간">
        <div className="fields">
          <Field label="부서명"><input value={s.dept} onChange={(e) => edit((c) => { c.settings.dept = e.target.value; })} /></Field>
          <Field label="시작일">{date('start')}</Field>
          <Field label="종료일">{date('end')}</Field>
          <Field label="근무 형태">
            <select value={s.shiftMode} onChange={(e) => {
              const m = +e.target.value as 2 | 3;
              if (confirm(`${m}교대로 바꾸면 듀티 시간, 연속 근무, 전환 금지 설정이 ${m}교대 기본값으로 돌아갑니다. 바꿀까요?`)) edit((c) => switchMode(c, m));
            }}><option value={2}>2교대 (D, N)</option><option value={3}>3교대 (D, E, N)</option></select>
          </Field>
          <Field label="주 시작 요일"><select value={s.weekStart} onChange={(e) => edit((c) => { c.settings.weekStart = +e.target.value; })}>{DOW.map((d, i) => <option key={i} value={i}>{d}요일</option>)}</select></Field>
          <Field label="기준 OFF 수"><Num label="기준 OFF 수" value={s.refOff} onChange={(v) => edit((c) => { c.settings.refOff = v!; })} /></Field>
          <Field label="기준 근무시간"><Num label="기준 근무시간" value={s.refHours} max={9999} onChange={(v) => edit((c) => { c.settings.refHours = v!; })} /></Field>
        </div>
        {days.length ? <p className="hint">총 {days.length}일{avg != null && `. 지금 근무자로 기본 인원을 채우면 OFF는 한 사람 평균 약 ${Math.max(0, avg).toFixed(1)}개입니다. 기준 OFF 수가 이와 크게 다르면 기준에 맞추지 못하고 섹터 안에서 고르게 나눕니다.`}</p> : <p className="error">종료일이 시작일보다 빠릅니다.</p>}
      </Section>

      <Section title="듀티" hint="추가 유형은 근무자 관리에서 고정 듀티로 지정한 사람에게만 배정됩니다."
        actions={<button type="button" onClick={() => edit((c) => {
          let i = 1; while (c.settings.duties.some((d) => d.id === `X${i}`)) i++;
          c.settings.duties.push({ id: `X${i}`, name: '새 유형', short: `X${i}`, start: '09:00', end: '18:00', hours: 8, color: '#e3e3ef', custom: true });
        })}>추가 유형 만들기</button>}>
        <div className="scroll"><table className="form"><thead><tr><th>이름</th><th>약자</th><th>시작</th><th>종료</th><th>근무시간</th><th>색</th><th /></tr></thead><tbody>
          {s.duties.map((d, i) => {
            const set = (k: 'name' | 'short' | 'start' | 'end' | 'color', v: string) => { if (v || k === 'name' || k === 'short') edit((c) => { c.settings.duties[i][k] = v; }); };
            return <tr key={d.id}>
              <td><input aria-label="듀티 이름" value={d.name} onChange={(e) => set('name', e.target.value)} /></td>
              <td><input aria-label="약자" className="tiny" value={d.short} maxLength={4} onChange={(e) => set('short', e.target.value)} /></td>
              <td><input aria-label="시작 시각" type="time" value={d.start} onChange={(e) => set('start', e.target.value)} /></td>
              <td><input aria-label="종료 시각" type="time" value={d.end} onChange={(e) => set('end', e.target.value)} /></td>
              <td><Num label="근무시간" step={0.5} max={24} value={d.hours} onChange={(v) => edit((c) => { c.settings.duties[i].hours = v!; })} /></td>
              <td><input aria-label="색" type="color" value={d.color} onChange={(e) => set('color', e.target.value)} /></td>
              <td>{d.custom && <button type="button" className="quiet" onClick={() => {
                const users = config.nurses.filter((n) => n.allowed.includes(d.id));
                if (users.length && !confirm(`${users.map((n) => n.name).join(', ')}의 고정 듀티에서도 빠집니다. 삭제할까요?`)) return;
                edit((c) => { const k = c.settings.constraints; c.settings.duties.splice(i, 1); delete k.maxConsecDuty[d.id]; k.patterns = k.patterns.filter((p) => !p.includes(d.id)); k.forbiddenTransitions = k.forbiddenTransitions.filter((f) => f.from !== d.id && f.to !== d.id); for (const n of c.nurses) { n.allowed = n.allowed.filter((x) => x !== d.id); n.weekly = n.weekly.filter((w) => w.code !== d.id); } });
              }}>삭제</button>}</td>
            </tr>;
          })}
        </tbody></table></div>
      </Section>

      <Section title="휴가 종류" hint="당직은 관리자에게만 넣을 수 있는 근무입니다. 인정 시간은 근무시간 합계에 더해집니다. 'OFF에 포함'을 켜면 OFF 갯수와 주간 OFF에도 셉니다."
        actions={<button type="button" onClick={() => edit((c) => { c.settings.leaveTypes.push({ id: `leave-${crypto.randomUUID().slice(0, 8)}`, name: '새 휴가', label: '휴가', hours: 0, countsAsOff: false }); })}>종류 추가</button>}>
        <div className="scroll"><table className="form"><thead><tr><th>종류</th><th>표시 이름</th><th>인정 시간</th><th>OFF에 포함</th><th>PDF 집계 열</th><th /></tr></thead><tbody>
          {s.leaveTypes.map((l, i) => <tr key={l.id}>
            <td><input aria-label="휴가 종류" value={l.name} onChange={(e) => edit((c) => { c.settings.leaveTypes[i].name = e.target.value; })} /></td>
            <td><input aria-label="표시 이름" className="short" maxLength={4} value={l.label} onChange={(e) => edit((c) => { c.settings.leaveTypes[i].label = e.target.value; })} /></td>
            <td><Num label="인정 시간" max={24} step={0.5} value={l.hours} onChange={(v) => edit((c) => { c.settings.leaveTypes[i].hours = v!; })} /></td>
            <td><Check checked={l.countsAsOff} onChange={(b) => edit((c) => { c.settings.leaveTypes[i].countsAsOff = b; })}>포함</Check></td>
            <td><Check checked={s.pdf.leaveColumns.includes(l.id)} onChange={(b) => edit((c) => { const p = c.settings.pdf; p.leaveColumns = c.settings.leaveTypes.map((x) => x.id).filter((id) => (id === l.id ? b : p.leaveColumns.includes(id))); })}>표시</Check></td>
            <td>{!l.oncall && <button type="button" className="quiet" onClick={() => {
              if (config.nurses.some((n) => n.longLeaves.some((x) => x.type === l.id) || Object.values(n.entries).some((e) => e.code === l.id))) { setError(`'${l.name}'을(를) 쓰는 근무자가 있어 삭제할 수 없습니다.`); return; }
              setError(''); edit((c) => { c.settings.leaveTypes.splice(i, 1); c.settings.pdf.leaveColumns = c.settings.pdf.leaveColumns.filter((x) => x !== l.id); });
            }}>삭제</button>}</td>
          </tr>)}
        </tbody></table></div>
        {error && <p className="error">{error}</p>}
      </Section>

      <Section title="공휴일과 날짜 메모" hint="날짜를 눌러 휴일 여부와 메모를 바꿉니다. 직접 바꾼 휴일은 기본 데이터보다 우선합니다."
        actions={<>
          <button type="button" onClick={() => download('공휴일.json', JSON.stringify(exportHolidays([...new Set(days.map((d) => d.slice(0, 4)))], s.holidayOverrides), null, 2))}>공휴일 내보내기</button>
          <FileButton onText={(t) => { try { const next = importHolidays(JSON.parse(t), s.holidayOverrides); edit((c) => { c.settings.holidayOverrides = next; }); setError(''); } catch (e) { setError(`공휴일을 불러오지 못했습니다. ${e instanceof SyntaxError ? 'JSON 파일이 아닙니다.' : (e as Error).message}`); } }}>공휴일 불러오기</FileButton>
        </>}>
        {missing.length > 0 && <p className="warn">{missing.join(', ')}년 공휴일 데이터 없음, 직접 확인 필요</p>}
        {days.length > 0 && <Calendar start={s.start} end={s.end} weekStart={s.weekStart} onPick={setPicked} render={(d) => {
          const h = holidayName(d, s.holidayOverrides), memo = s.memos[d];
          return { className: `${h ? 'holiday' : ''}${new Date(d).getUTCDay() === 0 ? ' sun' : ''}${d === pick ? ' picked' : ''}`, title: [h, memo].filter(Boolean).join(' / '), body: <>{h && <em>{h}</em>}{memo && <small>{memo}</small>}</> };
        }} />}
        {pick && <div className="fields inline">
          <strong>{md(pick)}</strong>
          <Check checked={!!name} onChange={() => edit((c) => { c.settings.holidayOverrides = toggleHoliday(pick, '', c.settings.holidayOverrides); })}>휴일</Check>
          {name && <Field label="휴일 이름"><input value={name} onChange={(e) => edit((c) => { c.settings.holidayOverrides[pick] = { on: true, name: e.target.value }; })} /></Field>}
          <Field label="메모 (PDF 날짜 위에 표시)"><input maxLength={20} value={s.memos[pick] ?? ''} onChange={(e) => edit((c) => { if (e.target.value) c.settings.memos[pick] = e.target.value; else delete c.settings.memos[pick]; })} /></Field>
        </div>}
      </Section>
    </>
  );
}
