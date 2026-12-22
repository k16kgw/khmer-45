import { describe, expect, it } from 'vitest';
import { content } from '../../src/lib/content';
import { addDays, daysBetween, localDate } from '../../src/lib/dates';
import { prerequisites, route, todayPlan } from '../../src/lib/planner';
import { at, Learner } from './helpers';

const plan = (l: Learner, d: string) => todayPlan(content, l.d, at(d));

describe('日程', () => {
  it('渡航日が未入力なら、初回学習日の45日後を仮の日とする', () => {
    const l = new Learner({ travelDate: null });
    expect(plan(l, '2027-01-04').travel).toEqual({ date: '2027-02-18', provisional: true, daysLeft: 45 });
  });
  it('日付境界は端末の現地日付で決まり、過去の学習日は変わらない', () => {
    expect(localDate(at('2027-01-04', '23:59'))).toBe('2027-01-04'); expect(localDate(at('2027-01-05', '00:00'))).toBe('2027-01-05');
    const l = new Learner(); l.lesson(1, at('2027-01-04', '23:58'));
    expect(plan(l, '2027-01-04').finishedToday).toEqual([1]);
    expect(todayPlan(content, l.d, at('2027-01-05', '00:01')).finishedToday).toEqual([]);
    expect(l.d.lessons[0]!.localDate).toBe('2027-01-04');
    expect(daysBetween('2027-02-27', '2027-03-01')).toBe(2); expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
  });
  it('翌日は次の課、3日休んでも続きの課から', () => {
    const l = new Learner(); l.lesson(1, at('2027-01-04'));
    expect(plan(l, '2027-01-05').next).toBe(2);
    expect(plan(l, '2027-01-08').next).toBe(2);
    expect(plan(l, '2027-01-08').scheduled).toBe(5);
  });
  it('渡航日が早まると、前提を飛ばさずに重要な課を優先する', () => {
    const l = new Learner(); for (let d = 1; d <= 5; d++) l.lesson(d, at(addDays('2027-01-04', d - 1)));
    l.d.settings.travelDate = '2027-01-29';
    const p = plan(l, '2027-01-09');
    expect(p.compressed).toBe(true); expect(p.route.length).toBeLessThanOrEqual(20); expect(p.route.slice(-5)).toEqual([41, 42, 43, 44, 45]);
    expect(l.d.lessons).toHaveLength(5);
    const seen = new Set([1, 2, 3, 4, 5]);
    for (const d of p.route.filter((x) => x <= 40)) { for (const q of prerequisites(content.days[d - 1]!, content)) expect(seen.has(q), `Day ${d} の前提 ${q}`).toBe(true); seen.add(d); }
  });
  it('渡航前5日間は総復習、渡航後も学習を続けられる', () => {
    const l = new Learner(); for (let d = 1; d <= 30; d++) l.lesson(d, at(addDays('2027-01-04', d - 1)));
    const near = plan(l, '2027-02-14'); expect(near.lastStretch).toBe(true); expect(near.next).toBe(41);
    const after = plan(l, '2027-03-01'); expect(after.travel.daysLeft).toBeLessThan(0); expect(after.next).toBe(31); expect(after.compressed).toBe(false);
    expect(l.queue(at('2027-03-01')).length).toBeGreaterThan(0);
  });
  it('先行版では対象外の課を勧めない', () => { expect(route(content, new Set([1, 2, 3]), 40, 3).days).toEqual([]); });
});
