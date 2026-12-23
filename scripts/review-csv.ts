import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { reviewCsv } from '../src/lib/csv';
import { isDoubtful, ManifestSchema } from '../src/lib/schema';
import { loadContent, root } from './load-content';
const m = ManifestSchema.parse(JSON.parse(readFileSync(`${root}content/audio-manifest.json`, 'utf8')));
const ids = new Set(m.entries.filter(isDoubtful).map((e) => e.key.split('/')[1]!));
mkdirSync(`${root}docs`, { recursive: true });
writeFileSync(`${root}docs/khmer45-review.csv`, reviewCsv(loadContent(), (id) => ids.has(id)));
