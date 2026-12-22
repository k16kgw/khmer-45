import { describe, expect, it, vi } from 'vitest';
import { findVoice, silentWav } from '../../src/lib/audio';
import { Player, type PlayerHooks, type Source } from '../../src/lib/player';
import type { Item } from '../../src/lib/types';
import { FakePort, flush } from './helpers';

const item = (id: string): Item => ({ kind: 'recall', label: id, subject: id, steps: [{ t: 'clip', key: `ja/${id}/cue`, phase: 'guide' }, { t: 'wait', ms: 5000, phase: 'answer' }, { t: 'clip', key: `km/${id}/normal`, phase: 'model' }] });
const make = (over: Partial<PlayerHooks> = {}, at = { item: 0, step: 0 }) => {
  const port = new FakePort(), finish = vi.fn(), step = vi.fn(), pos: number[][] = [];
  const p = new Player({ items: [item('a'), item('b'), item('c')], ...at }, port, { resolve: async (k) => ({ source: { kind: 'url', url: k, rate: 1 }, from: 'bundled' }), onFinish: finish, onStep: step, onPosition: (i, s) => pos.push([i, s]), ...over });
  return { p, port, finish, step, pos };
};
const urls = (l: Source[]) => l.map((s) => (s.kind === 'url' ? s.url : s.kind === 'silence' ? s.ms : s.text));

describe('再生', () => {
  it('音声の終了で次へ進み、最後に終わる', async () => {
    const { p, port, finish } = make(); p.play(); await flush();
    for (let i = 0; i < 9; i++) await port.end();
    expect(urls(port.log)).toEqual(['ja/a/cue', 5000, 'km/a/normal', 'ja/b/cue', 5000, 'km/b/normal', 'ja/c/cue', 5000, 'km/c/normal']);
    expect(finish).toHaveBeenCalledOnce(); expect(p.state.status).toBe('finished'); expect(port.max).toBe(1);
  });
  it('連打しても同時に鳴らず、古い待ち時間が進行を動かさない', async () => {
    const { p, port } = make(); p.play(); await flush(); await port.end(); // 待ち時間の途中
    const old = port.finish!;
    p.next(); p.next(); p.prev(); p.again(); p.toggle(); p.toggle(); p.again(); await flush();
    expect(p.state).toMatchObject({ item: 1, step: 0, status: 'playing' }); expect(port.max).toBe(1); expect(port.active).toBe(1);
    old('ended'); await flush(); expect(p.state).toMatchObject({ item: 1, step: 0 });
    await port.end(); expect(p.state.step).toBe(1);
  });
  it('一時停止と再開は、同じ位置を続ける', async () => {
    const { p, port } = make(); p.play(); await flush(); await port.end(); p.pause(); expect(port.paused).toBe(true); expect(p.state.status).toBe('paused');
    p.play(); expect(port.paused).toBe(false); await port.end(); expect(p.state.step).toBe(2); expect(port.log).toHaveLength(3);
  });
  it('一時停止と音声の終了が重なっても、再開まで次を鳴らさない', async () => {
    const { p, port } = make(); p.play(); await flush(); port.finish!('ended'); p.pause(); await flush();
    expect(port.log).toHaveLength(1); expect(p.state.status).toBe('paused'); p.play(); await flush(); expect(port.log).toHaveLength(2); expect(port.max).toBe(1);
  });
  it('OSの中断で一時停止になる', async () => { const { p, port } = make(); p.play(); await flush(); port.interrupt!(); expect(p.state.status).toBe('paused'); });
  it('画面を離れたら止まり、古い通知は無視する', async () => { const { p, port, pos } = make(); p.play(); await flush(); await port.end(); p.dispose(); await flush(); expect(port.active).toBe(0); expect(pos.at(-1)).toEqual([0, 1]); expect(port.log).toHaveLength(2); });
  it('中断した位置から、直前の音声に戻って再開する', async () => { const { p, port } = make({}, { item: 1, step: 1 }); p.play(); await flush(); expect(urls(port.log)).toEqual(['ja/b/cue']); });
  it('欠落した音声では止まり、聞いたと記録しない。文字練習に切り替えられる', async () => {
    const step = vi.fn(); const { p, port } = make({ onStep: step, resolve: async (k) => (k.startsWith('km/') ? { missing: true, key: k } : { source: { kind: 'url', url: k, rate: 1 }, from: 'bundled' }) });
    p.play(); await flush(); await port.end(); await port.end();
    expect(p.state).toMatchObject({ status: 'blocked', problem: { key: 'km/a/normal', reason: 'missing' } }); expect(step).toHaveBeenCalledTimes(2);
    p.skipMissing(true); await flush(); expect(p.state).toMatchObject({ item: 1, status: 'playing' });
    await port.end(); await port.end(); expect(p.state.status).toBe('playing'); await port.end(); expect(p.state.item).toBe(2);
    expect(step.mock.calls.every(([, s]) => !(s.t === 'clip' && s.key.startsWith('km/')))).toBe(true);
  });
  it('再生に失敗したら知らせ、成功扱いにしない', async () => { const { p, port, step } = make(); p.play(); await flush(); await port.end('failed'); expect(p.state).toMatchObject({ status: 'blocked', problem: { reason: 'failed' } }); expect(step).not.toHaveBeenCalled(); p.retry(); await flush(); expect(p.state.status).toBe('playing'); });
  it('リハーサルの見本は、頼んだときだけ鳴って次へ進む', async () => {
    const port = new FakePort(); const p = new Player({ item: 0, step: 0, items: [{ kind: 'rehearse', label: '', dialogue: 'dlg-01', steps: [{ t: 'clip', key: 'km/x/normal', phase: 'listen' }, { t: 'wait', ms: 5000, phase: 'answer', model: 'km/y/normal' }, { t: 'clip', key: 'km/z/normal', phase: 'listen' }] }] }, port, { resolve: async (k) => ({ source: { kind: 'url', url: k, rate: 1 }, from: 'bundled' }) });
    p.play(); await flush(); await port.end(); p.model(); await flush(); await port.end();
    expect(urls(port.log)).toEqual(['km/x/normal', 5000, 'km/y/normal', 'km/z/normal']); expect(port.max).toBe(1);
  });
});

describe('音源', () => {
  it('クメール語を他言語の声で代用しない', () => {
    expect(findVoice([{ lang: 'ja-JP' }, { lang: 'th-TH' }, { lang: 'kmr-TR' }], 'km')).toBeUndefined();
    expect(findVoice([{ lang: 'ja-JP' }, { lang: 'km_KH' }], 'km')?.lang).toBe('km_KH'); expect(findVoice([{ lang: 'km' }], 'km')?.lang).toBe('km');
  });
  it('待ち時間のWAVは指定した長さになる', () => { expect(silentWav(3000).size).toBe(44 + 24000); });
});
