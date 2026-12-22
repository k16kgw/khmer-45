import { SCENES, type Content } from './schema';

const q = (s: string | number) => `"${String(s).replaceAll('"', '""')}"`;
/** 第三者が見直すための対訳表。確認結果の記入欄を付ける。 */
export function reviewCsv(c: Content, doubtful: (id: string) => boolean): string {
  const head = ['ID', '種類', '導入日', '場面', '話し手', '日本語', 'クメール語', 'カナ', '補足', '使用範囲', '根拠', '言語確認', '音声確認', '音声の機械点検', '自然さ(1-5)', '修正案', '発音の問題', '確認日'];
  const spk = { any: 'だれでも', male: '男性', female: '女性' };
  const st = (s: string) => (s === 'native-verified' ? '確認済み' : '未確認');
  const check = (id: string) => (doubtful(id) ? '優先して確認' : '');
  const rows = [
    ...c.expressions.map((e) => [e.id, e.mode === 'speak' ? '自分が言う' : '相手から聞く', e.introducedDay, SCENES[e.scene], spk[e.speaker], e.ja, e.km, e.kana, e.note ?? '',
      e.scope === 'general' ? '一般' : 'スタッフとの研究交流', e.basis.note, st(e.languageStatus), st(e.audioStatus), check(e.id), '', '', '', '']),
    ...c.substitutions.flatMap((s) => s.items.flatMap((v) => ('id' in v ? [[v.id, '入れ替え', s.day, s.label, 'だれでも', v.ja, v.km, v.kana, s.frame, '一般', '本アプリ用に新規作成した下書き。', st(v.languageStatus), st(v.audioStatus), check(v.id), '', '', '', '']] : []))),
  ];
  // Excel でも文字化けしないよう BOM を付ける
  return '\ufeff' + [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
}
