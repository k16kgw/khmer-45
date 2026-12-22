import type { LocalDate } from './dates';

export type Skill = 'listen' | 'speak';
export type RatingValue = 1 | 2 | 3 | 4;
export const RATING_LABEL: Record<RatingValue, string> = { 1: 'もう一度', 2: '難しい', 3: 'できた', 4: '簡単' };
export type Activity = 'heard' | 'imitated' | 'recalled' | 'substituted' | 'responded' | 'rehearsed';
export type Mode = 'one' | 'five' | 'lesson' | 'evening' | 'commute' | 'rehearsal' | 'weak';
export type Phase = 'guide' | 'listen' | 'repeat' | 'answer' | 'model';

export type Step =
  | { t: 'clip'; key: string; phase: Phase; line?: number }
  | { t: 'wait'; ms: number; phase: Phase; gap?: boolean; line?: number; model?: string };

export interface Item {
  kind: 'guide' | 'dialogue' | 'new' | 'recall' | 'listen-check' | 'substitute' | 'respond' | 'rehearse' | 'commute';
  label: string;
  /** 画面に最初から出してよい日本語の手がかり。答えは入れない。 */
  hint?: string;
  /** 練習対象（表現・入れ替え文・自作表現のID）。 */
  subject?: string;
  /** 相手の発話として流す表現。 */
  prompt?: string;
  skill?: Skill;
  activity?: Exclude<Activity, 'heard' | 'imitated'>;
  dialogue?: string;
  textOnly?: boolean;
  steps: Step[];
}
export interface SessionPlan { mode: Mode; day?: number; title: string; minutes: number; items: Item[]; rate: { id: string; skill: Skill }[]; estimate: number }
export interface Session extends SessionPlan { id: string; createdAt: string; localDate: LocalDate; item: number; step: number; done: boolean; rated: boolean }

export interface Settings {
  startDate: LocalDate | null; travelDate: LocalDate | null;
  speaker: 'male' | 'female' | null;
  minutes: 15 | 30; commuteMinutes: 10 | 20 | 30;
  waitShort: number; waitNormal: number; waitLong: number;
  kmSpeed: 'normal' | 'slow'; jaRate: number;
  allowDeviceVoice: boolean; showKana: boolean; largeText: boolean;
  morning: string; evening: string;
}
export const DEFAULT_SETTINGS: Settings = {
  startDate: null, travelDate: null, speaker: null, minutes: 15, commuteMinutes: 10, waitShort: 3, waitNormal: 5, waitLong: 8,
  kmSpeed: 'normal', jaRate: 1, allowDeviceVoice: false, showKana: true, largeText: false, morning: '07:30', evening: '21:00',
};

export interface CardData {
  due: string; stability: number; difficulty: number; elapsed_days: number; scheduled_days: number; learning_steps: number;
  reps: number; lapses: number; state: number; last_review?: string;
}
export interface CardRow { id: string; expr: string; skill: Skill; card: CardData; lastRating: RatingValue }
export interface ReviewRow {
  id: string; session: string; expr: string; skill: Skill; rating: RatingValue; at: string; localDate: LocalDate; prev: CardData | null; prevRating: RatingValue | null;
}
export interface ExposureRow { id: string; expr: string; activity: Activity; localDate: LocalDate; count: number; lastAt: string }
export interface MarkRow { expr: string; at: string; localDate: LocalDate }
export interface LessonRow { day: number; completedAt: string; localDate: LocalDate; session: string }
export interface StudyRow { id: string; session: string; mode: Mode; localDate: LocalDate; seconds: number; lastAt: string }
export interface CustomRow { id: string; ja: string; km: string; kana: string; review: boolean; createdAt: string; localDate: LocalDate }
export type Outcome = 'understood' | 'couldnt-say' | 'couldnt-hear' | 'learned';
export const OUTCOME_LABEL: Record<Outcome, string> = {
  understood: '通じた', 'couldnt-say': '言えなかった', 'couldnt-hear': '聞き取れなかった', learned: '教わった自然な表現',
};
export interface ConversationRow { id: string; at: string; localDate: LocalDate; day: number | null; outcome: Outcome; expr: string | null; note: string }
export interface FavoriteRow { expr: string; at: string }
/** 利用者が母語話者に確認したと端末内で記録したもの。文が変われば無効になる。 */
export interface NativeOkRow { expr: string; km: string; at: string }
export interface RecordingRow { id: string; blob: Blob; name: string; mime: string; addedAt: string }

export interface UserData {
  settings: Settings; session: Session | null;
  cards: CardRow[]; reviews: ReviewRow[]; exposures: ExposureRow[]; marks: MarkRow[]; lessons: LessonRow[]; study: StudyRow[];
  customs: CustomRow[]; conversations: ConversationRow[]; favorites: FavoriteRow[]; nativeOk: NativeOkRow[];
}
