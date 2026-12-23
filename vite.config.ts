import { cpSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { isDoubtful, type Manifest } from './src/lib/schema';

const root = import.meta.dirname;
const CLIPS = join(root, 'audio/clips');
/** 先行版: PREVIEW_DAYS=7 のように指定すると、その日までの音声だけを含める。 */
const DAYS = Number(process.env.PREVIEW_DAYS || 45);
if (!Number.isInteger(DAYS) || DAYS < 1 || DAYS > 45) throw new Error('PREVIEW_DAYS は1〜45の整数で指定してください');

const manifest = (): Manifest => {
  const p = join(root, 'content/audio-manifest.json');
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Manifest) : { manifestVersion: 1, generatedAt: '', sources: {}, entries: [] };
};
const included = () => manifest().entries.filter((e) => e.day <= DAYS && existsSync(join(CLIPS, e.file)));

function audioPlugin(): Plugin {
  const V = 'virtual:audio';
  return {
    name: 'khmer45-audio',
    resolveId: (id) => (id === V ? '\0' + V : undefined),
    load(id) {
      if (id !== '\0' + V) return;
      const m = manifest();
      const index = Object.fromEntries(included().map((e) => [e.key, [e.file, e.bytes, e.duration, e.day, isDoubtful(e) ? 1 : 0]]));
      const sources = Object.entries(m.sources).map(([lang, s]) => ({ lang, ...s }));
      return `export const audioIndex=${JSON.stringify(index)};export const availableDays=${DAYS};export const audioSources=${JSON.stringify(sources)};`;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /\/audio\/((?:ja|km)\/[\w-]+\.mp3)/.exec(req.url ?? '');
        const f = m && join(CLIPS, m[1]!);
        if (!f || !existsSync(f)) { next(); return; }
        res.setHeader('Content-Type', 'audio/mpeg'); res.setHeader('Content-Length', statSync(f).size); createReadStream(f).pipe(res);
      });
    },
    writeBundle(o) {
      for (const f of new Set(included().map((e) => e.file))) {
        const to = join(o.dir!, 'audio', f);
        mkdirSync(join(to, '..'), { recursive: true }); cpSync(join(CLIPS, f), to);
      }
    },
  };
}

/** ビルド結果の一覧を埋め込んだ Service Worker を出力する。音声は一覧に含めず、アプリから保存する。 */
function swPlugin(): Plugin {
  let dir = '';
  return {
    name: 'khmer45-sw', apply: 'build',
    configResolved(c) { dir = join(root, c.build.outDir); },
    closeBundle() {
      const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
      const files = walk(dir).map((f) => relative(dir, f)).filter((f) => !f.startsWith('audio/') && f !== 'sw.js' && !f.endsWith('.map')).sort();
      const h = createHash('sha256');
      for (const f of files) h.update(f).update(readFileSync(join(dir, f)));
      const src = readFileSync(join(root, 'src/sw.js'), 'utf8');
      writeFileSync(join(dir, 'sw.js'), src.replace('__VERSION__', h.update(src).digest('hex').slice(0, 12)).replace("['__FILES__']", JSON.stringify(files)));
    },
  };
}

export default defineConfig({
  // 相対パスにすると、同じビルドがルートでもサブパスでも動く
  base: './',
  plugins: [react(), audioPlugin(), swPlugin()],
  build: { target: 'es2022', assetsInlineLimit: 0 },
});
