import { clipRequests } from './clips';
import type { Content, Manifest } from './schema';

const KHMER = /[\u1780-\u17ff]/;
/** 教材の整合性。問題の一覧を返す（空なら合格）。 */
export function validateContent(c: Content): string[] {
  const e: string[] = [];
  const dup = (what: string, ids: (string | number)[]) => { const s = new Set<string | number>(); for (const i of ids) { if (s.has(i)) e.push(`${what}: IDの重複 ${i}`); s.add(i); } };
  dup('表現', c.expressions.map((x) => x.id)); dup('会話', c.dialogues.map((x) => x.id)); dup('日', c.days.map((x) => x.day)); dup('入れ替え', c.substitutions.map((x) => x.id));
  dup('入れ替え文', c.substitutions.flatMap((s) => s.items.flatMap((v) => ('id' in v ? [v.id] : [])))); dup('指示', c.prompts.map((x) => x.id));
  dup('クメール語の文', [...c.expressions.map((x) => x.km), ...c.substitutions.flatMap((s) => s.items.flatMap((v) => ('id' in v ? [v.km] : [])))]);
  const ex = new Map(c.expressions.map((x) => [x.id, x])), dl = new Map(c.dialogues.map((x) => [x.id, x])), sb = new Map(c.substitutions.map((x) => [x.id, x]));
  for (let d = 1; d <= 45; d++) if (!c.days.some((x) => x.day === d)) e.push(`Day ${d}: 欠番`);
  const goals = new Set<string>();
  for (const d of c.days) {
    const w = `Day ${d.day}`;
    if (goals.has(d.goal)) e.push(`${w}: 目標が他の日と同じ`); goals.add(d.goal);
    const intro = c.expressions.filter((x) => x.introducedDay === d.day).map((x) => x.id);
    if ([...intro].sort().join() !== [...d.newExpressions].sort().join()) e.push(`${w}: 新規表現の一覧と導入日が一致しない`);
    if (d.day >= 41 && (intro.length || c.substitutions.some((s) => s.day === d.day))) e.push(`${w}: 最後の5日間に新規導入がある`);
    if (d.day <= 40 && !intro.length) e.push(`${w}: 新規表現がない`);
    const known = (id: string, where: string) => { const x = ex.get(id); if (!x) e.push(`${w}: ${where}に未定義の参照 ${id}`); else if (x.introducedDay > d.day) e.push(`${w}: ${where}に未導入の表現 ${id}（Day ${x.introducedDay}）`); };
    d.drill.forEach((i) => known(i, '出題'));
    const g = dl.get(d.dialogue);
    if (!g) e.push(`${w}: 会話 ${d.dialogue} が未定義`);
    else {
      if (g.day !== d.day) e.push(`${w}: 会話の日付が一致しない`);
      g.lines.forEach((l) => { known(l.expr, '会話'); if (l.altFemale) known(l.altFemale, '会話'); });
      if (!g.lines.some((l) => l.role === 'learner') || !g.lines.some((l) => l.role === 'partner')) e.push(`${w}: 会話に両方の役がない`);
      g.lines.forEach((l) => { const x = ex.get(l.expr); if (l.role === 'learner' && x?.speaker === 'male' && !l.altFemale) e.push(`${w}: 男性の表現 ${l.expr} に女性用の対応がない`); });
    }
    for (const s of d.substitutions) { const x = sb.get(s); if (!x) e.push(`${w}: 入れ替え ${s} が未定義`); else if (x.day !== d.day) e.push(`${w}: 入れ替え ${s} の日付が一致しない`); }
    d.conversationPractice?.partnerQuestions.forEach((i) => known(i, '会話練習'));
  }
  if (new Set(c.dialogues.map((d) => d.lines.map((l) => l.role[0] + l.expr).join())).size !== c.dialogues.length) e.push('会話: 同じ対話が別の日に使われている');
  for (const s of c.substitutions) {
    if (!('expr' in s.items[0]!)) e.push(`${s.id}: 最初の項目は学習済みの表現にする`);
    for (const v of s.items) if ('expr' in v) { const x = ex.get(v.expr); if (!x) e.push(`${s.id}: 未定義の参照 ${v.expr}`); else if (x.introducedDay > s.day) e.push(`${s.id}: 未導入の表現 ${v.expr}`); }
    if (!c.days.some((d) => d.substitutions.includes(s.id))) e.push(`${s.id}: どの日にも割り当てられていない`);
  }
  for (const x of c.expressions) {
    if (!KHMER.test(x.km)) e.push(`${x.id}: クメール文字がない`);
    if (x.mode === 'speak' && !x.cue) e.push(`${x.id}: 発話の課題文がない`);
    if (x.km.includes('ៗ') && !x.kmSpeech) e.push(`${x.id}: ៗ の読み上げ文がない`);
    if (/(眼|患者|検査|医師)/.test(x.ja) && x.scope !== 'staff-exchange') e.push(`${x.id}: 医療用語の使用範囲が未設定`);
    if ((x.languageStatus === 'native-verified') !== (x.basis.type === 'native-speaker')) e.push(`${x.id}: 言語確認の状態と根拠が一致しない`);
    x.related.forEach((r) => { if (!ex.has(r)) e.push(`${x.id}: 未定義の関連表現 ${r}`); });
  }
  return e;
}

export const TARGETS = { speak: 100, total: 200, substitutions: 30, clinic: 20 };
export function contentCounts(c: Content) {
  return {
    expressions: c.expressions.length, speak: c.expressions.filter((x) => x.mode === 'speak').length, substitutions: c.substitutions.length,
    substitutionSentences: c.substitutions.reduce((a, s) => a + s.items.length, 0), clinic: c.expressions.filter((x) => x.clinicQuestion).length,
    dialogues: c.dialogues.length, verified: c.expressions.filter((x) => x.languageStatus === 'native-verified').length,
  };
}

/** 必要な音源と台帳の照合。ファイルの中身は scripts/audio/check.py で調べる。 */
export function validateAudio(c: Content, m: Manifest, days: number) {
  const have = new Map(m.entries.map((x) => [x.key, x]));
  const need = clipRequests(c).filter((r) => r.day <= days);
  const missing = need.filter((r) => !have.has(r.key)), stale = need.filter((r) => { const x = have.get(r.key); return !!x && x.text !== r.text; });
  const by = (l: 'ja' | 'km') => ({ need: need.filter((r) => r.lang === l).length, ready: need.filter((r) => r.lang === l && have.get(r.key)?.text === r.text).length });
  const all = clipRequests(c);
  let contiguous = 0;
  for (let d = 1; d <= 45; d++) { if (all.some((r) => r.day === d && have.get(r.key)?.text !== r.text)) break; contiguous = d; }
  return { missing: missing.map((r) => r.key), stale: stale.map((r) => r.key), ja: by('ja'), km: by('km'), contiguous };
}
