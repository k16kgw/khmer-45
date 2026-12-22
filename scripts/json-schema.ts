/** 教材ファイルの JSON Schema を書き出す。エディターでの補完と検査に使う。 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { DaysFile, DialoguesFile, ExpressionsFile, ManifestSchema, PromptsFile, SubstitutionsFile } from '../src/lib/schema';
import { root } from './load-content';
mkdirSync(`${root}content/schema`, { recursive: true });
for (const [n, s] of Object.entries({ expressions: ExpressionsFile, dialogues: DialoguesFile, days: DaysFile, substitutions: SubstitutionsFile, prompts: PromptsFile, 'audio-manifest': ManifestSchema })) {
  writeFileSync(`${root}content/schema/${n}.schema.json`, JSON.stringify(z.toJSONSchema(s), null, 2) + '\n');
}
