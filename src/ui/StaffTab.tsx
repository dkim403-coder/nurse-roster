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
  return (
    <>
      <Section title="섹터" hint="번호가 작을수록 상위 섹터입니다. 상위 섹터 담당자는 하위 섹터를 모두 커버할 수 있고, 반대는 예외 섹터로 지정한 경우에만 됩니다.">
        <div className="fields">
          <Field label="섹터 개수"><Num label="섹터 개수" min={1} max={9} value={K} onChange={(v) => resize(v!)} /></Field>
          {s.sectors.map((x, i) => <Field key={i} label={`섹터 ${i + 1} 이름`}><input value={x} onChange={(e) => edit((c) => { c.settings.sectors[i] = e.target.value; })} /></Field>)}
        </div>
      </Section>
      <Section title="듀티별 인원과 섹터별 필요 인원" hint="섹터 인원은 최소 필요 인원입니다. 남는 인원은 본래 섹터에 배치됩니다. 주말과 겹친 공휴일은 공휴일 기준을 씁니다.">
        <div className="scroll"><table className="form"><thead>
          <tr><th>듀티</th><th>날짜</th><th>최소</th><th>최대</th>{s.sectors.map((x, i) => <th key={i}>{x}</th>)}<th>섹터 합</th></tr>
        </thead><tbody>
          {s.duties.filter((d) => !d.custom).map((d) => TYPES.map(([ty, label], j) => {
            const n = s.needs[d.id][ty], sum = n.sectors.reduce((a, b) => a + b, 0);
            return <tr key={d.id + ty} className={j === 0 ? 'first' : ''}>
              {j === 0 && <th rowSpan={3} scope="rowgroup"><i className="chip" style={{ background: d.color }}>{d.short}</i> {d.name}</th>}
              <td>{label}</td>
              <td><Num label={`${d.name} ${label} 최소`} max={99} bad={n.min > n.max} value={n.min} onChange={(v) => edit((c) => { c.settings.needs[d.id][ty].min = v!; })} /></td>
              <td><Num label={`${d.name} ${label} 최대`} max={99} bad={n.min > n.max} value={n.max} onChange={(v) => edit((c) => { c.settings.needs[d.id][ty].max = v!; })} /></td>
              {s.sectors.map((x, i) => <td key={i}><Num label={`${d.name} ${label} ${x}`} max={99} value={n.sectors[i] ?? 0} onChange={(v) => edit((c) => { c.settings.needs[d.id][ty].sectors[i] = v!; })} /></td>)}
              <td className={sum > n.max ? 'over' : ''}>{sum}{sum > n.max && ' (최대 초과)'}</td>
            </tr>;
          }))}
        </tbody></table></div>
      </Section>
    </>
  );
}
