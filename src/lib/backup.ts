import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { z } from 'zod';
import { isLocalDate } from './dates';
import { TABLE_NAMES, TABLES, type TableName } from './db';
import { DEFAULT_SETTINGS, type RecordingRow, type UserData } from './types';

export const BACKUP_FORMAT = 'khmer-45-backup';
export const BACKUP_VERSION = 1;

const date = z.string().refine(isLocalDate, '日付の形式が正しくありません');
const at = z.iso.datetime();
const id = z.string().min(1).max(200);
const txt = z.string().max(5000);
const skill = z.enum(['listen', 'speak']);
const rating = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
const num = z.number().finite();
const card = z.strictObject({ due: at, stability: num, difficulty: num, elapsed_days: num, scheduled_days: num, learning_steps: num, reps: num, lapses: num, state: z.number().int().min(0).max(3), last_review: at.optional() });
const mode = z.enum(['one', 'five', 'lesson', 'evening', 'commute', 'rehearsal', 'weak']);
const activity = z.enum(['heard', 'imitated', 'recalled', 'substituted', 'responded', 'rehearsed']);
const phase = z.enum(['guide', 'listen', 'repeat', 'answer', 'model']);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const step = z.union([
  z.strictObject({ t: z.literal('clip'), key: id, phase, line: num.optional() }),
  z.strictObject({ t: z.literal('wait'), ms: z.number().min(0).max(120_000), phase, gap: z.boolean().optional(), line: num.optional(), model: id.optional() }),
]);
const session = z.strictObject({
  id, mode, title: txt, minutes: num, estimate: num, day: num.optional(), createdAt: at, localDate: date, item: z.number().int().min(0), step: z.number().int().min(0), done: z.boolean(), rated: z.boolean(),
  rate: z.array(z.strictObject({ id, skill })),
  items: z.array(z.strictObject({
    kind: z.enum(['guide', 'dialogue', 'new', 'recall', 'listen-check', 'substitute', 'respond', 'rehearse', 'commute']), label: txt, hint: txt.optional(), subject: id.optional(), prompt: id.optional(),
    skill: skill.optional(), activity: activity.optional(), dialogue: id.optional(), textOnly: z.boolean().optional(), steps: z.array(step),
  })),
});
const settings = z.strictObject({
  startDate: date.nullable(), travelDate: date.nullable(), speaker: z.enum(['male', 'female']).nullable(),
  minutes: z.union([z.literal(15), z.literal(30)]), commuteMinutes: z.union([z.literal(10), z.literal(20), z.literal(30)]),
  waitShort: z.number().min(1).max(30), waitNormal: z.number().min(1).max(30), waitLong: z.number().min(1).max(30), kmSpeed: z.enum(['normal', 'slow']), jaRate: z.number().min(0.5).max(2),
  allowDeviceVoice: z.boolean(), showKana: z.boolean(), largeText: z.boolean(), morning: time, evening: time,
}).partial().transform((s) => ({ ...DEFAULT_SETTINGS, ...s }));

const DataSchema = z.strictObject({
  settings, session: session.nullable(),
  cards: z.array(z.strictObject({ id, expr: id, skill, card, lastRating: rating })),
  reviews: z.array(z.strictObject({ id, session: id, expr: id, skill, rating, at, localDate: date, prev: card.nullable(), prevRating: rating.nullable() })),
  exposures: z.array(z.strictObject({ id, expr: id, activity, localDate: date, count: z.number().int().positive(), lastAt: at })),
  marks: z.array(z.strictObject({ expr: id, at, localDate: date })),
  lessons: z.array(z.strictObject({ day: z.number().int().min(1).max(45), completedAt: at, localDate: date, session: id })),
  study: z.array(z.strictObject({ id, session: id, mode, localDate: date, seconds: z.number().min(0), lastAt: at })),
  customs: z.array(z.strictObject({ id: z.string().regex(/^my-/), ja: txt, km: txt, kana: txt, review: z.boolean(), createdAt: at, localDate: date })),
  conversations: z.array(z.strictObject({ id, at, localDate: date, day: num.nullable(), outcome: z.enum(['understood', 'couldnt-say', 'couldnt-hear', 'learned']), expr: id.nullable(), note: txt })),
  favorites: z.array(z.strictObject({ expr: id, at })),
  nativeOk: z.array(z.strictObject({ expr: id, km: txt, at })),
});
const RecordingMeta = z.strictObject({ id, name: txt, mime: z.string().regex(/^(audio|video)\/[\w.+-]+(;.*)?$/), addedAt: at, file: z.string().regex(/^recordings\/\d+\.bin$/) });
const BackupSchema = z.strictObject({
  format: z.literal(BACKUP_FORMAT), version: z.literal(BACKUP_VERSION), exportedAt: at,
  counts: z.record(z.string(), z.number().int()), data: DataSchema, recordings: z.array(RecordingMeta).optional(),
});

export class BackupError extends Error {}

const countsOf = (d: UserData) => Object.fromEntries(TABLE_NAMES.map((t) => [t, d[t].length]));

export function makeBackup(d: UserData, now: Date) {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), counts: countsOf(d), data: d };
}

export async function makeArchive(d: UserData, recs: RecordingRow[], now: Date): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const meta = [];
  for (const [i, r] of recs.entries()) {
    const file = `recordings/${i}.bin`;
    files[file] = new Uint8Array(await r.blob.arrayBuffer());
    meta.push({ id: r.id, name: r.name, mime: r.mime, addedAt: r.addedAt, file });
  }
  files['backup.json'] = strToU8(JSON.stringify({ ...makeBackup(d, now), recordings: meta }));
  return zipSync(files, { level: 0 });
}

export interface ParsedBackup { data: UserData; recordings: RecordingRow[] | null; exportedAt: string; counts: Record<string, number> }

/** 形式・件数・重複を検査する。ここを通るまで既存の記録には触れない。 */
export function parseBackup(bytes: Uint8Array): ParsedBackup {
  let json = bytes, zip: Record<string, Uint8Array> | null = null;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    try { zip = unzipSync(bytes); } catch { throw new BackupError('アーカイブが壊れているため、読み込めません。'); }
    const j = zip['backup.json'];
    if (!j) throw new BackupError('このアーカイブには記録（backup.json）が入っていません。');
    json = j;
  }
  let raw: unknown;
  try { raw = JSON.parse(strFromU8(json)); } catch { throw new BackupError('ファイルが壊れているか、JSON形式ではありません。'); }
  const head = raw as { format?: unknown; version?: unknown } | null;
  if (typeof head !== 'object' || head?.format !== BACKUP_FORMAT) throw new BackupError('Khmer 45 のバックアップではありません。');
  if (typeof head.version === 'number' && head.version > BACKUP_VERSION) throw new BackupError('新しい版で作られたバックアップです。アプリを更新してから読み込んでください。');
  const r = BackupSchema.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0]!;
    throw new BackupError(`内容が正しくありません（${i.path.join('.') || '全体'}）。`);
  }
  const { data, counts, exportedAt, recordings } = r.data;
  for (const t of TABLE_NAMES) {
    const key = TABLES[t], rows = data[t] as unknown as Record<string, unknown>[];
    if (counts[t] !== rows.length) throw new BackupError(`件数が一致しません（${t}）。ファイルが途中で切れている可能性があります。`);
    if (new Set(rows.map((x) => x[key])).size !== rows.length) throw new BackupError(`同じ記録が重複しています（${t}）。`);
  }
  let recs: RecordingRow[] | null = null;
  if (zip && recordings) {
    if (new Set(recordings.map((x) => x.id)).size !== recordings.length) throw new BackupError('音声の登録が重複しています。');
    recs = recordings.map((m) => {
      const b = zip[m.file];
      if (!b?.length) throw new BackupError(`音声ファイルが欠けています（${m.name}）。`);
      return { id: m.id, name: m.name, mime: m.mime, addedAt: m.addedAt, blob: new Blob([b.slice()], { type: m.mime }) };
    });
  }
  return { data: data as UserData, recordings: recs, exportedAt, counts };
}

/** 今の記録に足りない分だけを加える。同じIDは新しい方を残す。 */
export function mergeData(cur: UserData, add: UserData): UserData {
  const stamp = (r: Record<string, unknown>): string => {
    const c = r.card as { last_review?: string } | undefined;
    return String(r.lastAt ?? r.at ?? r.completedAt ?? c?.last_review ?? r.createdAt ?? '');
  };
  const out = { ...cur } as unknown as Record<string, unknown>;
  for (const t of TABLE_NAMES as TableName[]) {
    const key = TABLES[t];
    const m = new Map<unknown, Record<string, unknown>>();
    for (const row of [...cur[t], ...add[t]] as unknown as Record<string, unknown>[]) {
      const old = m.get(row[key]);
      // 課の完了日は最初の記録を守る
      if (!old || (t === 'lessons' ? stamp(row) < stamp(old) : stamp(row) > stamp(old))) m.set(row[key], row);
    }
    out[t] = [...m.values()];
  }
  return out as unknown as UserData;
}
