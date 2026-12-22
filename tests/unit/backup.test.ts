import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { makeArchive, makeBackup, mergeData, parseBackup } from '../../src/lib/backup';
import { openDb, readAll, writeAll } from '../../src/lib/db';
import { studyCalendar } from '../../src/lib/ics';
import type { UserData } from '../../src/lib/types';
import { at, Learner, settings } from './helpers';

const now = at('2027-01-05');
function sample(): UserData {
  const l = new Learner(); l.lesson(1, now); l.rate('km-0001', 3, now, 's1'); l.mark('km-0003', now);
  const { lessons, cards, marks, exposures, reviews } = l.d;
  const plan = l.build(now).lesson(1, 15);
  return { settings: settings(), session: { ...plan, id: 'x', createdAt: now.toISOString(), localDate: '2027-01-05', item: 2, step: 1, done: false, rated: false }, lessons, cards, marks, exposures, reviews,
    study: [{ id: 's1:2027-01-05', session: 's1', mode: 'lesson', localDate: '2027-01-05', seconds: 612.5, lastAt: now.toISOString() }],
    customs: [{ id: 'my-1', ja: '「未解決」のメモ', km: '', kana: '', review: false, createdAt: now.toISOString(), localDate: '2027-01-05' }],
    conversations: [{ id: 'c1', at: now.toISOString(), localDate: '2027-01-05', day: 5, outcome: 'understood', expr: null, note: '' }], favorites: [{ expr: 'km-0027', at: now.toISOString() }], nativeOk: [] };
}
const json = (o: unknown) => strToU8(JSON.stringify(o));
const wire = (d: UserData) => JSON.parse(JSON.stringify(makeBackup(d, now)));

describe('バックアップ', () => {
  it('JSONを往復しても同じ内容になる', () => { const d = sample(); expect(parseBackup(json(wire(d))).data).toEqual(JSON.parse(JSON.stringify(d))); });
  it('音源を含むアーカイブを往復できる', async () => {
    const z = await makeArchive(sample(), [{ id: 'km-0001', blob: new Blob([new Uint8Array([1, 2, 3])]), name: 'a.m4a', mime: 'audio/mp4', addedAt: now.toISOString() }], now);
    const p = parseBackup(z); expect(p.recordings).toHaveLength(1); expect(new Uint8Array(await p.recordings![0]!.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    const f = unzipSync(z); delete f['recordings/0.bin']; expect(() => parseBackup(zipSync(f))).toThrow('音声ファイルが欠けています');
  });
  it('壊れたファイルを拒否する', () => {
    const cut = json(wire(sample())).slice(0, 400);
    expect(() => parseBackup(cut)).toThrow('壊れている'); expect(() => parseBackup(json({ a: 1 }))).toThrow('Khmer 45 のバックアップではありません'); expect(() => parseBackup(json(null))).toThrow();
    const dup = wire(sample()); dup.data.marks.push(dup.data.marks[0]); dup.counts.marks = 2; expect(() => parseBackup(json(dup))).toThrow('重複');
    const less = wire(sample()); less.data.reviews = []; expect(() => parseBackup(json(less))).toThrow('件数');
    const bad = wire(sample()); bad.data.reviews[0].rating = 9; expect(() => parseBackup(json(bad))).toThrow('正しくありません');
    const v = wire(sample()); v.version = 99; expect(() => parseBackup(json(v))).toThrow('新しい版'); expect(() => parseBackup(new Uint8Array([0x50, 0x4b, 9, 9]))).toThrow('壊れている');
  });
  it('復元が途中で失敗したら、元の記録が残る', async () => {
    const db = await openDb('t-restore'), d = sample(); await writeAll(db, d, null);
    const broken = { ...sample(), lessons: [], cards: [{ noKey: true }] } as unknown as UserData;
    await expect(writeAll(db, broken, null)).rejects.toBeTruthy();
    const kept = await readAll(db); expect(kept.lessons).toHaveLength(1); expect(kept.cards).toHaveLength(1);
  });
  it('足すときは新しい方を残し、件数を増やしすぎない', () => {
    const a = sample(), b = sample(); b.favorites = [{ expr: 'km-0028', at: now.toISOString() }];
    const m = mergeData(a, b); expect(m.favorites).toHaveLength(2); expect(m.reviews).toHaveLength(1); expect(m.settings).toEqual(a.settings);
  });
  it('予定ファイルは、内容にURLだけを入れる', () => {
    const s = studyCalendar({ url: 'https://example.github.io/khmer-45/', from: '2027-01-05', until: '2027-02-18', now, times: [{ id: 'am', at: '07:30', title: 'クメール語 朝の15分' }] });
    expect(s).toContain('DTSTART:20270105T073000'); expect(s).toContain('RRULE:FREQ=DAILY;UNTIL=20270218T235959'); expect(s).toContain('DESCRIPTION:https://example.github.io/khmer-45/');
    for (const line of s.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
});
