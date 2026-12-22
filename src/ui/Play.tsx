import { useEffect, useState, useSyncExternalStore } from 'react';
import { basePhrase, content, dayByNumber, dialogueById, doubtful } from '../lib/content';
import type { Player, PlayerState } from '../lib/player';
import { RATING_LABEL, type Item, type Phase, type RatingValue, type Session } from '../lib/types';
import { Icon, Km, PlayButtons } from './parts';
import { store, useStore } from './store';

const PHASE: Record<Phase, string> = { guide: '説明', listen: '聞く', repeat: 'まねる', answer: '答える', model: '見本' };
const IDLE: PlayerState = { status: 'idle', item: 0, step: 0, problem: null, modelPlayed: false };

export function Play() {
  const { data } = useStore();
  const session = data.session;
  useEffect(() => { if (session && !session.done) store.openPlayer(); }, [session]);
  if (!session) return <div className="stage"><p>再生中のレッスンはありません。</p><a className="btn primary" href="#/">今日の画面へ</a></div>;
  if (session.done) return <Finish session={session} />;
  return store.player ? <Playing player={store.player} session={session} /> : null;
}

function Playing({ player, session }: { player: Player; session: Session }) {
  const { data } = useStore();
  const st = useSyncExternalStore(player.subscribe, player.getState, () => IDLE);
  const item = session.items[st.item]!, step = item.steps[st.step];
  const [ending, setEnding] = useState(false);
  const left = useRemaining(player, st);
  const phase: Phase = step?.phase ?? 'guide';
  const marked = !!item.subject && data.marks.some((m) => m.expr === item.subject);
  const modelKey = step?.t === 'wait' ? step.model : undefined;

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ' && el.closest('button,a,summary')) return;
      const k = e.key.toLowerCase();
      if (k === ' ') player.toggle(); else if (k === 'arrowright') player.next(); else if (k === 'arrowleft') player.prev(); else if (k === 'r') player.again();
      else if (k === 'm' && item.subject) store.toggleMark(item.subject); else return;
      e.preventDefault();
    };
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, [player, item.subject]);

  const leave = () => { player.pause(); setEnding(true); };
  if (ending) {
    return (
      <div className="stage" role="dialog" aria-labelledby="end-title">
        <h1 id="end-title">ここで中断しますか</h1>
        <p>いまの位置は保存しました。あとで「続きから」を押すと再開できます。</p>
        <button type="button" className="primary wide" autoFocus onClick={() => { setEnding(false); player.play(); }}>練習に戻る</button>
        <a className="btn wide" href="#/">中断して今日の画面へ</a>
        <button type="button" className="quiet" onClick={() => store.endEarly()}>ここまでを評価して終える</button>
      </div>
    );
  }
  return (
    <>
      <header className="between">
        <button type="button" className="quiet" onClick={leave} aria-label="中断する"><Icon name="close" /></button>
        <span className="title grow">{session.title}</span>
        <span className="sub">{st.item + 1}／{session.items.length}</span>
      </header>
      <div className="bar" role="progressbar" aria-label="レッスンの進み" aria-valuemin={0} aria-valuemax={session.items.length} aria-valuenow={st.item}><i style={{ width: `${(st.item / session.items.length) * 100}%` }} /></div>

      <div className="stage">
        <span className={`phase ${step?.t === 'wait' && step.gap ? 'guide' : phase}`} data-testid="phase">{step?.t === 'wait' && step.gap ? '次へ' : PHASE[phase]}</span>
        <div className="left">{step?.t === 'wait' && !step.gap && left !== null && <>あと <b data-testid="left">{Math.ceil(left / 1000)}</b> 秒{phase === 'repeat' ? '　声に出してまねる' : '　声に出して答える'}</>}</div>
        <span className="sub">{item.label}</span>
        {item.hint && <p className="hint">{item.hint}</p>}
        {st.problem ? <Problem player={player} st={st} /> : item.dialogue ? <Lines key={st.item} item={item} line={step?.line} speaker={data.settings.speaker} /> : <Reveal key={st.item} item={item} kana={data.settings.showKana} auto={!!item.textOnly && step?.phase === 'model'} />}
        {st.status === 'paused' && <p role="status" className="tag un">一時停止中</p>}
        {modelKey && <button type="button" onClick={() => player.model()}><Icon name="sound" />見本を聞いて次へ</button>}
      </div>

      <div className="controls">
        <button type="button" onClick={() => player.prev()} disabled={st.item === 0}><Icon name="prev" />前の問い</button>
        <button type="button" className="main" onClick={() => player.toggle()}><Icon name={st.status === 'playing' ? 'pause' : 'play'} />{st.status === 'playing' ? '一時停止' : '再生'}</button>
        <button type="button" onClick={() => player.next()}><Icon name="next" />次へ</button>
      </div>
      <div className="under">
        <button type="button" onClick={() => player.again()}><Icon name="again" />もう一度</button>
        <button type="button" className="amber" aria-pressed={marked} disabled={!item.subject} onClick={() => item.subject && store.toggleMark(item.subject)}><Icon name="flag" />{marked ? '苦手に登録済み' : '苦手'}</button>
      </div>
    </>
  );
}

function useRemaining(player: Player, st: PlayerState): number | null {
  const [left, set] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => set(player.remaining());
    tick();
    const t = setInterval(tick, 200);
    return () => clearInterval(t);
  }, [player, st.item, st.step]);
  return left;
}

function Problem({ player, st }: { player: Player; st: PlayerState }) {
  const { key, reason } = st.problem!;
  const id = key.split('/')[1]!;
  const ja = key.startsWith('ja/');
  return (
    <div className="note err stack" role="alert" style={{ textAlign: 'left', width: '100%' }}>
      <p>{reason === 'missing' ? `${ja ? '日本語' : 'クメール語'}の音声がまだありません。` : '音声を再生できませんでした。通信がない場合は、保存済みの音声だけを使えます。'}</p>
      <p className="sub">対象: {key}</p>
      <div className="row">
        {reason === 'failed' && <button type="button" onClick={() => player.retry()}>もう一度試す</button>}
        <button type="button" className="primary" onClick={() => player.skipMissing(reason === 'missing')}>{reason === 'missing' ? '文字練習で続ける' : '飛ばして続ける'}</button>
        {!ja && basePhrase(id) && <a className="btn" href={`#/phrases/${id}`}>音源を追加</a>}
      </div>
      {!ja && basePhrase(id) && <><Km>{basePhrase(id)!.km}</Km><p>{basePhrase(id)!.kana}</p></>}
    </div>
  );
}

/** 答えの文字・発音・意味は、押した順に1つずつ出す。 */
function Reveal({ item, kana, auto }: { item: Item; kana: boolean; auto: boolean }) {
  const [open, setOpen] = useState<{ km?: boolean; kana?: boolean; ja?: boolean }>({});
  const { data, recordings } = useStore();
  const p = item.subject ? (basePhrase(item.subject) ?? data.customs.find((c) => c.id === item.subject)) : undefined;
  if (!p) return null;
  const sayJa = item.hint !== p.ja;
  return (
    <div className="reveal stack">
      {(open.km || auto) && <Km>{p.km}</Km>}
      {open.km && doubtful(p.id) && !recordings.has(p.id) && <p><span className="tag un">合成音の発音が不確か</span></p>}
      {(open.kana || auto) && p.kana && <p>{p.kana}</p>}
      {open.ja && sayJa && <p>{p.ja}</p>}
      <div className="row">
        {!open.km && !auto && <button type="button" onClick={() => setOpen({ ...open, km: true })}>文字を見る</button>}
        {kana && p.kana && !open.kana && !auto && <button type="button" onClick={() => setOpen({ ...open, kana: true })}>発音の目安</button>}
        {sayJa && !open.ja && <button type="button" onClick={() => setOpen({ ...open, ja: true })}>意味</button>}
      </div>
    </div>
  );
}

function Lines({ item, line, speaker }: { item: Item; line: number | undefined; speaker: string | null }) {
  const [show, setShow] = useState(false);
  const d = dialogueById.get(item.dialogue!)!;
  return (
    <div className="reveal">
      <ol className="lines">
        {d.lines.map((l, i) => {
          const p = basePhrase(l.altFemale && speaker === 'female' ? l.altFemale : l.expr)!;
          const now = i === line;
          if (!show && !now) return null;
          return (
            <li key={i} className={`${now ? 'now' : ''} ${l.role === 'learner' ? 'me' : ''}`} aria-current={now || undefined}>
              <small>{l.role === 'learner' ? '自分' : d.partnerRole}</small>
              {show ? <><Km>{p.km}</Km><small>{p.ja}</small></> : <span>{l.role === 'learner' ? (item.kind === 'rehearse' ? '自分の番です' : '自分の発話') : '相手の発話'}</span>}
            </li>
          );
        })}
      </ol>
      <button type="button" onClick={() => setShow(!show)} aria-expanded={show}>{show ? '文字を隠す' : '会話の文字を見る'}</button>
    </div>
  );
}

function Finish({ session }: { session: Session }) {
  const { data } = useStore();
  const day = session.day ? dayByNumber.get(session.day) : undefined;
  const isLesson = session.mode === 'lesson' && !!day;
  const learned = isLesson && data.lessons.some((l) => l.day === day!.day);
  const next = store.today().next;
  const rated = session.rate.filter((r) => store.ratingOf(r.id, r.skill)).length;
  const close = () => { store.finishSession(); if (store.state.data.session) store.discardSession(); location.hash = '#/'; };
  return (
    <>
      <h1>{session.title}</h1>
      <p>おつかれさまでした。難しかった表現だけでも評価すると、次の復習に反映します。評価しなかったものは、正解とは記録しません。</p>
      {isLesson && !learned && (
        <div className="note" style={{ marginBottom: '1rem' }}>途中を飛ばしたため、この課はまだ学習済みにしていません。<br /><button type="button" onClick={() => store.completeLesson(day!.day, session.id)}>学習済みにする</button></div>
      )}
      {session.rate.length > 0 && <p className="sub" role="status">{session.rate.length}件のうち{rated}件を評価しました</p>}
      <ul className="list">
        {session.rate.map((r) => {
          const p = basePhrase(r.id) ?? data.customs.find((c) => c.id === r.id);
          if (!p) return null;
          const cur = store.ratingOf(r.id, r.skill);
          return (
            <li key={`${r.id}:${r.skill}`} className="rate" style={{ borderBottom: 0, padding: '.7rem 0' }}>
              <div className="between row"><b className="grow">{p.ja}</b><span className="tag">{r.skill === 'speak' ? '言えたか' : '聞き取れたか'}</span></div>
              <Km>{p.km}</Km>
              <div className="four" role="group" aria-label={`${p.ja}の評価`}>
                {([1, 2, 3, 4] as RatingValue[]).map((v) => <button key={v} type="button" aria-pressed={cur === v} onClick={() => store.rate(r.id, r.skill, v)}>{RATING_LABEL[v]}</button>)}
              </div>
            </li>
          );
        })}
      </ul>
      {isLesson && day!.substitutions.length > 0 && <><h2>入れ替え練習の解説</h2><Explanations ids={day!.substitutions} /></>}
      {isLesson && next && <p className="sub">次の課: Day {next}　{dayByNumber.get(next)!.title}</p>}
      <button type="button" className="primary wide" onClick={close}>{rated ? '終える' : '評価せずに終える'}</button>
    </>
  );
}

export function Explanations({ ids }: { ids: string[] }) {
  return (
    <>
      {ids.map((id) => {
        const s = content.substitutions.find((x) => x.id === id)!;
        return (
          <details key={id}>
            <summary>{s.label}</summary>
            <div>
              <Km>{s.frame}</Km>
              <p>{s.explanation}</p>
              <ul className="list">
                {s.items.map((v) => {
                  const pid = 'id' in v ? v.id : v.expr, p = basePhrase(pid)!;
                  return <li key={pid} className="phrase"><p className="ja">{p.ja}</p><Km>{p.km}</Km><p className="sub">{p.kana}</p><PlayButtons id={pid} /></li>;
                })}
              </ul>
            </div>
          </details>
        );
      })}
    </>
  );
}
