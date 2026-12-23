import expressionsJson from '../../content/expressions.json';
import dialoguesJson from '../../content/dialogues.json';
import daysJson from '../../content/days.json';
import substitutionsJson from '../../content/substitutions.json';
import promptsJson from '../../content/prompts.json';
import { audioIndex, availableDays, audioSources } from 'virtual:audio';
import type { Content, Day, Dialogue, Expression, Substitution, SubVariant } from './schema';

// 形式と参照の検査はビルド前の検査（npm run check:content）で行う。
export const content = {
  expressions: expressionsJson.expressions, dialogues: dialoguesJson.dialogues, days: daysJson.days,
  substitutions: substitutionsJson.substitutions, prompts: promptsJson.prompts,
} as unknown as Content;

export const exprById = new Map<string, Expression>(content.expressions.map((e) => [e.id, e]));
export const dialogueById = new Map<string, Dialogue>(content.dialogues.map((d) => [d.id, d]));
export const dayByNumber = new Map<number, Day>(content.days.map((d) => [d.day, d]));
export const subById = new Map<string, Substitution>(content.substitutions.map((s) => [s.id, s]));
export const variantById = new Map<string, SubVariant>(
  content.substitutions.flatMap((s) => s.items).filter((v): v is SubVariant => 'id' in v).map((v) => [v.id, v]),
);
export { audioIndex, availableDays, audioSources };

export const doubtful = (id: string) => (['normal', 'slow'] as const).some((s) => audioIndex[`km/${id}/${s}`]?.[4] === 1);

export interface Phrase { id: string; ja: string; km: string; kana: string }
export function basePhrase(id: string): Phrase | undefined { return exprById.get(id) ?? variantById.get(id); }
