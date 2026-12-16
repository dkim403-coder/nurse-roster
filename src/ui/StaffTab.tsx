import { useMemo } from 'react';
import { range } from '../core/dates.ts';
import { cap, compile } from '../core/problem.ts';
import type { DayType } from '../core/types.ts';
import { Field, Num, Section } from './parts.tsx';
import type { Store } from './store.ts';

const TYPES: [DayType, string][] = [['weekday', '평일'], ['weekend', '주말'], ['holiday', '공휴일']];

export function StaffTab({ store }: { store: Store }) {
  const { config, edit } = store, s = config.settings, K = s.sectors.length;
  const resize = (k: number) => edit((c) => {
    const t = c.settings;
    t.sectors = Array.from({ length: k }, (_, i) => t.sectors[i] ?? `섹터 ${i + 1}`);
    for (const n of Object.values(t.needs)) for (const [ty] of TYPES) n[ty].sectors = t.sectors.map((_, i) => n[ty].sectors[i] ?? 0);
    for (const n of c.nurses) { n.sector = Math.min(n.sector, k); n.exceptions = n.exceptions.filter((x) => x < n.sector); }
  });
  const plan = useMemo(() => { const n = range(s.start, s.end).length; return n > 0 && n <= 92 ? compile(config) : null; }, [config]);
  const offs = plan?.sectorOff ?? [], seats = plan?.upper.want.flat().filter(Boolean) ?? [], ideal = seats.reduce((a, b) => a + b, 0) / Math.max(1, seats.length);
  const known = offs.flatMap((x, i) => (x == null ? [] : [{ x, i }])).sort((a, b) => a.x - b.x), low = known[0], high = known[known.length - 1];
  return (
    <>
      <Section title="섹터" hint="자리 순서는 차지, 섹터 1(서브차지), 섹터 2 순입니다. 번호가 작을수록 상위 섹터입니다. 상위 섹터 담당자는 하위 섹터를 모두 커버할 수 있고, 반대는 예외 섹터로 지정한 경우에만 됩니다.">
        <div className="fields">
          <Field label="섹터 개수"><Num label="섹터 개수" min={1} max={9} value={K} onChange={(v) => resize(v!)} /></Field>
          {s.sectors.map((x, i) => <Field key={i} label={`섹터 ${i + 1} 이름`}><input value={x} onChange={(e) => edit((c) => { c.settings.sectors[i] = e.target.value; })} /></Field>)}
          <Field label="차지 자리"><select value={s.chargeSeat} onChange={(e) => edit((c) => { c.settings.chargeSeat = e.target.value as typeof s.chargeSeat; })}><option value="separate">별도 자리 (섹터를 맡지 않음)</option><option value="shared">섹터 겸임 (차지도 섹터를 맡음)</option></select></Field>
        </div>
      </Section>
      <Section title="듀티별 인원과 섹터별 필요 인원" hint="평소에는 기본 인원으로 맞춥니다. 근무표가 나오지 않을 때만 최소 인원까지 줄이고, 최대를 적었으면 그만큼까지 늘립니다. 최대를 비우면 기본 인원을 넘기지 않습니다. 차지는 꼭 있어야 하는 차지 인원이고, 0이면 차지를 두지 않습니다. 차지는 근무자 목록에서 가장 위에 있는 차지 가능자가 맡습니다. 섹터 인원은 최소 필요 인원입니다. 남는 인원은 본래 섹터에 배치됩니다. 주말과 겹친 공휴일은 공휴일 기준을 씁니다.">
        <div className="scroll"><table className="form"><thead>
          <tr><th>듀티</th><th>날짜</th><th>최소</th><th>기본</th><th>최대</th><th>차지</th>{s.sectors.map((x, i) => <th key={i}>{x}</th>)}<th>필요 합계</th></tr>
        </thead><tbody>
          {s.duties.filter((d) => !d.custom).map((d) => TYPES.map(([ty, label], j) => {
            const n = s.needs[d.id][ty], sum = n.sectors.reduce((a, b) => a + b, 0) + (s.chargeSeat === 'separate' ? n.charge : 0);
            return <tr key={d.id + ty} className={j === 0 ? 'first' : ''}>
              {j === 0 && <th rowSpan={3} scope="rowgroup"><i className="chip" style={{ background: d.color }}>{d.short}</i> {d.name}</th>}
              <td>{label}</td>
              <td><Num label={`${d.name} ${label} 최소`} max={99} bad={n.min > n.base} value={n.min} onChange={(v) => edit((c) => { c.settings.needs[d.id][ty].min = v!; })} /></td>
              <td><Num label={`${d.name} ${label} 기본`} max={99} bad={n.min > n.base || (n.max != null && n.base > n.max)} value={n.base} onChange={(v) => edit((c) => { c.settings.needs[d.id][ty].base = v!; })} /></td>
              <td><Num label={`${d.name} ${label} 최대`} max={99} empty="없음" bad={n.max != null && n.base > n.max} value={n.max} onChange={(v) => edit((c) => { c.settings.needs[d.id][ty].max = v; })} /></td>
              <td><Num label={`${d.name} ${label} 차지`} max={9} value={n.charge} onChange={(v) => edit((c) => { c.settings.needs[d.id][ty].charge = v!; })} /></td>
              {s.sectors.map((x, i) => <td key={i}><Num label={`${d.name} ${label} ${x}`} max={99} value={n.sectors[i] ?? 0} onChange={(v) => edit((c) => { c.settings.needs[d.id][ty].sectors[i] = v!; })} /></td>)}
              <td className={sum > cap(n) ? 'over' : ''}>{sum}{sum > cap(n) && ` (${n.max == null ? '기본' : '최대'} 초과)`}</td>
            </tr>;
          }))}
        </tbody></table></div>
        {known.length > 1 && <p className="hint">지금 설정에서 한 사람의 예상 OFF: {known.slice().sort((a, b) => a.i - b.i).map(({ x, i }) => `${s.sectors[i]} 약 ${x.toFixed(1)}개`).join(', ')}</p>}
        {known.length > 1 && high.x - low.x > 1.5 && <p className="warn">{s.sectors[low.i]}의 OFF가 {s.sectors[high.i]}보다 약 {(high.x - low.x).toFixed(1)}개 적게 나옵니다. {s.sectors[low.i]}에 필요한 자리가 근무자 수에 비해 많고, 하위 섹터 사람은 그 자리를 대신할 수 없기 때문입니다. {s.sectors[low.i]}의 필요 인원을 줄이거나, 하위 섹터 근무자에게 예외 섹터를 지정하면 차이가 줄어듭니다.</p>}
        {plan && seats.length > 0 && plan.upper.chiefs > ideal + 0.05 && <p className="warn">차지 가능자(트레이닝 포함)가 근무마다 평균 {plan.upper.chiefs.toFixed(1)}명이라 차지와 서브 {ideal.toFixed(ideal % 1 ? 1 : 0)}자리보다 많습니다. 그래서 차지 가능자가 3번 아래 자리로 가는 날이 생깁니다. 차지를 실제로 보지 않는 사람은 근무자 관리에서 차지를 '불가'로 바꾸면 줄어듭니다.</p>}
        {plan && plan.upper.mean < ideal - 0.05 && <p className="warn">차지와 서브를 볼 사람(차지 가능자와 {s.sectors[0]})이 근무마다 평균 {plan.upper.mean.toFixed(1)}명이라, 필요한 {ideal.toFixed(ideal % 1 ? 1 : 0)}명보다 적습니다. 그래서 {s.sectors[1]} 이하 사람이 서브를 보는 날이 생깁니다. {s.sectors[0]} 근무자를 늘리거나, 서브를 볼 수 있는 사람에게 예외 섹터로 {s.sectors[0]}을 지정하면 줄어듭니다.</p>}
      </Section>
    </>
  );
}
