import { content } from '../../src/lib/content';
import { learnedIds, reviewQueue, weakList, type PlannerData } from '../../src/lib/planner';
import type { AudioPort, EndReason, Handle, Source } from '../../src/lib/player';
import { builder } from '../../src/lib/session';
import { applyRating, cardId, reviewId } from '../../src/lib/srs';
import { localDate } from '../../src/lib/dates';
import { DEFAULT_SETTINGS, type CardRow, type RatingValue, type ReviewRow, type Settings, type Skill } from '../../src/lib/types';

export const at = (d: string, t = '09:00') => new Date(`${d}T${t}:00`);
export const settings = (p: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, startDate: '2027-01-04', travelDate: '2027-02-18', speaker: 'male', ...p });

/** 学習者の記録を、画面なしで進めるための簡単な模型。 */
export class Learner {
  d: PlannerData & { reviews: ReviewRow[] };
  constructor(s: Partial<Settings> = {}) { this.d = { settings: settings(s), lessons: [], cards: [], marks: [], exposures: [], customs: [], reviews: [] }; }
  lesson(day: number, now: Date) { this.d.lessons.push({ day, completedAt: now.toISOString(), localDate: localDate(now), session: `s${day}` }); for (const e of content.expressions.filter((x) => x.introducedDay === day)) this.heard(e.id, now); }
  heard(expr: string, now: Date) { const l = localDate(now); this.d.exposures.push({ id: `${l}:${expr}:heard`, expr, activity: 'heard', localDate: l, count: 1, lastAt: now.toISOString() }); }
  mark(expr: string, now: Date) { this.d.marks.push({ expr, at: now.toISOString(), localDate: localDate(now) }); }
  rate(expr: string, rating: RatingValue, now: Date, session = `r${now.getTime()}`, skill: Skill = 'speak') {
    const r = applyRating({ session, expr, skill, rating, now, card: this.d.cards.find((c) => c.id === cardId(expr, skill)), existing: this.d.reviews.find((x) => x.id === reviewId(session, expr, skill)) });
    this.d.cards = [...this.d.cards.filter((c) => c.id !== r.card.id), r.card]; this.d.reviews = [...this.d.reviews.filter((c) => c.id !== r.review.id), r.review];
    return r.card as CardRow;
  }
  queue(now: Date) { return reviewQueue(content, this.d, now); }
  build(now: Date, over: Partial<Settings> = {}) {
    return builder({ content, settings: { ...settings(), ...(this.d.settings as Settings), ...over }, duration: () => 2, reviews: this.queue(now), learned: learnedIds(content, new Set(this.d.lessons.map((l) => l.day))), weak: weakList(this.d), customs: this.d.customs, hasAudio: () => true });
  }
}

/** 同時再生数を数える模擬音声。 */
export class FakePort implements AudioPort {
  log: Source[] = []; active = 0; max = 0; interrupt: (() => void) | null = null;
  finish: ((r: EndReason) => void) | null = null; paused = false;
  start(src: Source, onInterrupted: () => void): Handle {
    this.log.push(src); this.active++; this.max = Math.max(this.max, this.active); this.interrupt = onInterrupted; this.paused = false;
    let over = false, res!: (r: EndReason) => void;
    const done = new Promise<EndReason>((r) => { res = r; });
    const end = (r: EndReason) => { if (over) return; over = true; this.active--; res(r); };
    this.finish = end;
    return { done, pause: () => { this.paused = true; }, resume: () => { this.paused = false; }, stop: () => end('stopped'), remaining: () => (src.kind === 'silence' ? src.ms : null) };
  }
  async end(r: EndReason = 'ended') { this.finish?.(r); await flush(); }
}
export const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
