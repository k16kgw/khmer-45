import { useMemo } from 'react';
import { availableDays, content, dayByNumber } from '../lib/content';
import { formatJa } from '../lib/dates';
import { audioComplete } from '../lib/offline';
import type { SessionPlan } from '../lib/types';
import { Icon, minutes } from './parts';
import { store, useStore } from './store';

const go = (plan: SessionPlan) => { store.start(plan); location.hash = '#/play'; };

export function Today() {
  const { data, now } = useStore();
  const { settings, session } = data;
  const t = store.today();
  const lastDone = t.finishedToday.at(-1);
  const nextDay = t.next;
  const focus = lastDone ?? nextDay ?? null;
  // 記録や日付が変わったときだけ組み立て直す
  const b = useMemo(() => store.build(), [data, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const main = useMemo(() => {
    if (lastDone) return b.evening(lastDone, settings.minutes);
    if (nextDay) return b.lesson(nextDay, settings.minutes);
    return b.short('five', availableDays);
  }, [b, lastDone, nextDay, settings.minutes]);
  const day = focus ? dayByNumber.get(focus) : undefined;
  const resume = session && !session.done ? session : null;
  const toRate = session?.done && !session.rated ? session : null;
  const learnedDay = Math.max(1, ...t.completed);
  const left = t.travel.daysLeft;

  return (
    <>
      <div className="top">
        <b>Khmer 45</b>
        <span className="countdown">{left > 0 ? <>渡航まで<strong>{left}</strong>日</> : left === 0 ? '今日が渡航日です' : '渡航後の復習'}</span>
      </div>
      <section className="hero" aria-labelledby="today-title">
        {resume ? (
          <>
            <p className="sub" style={{ margin: 0 }}>前回の途中</p>
            <h1 id="today-title">{resume.title}</h1>
            <p style={{ margin: 0 }}>{resume.items.length}項目のうち{resume.item}項目まで進みました。</p>
            <button type="button" className="go" onClick={() => { store.resume(); location.hash = '#/play'; }}><Icon name="play" />続きから</button>
            {nextDay && <button type="button" className="alt" onClick={() => go(main)}>最初から今日のレッスンを始める</button>}
          </>
        ) : (
          <>
            <p className="sub" style={{ margin: 0 }}>{day ? `Day ${day.day}　${day.title}` : '全課を終えました'}　約{minutes(main.estimate)}分</p>
            <h1 id="today-title">{lastDone ? '今日の表現を、もう一度' : day ? day.goal : '復習を続けましょう'}</h1>
            <button type="button" className="go" onClick={() => go(main)}><Icon name="play" />{lastDone ? '夜の復習を始める' : '今日のレッスン'}</button>
            {lastDone && nextDay && <button type="button" className="alt" onClick={() => go(b.lesson(nextDay, settings.minutes))}>次の課へ進む（Day {nextDay}）</button>}
          </>
        )}
      </section>

      <div className="stack" style={{ marginTop: '1rem' }}>
        {toRate && <p className="note">前回の「{toRate.title}」の振り返りがまだです。<br /><a href="#/play">評価する</a></p>}
        {t.travel.provisional && <p className="sub">渡航日は仮に{formatJa(t.travel.date)}としています。<a href="#/settings">日程を変更</a></p>}
        {t.compressed && <p className="note">渡航日までの日数に合わせ、重要な場面と、その前に必要な課を優先しています。ほかの課も「45日の一覧」から学べます。</p>}
        {t.lastStretch && <p className="note">渡航直前です。新しい課よりも、総復習を優先しています。</p>}
        {focus && !audioComplete(focus) && <p className="note">この課には、まだ用意できていない音声があります。その部分は文字で練習します。</p>}
        {availableDays < 45 && <p className="note">先行版です。Day 1からDay {availableDays}までの音声を利用できます。</p>}
        {!settings.speaker && (
          <div>
            <p style={{ marginBottom: '.4rem' }}>「はい」の返事は、話し手の性別で変わります。自分が使う方を選んでください。</p>
            <div className="seg">
              <button type="button" onClick={() => store.saveSettings({ speaker: 'male' })}>男性&nbsp;<span lang="km">បាទ</span></button>
              <button type="button" onClick={() => store.saveSettings({ speaker: 'female' })}>女性&nbsp;<span lang="km">ចាស</span></button>
            </div>
          </div>
        )}
      </div>

      <h2>短い時間で練習</h2>
      <div className="modes">
        <button type="button" onClick={() => go(b.short('one', 1))}><b>1分</b><span>{t.completed.size || data.marks.length ? '苦手な3問' : '挨拶の練習'}</span></button>
        <button type="button" onClick={() => go(b.short('five', learnedDay))}><b>5分</b><span>復習とミニ会話</span></button>
        <button type="button" onClick={() => go(b.commute(settings.commuteMinutes))}><b>通勤{settings.commuteMinutes}分</b><span>聞くだけ。発話なし</span></button>
        <button type="button" onClick={() => go(b.rehearsal(learnedDay))}><b>会話リハーサル</b><span>相手役の声に答える</span></button>
      </div>
      <p style={{ marginTop: '1.2rem' }}><a className="btn wide" href="#/course">45日の一覧（{t.completed.size}/{content.days.length}課を学習）</a></p>
      <p className="sub">このアプリのクメール語は、母語話者の確認を受けていない練習文を含みます。患者さんの診察、検査の指示、研究参加の説明や同意の取得には使わないでください。</p>
    </>
  );
}
