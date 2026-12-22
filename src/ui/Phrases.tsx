import { useMemo, useRef, useState } from 'react';
import { content, exprById } from '../lib/content';
import { SCENES, type Expression, type Scene } from '../lib/schema';
import type { CustomRow } from '../lib/types';
import { Icon, isVerified, Km, PlayButtons, VerifiedTag } from './parts';
import { store, useStore } from './store';

const PINS = ['km-0027', 'km-0028', 'km-0182'];
const norm = (s: string) => s.normalize('NFKC').replace(/[\s\u200b・。、?？]/g, '').toLowerCase();
const hira = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

export function Phrases() {
  const { data } = useStore();
  const target = location.hash.split('/')[2];
  const [q, setQ] = useState(target && exprById.has(target) ? exprById.get(target)!.ja : '');
  const [scene, setScene] = useState<Scene | 'all' | 'fav' | 'verified' | 'clinic'>('all');
  const fav = useMemo(() => new Set(data.favorites.map((f) => f.expr)), [data.favorites]);
  const nq = hira(norm(q));
  const list = content.expressions.filter((e) =>
    (scene === 'all' || (scene === 'fav' ? fav.has(e.id) : scene === 'verified' ? isVerified(e.id) : scene === 'clinic' ? e.clinicQuestion : e.scene === scene))
    && (!nq || [e.ja, e.km, e.kana, e.id].some((t) => hira(norm(t)).includes(nq))));
  const chip = (k: typeof scene, label: string) => <button key={k} type="button" aria-pressed={scene === k} onClick={() => setScene(k)}>{label}</button>;
  return (
    <>
      <h1>会話帳</h1>
      <div className="pins" role="group" aria-label="すぐ使う表現">
        {PINS.map((id) => <Pin key={id} e={exprById.get(id)!} />)}
      </div>
      <label className="f" style={{ marginTop: '1.2rem' }}><span>日本語・クメール語・カナで検索</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <div className="chips" role="group" aria-label="場面で絞り込む">
        {chip('all', 'すべて')}{chip('fav', 'お気に入り')}{chip('clinic', 'スタッフへの質問')}
        {(Object.keys(SCENES) as Scene[]).map((k) => chip(k, SCENES[k]))}
        {chip('verified', '確認済み')}
      </div>
      <p className="sub" role="status">{list.length}件</p>
      {list.length === 0 && <p>{scene === 'fav' ? '表現を開いて「お気に入り」を押すと、ここに並びます。' : scene === 'verified' ? '母語話者に確認した表現は、まだありません。' : '見つかりませんでした。短い言葉で検索してみてください。'}</p>}
      <ul className="list">{list.map((e) => <Row key={e.id} e={e} fav={fav.has(e.id)} open={e.id === target} />)}</ul>
      <Customs />
    </>
  );
}

function Pin({ e }: { e: Expression }) {
  const { single } = useStore();
  const key = `km/${e.id}/normal`;
  return (
    <button type="button" onClick={() => (single === key ? store.stopOnce() : void store.playOnce(key))}>
      <Icon name={single === key ? 'pause' : 'sound'} /><span><b>{e.ja}</b><br /><span lang="km">{e.km}</span></span>
    </button>
  );
}

function Row({ e, fav, open }: { e: Expression; fav: boolean; open: boolean }) {
  return (
    <li className="phrase">
      <div className="row between"><p className="ja grow">{e.ja}</p><VerifiedTag id={e.id} /></div>
      <Km>{e.km}</Km>
      <p className="sub">{e.kana}</p>
      <PlayButtons id={e.id} />
      <details open={open} style={{ borderBottom: 0 }}>
        <summary>詳しく</summary>
        <div className="stack">
          {e.note && <p>{e.note}</p>}
          {e.speaker !== 'any' && <p>{e.speaker === 'male' ? '男性' : '女性'}が自分のこととして使う表現です。</p>}
          {e.scope === 'staff-exchange' && <p className="note">医療スタッフとの研究交流用です。診断、患者さんへの検査指示、研究参加の説明や同意の取得には使えません。</p>}
          {e.related.length > 0 && <p className="sub">関連: {e.related.map((r) => exprById.get(r)!.ja).join('／')}</p>}
          <p className="sub">Day {e.introducedDay}　{SCENES[e.scene]}　{e.id}<br />根拠: {e.basis.note}</p>
          <div className="row">
            <button type="button" className="amber" aria-pressed={fav} onClick={() => store.toggleFavorite(e.id)}><Icon name="star" filled={fav} />お気に入り</button>
            <a className="btn" href={`#/show/${e.id}`}>大きく表示</a>
          </div>
          {e.languageStatus !== 'native-verified' && (
            <label className="check"><input type="checkbox" checked={store.nativeOk(e.id)} onChange={() => store.toggleNativeOk(e.id)} /><span>この文と使い方を、母語話者に確認してもらった</span></label>
          )}
          <Recording id={e.id} />
        </div>
      </details>
    </li>
  );
}

function Recording({ id }: { id: string }) {
  const { recordings } = useStore();
  const r = recordings.get(id), ref = useRef<HTMLInputElement>(null);
  return (
    <div>
      <input ref={ref} type="file" accept="audio/*" className="sr" tabIndex={-1} aria-hidden="true" data-testid={`rec-${id}`} onChange={(ev) => { const f = ev.target.files?.[0]; if (f) void store.addRecording(id, f); ev.target.value = ''; }} />
      <div className="row">
        <button type="button" onClick={() => ref.current?.click()}>{r ? '音源を差し替える' : '自分の音源を使う'}</button>
        {r && <button type="button" className="danger" onClick={() => void store.removeRecording(id)}>音源を外す</button>}
      </div>
      {r && <p className="sub">使用中: {r.name}（この端末だけに保存）</p>}
    </div>
  );
}

function Customs() {
  const { data } = useStore();
  const blank = { ja: '', km: '', kana: '', review: false };
  const [f, setF] = useState<Partial<CustomRow> & typeof blank>(blank);
  const set = (p: Partial<typeof blank>) => setF({ ...f, ...p });
  return (
    <section>
      <h2>自分で追加した表現とメモ</h2>
      <p className="sub">日本語だけのメモも保存できます。クメール語か音源を加えると、復習に入れられます。この端末の中だけに保存されます。患者さんの情報は書かないでください。</p>
      <ul className="list">
        {[...data.customs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((c) => (
          <li key={c.id} className="phrase stack">
            <div className="row between"><p className="ja grow">{c.ja}</p><span className={`tag ${c.km ? '' : 'un'}`}>{c.km ? (c.review ? '復習中' : '復習に入れていない') : '未解決のメモ'}</span></div>
            {c.km && <Km>{c.km}</Km>}
            {c.kana && <p className="sub">{c.kana}</p>}
            {c.km && <PlayButtons id={c.id} />}
            <div className="row">
              <button type="button" onClick={() => setF({ ...c })}>編集</button>
              {c.km && <button type="button" aria-pressed={c.review} onClick={() => store.saveCustom({ ...c, review: !c.review })}>復習に入れる</button>}
              <button type="button" className="danger" onClick={() => { if (f.id === c.id) setF(blank); store.deleteCustom(c.id); }}>削除</button>
            </div>
            <Recording id={c.id} />
          </li>
        ))}
      </ul>
      <form className="stack" style={{ marginTop: '1rem' }} onSubmit={(e) => { e.preventDefault(); if (!f.ja.trim()) return; store.saveCustom({ ...(f.id ? { id: f.id } : {}), ja: f.ja.trim(), km: f.km.trim(), kana: f.kana.trim(), review: f.review }); setF(blank); }}>
        <label className="f"><span>日本語（言いたかったこと）</span><input value={f.ja} maxLength={300} required onChange={(e) => set({ ja: e.target.value })} /></label>
        <label className="f"><span>クメール語（分かったら）</span><input lang="km" value={f.km} maxLength={300} onChange={(e) => set({ km: e.target.value })} /></label>
        <label className="f"><span>発音のメモ</span><input value={f.kana} maxLength={300} onChange={(e) => set({ kana: e.target.value })} /></label>
        <div className="row"><button type="submit" className="primary">{f.id ? '変更を保存' : '追加'}</button>{f.id && <button type="button" onClick={() => setF(blank)}>やめる</button>}</div>
      </form>
    </section>
  );
}

/** 相手に見せる画面。母語話者が確認した表現だけを出す。 */
export function ShowCard({ id }: { id: string }) {
  useStore();
  const e = exprById.get(id);
  const ok = !!e && isVerified(id);
  return (
    <div className="show">
      {ok ? <><Km>{e.km}</Km><div className="row" style={{ justifyContent: 'center' }}><PlayButtons id={id} /></div><p className="sub">{e.ja}</p></>
        : e ? <><p className="note" style={{ textAlign: 'left' }}>母語話者の確認が済んでいないため、相手に見せる画面には使えません。自分の練習用に大きく表示しています。</p><div><span className="tag un">練習用・未確認</span><Km>{e.km}</Km><p>{e.kana}</p><p>{e.ja}</p></div></>
          : <p>表現が見つかりません。</p>}
      <a className="btn" href="#/phrases">会話帳へ戻る</a>
    </div>
  );
}
