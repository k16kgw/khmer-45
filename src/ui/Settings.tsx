import { useState } from 'react';
import { BackupError, makeArchive, makeBackup, mergeData, parseBackup, type ParsedBackup } from '../lib/backup';
import { baseUrl } from '../lib/base';
import { clipRequests } from '../lib/clips';
import { audioIndex, audioSources, availableDays, content, doubtful } from '../lib/content';
import { reviewCsv } from '../lib/csv';
import { addDays, isLocalDate, localDate } from '../lib/dates';
import { TABLE_NAMES } from '../lib/db';
import { studyCalendar } from '../lib/ics';
import { audioFiles, cacheAvailable, readyDays } from '../lib/offline';
import type { Settings as S } from '../lib/types';
import { download, mb } from './parts';
import { store, useStore } from './store';

export function Settings() {
  const { data } = useStore();
  const s = data.settings;
  const save = (p: Partial<S>) => store.saveSettings(p);
  const seg = <K extends keyof S>(k: K, opts: [S[K], string][], label: string) => (
    <div><p style={{ marginBottom: '.3rem' }}><b>{label}</b></p><div className="seg" role="group" aria-label={label}>{opts.map(([v, t]) => <button key={String(v)} type="button" aria-pressed={s[k] === v} onClick={() => save({ [k]: v } as Partial<S>)}>{t}</button>)}</div></div>
  );
  const num = (k: 'waitShort' | 'waitNormal' | 'waitLong', label: string) => (
    <label className="f"><span>{label}</span><select value={s[k]} onChange={(e) => save({ [k]: Number(e.target.value) })}>{[2, 3, 4, 5, 6, 8, 10, 12, 15].map((n) => <option key={n} value={n}>{n}秒</option>)}</select></label>
  );
  return (
    <>
      <h1>設定</h1>
      <Schedule />
      <h2>練習の進め方</h2>
      <div className="stack">
        {seg('minutes', [[15, '15分'], [30, '30分']], '1回のレッスン')}
        {seg('commuteMinutes', [[10, '10分'], [20, '20分'], [30, '30分']], '通勤の聞き取り')}
        {seg('speaker', [['male', '男性の言い方'], ['female', '女性の言い方']], '自分の返事（はい）')}
        <div className="three">{num('waitShort', '短文の間')}{num('waitNormal', '通常の間')}{num('waitLong', '長文の間')}</div>
        {seg('kmSpeed', [['normal', '通常'], ['slow', 'ゆっくり']], 'クメール語の速さ')}
        {seg('jaRate', [[0.85, 'ゆっくり'], [1, '通常'], [1.2, '速め']], '日本語の速さ')}
        <label className="check"><input type="checkbox" checked={s.showKana} onChange={(e) => save({ showKana: e.target.checked })} /><span>練習中に「発音の目安」（カナ）のボタンを出す</span></label>
        <label className="check"><input type="checkbox" checked={s.largeText} onChange={(e) => save({ largeText: e.target.checked })} /><span>文字を大きくする</span></label>
        <p className="sub">新しい設定は、次に始めるレッスンから使います。</p>
      </div>
      <Voice />
      <Offline />
      <Calendar />
      <Backup />
      <h2>教材の確認用データ</h2>
      <p>クメール語を話す人に見直してもらうための対訳表です。修正案と発音の問題を書き込む欄があります。</p>
      <button type="button" onClick={() => download('khmer45-review.csv', reviewCsv(content, doubtful), 'text/csv;charset=utf-8')}>対訳CSVを書き出す</button>
      <h2>音源とライセンス</h2>
      <ul className="list">
        {audioSources.map((a) => <li key={a.lang}><b>{a.name}</b><br /><span className="sub">{a.attribution}<br /><a href={a.licenseUrl} target="_blank" rel="noreferrer">{a.license}</a>　<a href={a.url} target="_blank" rel="noreferrer">配布元</a></span></li>)}
        <li><b>Noto Sans Khmer</b><br /><span className="sub">Copyright 2022 The Noto Project Authors. <a href="https://openfontlicense.org" target="_blank" rel="noreferrer">SIL Open Font License 1.1</a>　<a href="./licenses/NotoSansKhmer-OFL.txt" target="_blank" rel="noreferrer">全文</a></span></li>
        <li><b>画面のライブラリ</b><br /><span className="sub">React、idb、ts-fsrs、zod、fflate　<a href="./licenses/THIRD_PARTY.txt" target="_blank" rel="noreferrer">全文</a></span></li>
      </ul>
      <p className="sub">音声はすべて合成音声で、母語話者による発音の確認は済んでいません。このアプリは個人の学習用で、特定の教材、教師、団体の公式版や監修版ではありません。非営利の範囲で使ってください。</p>
    </>
  );
}

function Schedule() {
  const { data, now } = useStore();
  const s = data.settings, today = localDate(now);
  const start = s.startDate ?? today;
  return (
    <section>
      <h2>日程</h2>
      <div className="stack">
        <label className="f"><span>渡航日</span><input type="date" value={s.travelDate ?? ''} onChange={(e) => { const v = e.target.value; if (!v) store.saveSettings({ travelDate: null }); else if (isLocalDate(v)) store.saveSettings({ travelDate: v }); }} /></label>
        {!s.travelDate && <p className="sub">未入力の間は、学習を始めた日の45日後（{addDays(start, 45)}）を仮の渡航日とします。</p>}
        <label className="f"><span>学習を始めた日</span><input type="date" value={s.startDate ?? ''} max={today} onChange={(e) => { if (isLocalDate(e.target.value)) store.saveSettings({ startDate: e.target.value }); }} /></label>
        <p className="sub">日程を変えても、学習の記録は消えません。</p>
      </div>
    </section>
  );
}

function Voice() {
  const { data, voices, single } = useStore();
  const req = clipRequests(content).filter((r) => r.day <= availableDays);
  const count = (l: string) => `${req.filter((r) => r.lang === l && audioIndex[r.key]).length}／${req.filter((r) => r.lang === l).length}`;
  const btn = (key: string, label: string) => <button type="button" onClick={() => (single === key ? store.stopOnce() : void store.playOnce(key))}>{single === key ? '停止' : label}</button>;
  return (
    <section>
      <h2>音声の確認</h2>
      <div className="stack">
        <div className="row">{btn('ja/test/prompt', '日本語を試す')}{btn('km/km-0001/normal', 'クメール語を試す')}{btn('km/km-0001/slow', 'ゆっくり')}</div>
        <p>このアプリの音声: 日本語 {count('ja')}、クメール語 {count('km')}</p>
        <p>端末の読み上げ音声: 日本語 {voices ? (voices.ja ? 'あり' : 'なし') : '確認中'}、クメール語 {voices ? (voices.km ? 'あり' : 'なし') : '確認中'}</p>
        <label className="check"><input type="checkbox" checked={data.settings.allowDeviceVoice} onChange={(e) => store.saveSettings({ allowDeviceVoice: e.target.checked })} /><span>音声が足りないときだけ、端末の読み上げを使う</span></label>
        <p className="sub">同じ言語の声がある場合だけ使います。クメール語をほかの言語の声で読むことはありません。</p>
      </div>
    </section>
  );
}

function Offline() {
  const { cached, saving, persisted } = useStore();
  const total = audioFiles.reduce((a, f) => a + f.bytes, 0), have = audioFiles.filter((f) => cached.has(f.file));
  const ready = readyDays(cached), busy = store.isSaving, all = have.length === audioFiles.length;
  if (!cacheAvailable()) return <section><h2>オフライン保存</h2><p>このブラウザでは、オフライン保存を使えません。</p></section>;
  return (
    <section>
      <h2>オフライン保存</h2>
      <div className="stack">
        <p role="status">{ready ? `Day 1からDay ${ready}まで、通信なしで使えます。` : 'まだ、通信なしで使える課はありません。'}<br /><span className="sub">保存済み {mb(have.reduce((a, f) => a + f.bytes, 0))}／全部で {mb(total)}（{have.length}／{audioFiles.length}件）</span></p>
        {busy && saving && <div><div className="bar" role="progressbar" aria-label="保存の進み" aria-valuemin={0} aria-valuemax={saving.total} aria-valuenow={saving.done}><i style={{ width: `${(saving.done / Math.max(1, saving.total)) * 100}%` }} /></div><p className="sub">{saving.done}／{saving.total}件</p></div>}
        {!busy && saving && saving.failed.length > 0 && <p className="note err" role="alert">{saving.failed.length}件を保存できませんでした。通信を確認して、もう一度試してください。<br /><button type="button" onClick={() => void store.save(availableDays)}>失敗した分を保存</button></p>}
        {busy ? <button type="button" onClick={() => store.cancelSave()}>保存をやめる</button> : !all && <button type="button" className="primary wide" onClick={() => void store.save(availableDays)}>すべての音声を保存（残り {mb(total - have.reduce((a, f) => a + f.bytes, 0))}）</button>}
        <p className="sub">次に学ぶ課の音声は、通信があるときに自動で保存します。{persisted === false && '端末の空き容量が少なくなると、ブラウザが保存した音声を消すことがあります。渡航前に、この画面で確認してください。'}ホーム画面に追加してから保存すると、消えにくくなります。</p>
      </div>
    </section>
  );
}

function Calendar() {
  const { data, now } = useStore();
  const s = data.settings, today = localDate(now);
  const until = s.travelDate ?? addDays(s.startDate ?? today, 45);
  return (
    <section>
      <h2>学習の予定</h2>
      <p>毎日の予定をカレンダーに入れるファイルを作ります。通知は、カレンダー側の機能で届きます。学習を終えた日にも通知されます。</p>
      <div className="stack">
        <div className="three" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <label className="f"><span>朝の時刻</span><input type="time" value={s.morning} onChange={(e) => e.target.value && store.saveSettings({ morning: e.target.value })} /></label>
          <label className="f"><span>夜の時刻</span><input type="time" value={s.evening} onChange={(e) => e.target.value && store.saveSettings({ evening: e.target.value })} /></label>
        </div>
        <button type="button" onClick={() => download('khmer45.ics', studyCalendar({ url: baseUrl().href, from: today, until, now, times: [{ id: 'am', at: s.morning, title: 'クメール語 朝の15分' }, { id: 'pm', at: s.evening, title: 'クメール語 夜の15分' }] }), 'text/calendar;charset=utf-8')}>カレンダーのファイルを作る（.ics）</button>
      </div>
    </section>
  );
}

function Backup() {
  const { data, recordings } = useStore();
  const [parsed, setParsed] = useState<ParsedBackup | null>(null);
  const [msg, setMsg] = useState<{ err: boolean; text: string } | null>(null);
  const day = localDate(new Date());
  const count = (c: Record<string, number>) => `学習した課 ${c.lessons}、評価 ${c.reviews}、会話の記録 ${c.conversations}、自作の表現 ${c.customs}`;
  const read = async (f: File) => {
    setMsg(null); setParsed(null);
    try {
      if (f.size > 300 * 1048576) throw new BackupError('ファイルが大きすぎます。');
      setParsed(parseBackup(new Uint8Array(await f.arrayBuffer())));
    } catch (e) { setMsg({ err: true, text: `${e instanceof BackupError ? e.message : 'ファイルを読めませんでした。'}今の記録は変えていません。` }); }
  };
  const apply = async (merge: boolean) => {
    if (!parsed) return;
    try {
      await store.restore(merge ? mergeData(store.state.data, parsed.data) : parsed.data, parsed.recordings && (merge ? [...(await store.allRecordings()).filter((r) => !parsed.recordings!.some((x) => x.id === r.id)), ...parsed.recordings] : parsed.recordings));
      setParsed(null); setMsg({ err: false, text: '記録を復元しました。' });
    } catch (e) { setMsg({ err: true, text: `復元できませんでした。今の記録は変えていません。（${String(e)}）` }); }
  };
  return (
    <section>
      <h2>バックアップと復元</h2>
      <p>学習の記録は、この端末の中だけにあります。機種変更や渡航の前に、ファイルへ書き出してください。端末どうしの自動同期はありません。</p>
      <div className="stack">
        <div className="row">
          <button type="button" onClick={() => download(`khmer45-${day}.json`, JSON.stringify(makeBackup(data, new Date())), 'application/json')}>記録を書き出す</button>
          {recordings.size > 0 && <button type="button" onClick={() => void (async () => download(`khmer45-${day}.zip`, (await makeArchive(data, await store.allRecordings(), new Date())) as BlobPart, 'application/zip'))()}>記録と自分の音源{recordings.size}件を書き出す</button>}
        </div>
        <label className="f"><span>バックアップを読み込む</span><input type="file" accept=".json,.zip,application/json,application/zip" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} /></label>
        {msg && <p className={`note ${msg.err ? 'err' : ''}`} role={msg.err ? 'alert' : 'status'}>{msg.text}</p>}
        {parsed && (
          <div className="note stack">
            <p><b>{new Date(parsed.exportedAt).toLocaleString('ja-JP')}のバックアップ</b><br />{count(parsed.counts)}{parsed.recordings ? `、音源 ${parsed.recordings.length}` : ''}</p>
            <p>今の記録: {count(Object.fromEntries(TABLE_NAMES.map((t) => [t, data[t].length])))}</p>
            <div className="row">
              <button type="button" className="primary" onClick={() => void apply(true)}>今の記録に足す</button>
              <button type="button" className="danger" onClick={() => void apply(false)}>今の記録と入れ替える</button>
              <button type="button" onClick={() => setParsed(null)}>やめる</button>
            </div>
            {!parsed.recordings && <p className="sub">自分の音源は含まれていません。今の端末にある音源はそのまま残ります。</p>}
          </div>
        )}
      </div>
    </section>
  );
}
