import type { Item, Session, Step } from './types';

export type Source = { kind: 'url'; url: string; rate: number } | { kind: 'speech'; text: string; lang: string; rate: number } | { kind: 'silence'; ms: number };
export type EndReason = 'ended' | 'stopped' | 'failed';
export interface Handle {
  done: Promise<EndReason>;
  pause(): void;
  /** 再開。再生できなければ done が failed で終わる。 */
  resume(): void;
  stop(): void;
  /** 残りミリ秒。分からなければ null。 */
  remaining(): number | null;
}
export interface AudioPort { start(src: Source, onInterrupted: () => void): Handle }
export type Resolved = { source: Source; from: 'recording' | 'bundled' | 'device' } | { missing: true; key: string };

export type Status = 'idle' | 'playing' | 'paused' | 'blocked' | 'finished';
export interface PlayerState {
  status: Status; item: number; step: number;
  /** 欠落・再生失敗の案内。 */
  problem: { key: string; reason: 'missing' | 'failed' } | null;
  /** この問いで見本まで進んだか。画面の答えは利用者のタップで出す。 */
  modelPlayed: boolean;
}
export interface PlayerHooks {
  resolve(key: string): Promise<Resolved>;
  onStep?(item: Item, step: Step): void;
  onItemEnd?(item: Item): void;
  onPosition?(item: number, step: number): void;
  onFinish?(): void;
}

/**
 * 再生の状態機械。操作のたびに世代番号 run を進め、古い待ち時間や音声の完了通知を無視する。
 * 音声も待ち時間も Handle ひとつで表し、同時に2つ以上を動かさない。
 */
export class Player {
  state: PlayerState = { status: 'idle', item: 0, step: 0, problem: null, modelPlayed: false };
  private run = 0;
  private handle: Handle | null = null;
  private listeners = new Set<() => void>();
  /** 音声のない項目を、文字を見て待つ練習に切り替える。 */
  textMode = false;
  private items: Item[];
  private port: AudioPort;
  private hooks: PlayerHooks;

  constructor(session: Pick<Session, 'items' | 'item' | 'step'>, port: AudioPort, hooks: PlayerHooks) {
    this.items = session.items; this.port = port; this.hooks = hooks;
    const item = Math.min(session.item, this.items.length - 1);
    this.state = { ...this.state, item, step: this.resumeStep(item, session.step) };
  }

  /** 待ち時間の途中で中断していたら、直前の音声から聞き直す。 */
  private resumeStep(item: number, step: number) {
    const steps = this.items[item]?.steps ?? [];
    let i = Math.min(Math.max(0, step), Math.max(0, steps.length - 1));
    while (i > 0 && steps[i]!.t === 'wait') i--;
    return i;
  }
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  getState = () => this.state;
  private set(p: Partial<PlayerState>) { this.state = { ...this.state, ...p }; this.listeners.forEach((f) => f()); }
  get currentItem() { return this.items[this.state.item]; }
  get currentStep() { return this.currentItem?.steps[this.state.step]; }
  remaining() { return this.currentStep?.t === 'wait' ? this.handle?.remaining() ?? null : null; }

  private cancel() { this.run++; const h = this.handle; this.handle = null; h?.stop(); }

  play() {
    if (this.state.status === 'playing' || this.state.status === 'finished') return;
    if (this.state.status === 'paused' && this.handle) { this.set({ status: 'playing' }); this.handle.resume(); return; }
    this.cancel(); this.set({ status: 'playing', problem: null }); void this.loop(this.run);
  }
  pause() {
    if (this.state.status !== 'playing') return;
    this.set({ status: 'paused' }); this.handle?.pause(); this.hooks.onPosition?.(this.state.item, this.state.step);
  }
  toggle() { if (this.state.status === 'playing') this.pause(); else this.play(); }
  private jump(item: number, step = 0) {
    this.cancel();
    if (item >= this.items.length) { this.finish(); return; }
    this.set({ item: Math.max(0, item), step, status: 'playing', problem: null, modelPlayed: false });
    void this.loop(this.run);
  }
  next() { this.jump(this.state.item + 1); }
  prev() { this.jump(this.state.item - 1); }
  again() { this.jump(this.state.item); }
  /** リハーサル中に見本を1回だけ聞き、次の発話へ進む。 */
  model() {
    const st = this.currentStep;
    if (st?.t !== 'wait' || !st.model) return;
    this.cancel(); this.set({ status: 'playing', problem: null });
    void this.loop(this.run, st.model);
  }
  /** 欠落した音声を飛ばして続ける。 */
  skipMissing(textMode: boolean) { this.textMode ||= textMode; this.cancel(); this.set({ status: 'playing', problem: null }); void this.loop(this.run, undefined, true); }
  retry() { this.cancel(); this.set({ status: 'playing', problem: null }); void this.loop(this.run); }
  dispose() { this.cancel(); if (this.state.status === 'playing') this.set({ status: 'paused' }); this.hooks.onPosition?.(this.state.item, this.state.step); this.listeners.clear(); }
  private finish() { this.set({ status: 'finished', problem: null }); this.hooks.onFinish?.(); }

  private async run1(src: Source, id: number): Promise<EndReason> {
    const h = this.port.start(src, () => { if (this.run === id && this.state.status === 'playing') this.set({ status: 'paused' }); });
    this.handle = h;
    // 解決を待つ間に一時停止された場合
    if (this.state.status === 'paused') h.pause();
    const r = await h.done;
    if (this.run === id) this.handle = null;
    return r;
  }

  private async loop(id: number, extra?: string, skipFirst = false) {
    const alive = () => this.run === id;
    if (extra) {
      const r = await this.hooks.resolve(extra);
      if (!alive()) return;
      if ('missing' in r) { this.set({ status: 'blocked', problem: { key: extra, reason: 'missing' } }); return; }
      const e = await this.run1(r.source, id);
      if (!alive()) return;
      if (e === 'failed') { this.set({ status: 'blocked', problem: { key: extra, reason: 'failed' } }); return; }
      if (!this.advance()) return;
    }
    for (;;) {
      const item = this.currentItem, step = this.currentStep;
      if (!item) return;
      if (!step) { // 空の項目
        this.hooks.onItemEnd?.(item);
        if (!this.advance()) return;
        continue;
      }
      this.hooks.onPosition?.(this.state.item, this.state.step);
      if (skipFirst) skipFirst = false;
      else if (step.t === 'wait') {
        const e = await this.run1({ kind: 'silence', ms: step.ms }, id);
        if (!alive()) return;
        // 自動再生が許可されないなど、待ち時間を始められないときは止めて再開を待つ
        if (e === 'failed') { this.run++; this.set({ status: 'paused' }); return; }
        this.hooks.onStep?.(item, step);
      } else {
        const r = await this.hooks.resolve(step.key);
        if (!alive()) return;
        if ('missing' in r) {
          if (!this.textMode) { this.set({ status: 'blocked', problem: { key: step.key, reason: 'missing' } }); return; }
          // 文字練習: 読む時間だけ待ち、「聞いた」とは記録しない。
          await this.run1({ kind: 'silence', ms: 3500 }, id);
          if (!alive()) return;
        } else {
          if (step.phase === 'model') this.set({ modelPlayed: true });
          const e = await this.run1(r.source, id);
          if (!alive()) return;
          if (e === 'failed') { this.set({ status: 'blocked', problem: { key: step.key, reason: 'failed' } }); return; }
          this.hooks.onStep?.(item, step);
        }
      }
      if (!this.advance()) return;
      // 一時停止と音声の終了が重なったら、次へ進まずに待つ。play() が新しい世代で再開する。
      if (this.state.status === 'paused') { this.run++; return; }
    }
  }
  private advance(): boolean {
    const { item, step } = this.state;
    const cur = this.items[item]!;
    if (step + 1 < cur.steps.length) { this.set({ step: step + 1 }); return true; }
    if (cur.steps.length) this.hooks.onItemEnd?.(cur);
    if (item + 1 < this.items.length) { this.set({ item: item + 1, step: 0, modelPlayed: false }); return true; }
    this.finish(); return false;
  }
}
