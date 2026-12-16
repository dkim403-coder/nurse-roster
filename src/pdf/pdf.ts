import { jsPDF } from 'jspdf';
import type { CellInput, RowInput } from 'jspdf-autotable';
import autoTable from 'jspdf-autotable';
import { DOW, dotted, dow, range } from '../core/dates.ts';
import { holidayName } from '../core/holidays.ts';
import { isExcluded } from '../core/problem.ts';
import { cellLabel, groupOf, summarize } from '../core/summary.ts';
import type { Config, Nurse, Roster } from '../core/types.ts';

export interface PdfFonts { regular: string; bold: string } // base64 TTF

export const pdfTitle = (start: string, end: string, confirmDate: string) =>
  `${start.slice(0, 4)}년도 ${+start.slice(5, 7)} ~ ${end.slice(0, 4)}년도 ${+end.slice(5, 7)}월 근 무 표${confirmDate ? `(${confirmDate} 확정)` : ''}`;

export function longLeaveText(n: Nurse, cfg: Config): string {
  const name = (id: string) => cfg.settings.leaveTypes.find((l) => l.id === id)?.name ?? id;
  const sep = n.longLeaves.length === 1 ? ' ' : '';
  return [...n.longLeaves].sort((a, b) => a.start.localeCompare(b.start)).map((l) => `${name(l.type)}${sep}(${dotted(l.start)}-${dotted(l.end)})`).join(', ');
}

const RED: [number, number, number] = [208, 0, 0], PURPLE: [number, number, number] = [232, 224, 246], WISH: [number, number, number] = [255, 122, 122];
const PT = 0.352778; // 1pt = mm

/** 명세 14절 레이아웃. A4 가로 1페이지에 맞도록 행 높이와 글자 크기를 정한다. */
export function buildPdf(cfg: Config, roster: Roster, start: string, end: string, fonts: PdfFonts): jsPDF {
  const s = cfg.settings, days = range(start, end), T = days.length;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  for (const [style, data] of [['normal', fonts.regular], ['bold', fonts.bold]] as const) {
    doc.addFileToVFS(`NanumGothic-${style}.ttf`, data);
    doc.addFont(`NanumGothic-${style}.ttf`, 'NanumGothic', style);
  }
  const W = 297, H = 210, M = 8;
  const widthAt1 = (t: string, style = 'normal') => { doc.setFont('NanumGothic', style); doc.setFontSize(10); return doc.getTextWidth(t) / 10; };
  /** 폭 w(mm)에 한 줄로 들어가는 글자 크기 */
  const fit = (t: string, w: number, max: number, style = 'normal') => Math.max(2.5, Math.min(max, (w - 0.5) / Math.max(0.01, widthAt1(t, style))));

  const title = pdfTitle(start, end, s.pdf.confirmDate);
  doc.setFont('NanumGothic', 'bold'); doc.setFontSize(15);
  const tw = doc.getTextWidth(title);
  doc.text(title, W / 2, 13, { align: 'center' });
  doc.setLineWidth(0.35); doc.line(W / 2 - tw / 2, 14.4, W / 2 + tw / 2, 14.4);
  doc.setFontSize(9.5);
  doc.text(`▣ 부서: ${s.dept}`, M, 18.5);

  const active = cfg.nurses.filter((n) => !isExcluded(n, days)), away = cfg.nurses.filter((n) => isExcluded(n, days));
  const red = days.map((d) => dow(d) === 0 || !!holidayName(d, s.holidayOverrides));
  const leaves = s.leaveTypes.filter((l) => s.pdf.leaveColumns.includes(l.id));

  // 열 너비
  const textW = (list: string[], pt: number, min: number, max: number) => Math.min(max, Math.max(min, ...list.map((t) => widthAt1(t, 'bold') * pt + 1.6)));
  const wTitle = textW(['직책', ...cfg.nurses.map((n) => n.title)], 7, 11, 22), wName = textW(['성 명', ...cfg.nurses.map((n) => n.name)], 7, 12, 20);
  const wRemark = textW([s.pdf.remarkTitle, ...active.map((n) => n.remark)], 6.5, 13, 30);
  const tail = [...s.duties.map(() => 5.6), ...leaves.map(() => 7.5), 7.5, 12, wRemark];
  const wDay = (W - 2 * M - wTitle - wName - tail.reduce((a, b) => a + b, 0)) / T;
  const widths = [wTitle, wName, ...days.map(() => wDay), ...tail];

  // 메모 줄: 좁은 열 안에서 줄을 바꾼다
  const memoPt = Math.min(5, wDay / PT / 3.2);
  const wrap = (t: string) => {
    const lines: string[] = [];
    let line = '';
    for (const ch of t) { if (line && (widthAt1(line + ch) * memoPt > wDay - 0.3 || (ch === ' ' && line.length > 1))) { lines.push(line); line = ''; } line += ch === ' ' && !line ? '' : ch; }
    return line ? [...lines, line] : lines;
  };
  const memos = days.map((d) => wrap(s.memos[d] ?? ''));
  const memoH = Math.max(4.4, Math.max(0, ...memos.map((m) => m.length)) * memoPt * PT * 1.15 + 0.8);

  const top = 20, rows = 2 + active.length + away.length;
  const rowH = Math.min(6.4, (H - M - top - memoH) / rows);
  const pt = Math.min(8, (rowH * 0.66) / PT);

  type Style = NonNullable<Exclude<CellInput, string | number | boolean | string[] | HTMLElement | null>['styles']>;
  const cell = (content: string | number, w: number, styles: Style = {}, span: { colSpan?: number; rowSpan?: number } = {}) => {
    const text = String(content);
    return { content: text, ...span, styles: { minCellHeight: rowH * (span.rowSpan ?? 1), fontSize: fit(text, w, pt, styles.fontStyle), ...styles } as Style };
  };
  const noLine: Style = { lineWidth: 0, minCellHeight: memoH, valign: 'bottom' };
  const bold: Style = { fontStyle: 'bold' };
  const dayFill = (t: number): Style => (red[t] ? { fillColor: PURPLE } : {});
  const offAt = 2 + T + s.duties.length + leaves.length;

  const head: RowInput[] = [
    widths.map((w, i) => i === offAt ? cell(s.refOff, w, { ...noLine, ...bold }) : i === offAt + 1 ? cell(s.refHours, w, { ...noLine, ...bold, textColor: RED }) : cell('', w, noLine)),
    [cell('직책', wTitle, bold, { rowSpan: 2 }), cell('성 명', wName, bold, { rowSpan: 2 }),
      ...days.map((d, t) => cell(+d.slice(8), wDay, { ...bold, ...dayFill(t), ...(red[t] ? { textColor: RED } : {}) })),
      ...[...s.duties.map((d) => d.short), ...leaves.map((l) => l.label), 'OFF', '근무시간', s.pdf.remarkTitle].map((x, i) => cell(x, tail[i], bold, { rowSpan: 2 }))],
    days.map((d, t) => cell(DOW[dow(d)], wDay, { ...bold, ...dayFill(t), ...(red[t] ? { textColor: RED } : {}) })),
  ];
  const titleOf = (list: Nurse[], i: number) => (i > 0 && list[i - 1].title === list[i].title ? '' : list[i].title);
  const body: RowInput[] = active.map((n, i) => {
    const cells = roster[n.id] ?? [], sum = summarize(cells, s);
    return [cell(titleOf(active, i), wTitle), cell(n.name, wName),
      ...days.map((d, t) => {
        const c = cells[t]?.c ?? '', e = n.entries[d], wish = e?.wish && e.code === c;
        return cell(c ? cellLabel(c, s) + (s.pdf.showRoles && cells[t].r ? { C: '차', S: '서', T: '트' }[cells[t].r!] : '') : '', wDay, wish ? { fillColor: WISH } : dayFill(t));
      }),
      ...[...s.duties.map((d) => sum.duty[d.id] ?? 0), ...leaves.map((l) => sum.leave[l.id] ?? 0), sum.off, sum.hours, n.remark].map((x, j) => cell(x, tail[j]))];
  });
  away.forEach((n, i) => {
    const text = longLeaveText(n, cfg);
    body.push([cell(titleOf(away, i), wTitle), cell(n.name, wName), cell(text, wDay * T, {}, { colSpan: T }), ...tail.map((w) => cell('', w))]);
  });

  const thick: [number, number, number, number][] = [];
  const full = W - 2 * M;
  autoTable(doc, {
    head, body, startY: top, margin: { left: M, right: M, top: M, bottom: 0 }, tableWidth: full, theme: 'grid', pageBreak: 'avoid', rowPageBreak: 'avoid',
    styles: { font: 'NanumGothic', fontStyle: 'normal', halign: 'center', valign: 'middle', cellPadding: 0, lineWidth: 0.1, lineColor: [150, 150, 150], textColor: [0, 0, 0], overflow: 'visible' },
    headStyles: { fillColor: false as unknown as undefined, textColor: [0, 0, 0] },
    columnStyles: Object.fromEntries(widths.map((w, i) => [i, { cellWidth: w }])),
    didDrawCell: ({ section, row, column, cell: c }) => {
      const x = c.x, y = c.y, i = row.index, t = column.index - 2;
      if (section === 'head' && i === 0 && memos[t]?.length) {
        doc.setFont('NanumGothic', 'normal'); doc.setFontSize(memoPt); doc.setTextColor(0);
        const lh = memoPt * PT * 1.15;
        memos[t].forEach((line, k) => doc.text(line, x + wDay / 2, y + memoH - 0.6 - (memos[t].length - 1 - k) * lh, { align: 'center' }));
      }
      // 성명 열 오른쪽 세로선
      if (column.index === 1 && !(section === 'head' && i === 0)) thick.push([x + c.width, y, x + c.width, y + c.height]);
      // 그룹이 바뀌는 곳과 장기휴가자 시작의 가로선
      if (section === 'body' && column.index === 0 && (i === active.length || (i > 0 && i < active.length && groupOf(active[i], s) !== groupOf(active[i - 1], s)))) thick.push([M, y, M + full, y]);
    },
  });
  doc.setDrawColor(0); doc.setLineWidth(0.5); doc.setLineCap('butt');
  for (const l of thick) doc.line(...l);
  return doc;
}
