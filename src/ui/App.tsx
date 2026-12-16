import { useCallback, useRef, useState } from 'react';
import { md } from '../core/dates.ts';
import { starterConfig } from '../core/defaults.ts';
import type { Config, Result } from '../core/types.ts';
import type { GenerateOutput } from '../engine/generate.ts';
import { BasicTab } from './BasicTab.tsx';
import { NurseTab } from './NurseTab.tsx';
import type { GenState } from './ResultTab.tsx';
import { ResultTab, configOf } from './ResultTab.tsx';
import { RulesTab } from './RulesTab.tsx';
import { StaffTab } from './StaffTab.tsx';
import { FileButton } from './parts.tsx';
import { clearBackup, download, parseAppData, useStore } from './store.ts';
import { useGenerator } from './useGenerator.ts';

const TABS = ['기본 설정', '인원·섹터', '근무자 관리', '제약·가중치', '생성 결과'];

export function App() {
  const store = useStore(), { config, setResults } = store, s = config.settings;
  const [tab, setTab] = useState(() => Math.max(0, TABS.indexOf(decodeURIComponent(location.hash.slice(1)))));
  const [error, setError] = useState('');
  const [failures, setFailures] = useState<GenState['failures']>([]);
  const batch = useRef<{ id: string; cfg: Config; first: boolean }>(null);

  // 생성은 탭을 옮겨도 이어지도록 여기서 관리한다
  const onResult = useCallback((n: number, out: GenerateOutput) => {
    const b = batch.current!;
    if (!out.ok) { setFailures((f) => [...f, out]); return; }
    const r: Result = { id: crypto.randomUUID(), name: `후보 ${n + 1}`, createdAt: new Date().toISOString(), batch: b.id, kept: false, start: b.cfg.settings.start, end: b.cfg.settings.end, roster: out.roster, engineNote: out.note, snapshot: b.cfg };
    const first = b.first;
    b.first = false;
    setResults((d) => {
      // 새 후보가 나온 뒤에야 보관하지 않은 이전 후보를 지운다
      const keep = first ? d.results.filter((x) => x.kept) : d.results;
      const results = [...keep, r].sort((x, y) => (x.batch === y.batch && x.batch === b.id ? x.name.localeCompare(y.name, 'ko', { numeric: true }) : 0));
      return { results, currentId: first ? r.id : d.currentId };
    });
  }, [setResults]);
  const gen = useGenerator(onResult);
  const generate = () => {
    const cfg = structuredClone(config), cur = store.current;
    const locks = cur && configOf(cur, config) === config ? structuredClone(cur.roster) : undefined;
    batch.current = { id: crypto.randomUUID(), cfg, first: true };
    setFailures([]);
    gen.start(cfg, locks, s.engine.candidates);
  };

  const go = (i: number) => { setTab(i); history.replaceState(null, '', `#${TABS[i]}`); };
  return (
    <>
      <header className="top">
        <div><h1>{s.dept || '부서 미입력'} 근무표</h1><p>{md(s.start)} ~ {md(s.end)}, {s.shiftMode}교대, {config.nurses.length}명</p></div>
        <div className="actions">
          <button type="button" onClick={() => download(`근무표-데이터_${s.start}.json`, JSON.stringify(store.data))}>전체 내보내기</button>
          <FileButton onText={(t) => {
            try { const d = parseAppData(JSON.parse(t)); if (confirm('지금 설정과 결과를 불러온 파일의 내용으로 바꿀까요?')) { gen.stop(); store.replace(d); setFailures([]); } setError(''); }
            catch (e) { setError(e instanceof SyntaxError ? 'JSON 파일이 아닙니다.' : (e as Error).message); }
          }}>전체 불러오기</FileButton>
          <button type="button" className="quiet" onClick={() => { if (confirm('지금 설정과 결과를 모두 지우고 처음 상태로 되돌릴까요?')) { gen.stop(); setFailures([]); clearBackup(); store.replace({ version: 1, config: starterConfig(), results: [], currentId: null }); } }}>처음 상태로 초기화</button>
        </div>
      </header>
      <nav className="tabs" aria-label="화면">{TABS.map((t, i) => <button type="button" key={t} className={i === tab ? 'on' : ''} aria-current={i === tab ? 'page' : undefined} onClick={() => go(i)}>{t}{i === 4 && gen.running && <i className="spin" aria-label="생성 중" />}</button>)}</nav>
      {(error || store.saveError) && <p className="error bar" role="alert">{error || store.saveError}</p>}
      <main>
        {tab === 0 && <BasicTab store={store} />}
        {tab === 1 && <StaffTab store={store} />}
        {tab === 2 && <NurseTab store={store} />}
        {tab === 3 && <RulesTab store={store} />}
        {tab === 4 && <ResultTab store={store} gs={{ gen, failures, generate }} />}
      </main>
      <footer className="foot">
        <p><b>이용 안내</b> 자동으로 만든 근무표는 참고용입니다. 실제로 쓰기 전에 인원, 근무시간, 휴가가 맞는지와 근로기준법, 병원 규정에 맞는지 직접 확인하세요. 이 앱은 결과의 정확성을 보장하지 않으며, 사용해서 생긴 문제에 책임지지 않습니다.</p>
        <p><b>자료 저장</b> 입력한 이름과 근무표는 지금 쓰는 브라우저에만 저장되고 서버로 보내지 않습니다. 브라우저 기록을 지우면 함께 사라질 수 있으니 '전체 내보내기'로 따로 보관하세요. 여럿이 쓰는 컴퓨터에서는 다 쓴 뒤 '처음 상태로 초기화'를 눌러 지우세요.</p>
        <p><a href="./licenses.txt" target="_blank" rel="noreferrer">오픈소스 라이선스</a></p>
      </footer>
    </>
  );
}
