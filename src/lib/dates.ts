/** 暦日は 'YYYY-MM-DD' の文字列で扱う。端末の現地日付を学習時に確定し、後から再計算しない。 */
export type LocalDate = string;

export function localDate(d: Date): LocalDate {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const utc = (d: LocalDate) => { const [y, m, day] = d.split('-').map(Number); return Date.UTC(y!, m! - 1, day!); };
export const daysBetween = (a: LocalDate, b: LocalDate) => Math.round((utc(b) - utc(a)) / 86_400_000);
export function addDays(d: LocalDate, n: number): LocalDate {
  return new Date(utc(d) + n * 86_400_000).toISOString().slice(0, 10);
}
export function isLocalDate(s: unknown): s is LocalDate {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(utc(s)) && new Date(utc(s)).toISOString().slice(0, 10) === s;
}
export function formatJa(d: LocalDate): string {
  const [, m, day] = d.split('-').map(Number);
  return `${m}月${day}日（${'日月火水木金土'[new Date(utc(d)).getUTCDay()]}）`;
}
