import { addDays, type LocalDate } from './dates';

/** 毎日の学習予定。時刻は端末の現地時刻（浮動時刻）で書き、移動先でも同じ時刻に鳴る。 */
export function studyCalendar(o: { url: string; from: LocalDate; until: LocalDate; times: { id: string; at: string; title: string }[]; now: Date }): string {
  const d = (x: LocalDate) => x.replaceAll('-', '');
  const stamp = o.now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ev = o.times.flatMap((t) => {
    const hm = t.at.replace(':', '') + '00';
    return ['BEGIN:VEVENT', `UID:khmer45-${t.id}-${d(o.from)}@khmer-45`, `DTSTAMP:${stamp}`, `DTSTART:${d(o.from)}T${hm}`, 'DURATION:PT15M',
      `RRULE:FREQ=DAILY;UNTIL:${d(o.until < o.from ? addDays(o.from, 44) : o.until)}T235959`.replace('UNTIL:', 'UNTIL='), `SUMMARY:${t.title}`, `URL:${o.url}`, `DESCRIPTION:${o.url}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${t.title}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT'];
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Khmer 45//JA', 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR'].flatMap(fold).join('\r\n') + '\r\n';
}

/** 75オクテットを超える行を、文字の途中で切らずに折り返す。 */
function fold(line: string): string[] {
  const enc = new TextEncoder(), out: string[] = [];
  let cur = '', n = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (n + b > 73) { out.push(cur); cur = ' '; n = 1; }
    cur += ch; n += b;
  }
  return [...out, cur];
}
