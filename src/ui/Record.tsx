import { useState } from 'react';
import { basePhrase, content } from '../lib/content';
import { formatJa, localDate, type LocalDate } from '../lib/dates';
import { weakList } from '../lib/planner';
import { OUTCOME_LABEL, type Outcome } from '../lib/types';
import { Km, PlayButtons } from './parts';
import { store, useStore } from './store';

export function Record() {
  const { data, now } = useStore();
  const today = localDate(now);
  const studied = new Set([...data.study.filter((s) => s.seconds >= 30).map((s) => s.localDate), ...data.lessons.map((l) => l.localDate)]);
  const total = data.study.reduce((a, s) => a + s.seconds, 0);
  const heard = data.exposures.filter((e) => e.activity === 'heard').reduce((a, e) => a + e.count, 0);
  const said = data.reviews.filter((r) => r.skill === 'speak' && r.rating >= 3).length;
  const used = data.conversations.filter((c) => c.outcome === 'understood').length;
  const weak = weakList(data).map((id) => [id, basePhrase(id) ?? data.customs.find((c) => c.id === id)] as const).filter(([, p]) => p);
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60);
  return (
    <>
      <h1>記録</h1>
      <Calendar studied={studied} today={today} />
      <dl className="stats" style={{ marginTop: '1rem' }}>
        <div><dt>学習した日</dt><dd>{studied.size}<small>日</small></dd></div>
        <div><dt>実際の学習時間</dt><dd>{h > 0 && <>{h}<small>時間</small></>}{m}<small>分</small></dd></div>
        <div><dt>クメール語を聞いた回数</dt><dd>{heard}<small>回</small></dd></div>
        <div><dt>自力で言えたと評価</dt><dd>{said}<small>回</small></dd></div>
        <div><dt>会話で通じた</dt><dd>{used}<small>回</small></dd></div>
        <div><dt>学習した課</dt><dd>{data.lessons.length}<small>／45</small></dd></div>
      </dl>
      <Practice />
      <h2>苦手な表現</h2>
      {weak.length === 0 ? <p className="sub">練習中に「苦手」を押したり、「もう一度」「難しい」と評価したりした表現が並びます。</p> : (
        <>
          <button type="button" className="primary" onClick={() => { store.start(store.build().weak()); location.hash = '#/play'; }}>苦手をまとめて練習</button>
          <ul className="list">{weak.slice(0, 20).map(([id, p]) => <li key={id} className="phrase"><p className="ja">{p!.ja}</p><Km>{p!.km}</Km><PlayButtons id={id} /></li>)}</ul>
        </>
      )}
    </>
  );
}

function Calendar({ studied, today }: { studied: Set<LocalDate>; today: LocalDate }) {
  const [ym, setYm] = useState(today.slice(0, 7));
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [...Array<number>(lead).fill(0), ...Array.from({ length: n }, (_, i) => i + 1)];
  const move = (d: number) => setYm(new Date(Date.UTC(y, m - 1 + d, 1)).toISOString().slice(0, 7));
  return (
    <>
      <div className="row between"><button type="button" className="quiet" onClick={() => move(-1)}>前の月</button><b>{y}年{m}月</b><button type="button" className="quiet" onClick={() => move(1)}>次の月</button></div>
      <table className="cal">
        <caption className="sr">{y}年{m}月の学習日</caption>
        <thead><tr>{[...'日月火水木金土'].map((d) => <th key={d} scope="col">{d}</th>)}</tr></thead>
        <tbody>{Array.from({ length: Math.ceil(cells.length / 7) }, (_, w) => (
          <tr key={w}>{Array.from({ length: 7 }, (_, i) => {
            const d = cells[w * 7 + i], key = d ? `${ym}-${String(d).padStart(2, '0')}` : '';
            return <td key={i}>{d ? <span className={`${studied.has(key) ? 'did' : ''} ${key === today ? 'today' : ''}`}>{d}{studied.has(key) && <span className="sr">学習した日</span>}</span> : null}</td>;
          })}</tr>))}</tbody>
      </table>
    </>
  );
}

function Practice() {
  const { data } = useStore();
  const practised = new Set(data.conversations.map((c) => c.day));
  const done = new Set(data.lessons.map((l) => l.day));
  const all = content.days.filter((d) => d.conversationPractice);
  const reach = Math.max(1, ...done);
  const p = all.find((d) => d.day >= Math.min(reach, 5) && !practised.has(d.day)) ?? all.at(-1)!;
  const [outcome, setOutcome] = useState<Outcome>('understood');
  const [expr, setExpr] = useState('');
  const [note, setNote] = useState('');
  const [km, setKm] = useState('');
  const known = content.expressions.filter((e) => done.has(e.introducedDay) || p.conversationPractice!.partnerQuestions.includes(e.id));
  return (
    <section>
      <h2>次の会話練習</h2>
      <p>週に1、2回、クメール語を話す人と短く話してみましょう。最初は挨拶だけでも十分です。</p>
      <p><b>相手に聞いてもらう質問</b></p>
      <ul className="list">{p.conversationPractice!.partnerQuestions.map((id) => { const e = basePhrase(id)!; return <li key={id} className="phrase"><Km>{e.km}</Km><p className="sub">{e.ja}</p><PlayButtons id={id} /></li>; })}</ul>
      <p style={{ marginTop: '.8rem' }}><b>自分の課題</b>　{p.conversationPractice!.learnerTasks.join('。')}。</p>
      <p className="sub">Day {p.day}「{p.title}」までの内容です。</p>
      <h2>会話の結果を残す</h2>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        store.addConversation({ day: p.day, outcome, expr: expr || null, note: note.trim() });
        if (outcome === 'learned' && note.trim()) store.saveCustom({ ja: note.trim(), km: km.trim(), kana: '', review: false });
        setNote(''); setKm(''); setExpr('');
      }}>
        <div className="four" role="group" aria-label="結果" style={{ gridTemplateColumns: 'repeat(2,1fr)' }}>{(Object.keys(OUTCOME_LABEL) as Outcome[]).map((o) => <button key={o} type="button" aria-pressed={outcome === o} onClick={() => setOutcome(o)}>{OUTCOME_LABEL[o]}</button>)}</div>
        {outcome !== 'learned' && <label className="f"><span>どの表現か（任意）</span><select value={expr} onChange={(e) => setExpr(e.target.value)}><option value="">選ばない</option>{known.map((e) => <option key={e.id} value={e.id}>{e.ja}</option>)}</select></label>}
        <label className="f"><span>{outcome === 'learned' ? '日本語の意味' : 'メモ（任意）'}</span><textarea rows={2} maxLength={1000} value={note} required={outcome === 'learned'} onChange={(e) => setNote(e.target.value)} /></label>
        {outcome === 'learned' && <label className="f"><span>教わったクメール語（分かれば）</span><input lang="km" value={km} maxLength={300} onChange={(e) => setKm(e.target.value)} /></label>}
        <p className="sub">この端末の中だけに保存します。患者さんの情報や、相手の氏名は書かないでください。</p>
        <button type="submit" className="primary">記録する</button>
      </form>
      {data.conversations.length > 0 && (
        <details>
          <summary>これまでの会話（{data.conversations.length}件）</summary>
          <div><ul className="list">{[...data.conversations].sort((a, b) => b.at.localeCompare(a.at)).map((c) => (
            <li key={c.id}><div className="row between"><span>{formatJa(c.localDate)}　<b>{OUTCOME_LABEL[c.outcome]}</b></span><button type="button" className="danger" onClick={() => store.deleteConversation(c.id)}>削除</button></div>
              {c.expr && <p>{basePhrase(c.expr)?.ja}</p>}{c.note && <p className="sub">{c.note}</p>}</li>))}</ul></div>
        </details>
      )}
    </section>
  );
}
