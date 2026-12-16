import { useState } from 'react';
import { type BulkRow, parseBulk } from '../core/bulk.ts';
import { likeLast, newNurse } from '../core/defaults.ts';
import type { ChargeLevel } from '../core/types.ts';
import { CHARGE, Check, Dialog, Field } from './parts.tsx';
import type { Store } from './store.ts';

export function BulkDialog({ store, onClose, onAdded }: { store: Store; onClose: () => void; onAdded: () => void }) {
  const { config, edit } = store, s = config.settings, last = likeLast(config.nurses);
  const [text, setText] = useState('');
  const [group, setGroup] = useState(s.groups.includes(last.group ?? '') ? last.group! : s.groups[0] ?? '');
  const [title, setTitle] = useState(last.title ?? '간호사');
  const [sector, setSector] = useState(1);
  // 차지가 한 명도 없으면 근무표가 나오지 않고, 모두 가능이면 차지 가능자가 아래 자리까지 내려가므로 기본은 섹터 1만 가능으로 둔다
  const [charge, setCharge] = useState<ChargeLevel | 'first'>('first');
  const chargeOf = (r: BulkRow): ChargeLevel => r.charge ?? (charge !== 'first' ? charge : (r.sector ?? sector) === 1 ? 'yes' : 'no');
  const [replace, setReplace] = useState(false);
  const rows = parseBulk(text, s.sectors);
  const seen = new Set(replace ? [] : config.nurses.map((n) => n.name));
  const list = rows.map((r) => { const dup = seen.has(r.name); seen.add(r.name); return { ...r, note: [r.note, dup && '같은 이름이 있음'].filter(Boolean).join(', ') }; });

  const add = () => {
    const made = rows.map((r) => newNurse({ name: r.name, title: r.title ?? title, group: r.group ?? group, sector: r.sector ?? sector, charge: chargeOf(r) }));
    edit((c) => {
      // 그룹을 나누고 있으면 목록에서 처음 나온 그룹 이름도 더한다
      if (c.settings.groups.length) for (const n of made) if (n.group && !c.settings.groups.includes(n.group)) c.settings.groups.push(n.group);
      if (replace) { c.nurses = made; c.mentors = []; c.avoids = []; c.carry = {}; } else c.nurses.push(...made);
    });
    onAdded();
    onClose();
  };

  return (
    <Dialog title="여러 명 한꺼번에 추가" onClose={onClose} wide>
      <p className="hint">한 줄에 한 명씩 이름을 붙여넣으세요. 엑셀에서 복사하면 이름, 직책, 그룹, 섹터, 차지(O/X/트레이닝) 순서로 읽습니다. 제목 줄까지 함께 복사하면 열 순서는 상관없습니다.{!s.groups.length && ' 지금은 그룹을 나누지 않아 그룹 열은 화면에 나오지 않습니다.'}</p>
      <div className="bulk">
        <textarea aria-label="이름 목록" rows={14} autoFocus value={text} placeholder={'홍길동\n김하나\n이두리'} onChange={(e) => setText(e.target.value)} />
        <div className="scroll">{list.length ? <table className="form"><thead><tr><th>이름</th><th>직책</th>{s.groups.length > 0 && <th>그룹</th>}<th>섹터</th><th>차지</th><th /></tr></thead><tbody>
          {list.map((r, i) => <tr key={i}><td>{r.name}</td><td>{r.title ?? title}</td>{s.groups.length > 0 && <td>{r.group ?? group}</td>}<td>{r.sector ?? sector}</td><td>{CHARGE[chargeOf(r)]}</td><td className="flags">{r.note}</td></tr>)}
        </tbody></table> : <p className="hint">붙여넣으면 여기에 미리 보여줍니다.</p>}</div>
      </div>
      <div className="fields">
        <Field label="목록에 없을 때 직책"><input className="short" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        {s.groups.length > 0 && <Field label="목록에 없을 때 그룹"><select value={group} onChange={(e) => setGroup(e.target.value)}><option value="">없음</option>{s.groups.map((g) => <option key={g} value={g}>{g}</option>)}</select></Field>}
        <Field label="목록에 없을 때 섹터"><select value={sector} onChange={(e) => setSector(+e.target.value)}>{s.sectors.map((x, i) => <option key={i} value={i + 1}>{x}</option>)}</select></Field>
        <Field label="목록에 없을 때 차지"><select value={charge} onChange={(e) => setCharge(e.target.value as ChargeLevel | 'first')}><option value="first">섹터 1만 가능</option>{Object.entries(CHARGE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        {config.nurses.length > 0 && <Check checked={replace} onChange={setReplace}>지금 있는 {config.nurses.length}명을 지우고 이 목록으로 바꾸기</Check>}
        <button type="button" className="primary" disabled={!rows.length} onClick={add}>{rows.length ? `${rows.length}명${replace ? '으로 바꾸기' : ' 추가'}` : '추가'}</button>
      </div>
    </Dialog>
  );
}
