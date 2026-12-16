import type { ReactNode } from 'react';
import { LABEL } from '../core/evaluate.ts';
import type { ItemWeightKey, Mode, RuleKey } from '../core/types.ts';
import { OFF } from '../core/types.ts';
import { ModePick, Num, Section } from './parts.tsx';
import type { Store } from './store.ts';

const ALL = ['hard', 'soft', 'off'] as const, SOFT = ['soft', 'off'] as const;

export function RulesTab({ store }: { store: Store }) {
  const { config, edit } = store, s = config.settings, k = s.constraints;
  const codes = [...s.duties.map((d) => [d.id, d.short]), [OFF, OFF]];
  const pick = (v: string, set: (v: string) => void, label: string, list = codes) =>
    <select aria-label={label} value={v} onChange={(e) => set(e.target.value)}>{list.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>;

  const Row = ({ id, modes = ALL, desc, children }: { id: RuleKey; modes?: readonly Mode[]; desc: string; children?: ReactNode }) => {
    const r = k.rules[id];
    return <tr className={r.mode === 'off' ? 'dim' : ''}>
      <th scope="row">{LABEL[id]}<small>{desc}</small></th>
      <td>{children}</td>
      <td><ModePick label={`${LABEL[id]} 방식`} value={r.mode} options={modes} onChange={(m) => edit((c) => { c.settings.constraints.rules[id].mode = m; })} /></td>
      <td>{r.mode === 'soft' ? <Num label={`${LABEL[id]} 가중치`} value={r.weight} onChange={(v) => edit((c) => { c.settings.constraints.rules[id].weight = v!; })} /> : <span className="muted">-</span>}</td>
    </tr>;
  };
  const Item = ({ id, desc }: { id: ItemWeightKey; desc: string }) => <tr>
    <th scope="row">{LABEL[id]}<small>{desc}</small></th><td /><td><span className="muted">항목마다 지정</span></td>
    <td><Num label={`${LABEL[id]} 가중치`} value={k.weights[id]} onChange={(v) => edit((c) => { c.settings.constraints.weights[id] = v!; })} /></td>
  </tr>;
  const table = (body: ReactNode) => <div className="scroll"><table className="rules"><thead><tr><th>제약</th><th>기준값</th><th>방식</th><th>가중치</th></tr></thead><tbody>{body}</tbody></table></div>;

  return (
    <>
      <p className="lead">Hard는 하나라도 어기면 결과로 인정하지 않습니다. Soft는 어길 때마다 가중치만큼 벌점이 쌓이고, 총점이 가장 낮은 근무표를 찾습니다.</p>
      <Section title="인원과 배치">{table(<>
        {Row({ id: 'staffing', desc: '듀티별 최소·최대 인원. 최대를 비우면 기본 인원이 상한' })}
        {Row({ id: 'staffBase', modes: SOFT, desc: '기본 인원보다 적거나 많은 사람 수만큼 벌점' })}
        {Row({ id: 'sectorNeed', desc: '섹터마다 필요한 인원을 채움' })}
        {Row({ id: 'sectorEven', modes: SOFT, desc: '같은 듀티의 섹터 인원을 날마다 일정하게 유지. 평소 인원은 기본 인원과 섹터별 근무자 수로 자동 계산' })}
        {Row({ id: 'crewEven', modes: SOFT, desc: '차지 가능자, 섹터 1, 섹터 2…에서 근무마다 비슷한 수가 나오게 함. 알맞은 수는 사람 수로 자동 계산' })}
        {Row({ id: 'subSeat', modes: SOFT, desc: '차지 다음 서브 자리를 차지 가능자나 섹터 1 사람이 맡음. 모자란 사람 수만큼 벌점' })}
        {Row({ id: 'chiefMax', modes: SOFT, desc: '차지 가능자가 한 근무에 겹쳐 3번 자리까지 내려가지 않게 함. 차지와 서브를 넘는 사람 수만큼 벌점' })}
        {Row({ id: 'charge', desc: '인원·섹터에서 정한 차지 인원을 채움' })}
        {Row({ id: 'trainee', desc: '한 듀티에 차지 트레이닝은 1명까지' })}
        {Row({ id: 'noviceMax', desc: '막 독립한 사람이 한 듀티에 몰리지 않게 함', children: <><Num label="듀티당 독립 초기 인원" min={1} max={9} value={k.novicePerDuty} onChange={(v) => edit((c) => { c.settings.constraints.novicePerDuty = v!; })} /> 명까지</> })}
        {Row({ id: 'noviceOver', modes: SOFT, desc: '독립 초기인 사람이 있을 때만 최대 인원을 넘길 수 있고, 기본 인원을 넘길 때마다 벌점', children: <><Num label="초과 허용 인원" max={9} value={k.noviceExtra} onChange={(v) => edit((c) => { c.settings.constraints.noviceExtra = v!; })} /> 명까지 초과</> })}
        {Row({ id: 'sectorCover', modes: SOFT, desc: '본래 섹터 대신 하위 섹터에 배치' })}
        {Row({ id: 'sectorException', modes: SOFT, desc: '예외 섹터에 배치. 우선순위 n번째는 n배 벌점' })}
        {Item({ id: 'mentor', desc: '신규가 일하는 날 선임이 같은 듀티' })}
        <tr><th scope="row">프리셉터 동행<small>프리셉터 기간에 같은 근무</small></th><td /><td><span className="muted">항목마다 지정</span></td><td><span className="muted">동반 지정과 같음</span></td></tr>
        {Item({ id: 'avoid', desc: '기피 쌍이 같은 듀티에 배치됨' })}
      </>)}</Section>
      <Section title="연속 근무와 전환">{table(<>
        {Row({ id: 'maxConsecDuty', desc: '0은 제한 없음', children: <div className="set">{s.duties.map((d) => <label key={d.id}>{d.short} <Num label={`${d.name} 최대 연속`} max={31} value={k.maxConsecDuty[d.id] ?? 0} onChange={(v) => edit((c) => { c.settings.constraints.maxConsecDuty[d.id] = v!; })} />일</label>)}</div> })}
        {Row({ id: 'maxConsecTotal', desc: '듀티와 상관없이 오프 없이 일하는 최대 일수. 0은 제한 없음', children: <><Num label="복합 최대 연속" max={31} value={k.maxConsecTotal} onChange={(v) => edit((c) => { c.settings.constraints.maxConsecTotal = v!; })} /> 일</> })}
        {Row({ id: 'transition', desc: '다음 날 이어질 수 없는 듀티', children: <div className="set">
          {k.forbiddenTransitions.map((f, i) => <span className="tag" key={i}>
            {pick(f.from, (v) => edit((c) => { c.settings.constraints.forbiddenTransitions[i].from = v; }), '앞 듀티', codes.slice(0, -1))} → {pick(f.to, (v) => edit((c) => { c.settings.constraints.forbiddenTransitions[i].to = v; }), '다음 날 듀티', codes.slice(0, -1))}
            <button type="button" className="x" aria-label="전환 삭제" onClick={() => edit((c) => { c.settings.constraints.forbiddenTransitions.splice(i, 1); })}>×</button></span>)}
          <button type="button" onClick={() => edit((c) => { c.settings.constraints.forbiddenTransitions.push({ from: 'N', to: 'D' }); })}>추가</button></div> })}
        {Row({ id: 'minRest', desc: '앞 듀티 종료부터 다음 듀티 시작까지', children: <><Num label="최소 휴식시간" max={72} value={k.minRestHours} onChange={(v) => edit((c) => { c.settings.constraints.minRestHours = v!; })} /> 시간</> })}
        {Row({ id: 'nightOff', desc: '나이트가 끝나면 이어서 쉬는 날 (휴가 포함)', children: <><Num label="나이트 후 오프" max={7} value={k.nightOffDays} onChange={(v) => edit((c) => { c.settings.constraints.nightOffDays = v!; })} /> 일 이상</> })}
        {Row({ id: 'pattern', modes: SOFT, desc: '피하고 싶은 연속 패턴. OFF에는 휴가도 포함', children: <div className="set">
          {k.patterns.map((p, i) => <span className="tag" key={i}>
            {p.map((x, j) => <span key={j}>{j > 0 && '-'}{pick(x, (v) => edit((c) => { c.settings.constraints.patterns[i][j] = v; }), `패턴 ${i + 1}의 ${j + 1}번째`)}</span>)}
            {p.length < 6 && <button type="button" className="x" aria-label="칸 늘리기" title="칸 늘리기" onClick={() => edit((c) => { c.settings.constraints.patterns[i].push(OFF); })}>+</button>}
            {p.length > 2 && <button type="button" className="x" aria-label="칸 줄이기" title="칸 줄이기" onClick={() => edit((c) => { c.settings.constraints.patterns[i].pop(); })}>−</button>}
            <button type="button" className="x" aria-label="패턴 삭제" onClick={() => edit((c) => { c.settings.constraints.patterns.splice(i, 1); })}>×</button></span>)}
          <button type="button" onClick={() => edit((c) => { c.settings.constraints.patterns.push(['D', OFF, 'N']); })}>추가</button></div> })}
      </>)}</Section>
      <Section title="오프와 근무일수">{table(<>
        {Item({ id: 'wish', desc: '희망한 날에 근무. 근무자나 날짜마다 Hard/Soft' })}
        <tr><th scope="row">희망 오프 상한<small>1인당 기간 내 최대 개수</small></th><td><Num label="희망 오프 상한" max={92} value={k.wishOffCap} onChange={(v) => edit((c) => { c.settings.constraints.wishOffCap = v!; })} /> 개</td><td><span className="muted">입력 제한</span></td><td><span className="muted">-</span></td></tr>
        {Item({ id: 'weekly', desc: '근무자별 주간 오프·듀티 갯수' })}
        {Row({ id: 'workdays', desc: '근무자별 최소·최대 근무일수' })}
        {Row({ id: 'offGoal', modes: SOFT, desc: `사람마다 OFF를 기준 ${s.refOff}개에 맞춤. 다른 만큼 벌점` })}
        {Row({ id: 'offEven', modes: SOFT, desc: '섹터와 상관없이 모든 사람의 OFF를 고르게. 인원으로 계산한 평균에서 벗어난 만큼 벌점' })}
        {Row({ id: 'fairOff', modes: SOFT, desc: '같은 섹터에서 OFF 최다와 최소의 차이가 1을 넘는 만큼 벌점' })}
        {Row({ id: 'offGap', desc: '같은 섹터에서 OFF 차이를 이 안으로 제한', children: <><Num label="섹터 내 OFF 최대 차이" min={1} max={31} value={k.offGap} onChange={(v) => edit((c) => { c.settings.constraints.offGap = v!; })} /> 개까지</> })}
        {Row({ id: 'noviceOff', desc: '독립 초기인 사람의 근무를 기준 OFF 수에 맞춤. 기준 근무시간은 넘기지 않음' })}
      </>)}</Section>
      <Section title="공정성" hint="모든 기본 듀티를 하는 근무자끼리 최다와 최소의 차이가 1을 넘는 만큼 벌점을 줍니다. 파트타임, 휴가로 기간의 30% 이상 비우는 사람, '공정성 비교 제외'로 표시한 사람은 빠집니다. 나이트 비교에서는 듀티 선호를 정한 사람도 빠집니다.">{table(<>
        {Row({ id: 'dutyMix', desc: '한 사람의 듀티 수를 균일 또는 선호 설정에 맞춤. 1개 차이까지는 벌점 없음' })}
        {Row({ id: 'fairNight', modes: SOFT, desc: '나이트 근무 수' })}
        {Row({ id: 'fairWeekend', modes: SOFT, desc: '토·일 근무 수' })}
        {Row({ id: 'fairHoliday', modes: SOFT, desc: '공휴일 근무 수' })}
      </>)}</Section>
    </>
  );
}
