import { describe, expect, it } from 'vitest';
import { content } from '../../src/lib/content';
import { reviewCsv } from '../../src/lib/csv';
import type { Content } from '../../src/lib/schema';
import { TARGETS, contentCounts, validateContent } from '../../src/lib/validate';

const broken = (f: (c: Content) => void) => { const c = structuredClone(content); f(c); return validateContent(c).join('\n'); };

describe('教材', () => {
  it('45日分がそろい、制作目標を満たす', () => {
    expect(validateContent(content)).toEqual([]);
    const n = contentCounts(content);
    expect(n.speak).toBeGreaterThanOrEqual(TARGETS.speak); expect(n.expressions).toBeGreaterThanOrEqual(TARGETS.total);
    expect(n.substitutions).toBeGreaterThanOrEqual(TARGETS.substitutions); expect(n.clinic).toBeGreaterThanOrEqual(TARGETS.clinic);
  });
  it('壊れた教材を検出する', () => {
    expect(broken((c) => { c.days.splice(9, 1); })).toContain('Day 10: 欠番');
    expect(broken((c) => { c.expressions.push(structuredClone(c.expressions[0]!)); })).toContain('IDの重複 km-0001');
    expect(broken((c) => { c.dialogues[3]!.lines[0]!.expr = 'km-9999'; })).toContain('未定義の参照 km-9999');
    expect(broken((c) => { c.dialogues[0]!.lines[0]!.expr = 'km-0200'; })).toContain('未導入の表現 km-0200');
    expect(broken((c) => { c.expressions[100]!.introducedDay = 43; })).toContain('最後の5日間に新規導入がある');
  });
  it('5日目ごとの課は、前の4日間の表現を使い直す', () => {
    for (let d = 5; d <= 40; d += 5) {
      const day = content.days[d - 1]!;
      const intro = new Set(day.drill.map((i) => content.expressions.find((e) => e.id === i)!.introducedDay).filter((x) => x < d && x > d - 5));
      expect(intro.size, `Day ${d}`).toBeGreaterThanOrEqual(3);
    }
  });
  it('未確認の文を、確認済みと表示しない', () => {
    for (const e of content.expressions) if (e.basis.type !== 'native-speaker') expect(e.languageStatus).toBe('unverified');
  });
  it('対訳CSVに全表現が入り、引用符が壊れない', () => {
    const csv = reviewCsv(content, (id) => id === 'km-0001');
    expect(csv.split('\r\n').length).toBe(1 + content.expressions.length + content.substitutions.flatMap((s) => s.items).filter((v) => 'id' in v).length + 1);
    expect(csv.split('優先して確認').length).toBe(2);
  });
});
