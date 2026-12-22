import { mkdirSync, writeFileSync } from 'node:fs';
import { reviewCsv } from '../src/lib/csv';
import { loadContent, root } from './load-content';
mkdirSync(`${root}docs`, { recursive: true });
writeFileSync(`${root}docs/khmer45-review.csv`, reviewCsv(loadContent()));
