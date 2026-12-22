/** 教材の形式、参照、45日の構成、件数を検査する。 */
import { TARGETS, contentCounts, validateContent } from '../src/lib/validate';
import { loadContent } from './load-content';

const c = loadContent();
const errors = validateContent(c);
const n = contentCounts(c);
console.log(`表現 ${n.expressions}（自分が言う ${n.speak}、相手から聞く ${n.expressions - n.speak}） / 会話 ${n.dialogues} / 入れ替え ${n.substitutions}構文・${n.substitutionSentences}文 / スタッフへの質問 ${n.clinic} / 母語話者確認済み ${n.verified}`);
for (const [k, t] of Object.entries(TARGETS)) {
  const v = k === 'total' ? n.expressions : n[k as 'speak' | 'substitutions' | 'clinic'];
  if (v < t) console.warn(`制作目標に不足: ${k} ${v}/${t}`);
}
if (errors.length) { console.error(errors.map((x) => `NG ${x}`).join('\n')); process.exit(1); }
console.log('教材の検査: 合格');
