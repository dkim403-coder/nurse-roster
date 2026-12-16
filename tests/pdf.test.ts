import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newNurse, sampleConfig } from '../src/core/defaults.ts';
import { generate } from '../src/engine/generate.ts';
import { buildPdf, longLeaveText, pdfTitle } from '../src/pdf/pdf.ts';

const font = (w: string) => readFileSync(new URL(`../public/fonts/NanumGothic-${w}.ttf`, import.meta.url)).toString('base64');
const fonts = { regular: font('Regular'), bold: font('Bold') };
const pages = (b: ArrayBuffer) => (Buffer.from(b).toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? []).length;

describe('PDF', () => {
  it('제목과 장기휴가 문구가 명세 예시와 같다', () => {
    expect(pdfTitle('2026-12-16', '2027-01-15', '11/26')).toBe('2026년도 12 ~ 2027년도 1월 근 무 표(11/26 확정)');
    const c = sampleConfig();
    expect(longLeaveText(c.nurses[28], c)).toBe('출산휴가 (26.11.23-27.02.20)');
    expect(longLeaveText(c.nurses[29], c)).toBe('출산휴가(26.07.10-26.10.07), 육아휴직(26.10.08-27.08.15)');
  });
  it('인원이 많아도 A4 가로 1페이지이고 한글 글꼴이 들어간다', async () => {
    const c = sampleConfig();
    c.settings.engine = { kind: 'heuristic', candidates: 1, timeLimit: 2 };
    const { roster } = await generate({ cfg: c, seed: 1 }, async () => { throw new Error('unused'); });
    const doc = buildPdf(c, roster, c.settings.start, c.settings.end, fonts), out = doc.output('arraybuffer');
    expect(doc.getNumberOfPages()).toBe(1);
    // 역할과 섹터는 PDF에 나오지 않는다: 지우고 만들어도 내용이 같다
    const plain = Object.fromEntries(Object.entries(roster).map(([id, r]) => [id, r.map(({ c }) => ({ c }))]));
    const text = (d: typeof doc) => JSON.stringify((d.internal as unknown as { pages: string[][] }).pages);
    expect(Object.values(roster).flat().some((x) => x.r === 'C' && x.s)).toBe(true);
    expect(text(buildPdf(c, plain, c.settings.start, c.settings.end, fonts))).toBe(text(doc));
    expect(pages(out)).toBe(1);
    expect([Math.round(doc.internal.pageSize.getWidth()), Math.round(doc.internal.pageSize.getHeight())]).toEqual([297, 210]);
    expect(Buffer.from(out).toString('latin1')).toContain('/FontFile2');
    if (process.env.PDF_OUT) writeFileSync(process.env.PDF_OUT, Buffer.from(out));
    c.nurses.push(...Array.from({ length: 50 }, (_, i) => newNurse({ name: `추가${i}` })));
    expect(buildPdf(c, roster, c.settings.start, c.settings.end, fonts).getNumberOfPages()).toBe(1);
  }, 30000);
});
