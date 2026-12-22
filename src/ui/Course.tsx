import { availableDays, basePhrase, content, dayByNumber, dialogueById } from '../lib/content';
import { formatJa } from '../lib/dates';
import { prerequisites } from '../lib/planner';
import { Km, minutes, PlayButtons } from './parts';
import { Explanations } from './Play';
import { store, useStore } from './store';

export function Course() {
  useStore();
  const t = store.today();
  return (
    <>
      <p><a href="#/">今日へ戻る</a></p>
      <h1>45日の一覧</h1>
      <p className="sub">予定では今日はDay {t.scheduled}です。遅れても、続きから1課ずつ進めれば大丈夫です。</p>
      <ul className="list days">
        {content.days.map((d) => (
          <li key={d.day} style={{ padding: 0 }}>
            <a href={`#/day/${d.day}`}><span className="n">Day {d.day}</span><span>{d.title}</span>
              {t.completed.has(d.day) ? <span className="tag ok">学習済み</span> : d.day > availableDays ? <span className="tag un">音声準備中</span> : t.next === d.day ? <span className="tag un">次の課</span> : <span />}</a>
          </li>
        ))}
      </ul>
    </>
  );
}

export function DayPage({ day }: { day: number }) {
  const { data } = useStore();
  const d = dayByNumber.get(day);
  if (!d) return <p>この課はありません。<a href="#/course">一覧へ戻る</a></p>;
  const row = data.lessons.find((l) => l.day === day);
  const done = new Set(data.lessons.map((l) => l.day));
  const missing = prerequisites(d, content).filter((x) => !done.has(x));
  const dlg = dialogueById.get(d.dialogue)!;
  const b = store.build();
  const plan = b.lesson(day, data.settings.minutes);
  const start = (p: typeof plan) => { store.start(p); location.hash = '#/play'; };
  return (
    <>
      <p><a href="#/course">一覧へ戻る</a></p>
      <h1>Day {day}　{d.title}</h1>
      <p>{d.goal}</p>
      <p className="sub">{row ? `${formatJa(row.localDate)}に学習しました。` : ''}約{minutes(plan.estimate)}分　新しい表現{d.newExpressions.length}件</p>
      {day > availableDays ? <p className="note">この課の音声はまだ準備中です。文字は下で読めます。</p> : (
        <div className="stack">
          {missing.length > 0 && <p className="note">この課には、まだ学んでいないDay {missing.join('、')}の表現が出てきます。</p>}
          <button type="button" className="primary wide" onClick={() => start(plan)}>{row ? 'もう一度学ぶ' : 'この課を始める'}</button>
          <button type="button" className="wide" onClick={() => start(b.rehearsal(day))}>会話リハーサル</button>
        </div>
      )}
      <h2>最後の課題</h2>
      <p>{d.mission}</p>
      <details>
        <summary>会話の文字</summary>
        <div>
          <p className="sub">場面: {dlg.scene}</p>
          <ol className="lines">{b.lines(dlg).map((l, i) => { const p = basePhrase(l.expr)!; return <li key={i} className={l.role === 'learner' ? 'me' : ''}><small>{l.role === 'learner' ? '自分' : dlg.partnerRole}</small><Km>{p.km}</Km><small>{p.ja}</small></li>; })}</ol>
        </div>
      </details>
      {d.newExpressions.length > 0 && (
        <details>
          <summary>新しい表現</summary>
          <div><ul className="list">{d.newExpressions.map((id) => { const p = basePhrase(id)!; return <li key={id} className="phrase"><p className="ja">{p.ja}</p><Km>{p.km}</Km><p className="sub">{p.kana}</p><PlayButtons id={id} /></li>; })}</ul></div>
        </details>
      )}
      {d.substitutions.length > 0 && (row ? <><h2>入れ替え練習の解説</h2><Explanations ids={d.substitutions} /></> : <p className="sub" style={{ marginTop: '1rem' }}>文法と語順の解説は、この課の練習後に開けます。</p>)}
    </>
  );
}
