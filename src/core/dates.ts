export const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const p2 = (n: number) => String(n).padStart(2, '0');
const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));

export const fmt = (t: number) => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
};
export const addDays = (d: string, n: number) => fmt(utc(d) + n * 86400000);
export const diffDays = (a: string, b: string) => Math.round((utc(b) - utc(a)) / 86400000);
export const dow = (d: string) => new Date(utc(d)).getUTCDay();
export const range = (a: string, b: string) => {
  const n = diffDays(a, b);
  return n < 0 || Number.isNaN(n) ? [] : Array.from({ length: n + 1 }, (_, i) => addDays(a, i));
};
/** 12/16(수) */
export const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}(${DOW[dow(d)]})`;
/** 26.11.23 */
export const dotted = (d: string) => `${d.slice(2, 4)}.${d.slice(5, 7)}.${d.slice(8, 10)}`;
export const isDate = (d: unknown): d is string =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && fmt(utc(d)) === d;
export const minutes = (hm: string) => +hm.slice(0, 2) * 60 + +hm.slice(3, 5);
