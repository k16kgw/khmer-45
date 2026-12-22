import { describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/lib/dates';
import { overdueDays } from '../../src/lib/srs';
import { at, Learner } from './helpers';

describe('復習', () => {
  it('苦手にした表現は翌日に先頭で出て、当日は繰り返さない', () => {
    const l = new Learner(); const d1 = at('2027-01-04'); l.lesson(1, d1); l.mark('km-0003', d1); l.rate('km-0003', 1, d1); l.rate('km-0001', 4, d1);
    const next = l.queue(at('2027-01-05'));
    expect(next[0]!.id).toBe('km-0003'); expect(next.map((x) => x.id)).not.toContain('km-0001');
    expect(l.queue(d1).map((x) => x.id)).not.toContain('km-0003');
  });
  it('聞き流しでは発話の成績が上がらない', () => {
    const l = new Learner(); for (let i = 0; i < 10; i++) l.heard('km-0003', at(addDays('2027-01-04', i)));
    expect(l.d.cards).toHaveLength(0); expect(l.d.reviews).toHaveLength(0);
    l.rate('km-0003', 3, at('2027-01-14'), 'commute', 'listen');
    expect(l.d.cards.map((c) => c.id)).toEqual(['km-0003:listen']);
  });
  it('未評価は正解扱いせず、翌日以降の候補に残る', () => {
    const l = new Learner(); l.lesson(1, at('2027-01-04'));
    expect(l.d.cards).toHaveLength(0);
    expect(l.queue(at('2027-01-05')).every((x) => x.reason === 'unrated')).toBe(true);
    expect(l.queue(at('2027-01-05')).map((x) => x.id)).toContain('km-0001');
  });
  it('同じセッションで評価し直しても二重に進まない', () => {
    const a = new Learner(), b = new Learner(), now = at('2027-01-04');
    a.rate('km-0001', 3, now, 's'); b.rate('km-0001', 1, now, 's'); b.rate('km-0001', 3, now, 's'); b.rate('km-0001', 3, at('2027-01-04', '09:30'), 's');
    expect(b.d.reviews).toHaveLength(1); expect(b.d.cards[0]!.card).toEqual(a.d.cards[0]!.card); expect(b.d.cards[0]!.card.reps).toBe(1);
  });
  it('「もう一度」でも次は翌日以降になり、「できた」は間隔が延びる', () => {
    const l = new Learner(); let now = at('2027-01-04');
    expect(overdueDays(l.rate('km-0001', 1, now).card, '2027-01-04')).toBeLessThan(0);
    let gap = 0;
    for (let i = 0; i < 4; i++) { const c = l.rate('km-0003', 3, now).card; const g = -overdueDays(c, localDate(now)); expect(g).toBeGreaterThanOrEqual(gap); gap = g; now = new Date(c.due); }
  });
  it('3日休んだ後も、時間枠を超えて課さない', () => {
    const l = new Learner(); for (let d = 1; d <= 20; d++) l.lesson(d, at(addDays('2027-01-04', d - 1)));
    const now = at('2027-01-27'), q = l.queue(now); expect(q.length).toBeGreaterThan(60);
    const p = l.build(now).lesson(21, 15); expect(p.estimate).toBeLessThanOrEqual(16 * 60);
    expect(l.build(now).short('five', 20).estimate).toBeLessThanOrEqual(5.5 * 60);
  });
  it('未習の表現は復習に出さない', () => { const l = new Learner(); l.lesson(1, at('2027-01-04')); for (const r of l.queue(at('2027-01-10'))) expect(Number(r.id.slice(3))).toBeLessThanOrEqual(5); });
});
