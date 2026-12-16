import type { ChargeLevel } from './types.ts';

/** 붙여넣은 이름 목록(한 줄에 한 명, 엑셀 여러 열 가능)을 근무자 정보로 읽는다. */
export interface BulkRow { name: string; title?: string; group?: string; sector?: number; charge?: ChargeLevel; note?: string }

type Key = 'name' | 'title' | 'group' | 'sector' | 'charge';
const HEADS: [Key, RegExp][] = [
  ['name', /^(이름|성명|근무자)$/], ['title', /^(직책|직급|직위)$/], ['group', /^(그룹|팀|조|그룹\(팀\))$/], ['sector', /^(본래)?(섹터|구역)$/], ['charge', /^(차지|책임)(가능|여부|가능여부)?$/],
];
const ORDER: Key[] = ['name', 'title', 'group', 'sector', 'charge'];
const YES = /^(o|○|◯|v|✓|✔|y|yes|예|네|가능|차지|1|true)$/i;

const TRAIN = /^(트레이닝|트|교육중|t|training)$/i;

export function parseBulk(text: string, sectors: string[]): BulkRow[] {
  let rows = text.split(/\r?\n/).map((l) => l.split(/\t|,/).map((c) => c.trim())).filter((r) => r.some(Boolean));
  if (!rows.length) return [];
  let keys: (Key | null)[] = ORDER;
  const head = rows[0].map((c) => HEADS.find(([, re]) => re.test(c.replace(/\s/g, '')))?.[0] ?? null);
  if (head.includes('name')) { keys = head; rows = rows.slice(1); }
  // 제목 줄이 없고 첫 열이 모두 번호면 번호 열로 보고 버린다
  else if (rows.every((r) => r.length > 1 && /^\d+[.)]?$/.test(r[0]))) rows = rows.map((r) => r.slice(1));

  // 차지 열에 표시가 하나라도 있으면 빈칸은 '불가'라는 뜻이다
  const ci = keys.indexOf('charge'), marksCharge = ci >= 0 && rows.some((r) => r[ci]);

  return rows.flatMap((r) => {
    const get = (k: Key) => { const i = keys.indexOf(k); return i < 0 ? '' : r[i] ?? ''; };
    const name = get('name').replace(/^\d+[.)]\s*/, '');
    if (!name) return [];
    const out: BulkRow = { name };
    if (get('title')) out.title = get('title');
    if (get('group')) out.group = get('group');
    if (marksCharge) out.charge = YES.test(get('charge')) ? 'yes' : TRAIN.test(get('charge')) ? 'train' : 'no';
    const s = get('sector');
    if (s) {
      const byName = sectors.findIndex((x) => x.replace(/\s/g, '') === s.replace(/\s/g, '')) + 1;
      const k = byName || +(s.match(/^(?:섹터)?\s*(\d+)$/)?.[1] ?? 0);
      if (k >= 1 && k <= sectors.length) out.sector = k; else out.note = `섹터 '${s}'이(가) 없어 기본값 사용`;
    }
    return [out];
  });
}
