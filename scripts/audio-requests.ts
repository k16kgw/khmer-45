/** 教材から、必要な音声部品の一覧 audio/requests.json を作る。 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { clipRequests } from '../src/lib/clips';
import { loadContent, root } from './load-content';

const reqs = clipRequests(loadContent());
mkdirSync(`${root}audio`, { recursive: true });
writeFileSync(`${root}audio/requests.json`, JSON.stringify(reqs, null, 1) + '\n');
console.log(`ja ${reqs.filter((r) => r.lang === 'ja').length} / km ${reqs.filter((r) => r.lang === 'km').length}`);
