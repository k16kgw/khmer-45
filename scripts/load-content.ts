import { readFileSync } from 'node:fs';
import { DaysFile, DialoguesFile, ExpressionsFile, PromptsFile, SubstitutionsFile, type Content } from '../src/lib/schema';

export const root = new URL('..', import.meta.url).pathname;
const read = (n: string): unknown => JSON.parse(readFileSync(`${root}content/${n}.json`, 'utf8'));

export function loadContent(): Content {
  return {
    expressions: ExpressionsFile.parse(read('expressions')).expressions,
    dialogues: DialoguesFile.parse(read('dialogues')).dialogues,
    days: DaysFile.parse(read('days')).days,
    substitutions: SubstitutionsFile.parse(read('substitutions')).substitutions,
    prompts: PromptsFile.parse(read('prompts')).prompts,
  };
}
