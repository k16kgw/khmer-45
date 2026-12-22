import { createEmptyCard, fsrs, type Card, type Grade } from 'ts-fsrs';
import { localDate, type LocalDate } from './dates';
import type { CardData, CardRow, RatingValue, ReviewRow, Skill } from './types';

// 短期ステップを使わず、「もう一度」でも翌日以降に出題する。
const scheduler = fsrs({ enable_fuzz: false, enable_short_term: false, request_retention: 0.9, maximum_interval: 60 });

const toCard = (d: CardData): Card => ({ ...d, due: new Date(d.due), last_review: d.last_review ? new Date(d.last_review) : undefined }) as Card;
const toData = (c: Card): CardData => ({
  due: c.due.toISOString(), stability: c.stability, difficulty: c.difficulty, elapsed_days: c.elapsed_days, scheduled_days: c.scheduled_days,
  learning_steps: c.learning_steps, reps: c.reps, lapses: c.lapses, state: c.state, ...(c.last_review ? { last_review: c.last_review.toISOString() } : {}),
});

export const cardId = (expr: string, skill: Skill) => `${expr}:${skill}`;
export const reviewId = (session: string, expr: string, skill: Skill) => `${session}:${expr}:${skill}`;

/**
 * 評価を1件反映する。同じセッションで同じ項目を評価し直した場合は、評価前のカードから計算し直し、二重に進めない。
 */
export function applyRating(input: {
  session: string; expr: string; skill: Skill; rating: RatingValue; now: Date; card: CardRow | undefined; existing: ReviewRow | undefined;
}): { card: CardRow; review: ReviewRow } {
  const { session, expr, skill, rating, card, existing } = input;
  const now = existing ? new Date(existing.at) : input.now;
  const prev = existing ? existing.prev : (card?.card ?? null);
  const next = scheduler.next(prev ? toCard(prev) : createEmptyCard(now), now, rating as Grade).card;
  return {
    card: { id: cardId(expr, skill), expr, skill, card: toData(next), lastRating: rating },
    review: {
      id: reviewId(session, expr, skill), session, expr, skill, rating, at: now.toISOString(),
      localDate: existing?.localDate ?? localDate(now), prev, prevRating: existing ? existing.prevRating : (card?.lastRating ?? null),
    },
  };
}

/** 期限を過ぎた日数。今日中に期限が来るものは0以上。 */
export function overdueDays(card: CardData, today: LocalDate): number {
  const due = localDate(new Date(card.due));
  return Math.round((Date.parse(today) - Date.parse(due)) / 86_400_000);
}
