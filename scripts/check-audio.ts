/** 必須音声がそろっているかを調べる。例: npm run check:audio -- --days 7 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { ManifestSchema, type Manifest } from '../src/lib/schema';
import { validateAudio } from '../src/lib/validate';
import { loadContent, root } from './load-content';

const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const p = `${root}content/audio-manifest.json`;
const m: Manifest = existsSync(p) ? ManifestSchema.parse(JSON.parse(readFileSync(p, 'utf8'))) : { manifestVersion: 1, generatedAt: '', sources: {}, entries: [] };
const present = m.entries.filter((e) => { const f = `${root}audio/clips/${e.file}`; return existsSync(f) && statSync(f).size === e.bytes; });
const v = validateAudio(loadContent(), { ...m, entries: present }, 45);
if (process.argv.includes('--contiguous')) { console.log(v.contiguous); process.exit(0); }
const days = Number(arg('--days') ?? 45);
if (!Number.isInteger(days) || days < 1 || days > 45) { console.error('--days は1〜45の整数です'); process.exit(1); }
const r = validateAudio(loadContent(), { ...m, entries: present }, days);
console.log(`Day 1〜${days} の音声: 日本語 ${r.ja.ready}/${r.ja.need}、クメール語 ${r.km.ready}/${r.km.need}（両言語がそろった連続日数: ${v.contiguous}）`);
const bad = [...r.missing, ...r.stale];
if (bad.length) { console.error(`不足または古い音声 ${bad.length} 件\n${bad.slice(0, 20).join('\n')}${bad.length > 20 ? '\n…' : ''}`); process.exit(1); }
console.log('音声の検査: 合格');
