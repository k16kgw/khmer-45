import { addDays, daysBetween, localDate, type LocalDate } from './dates';
import { cardId, overdueDays } from './srs';
import type { Content, Day } from './schema';
import type { CardRow, CustomRow, ExposureRow, LessonRow, MarkRow, Settings, Skill } from './types';

export const COURSE_DAYS = 45;
/** この日以降の課は新規導入なしの総復習。 */
export const FINAL_REVIEW_FROM = 41;

export interface PlannerData {
  settings: Pick<Settings, 'startDate' | 'travelDate' | 'speaker'>;
  lessons: LessonRow[]; cards: CardRow[]; marks: MarkRow[]; exposures: ExposureRow[]; customs: CustomRow[];
}

export function travelInfo(s: Pick<Settings, 'startDate' | 'travelDate'>, today: LocalDate) {
  const provisional = !s.travelDate;
  const date = s.travelDate ?? addDays(s.startDate ?? today, COURSE_DAYS);
  return { date, provisional, daysLeft: daysBetween(today, date) };
}

/** その課の会話と練習に出る表現の導入課。 */
export function prerequisites(day: Day, c: Content): number[] {
  const intro = new Map(c.expressions.map((e) => [e.id, e.introducedDay]));
  const ids = [...day.drill, ...(c.dialogues.find((d) => d.id === day.dialogue)?.lines.map((l) => l.expr) ?? [])];
  return [...new Set(ids.map((i) => intro.get(i)!).filter((d) => d !== day.day))].sort((a, b) => a - b);
}

/**
 * 残り日数に合わせた学習順。足りるなら番号順。足りないときは重要な課を、必要な前提課と一緒に選ぶ。
 * 選ばれなかった課も一覧からいつでも学べる。
 */
export function route(c: Content, completed: Set<number>, daysLeft: number, available = COURSE_DAYS): { days: number[]; compressed: boolean } {
  const rest = c.days.filter((d) => !completed.has(d.day) && d.day <= available);
  const core = rest.filter((d) => d.day < FINAL_REVIEW_FROM), final = rest.filter((d) => d.day >= FINAL_REVIEW_FROM).map((d) => d.day);
  const budget = daysLeft - final.length;
  if (daysLeft <= 0 || budget >= core.length) return { days: rest.map((d) => d.day), compressed: false };
  const chosen = new Set<number>();
  const byDay = new Map(c.days.map((d) => [d.day, d]));
  const closure = (d: number, acc = new Set<number>()): Set<number> => {
    if (acc.has(d) || completed.has(d) || chosen.has(d)) return acc;
    acc.add(d);
    for (const p of prerequisites(byDay.get(d)!, c)) closure(p, acc);
    return acc;
  };
  for (const d of [...core].sort((a, b) => b.importance - a.importance || a.day - b.day)) {
    const need = closure(d.day);
    if (chosen.size + need.size <= Math.max(0, budget)) need.forEach((n) => chosen.add(n));
  }
  return { days: [...[...chosen].sort((a, b) => a - b), ...final], compressed: true };
}

export function todayPlan(c: Content, d: PlannerData, now: Date, available = COURSE_DAYS) {
  const today = localDate(now);
  const completed = new Set(d.lessons.map((l) => l.day));
  const travel = travelInfo(d.settings, today);
  const r = route(c, completed, travel.daysLeft, available);
  const finishedToday = d.lessons.filter((l) => l.localDate === today).map((l) => l.day);
  // 渡航直前の5日間は、新しい課を既定で勧めない。
  const lastStretch = travel.daysLeft >= 0 && travel.daysLeft <= 5 && !travel.provisional;
  const next = (lastStretch ? r.days.find((x) => x >= FINAL_REVIEW_FROM) : r.days[0]) ?? null;
  const scheduled = d.settings.startDate ? Math.min(COURSE_DAYS, Math.max(1, daysBetween(d.settings.startDate, today) + 1)) : 1;
  return { today, travel, next, route: r.days, compressed: r.compressed, finishedToday, lastStretch, scheduled, completed };
}

/** 学習済みの範囲に入った表現。未習のものは復習に出さない。 */
export function learnedIds(c: Content, completed: Set<number>): Set<string> {
  return new Set(c.expressions.filter((e) => completed.has(e.introducedDay)).map((e) => e.id));
}

export interface ReviewPick { id: string; skill: Skill; score: number; reason: 'overdue' | 'due' | 'weak' | 'unrated' }

/** 復習候補を優先度順に返す。件数の上限は呼び出し側の時間枠で決め、休んだ分を一度に課さない。 */
export function reviewQueue(c: Content, d: PlannerData, now: Date): ReviewPick[] {
  const today = localDate(now);
  const learned = learnedIds(c, new Set(d.lessons.map((l) => l.day)));
  const cards = new Map(d.cards.map((x) => [x.id, x]));
  const weak = new Map(d.marks.map((m) => [m.expr, m]));
  const { daysLeft } = travelInfo(d.settings, today);
  const near = daysLeft >= 0 && daysLeft <= 14 ? 1 + (14 - daysLeft) / 14 : 1;
  const exposedToday = new Set(d.exposures.filter((e) => e.localDate === today).map((e) => e.expr));
  const out: ReviewPick[] = [];
  const consider = (id: string, skill: Skill, importance: number) => {
    const card = cards.get(cardId(id, skill));
    const marked = weak.get(id);
    const isWeak = !!marked && marked.localDate < today;
    if (card) {
      const over = overdueDays(card.card, today);
      if (over < 0 && !isWeak) return;
      const score = Math.min(over, 10) + importance * 2 * near + (isWeak ? 6 : 0) + (card.lastRating === 1 ? 5 : card.lastRating === 2 ? 2 : 0) + Math.min(card.card.lapses, 3);
      out.push({ id, skill, score, reason: isWeak ? 'weak' : over > 0 ? 'overdue' : 'due' });
    } else if (isWeak) out.push({ id, skill, score: 7 + importance * 2 * near, reason: 'weak' });
    // 学習したが未評価のものは、正解扱いせず低めの優先度で翌日以降に出す。
    else if (!exposedToday.has(id)) out.push({ id, skill, score: importance * near, reason: 'unrated' });
  };
  for (const e of c.expressions) if (learned.has(e.id) || weak.has(e.id) || cards.has(cardId(e.id, 'speak')) || cards.has(cardId(e.id, 'listen'))) {
    const speak = e.mode === 'speak' && (e.speaker === 'any' || e.speaker === (d.settings.speaker ?? 'male'));
    consider(e.id, speak ? 'speak' : 'listen', e.importance);
    if (speak && cards.has(cardId(e.id, 'listen'))) consider(e.id, 'listen', e.importance);
  }
  for (const m of d.customs) if (m.review && m.km.trim() && localDate(new Date(m.createdAt)) < today) consider(m.id, 'speak', 3);
  return out.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/** 学習状況から見た苦手表現。 */
export function weakList(d: Pick<PlannerData, 'cards' | 'marks'>): string[] {
  const s = new Map<string, number>();
  for (const m of d.marks) s.set(m.expr, 5);
  for (const c of d.cards) if (c.lastRating <= 2) s.set(c.expr, (s.get(c.expr) ?? 0) + (c.lastRating === 1 ? 4 : 2));
  return [...s].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id);
}
