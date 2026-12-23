import type { ReactNode } from 'react';
import { kmKey } from '../lib/clips';
import { doubtful, exprById, variantById } from '../lib/content';
import { store, useStore } from './store';

const PATHS = {
  play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zM13 5h4v14h-4z', prev: 'M6 5h2.5v14H6zM20 5v14L9.5 12z', next: 'M15.5 5H18v14h-2.5zM4 5l10.5 7L4 19z',
  again: 'M12 5V1L6.5 6 12 11V7a5.5 5.5 0 1 1-5.5 5.5H4A8 8 0 1 0 12 5z', flag: 'M5 3h13l-3 5 3 5H7v8H5z', close: 'M6 4.6 4.6 6l6 6-6 6L6 19.4l6-6 6 6 1.4-1.4-6-6 6-6L18 4.6l-6 6z',
  sound: 'M4 9v6h4l5 4V5L8 9zM16 8.5a4.5 4.5 0 0 1 0 7M18.5 6a8 8 0 0 1 0 12', star: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.3L12 17.4 6.4 20.4l1.1-6.3L3 9.7l6.2-.9z',
  today: 'M5 4h14v16H5zM5 9h14', book: 'M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM9 8h6M9 12h6', chart: 'M5 20V10M12 20V4M19 20v-7', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5',
} as const;
const STROKE = new Set(['today', 'book', 'chart', 'gear']);
export function Icon({ name, filled }: { name: keyof typeof PATHS; filled?: boolean }) {
  const line = STROKE.has(name) || (name === 'star' && !filled);
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill={line ? 'none' : 'currentColor'} stroke={line || name === 'sound' ? 'currentColor' : 'none'} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}

export const Km = ({ children }: { children: ReactNode }) => <p lang="km">{children}</p>;

/** 通常・低速の再生。音源がなければ、そのことを文字で示す。 */
export function PlayButtons({ id }: { id: string }) {
  const { single, recordings } = useStore();
  if (!store.hasAudio(id)) return <span className="tag un">音声なし（文字練習のみ）</span>;
  return (
    <span className="row">
      {doubtful(id) && !recordings.has(id) && <span className="tag un">合成音の発音が不確か</span>}
      {(['normal', 'slow'] as const).map((sp) => {
        const key = kmKey(id, sp), on = single === key;
        return <button key={sp} type="button" onClick={() => (on ? store.stopOnce() : void store.playOnce(key))}><Icon name={on ? 'pause' : 'sound'} />{on ? '停止' : sp === 'normal' ? '通常' : '低速'}</button>;
      })}
    </span>
  );
}

export function VerifiedTag({ id }: { id: string }) {
  useStore();
  if (exprById.get(id)?.languageStatus === 'native-verified' || variantById.get(id)?.languageStatus === 'native-verified') return <span className="tag ok">母語話者確認済み</span>;
  return store.nativeOk(id) ? <span className="tag ok">自分で確認済み</span> : <span className="tag un">未確認の練習文</span>;
}
export const isVerified = (id: string) => exprById.get(id)?.languageStatus === 'native-verified' || store.nativeOk(id);

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export const minutes = (sec: number) => Math.max(1, Math.round(sec / 60));
export const mb = (b: number) => `${(b / 1048576).toFixed(1)} MB`;
