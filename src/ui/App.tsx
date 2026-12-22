import { useEffect, useRef, useState } from 'react';
import { Course, DayPage } from './Course';
import { Icon } from './parts';
import { Phrases, ShowCard } from './Phrases';
import { Play } from './Play';
import { Record } from './Record';
import { Settings } from './Settings';
import { store, useStore } from './store';
import { Today } from './Today';

const useHash = () => {
  const [h, set] = useState(location.hash);
  useEffect(() => { const f = () => set(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h.replace(/^#\/?/, '');
};
const TABS = [['', '今日', 'today'], ['phrases', '会話帳', 'book'], ['record', '記録', 'chart'], ['settings', '設定', 'gear']] as const;
const TITLES: { [k: string]: string } = { '': '今日', play: 'レッスン', phrases: '会話帳', record: '記録', settings: '設定', course: '45日の一覧', day: '課の内容', show: '相手に見せる' };

export function App() {
  const s = useStore();
  const [page = '', arg = ''] = useHash().split('/');
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => { document.documentElement.classList.toggle('large', s.data.settings.largeText); }, [s.data.settings.largeText]);
  useEffect(() => {
    document.title = `${TITLES[page] ?? '今日'}｜Khmer 45`;
    if (first.current) { first.current = false; return; }
    window.scrollTo(0, 0); main.current?.focus();
    store.stopOnce();
    // 再生画面を離れたら必ず止め、位置を保存する
    if (page !== 'play') store.closePlayer();
  }, [page, arg]);

  if (s.error) return <main><h1>学習記録を開けません</h1><p className="note err">{s.error}</p></main>;
  if (!s.ready) return <main aria-busy="true"><p className="sub">読み込んでいます</p></main>;
  const bare = page === 'play' || page === 'show';
  return (
    <>
      <main ref={main} tabIndex={-1} className={page === 'play' ? 'play' : undefined}>
        {s.notice && <div className="note err" role="alert" style={{ marginBottom: '1rem' }}>{s.notice}<br /><button type="button" onClick={() => store.set({ notice: null })}>閉じる</button></div>}
        {s.updateReady && !bare && <div className="note" role="status" style={{ marginBottom: '1rem' }}>新しい版があります。学習記録はそのまま残ります。<br /><button type="button" onClick={() => store.applyUpdate()}>更新する</button></div>}
        {page === 'play' ? <Play /> : page === 'phrases' ? <Phrases /> : page === 'record' ? <Record /> : page === 'settings' ? <Settings />
          : page === 'course' ? <Course /> : page === 'day' ? <DayPage day={Number(arg)} /> : page === 'show' ? <ShowCard id={arg} /> : <Today />}
      </main>
      {!bare && (
        <nav className="tabs" aria-label="メイン">
          <ul>{TABS.map(([p, label, icon]) => <li key={p}><a href={`#/${p}`} aria-current={page === p || (p === '' && (page === 'course' || page === 'day')) ? 'page' : undefined}><Icon name={icon} />{label}</a></li>)}</ul>
        </nav>
      )}
    </>
  );
}
