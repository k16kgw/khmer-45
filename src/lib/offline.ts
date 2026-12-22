import { audioCacheName, audioUrl } from './base';
import { clipRequests } from './clips';
import { audioIndex, availableDays, content } from './content';

export interface AudioFile { file: string; bytes: number; day: number }
/** 重複を除いた音声ファイルの一覧。先行版では対象外の日を含まない。 */
export const audioFiles: AudioFile[] = (() => {
  const m = new Map<string, AudioFile>();
  for (const [file, bytes, , day] of Object.values(audioIndex)) if (day < (m.get(file)?.day ?? Infinity)) m.set(file, { file, bytes, day });
  return [...m.values()].sort((x, y) => x.day - y.day);
})();

export const cacheAvailable = () => typeof caches !== 'undefined';

export async function cachedFiles(): Promise<Set<string>> {
  if (!cacheAvailable()) return new Set();
  const c = await caches.open(audioCacheName());
  const keys = new Set((await c.keys()).map((r) => r.url));
  return new Set(audioFiles.filter((f) => keys.has(audioUrl(f.file))).map((f) => f.file));
}

const required = clipRequests(content);
/** その日に要る音声が、この版にすべて収録されているか。 */
export const audioComplete = (day: number) => required.every((r) => r.day !== day || !!audioIndex[r.key]);

/** 通信なしで使える連続した日数。未収録の音声がある日は、使えるとは数えない。 */
export function readyDays(cached: Set<string>): number {
  let n = 0;
  for (let d = 1; d <= availableDays; d++) {
    if (!audioComplete(d) || audioFiles.some((f) => f.day === d && !cached.has(f.file))) break;
    n = d;
  }
  return n;
}

export interface Progress { done: number; total: number; bytes: number; failed: string[] }

export async function saveFiles(files: AudioFile[], onProgress: (p: Progress) => void, signal?: AbortSignal): Promise<Progress> {
  const cache = await caches.open(audioCacheName());
  const have = await cachedFiles();
  const todo = files.filter((f) => !have.has(f.file));
  const p: Progress = { done: files.length - todo.length, total: files.length, bytes: files.reduce((a, f) => a + (have.has(f.file) ? f.bytes : 0), 0), failed: [] };
  onProgress({ ...p });
  let i = 0;
  const worker = async () => {
    while (i < todo.length && !signal?.aborted) {
      const f = todo[i++]!;
      try {
        const r = await fetch(audioUrl(f.file), { cache: 'reload', ...(signal ? { signal } : {}) });
        const b = await r.blob();
        // 途中で切れた応答や、エラーページを保存しない
        if (!r.ok || r.status !== 200 || b.size !== f.bytes) throw new Error('size');
        await cache.put(audioUrl(f.file), new Response(b, { headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': String(b.size) } }));
        p.done++; p.bytes += f.bytes;
      } catch { if (!signal?.aborted) p.failed.push(f.file); }
      onProgress({ ...p, failed: [...p.failed] });
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return p;
}

/** 台帳から外れた古い音声だけを消す。他のアプリのキャッシュには触れない。 */
export async function dropStale(): Promise<void> {
  if (!cacheAvailable()) return;
  const c = await caches.open(audioCacheName());
  const valid = new Set(audioFiles.map((f) => audioUrl(f.file)));
  await Promise.all((await c.keys()).filter((r) => !valid.has(r.url)).map((r) => c.delete(r)));
}
