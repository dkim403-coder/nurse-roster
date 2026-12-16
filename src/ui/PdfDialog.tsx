import { useEffect, useState } from 'react';
import type { Config, Result } from '../core/types.ts';
import { Check, Dialog, Field } from './parts.tsx';
import type { Store } from './store.ts';

let fonts: Promise<{ regular: string; bold: string }> | null = null;
async function loadFonts() {
  const get = async (name: string) => {
    const r = await fetch(`${import.meta.env.BASE_URL}fonts/${name}`);
    if (!r.ok) throw new Error(`글꼴 파일을 읽지 못했습니다 (${r.status}).`);
    const b = new Uint8Array(await r.arrayBuffer());
    let s = '';
    for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    return btoa(s);
  };
  const [regular, bold] = await Promise.all([get('NanumGothic-Regular.ttf'), get('NanumGothic-Bold.ttf')]);
  return { regular, bold };
}

export function PdfDialog({ store, cfg, result, hard, onClose }: { store: Store; cfg: Config; result: Result; hard: number; onClose: () => void }) {
  const live = store.config.settings.pdf;
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const name = `근무표_${cfg.settings.dept || '부서'}_${result.start}_${result.end}.pdf`;
  const set = (fn: (p: typeof live) => void) => store.edit((c) => fn(c.settings.pdf));

  useEffect(() => {
    let gone = false, made = '';
    const id = setTimeout(async () => {
      try {
        const [{ buildPdf }, f] = await Promise.all([import('../pdf/pdf.ts'), (fonts ??= loadFonts())]);
        if (gone) return;
        const merged = { ...cfg, settings: { ...cfg.settings, pdf: live } };
        made = URL.createObjectURL(buildPdf(merged, result.roster, result.start, result.end, f).output('blob'));
        setUrl(made); setError('');
      } catch (e) { fonts = null; if (!gone) setError(`PDF를 만들지 못했습니다. ${(e as Error).message}`); }
    }, 250);
    return () => { gone = true; clearTimeout(id); if (made) setTimeout(() => URL.revokeObjectURL(made), 2000); };
  }, [cfg, live, result]);

  return (
    <Dialog title="PDF 출력" onClose={onClose} wide>
      <div className="fields">
        <Field label="확정일 (예: 11/26)"><input value={live.confirmDate} onChange={(e) => set((p) => { p.confirmDate = e.target.value; })} /></Field>
        <Field label="비고 열 이름"><input value={live.remarkTitle} onChange={(e) => set((p) => { p.remarkTitle = e.target.value; })} /></Field>
        <div className="set"><span className="cap">휴가 집계 열</span>{cfg.settings.leaveTypes.map((l) => <Check key={l.id} checked={live.leaveColumns.includes(l.id)} onChange={(b) => set((p) => { p.leaveColumns = cfg.settings.leaveTypes.map((x) => x.id).filter((id) => (id === l.id ? b : p.leaveColumns.includes(id))); })}>{l.label}</Check>)}</div>
        <Check checked={live.showRoles} onChange={(b) => set((p) => { p.showRoles = b; })}>차지·서브차지 표시</Check>
        {url && <a className="button primary" href={url} download={name}>PDF 내려받기</a>}
      </div>
      {hard > 0 && <p className="warn">이 근무표는 Hard 제약을 {hard}건 어기고 있습니다.</p>}
      {error ? <p className="error">{error}</p> : url ? <iframe title="PDF 미리보기" src={url} /> : <p className="hint">PDF를 만드는 중입니다.</p>}
    </Dialog>
  );
}
