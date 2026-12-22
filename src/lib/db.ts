import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  DEFAULT_SETTINGS, type CardRow, type ConversationRow, type CustomRow, type ExposureRow, type FavoriteRow, type LessonRow, type MarkRow,
  type NativeOkRow, type RecordingRow, type ReviewRow, type Session, type Settings, type StudyRow, type UserData,
} from './types';

interface Schema extends DBSchema {
  kv: { key: string; value: unknown };
  cards: { key: string; value: CardRow };
  reviews: { key: string; value: ReviewRow };
  exposures: { key: string; value: ExposureRow };
  marks: { key: string; value: MarkRow };
  lessons: { key: number; value: LessonRow };
  study: { key: string; value: StudyRow };
  customs: { key: string; value: CustomRow };
  conversations: { key: string; value: ConversationRow };
  favorites: { key: string; value: FavoriteRow };
  nativeOk: { key: string; value: NativeOkRow };
  recordings: { key: string; value: RecordingRow };
}
export type Db = IDBPDatabase<Schema>;
export const TABLES = {
  cards: 'id', reviews: 'id', exposures: 'id', marks: 'expr', lessons: 'day', study: 'id', customs: 'id', conversations: 'id', favorites: 'expr', nativeOk: 'expr',
} as const;
export type TableName = keyof typeof TABLES;
export const TABLE_NAMES = Object.keys(TABLES) as TableName[];

/** 同じオリジンの他アプリと混ざらないよう、配備パスを名前に含める。 */
export const dbName = (base: string) => `khmer-45:${base}`;

export function openDb(name: string): Promise<Db> {
  return openDB<Schema>(name, 1, {
    upgrade(db) {
      db.createObjectStore('kv');
      for (const t of TABLE_NAMES) db.createObjectStore(t, { keyPath: TABLES[t] } as IDBObjectStoreParameters);
      db.createObjectStore('recordings', { keyPath: 'id' });
    },
  });
}

export async function readAll(db: Db): Promise<UserData> {
  const tx = db.transaction(['kv', ...TABLE_NAMES], 'readonly');
  const [settings, session, ...rows] = await Promise.all([
    tx.objectStore('kv').get('settings'), tx.objectStore('kv').get('session'), ...TABLE_NAMES.map((t) => tx.objectStore(t).getAll()),
  ]);
  await tx.done;
  const tables = Object.fromEntries(TABLE_NAMES.map((t, i) => [t, rows[i]])) as unknown as Omit<UserData, 'settings' | 'session'>;
  return { settings: { ...DEFAULT_SETTINGS, ...(settings as Partial<Settings> | undefined) }, session: (session as Session | undefined) ?? null, ...tables };
}

/** 復元。1つのトランザクションで入れ替えるので、途中で失敗すれば元の記録が残る。 */
export async function writeAll(db: Db, data: UserData, recordings: RecordingRow[] | null): Promise<void> {
  const tx = db.transaction(['kv', 'recordings', ...TABLE_NAMES], 'readwrite');
  // 個々の要求の失敗は tx.done でまとめて受け取る
  const run = (p: Promise<unknown>) => { p.catch(() => undefined); };
  tx.done.catch(() => undefined);
  try {
    const kv = tx.objectStore('kv');
    run(kv.put(data.settings, 'settings'));
    if (data.session) run(kv.put(data.session, 'session')); else run(kv.delete('session'));
    for (const t of TABLE_NAMES) {
      const st = tx.objectStore(t);
      run(st.clear());
      for (const row of data[t]) run((st.put as (v: unknown) => Promise<unknown>)(row));
    }
    if (recordings) {
      const st = tx.objectStore('recordings');
      run(st.clear());
      for (const r of recordings) run(st.put(r));
    }
    await tx.done;
  } catch (e) {
    try { tx.abort(); } catch { /* すでに中断済み */ }
    throw e;
  }
}
