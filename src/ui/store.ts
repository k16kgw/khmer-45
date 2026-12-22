import { useSyncExternalStore } from 'react';
import { BrowserAudio, findVoice, loadVoices } from '../lib/audio';
import { audioUrl, basePath, cachePrefix } from '../lib/base';
import { clipRequests } from '../lib/clips';
import { audioIndex, availableDays, basePhrase, content } from '../lib/content';
import { localDate } from '../lib/dates';
import { dbName, openDb, readAll, TABLES, writeAll, type Db, type TableName } from '../lib/db';
import { cachedFiles, dropStale, saveFiles, audioFiles, cacheAvailable, type Progress } from '../lib/offline';
import { learnedIds, reviewQueue, todayPlan, weakList } from '../lib/planner';
import { Player, type Resolved } from '../lib/player';
import { builder } from '../lib/session';
import { applyRating, cardId, reviewId } from '../lib/srs';
import {
  DEFAULT_SETTINGS, type Activity, type ConversationRow, type CustomRow, type Item, type RatingValue, type RecordingRow, type Session, type SessionPlan, type Settings, type Skill, type Step, type UserData,
} from '../lib/types';

const textByKey = new Map(clipRequests(content).map((r) => [r.key, r]));
const parseKm = (key: string) => /^km\/([^/]+)\/(normal|slow)$/.exec(key);
const EMPTY: UserData = { settings: DEFAULT_SETTINGS, session: null, cards: [], reviews: [], exposures: [], marks: [], lessons: [], study: [], customs: [], conversations: [], favorites: [], nativeOk: [] };

export interface AppState {
  ready: boolean; error: string | null; data: UserData; recordings: Map<string, { name: string; url: string }>;
  cached: Set<string>; saving: Progress | null; persisted: boolean | null; updateReady: boolean;
  voices: { ja: boolean; km: boolean } | null; now: Date;
  /** 単発再生中のキー。 */
  single: string | null; notice: string | null;
}

export class Store {
  state: AppState = { ready: false, error: null, data: EMPTY, recordings: new Map(), cached: new Set(), saving: null, persisted: null, updateReady: false, voices: null, now: new Date(), single: null, notice: null };
  private listeners = new Set<() => void>();
  db!: Db;
  audio = new BrowserAudio();
  player: Player | null = null;
  private playedItems = new Set<number>();
  private clock: { at: number } | null = null;
  private waitingWorker: ServiceWorker | null = null;
  private singleHandle: { stop(): void } | null = null;
  private abort: AbortController | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  get = () => this.state;
  set(p: Partial<AppState>) { this.state = { ...this.state, ...p }; this.listeners.forEach((f) => f()); }
  private setData(p: Partial<UserData>) { this.set({ data: { ...this.state.data, ...p } }); }
  now = () => new Date();

  // ---------- 起動 ----------
  async init() {
    try {
      this.db = await openDb(dbName(basePath()));
      const [data, recs] = await Promise.all([readAll(this.db), this.db.getAll('recordings')]);
      this.set({ data, recordings: this.recordingMap(recs), ready: true });
    } catch (e) {
      this.set({ error: `学習記録を開けませんでした。ブラウザのプライベートモードを解除するか、空き容量を確認してください。（${String(e)}）` });
      return;
    }
    void loadVoices().then((v) => this.set({ voices: { ja: !!findVoice(v, 'ja'), km: !!findVoice(v, 'km') } }));
    void this.registerWorker();
    void this.refreshCache().then(() => dropStale()).catch(() => undefined);
    // 日付が変わったまま開いていても、今日の課題を更新する
    const tick = () => this.set({ now: this.now() });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick(); else this.flushClock(); });
    window.addEventListener('pagehide', () => this.flushClock());
  }
  private recordingMap(rs: RecordingRow[]) {
    this.state.recordings.forEach((r) => URL.revokeObjectURL(r.url));
    return new Map(rs.map((r) => [r.id, { name: r.name, url: URL.createObjectURL(r.blob) }]));
  }
  private async registerWorker() {
    if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
    try {
      const reg = await navigator.serviceWorker.register(new URL('sw.js', location.href.split('#')[0]), { scope: basePath(), updateViaCache: 'none' });
      const found = (w: ServiceWorker | null) => { if (w && navigator.serviceWorker.controller) { this.waitingWorker = w; this.set({ updateReady: true }); } };
      found(reg.waiting);
      reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') found(w); }); });
      await navigator.serviceWorker.ready;
      // 次に学ぶ課と翌日の課の音声を先に保存しておく
      if (navigator.onLine) void this.saveUpcoming();
    } catch { /* 登録できない環境でも、オンラインでは使える */ }
  }
  /** 学習中は切り替えない。利用者がボタンを押したときだけ更新する。 */
  applyUpdate() {
    if (!this.waitingWorker) return;
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    this.waitingWorker.postMessage('update');
  }

  // ---------- 保存 ----------
  /** 書き込みを順番に行い、速い連打でも古い内容で上書きしない。 */
  private write<T>(f: () => Promise<T>): Promise<T> {
    const p = this.queue.then(f);
    this.queue = p.catch((e: unknown) => this.set({ notice: `保存できませんでした。端末の空き容量を確認してください。（${String(e)}）` }));
    return p;
  }
  private put<T extends TableName>(t: T, row: UserData[T][number]) {
    const key = TABLES[t] as string;
    const id = (r: unknown) => (r as Record<string, unknown>)[key];
    const rows = this.state.data[t] as unknown[];
    this.setData({ [t]: rows.some((r) => id(r) === id(row)) ? rows.map((r) => (id(r) === id(row) ? row : r)) : [...rows, row] } as Partial<UserData>);
    void this.write(() => this.db.put(t, row as never)).catch(() => undefined);
  }
  private del(t: TableName, id: string | number) {
    const key = TABLES[t] as string;
    this.setData({ [t]: (this.state.data[t] as unknown[]).filter((r) => (r as Record<string, unknown>)[key] !== id) } as Partial<UserData>);
    void this.write(() => this.db.delete(t, id as never)).catch(() => undefined);
  }
  saveSettings(p: Partial<Settings>) {
    const settings = { ...this.state.data.settings, ...p };
    this.setData({ settings });
    void this.write(() => this.db.put('kv', settings, 'settings')).catch(() => undefined);
  }
  private saveSession(session: Session | null) {
    this.setData({ session });
    void this.write(async () => { if (session) await this.db.put('kv', session, 'session'); else await this.db.delete('kv', 'session'); }).catch(() => undefined);
  }

  // ---------- 音源 ----------
  /** 優先順: 手元の音源 → 同梱音声 → 許可された端末内音声。別の言語では代用しない。 */
  resolve = async (key: string): Promise<Resolved> => {
    const { settings } = this.state.data;
    const m = parseKm(key);
    if (m) {
      const own = this.state.recordings.get(m[1]!);
      if (own) return { source: { kind: 'url', url: own.url, rate: m[2] === 'slow' ? 0.75 : 1 }, from: 'recording' };
    }
    const hit = audioIndex[key];
    if (hit) return { source: { kind: 'url', url: audioUrl(hit[0]), rate: m ? 1 : settings.jaRate }, from: 'bundled' };
    if (settings.allowDeviceVoice) {
      const lang = m ? 'km' : 'ja';
      const text = textByKey.get(key)?.text ?? (m ? this.state.data.customs.find((c) => c.id === m[1])?.km : undefined);
      if (text && findVoice(await loadVoices(), lang)) return { source: { kind: 'speech', text, lang, rate: m?.[2] === 'slow' ? 0.6 : 0.9 }, from: 'device' };
    }
    return { missing: true, key };
  };
  hasAudio = (id: string) => this.state.recordings.has(id) || !!audioIndex[`km/${id}/normal`] || (this.state.data.settings.allowDeviceVoice && !!this.state.voices?.km);

  async playOnce(key: string) {
    this.stopOnce(); this.player?.pause();
    const r = await this.resolve(key);
    if ('missing' in r) { this.set({ notice: `この音声はまだありません（${key}）。会話帳で音源を追加できます。` }); return; }
    const h = this.audio.start(r.source, () => this.set({ single: null }));
    this.singleHandle = h; this.set({ single: key, notice: null });
    const e = await h.done;
    if (this.singleHandle === h) { this.singleHandle = null; this.set({ single: null }); }
    if (e === 'failed') this.set({ notice: `再生できませんでした（${key}）。通信の状態か、保存済みの音声を確認してください。` });
    else if (e === 'ended') { const m = parseKm(key); if (m) this.expose(m[1]!, 'heard'); }
  }
  stopOnce() { this.singleHandle?.stop(); this.singleHandle = null; if (this.state.single) this.set({ single: null }); }

  // ---------- セッション ----------
  build() {
    const { data, now } = this.state;
    const learned = learnedIds(content, new Set(data.lessons.map((l) => l.day)));
    return builder({
      content, settings: data.settings, duration: (k) => audioIndex[k]?.[2], reviews: reviewQueue(content, data, now), learned, weak: weakList(data).filter((x) => basePhrase(x)), customs: data.customs, hasAudio: this.hasAudio,
    });
  }
  today = () => todayPlan(content, this.state.data, this.state.now, availableDays);

  start(plan: SessionPlan) {
    this.closePlayer();
    const now = this.now();
    if (!this.state.data.settings.startDate) this.saveSettings({ startDate: localDate(now) });
    const session: Session = { ...plan, id: crypto.randomUUID(), createdAt: now.toISOString(), localDate: localDate(now), item: 0, step: 0, done: false, rated: false };
    this.saveSession(session);
    this.playedItems.clear();
    this.openPlayer(); this.player!.play();
  }
  resume() { this.openPlayer(); this.player!.play(); }
  openPlayer() {
    const s = this.state.data.session;
    if (!s || this.player) return;
    this.stopOnce();
    // 続きから再開したときは、前回までに進んだ分を聞いたものとして数える
    if (s.item > 0 && !this.playedItems.size) for (let i = 0; i < s.item; i++) this.playedItems.add(i);
    this.player = new Player(s, this.audio, {
      resolve: this.resolve,
      onStep: (i, st) => this.onStep(i, st),
      onItemEnd: (i) => { this.playedItems.add(s.items.indexOf(i)); if (i.subject && i.activity) this.expose(i.subject, i.activity); if (i.kind === 'rehearse' && i.dialogue) this.expose(i.dialogue, 'rehearsed'); this.flushClock(true); },
      onPosition: (item, step) => { const cur = this.state.data.session; if (cur?.id === s.id && !cur.done) this.saveSession({ ...cur, item, step }); },
      onFinish: () => { this.flushClock(); const cur = this.state.data.session; if (cur?.id === s.id) this.saveSession({ ...cur, done: true }); if (s.mode === 'lesson' && s.day && !this.skippedMuch()) this.completeLesson(s.day, s.id); },
    });
    let was = '';
    this.player.subscribe(() => {
      const st = this.player?.state.status ?? '';
      if (st !== was) { if (st === 'playing') this.clock = { at: performance.now() }; else this.flushClock(); was = st; this.mediaState(st); }
    });
    this.mediaSession(s);
    this.set({});
  }
  closePlayer() { this.flushClock(); this.player?.dispose(); this.player = null; this.set({}); }
  /** 半分以上を聞かずに飛ばした場合は、自動で学習済みにせず、終了画面で本人に選んでもらう。 */
  skippedMuch() { const s = this.state.data.session; return !!s && this.playedItems.size < s.items.length / 2; }
  completeLesson(day: number, session: string) {
    if (this.state.data.lessons.some((l) => l.day === day)) return;
    const now = this.now();
    this.put('lessons', { day, completedAt: now.toISOString(), localDate: localDate(now), session });
    void this.saveUpcoming();
  }
  /** 途中で終えて評価へ進む。学習済みにはしない。 */
  endEarly() { this.closePlayer(); const s = this.state.data.session; if (s) this.saveSession({ ...s, done: true }); }
  finishSession() { const s = this.state.data.session; this.closePlayer(); if (s) this.saveSession(s.done ? null : s); }
  discardSession() { this.closePlayer(); this.saveSession(null); }

  private onStep(item: Item, st: Step) {
    if (st.t === 'clip') { const m = parseKm(st.key); if (m) this.expose(m[1]!, 'heard'); }
    else if (st.phase === 'repeat' && item.subject) this.expose(item.subject, 'imitated');
  }
  private expose(expr: string, activity: Activity) {
    const now = this.now(), d = localDate(now), id = `${d}:${expr}:${activity}`;
    const old = this.state.data.exposures.find((e) => e.id === id);
    this.put('exposures', { id, expr, activity, localDate: d, count: (old?.count ?? 0) + 1, lastAt: now.toISOString() });
  }
  /** 実際に再生していた時間だけを、学習した日に加える。 */
  private flushClock(keep = false) {
    if (!this.clock) return;
    const sec = (performance.now() - this.clock.at) / 1000, s = this.state.data.session;
    this.clock = keep ? { at: performance.now() } : null;
    if (!s || sec < 0.5) return;
    const now = this.now(), d = localDate(now), id = `${s.id}:${d}`;
    const old = this.state.data.study.find((x) => x.id === id);
    this.put('study', { id, session: s.id, mode: s.mode, localDate: d, seconds: Math.round(((old?.seconds ?? 0) + sec) * 10) / 10, lastAt: now.toISOString() });
  }

  rate(expr: string, skill: Skill, rating: RatingValue) {
    const s = this.state.data.session;
    if (!s) return;
    const { cards, reviews, marks } = this.state.data;
    const r = applyRating({
      session: s.id, expr, skill, rating, now: this.now(), card: cards.find((c) => c.id === cardId(expr, skill)), existing: reviews.find((x) => x.id === reviewId(s.id, expr, skill)),
    });
    this.put('cards', r.card); this.put('reviews', r.review);
    if (rating >= 3 && marks.some((m) => m.expr === expr)) this.del('marks', expr);
  }
  ratingOf(expr: string, skill: Skill): RatingValue | null {
    const s = this.state.data.session;
    return (s && this.state.data.reviews.find((x) => x.id === reviewId(s.id, expr, skill))?.rating) ?? null;
  }
  toggleMark(expr: string) {
    if (this.state.data.marks.some((m) => m.expr === expr)) { this.del('marks', expr); return; }
    const now = this.now();
    this.put('marks', { expr, at: now.toISOString(), localDate: localDate(now) });
  }
  toggleFavorite(expr: string) { if (this.state.data.favorites.some((m) => m.expr === expr)) this.del('favorites', expr); else this.put('favorites', { expr, at: this.now().toISOString() }); }
  toggleNativeOk(expr: string) {
    const km = basePhrase(expr)?.km;
    if (this.nativeOk(expr)) this.del('nativeOk', expr); else if (km) this.put('nativeOk', { expr, km, at: this.now().toISOString() });
  }
  nativeOk(expr: string) { const km = basePhrase(expr)?.km; return this.state.data.nativeOk.some((n) => n.expr === expr && n.km === km); }
  saveCustom(c: Omit<CustomRow, 'id' | 'createdAt' | 'localDate'> & { id?: string }) {
    const now = this.now(), old = this.state.data.customs.find((x) => x.id === c.id);
    this.put('customs', { ...c, id: c.id ?? `my-${crypto.randomUUID()}`, review: c.review && !!c.km.trim(), createdAt: old?.createdAt ?? now.toISOString(), localDate: old?.localDate ?? localDate(now) });
  }
  deleteCustom(id: string) { this.del('customs', id); void this.removeRecording(id); }
  addConversation(c: Omit<ConversationRow, 'id' | 'at' | 'localDate'>) {
    const now = this.now();
    this.put('conversations', { ...c, id: crypto.randomUUID(), at: now.toISOString(), localDate: localDate(now) });
    if (c.expr && (c.outcome === 'couldnt-say' || c.outcome === 'couldnt-hear') && !this.state.data.marks.some((m) => m.expr === c.expr)) this.toggleMark(c.expr);
  }
  deleteConversation(id: string) { this.del('conversations', id); }

  // ---------- 手元の音源 ----------
  async addRecording(id: string, file: File) {
    const url = URL.createObjectURL(file);
    const ok = await new Promise<boolean>((res) => {
      const a = new Audio(); const t = setTimeout(() => res(false), 8000);
      a.onloadedmetadata = () => { clearTimeout(t); res(a.duration > 0.1); }; a.onerror = () => { clearTimeout(t); res(false); };
      a.src = url;
    });
    if (!ok) { URL.revokeObjectURL(url); this.set({ notice: 'この音声ファイルは再生できません。MP3、M4A、WAV などを選んでください。' }); return; }
    const row: RecordingRow = { id, blob: new Blob([await file.arrayBuffer()], { type: file.type || 'audio/mpeg' }), name: file.name, mime: file.type || 'audio/mpeg', addedAt: this.now().toISOString() };
    await this.write(() => this.db.put('recordings', row));
    this.set({ recordings: new Map(this.state.recordings).set(id, { name: file.name, url }), notice: null });
  }
  async removeRecording(id: string) {
    await this.write(() => this.db.delete('recordings', id));
    const m = new Map(this.state.recordings), r = m.get(id);
    if (r) URL.revokeObjectURL(r.url);
    m.delete(id); this.set({ recordings: m });
  }
  allRecordings = () => this.db.getAll('recordings');

  async restore(data: UserData, recordings: RecordingRow[] | null) {
    this.closePlayer();
    await this.queue;
    await writeAll(this.db, data, recordings);
    this.set({ data: await readAll(this.db), recordings: this.recordingMap(await this.db.getAll('recordings')) });
  }

  // ---------- オフライン ----------
  async refreshCache() {
    this.set({ cached: await cachedFiles() });
    if (navigator.storage?.persisted) this.set({ persisted: await navigator.storage.persisted() });
  }
  private async saveUpcoming() {
    const t = this.today();
    const until = t.next ? Math.min(availableDays, t.next + 1) : availableDays;
    await this.save(until);
  }
  /** 指定した日までの音声を保存する。 */
  async save(untilDay: number) {
    if (!cacheAvailable() || this.abort) return;
    this.abort = new AbortController();
    const files = audioFiles.filter((f) => f.day <= untilDay);
    try {
      if (untilDay >= availableDays) await navigator.storage?.persist?.();
      let last = 0;
      const p = await saveFiles(files, (x) => { const n = performance.now(); if (n - last > 150) { last = n; this.set({ saving: x }); } }, this.abort.signal);
      this.set({ saving: p.failed.length ? p : null });
    } catch (e) { this.set({ saving: null, notice: `音声を保存できませんでした。（${String(e)}）` }); }
    finally { this.abort = null; await this.refreshCache(); }
  }
  get isSaving() { return !!this.abort; }
  cancelSave() { this.abort?.abort(); }

  // ---------- ロック画面の操作 ----------
  private mediaSession(s: Session) {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: s.title, artist: 'Khmer 45' });
    const on = (a: MediaSessionAction, f: () => void) => { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* 未対応の操作 */ } };
    on('play', () => this.player?.play()); on('pause', () => this.player?.pause());
    on('previoustrack', () => this.player?.prev()); on('nexttrack', () => this.player?.next());
  }
  private mediaState(st: string) { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = st === 'playing' ? 'playing' : st === 'paused' ? 'paused' : 'none'; }
  cachePrefix = cachePrefix;
}

export const store = new Store();
export function useStore(): AppState { return useSyncExternalStore(store.subscribe, store.get); }
