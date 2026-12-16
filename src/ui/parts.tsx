import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { DOW, addDays, dow, range } from '../core/dates.ts';
import type { ChargeLevel, Mode } from '../core/types.ts';

export function Num({ value, onChange, min = 0, max = 999, step = 1, empty, label, bad }: {
  value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number;
  /** 비워 둘 수 있으면 그때 보여줄 글자 */ empty?: string; label: string; bad?: boolean;
}) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input type="number" className={`num${bad ? ' bad' : ''}`} aria-label={label} title={label} min={min} max={max} step={step} placeholder={empty}
      value={text ?? value ?? ''}
      onChange={(e) => {
        setText(e.target.value);
        const v = e.target.valueAsNumber;
        if (e.target.value === '') { if (empty !== undefined) onChange(null); }
        else if (!Number.isNaN(v)) onChange(Math.min(max, Math.max(min, v)));
      }}
      onBlur={() => setText(null)} />
  );
}

export const CHARGE: Record<ChargeLevel, string> = { no: '불가', train: '트레이닝', yes: '가능' };

const MODE: Record<Mode, string> = { hard: 'Hard', soft: 'Soft', off: '끔' };
const MODE_TIP: Record<Mode, string> = { hard: '절대: 어기면 결과로 인정하지 않음', soft: '최대한: 어기면 벌점', off: '이 제약을 쓰지 않음' };
export function ModePick<M extends Mode>({ value, options, onChange, label }: { value: M; options: readonly M[]; onChange: (m: M) => void; label: string }) {
  return (
    <span className="seg" role="group" aria-label={label}>
      {options.map((m) => <button key={m} type="button" title={MODE_TIP[m]} className={`${m}${m === value ? ' on' : ''}`} aria-pressed={m === value} onClick={() => onChange(m)}>{MODE[m]}</button>)}
    </span>
  );
}

export function Section({ title, hint, actions, children }: { title: string; hint?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <header><h2>{title}</h2>{actions && <div className="actions">{actions}</div>}</header>
      {hint && <p className="hint">{hint}</p>}
      {children}
    </section>
  );
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => <label className="field"><span>{label}</span>{children}</label>;
export const Check = ({ checked, onChange, children }: { checked: boolean; onChange: (b: boolean) => void; children: ReactNode }) =>
  <label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{children}</label>;

export function FileButton({ onText, children }: { onText: (t: string) => void; children: ReactNode }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" onClick={() => ref.current!.click()}>{children}</button>
      <input ref={ref} type="file" accept="application/json,.json" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onText(await f.text()); }} />
    </>
  );
}

/** 기간에 걸친 달력. 달마다 한 장씩 그리고 기간 밖의 날은 흐리게 둔다. */
export function Calendar({ start, end, weekStart, render, onPick }: {
  start: string; end: string; weekStart: number;
  render: (d: string) => { className?: string; body?: ReactNode; title?: string }; onPick: (d: string) => void;
}) {
  const months = [...new Set(range(start, end).map((d) => d.slice(0, 7)))];
  return (
    <div className="cals">
      {months.map((m) => {
        const first = `${m}-01`, last = addDays(addDays(first, 31).slice(0, 7) + '-01', -1);
        return (
          <div className="cal" key={m}>
            <h3>{+m.slice(0, 4)}년 {+m.slice(5)}월</h3>
            <div className="grid">
              {DOW.map((_, i) => <b key={i}>{DOW[(i + weekStart) % 7]}</b>)}
              {Array.from({ length: (dow(first) - weekStart + 7) % 7 }, (_, i) => <i key={i} />)}
              {range(first, last).map((d) => {
                const out = d < start || d > end, r = out ? {} : render(d);
                return <button type="button" key={d} disabled={out} title={r.title} aria-label={`${d}${r.title ? ` ${r.title}` : ''}`} className={`day ${r.className ?? ''}`} onClick={() => onPick(d)}><span>{+d.slice(8)}</span>{r.body}</button>;
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} onClose={onClose}>
      <header><h2>{title}</h2><button type="button" onClick={() => ref.current!.close()}>닫기</button></header>
      {children}
    </dialog>
  );
}
