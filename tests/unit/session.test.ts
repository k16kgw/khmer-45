import { describe, expect, it } from 'vitest';
import { content, exprById } from '../../src/lib/content';
import { addDays } from '../../src/lib/dates';
import { at, Learner } from './helpers';

const now = at('2027-01-04');
describe('レッスンの組み立て', () => {
  it('Day 1は、会話を聞く→まねる→思い出す→答える→リハーサル→課題の順', () => {
    const p = new Learner().build(now).lesson(1, 15);
    const first = (k: string) => p.items.findIndex((i) => i.kind === k);
    expect(first('dialogue')).toBeLessThan(first('new')); expect(first('new')).toBeLessThan(first('recall')); expect(first('recall')).toBeLessThan(first('respond')); expect(first('respond')).toBeLessThan(first('rehearse'));
    expect(p.items.at(-1)!.label).toBe('最後の課題');
    const hi = p.items.filter((i) => i.subject === 'km-0001');
    expect(hi.length).toBeGreaterThanOrEqual(3); // 初出の直後・別の表現の後・終盤
    const w = p.items.find((i) => i.kind === 'respond' && i.subject === 'km-0003')!.steps; expect(w.map((s) => s.t)).toEqual(['clip', 'wait', 'clip', 'wait']); expect(w[1]).toMatchObject({ ms: 5000, phase: 'answer' });
  });
  it('全45日で、順に学べば15分・30分の枠に収まり、内容が重ならない', () => {
    const l = new Learner(); const sig = new Set<string>(); const table: string[] = [];
    for (let d = 1; d <= 45; d++) {
      const t = at(addDays('2027-01-04', d - 1)), b = l.build(t), a = b.lesson(d, 15), c = b.lesson(d, 30);
      expect(a.estimate, `Day ${d} 15分`).toBeLessThanOrEqual(16.5 * 60); expect(c.estimate, `Day ${d} 30分`).toBeLessThanOrEqual(31 * 60); expect(a.estimate).toBeGreaterThan(4 * 60);
      sig.add(a.items.map((i) => i.subject ?? i.dialogue ?? '').join()); table.push(`${d}:${Math.round(a.estimate / 60)}/${Math.round(c.estimate / 60)}`);
      l.lesson(d, t);
    }
    expect(sig.size).toBe(45); if (process.env.SHOW) console.log(table.join(' '));
  });
  it('通勤は発話の時間がなく、リハーサルは相手役だけを流す', () => {
    const l = new Learner(); l.lesson(1, now); const b = l.build(at('2027-01-05'));
    const c = b.commute(10); expect(c.items.flatMap((i) => i.steps).some((s) => s.t === 'wait' && !s.gap)).toBe(false); expect(c.rate.every((r) => r.skill === 'listen')).toBe(true);
    expect(c.items[1]!.steps.filter((s) => s.t === 'clip').map((s) => (s.t === 'clip' ? s.key.slice(0, 2) : ''))).toEqual(['km', 'ja', 'km']);
    const r = b.rehearsal(1).items.at(-1)!; const learner = content.dialogues[0]!.lines.filter((x) => x.role === 'learner').map((x) => `km/${x.expr}/normal`);
    for (const s of r.steps) if (s.t === 'clip' && s.line !== undefined) expect(content.dialogues[0]!.lines[s.line]!.role).toBe('partner');
    expect(r.steps.filter((s) => s.t === 'wait' && s.model).length).toBe(learner.length);
  });
  it('1分は初日に挨拶、以後は苦手な3問', () => {
    const l = new Learner(); expect(l.build(now).short('one', 1).items[0]!.subject).toBe('km-0001');
    l.lesson(1, now); l.lesson(2, now); l.mark('km-0007', now); const p = l.build(at('2027-01-05')).short('one', 1);
    expect(p.items).toHaveLength(3); expect(p.items[0]!.subject).toBe('km-0007');
  });
  it('返事の語は、話し手の設定に合わせる', () => {
    const l = new Learner({ speaker: 'female' }); const p = l.build(now).lesson(34, 15), said = p.items.filter((i) => i.skill === 'speak').map((i) => i.subject);
    expect(said).toContain('km-0046'); expect(said).not.toContain('km-0045');
  });
  it('音声のない自作表現は、文字の練習だけになる', () => {
    const l = new Learner(); l.d.customs.push({ id: 'my-1', ja: 'テスト', km: 'សាកល្បង', kana: '', review: true, createdAt: at('2027-01-01').toISOString(), localDate: '2027-01-01' });
    expect(l.queue(now).map((x) => x.id)).toContain('my-1');
  });
  it('画面の手がかりに、クメール語の答えを出さない', () => {
    const l = new Learner(); for (const d of [1, 9, 22]) for (const i of l.build(now).lesson(d, 30).items) expect(i.hint ?? '').not.toMatch(/[\u1780-\u17ff]/);
    expect(exprById.size).toBeGreaterThan(200);
  });
});
