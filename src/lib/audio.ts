import type { AudioPort, EndReason, Handle, Source } from './player';

/** 無音のWAV。待ち時間も音声として再生し、画面消灯中もタイマーに頼らず進める。 */
export function silentWav(ms: number): Blob {
  const rate = 8000, n = Math.max(1, Math.round((rate * ms) / 1000));
  const b = new Uint8Array(44 + n), v = new DataView(b.buffer);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => { b[o + i] = ch.charCodeAt(0); });
  str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, 'data'); v.setUint32(40, n, true);
  b.fill(128, 44);
  return new Blob([b], { type: 'audio/wav' });
}

/** 1つの audio 要素だけを使い回す。iOS では最初のタップで許可された要素がそのまま使える。 */
export class BrowserAudio implements AudioPort {
  readonly el: HTMLAudioElement;
  private silences = new Map<number, string>();
  constructor(el: HTMLAudioElement = new Audio()) { this.el = el; el.preload = 'auto'; }

  start(src: Source, onInterrupted: () => void): Handle {
    return src.kind === 'speech' ? this.speech(src) : this.element(src, onInterrupted);
  }

  private element(src: Exclude<Source, { kind: 'speech' }>, onInterrupted: () => void): Handle {
    const el = this.el;
    let url: string;
    if (src.kind === 'silence') {
      url = this.silences.get(src.ms) ?? URL.createObjectURL(silentWav(src.ms));
      this.silences.set(src.ms, url);
    } else url = src.url;
    let finish!: (r: EndReason) => void, over = false, wanted = true;
    const done = new Promise<EndReason>((res) => { finish = res; });
    const end = (r: EndReason) => {
      if (over) return;
      over = true;
      el.removeEventListener('ended', onEnded); el.removeEventListener('error', onError); el.removeEventListener('pause', onPause);
      if (r !== 'ended') el.pause();
      finish(r);
    };
    const onEnded = () => end('ended');
    const onError = () => end('failed');
    // 電話などOS側の中断。自分で止めた場合、前の音声から遅れて届いた通知、終了直前の通知は除く。
    const onPause = () => { if (!over && wanted && el.paused && !el.ended) { wanted = false; onInterrupted(); } };
    const go = () => { wanted = true; el.play().catch((e: unknown) => { if (!over && wanted && !(e instanceof DOMException && e.name === 'AbortError')) end('failed'); }); };
    el.pause();
    el.src = url;
    el.playbackRate = src.kind === 'url' ? src.rate : 1;
    el.addEventListener('ended', onEnded); el.addEventListener('error', onError); el.addEventListener('pause', onPause);
    go();
    return {
      done,
      pause: () => { wanted = false; el.pause(); },
      resume: () => { if (!over) go(); },
      stop: () => end('stopped'),
      remaining: () => (src.kind === 'silence' ? Math.max(0, src.ms - el.currentTime * 1000) : null),
    };
  }

  private speech(src: Extract<Source, { kind: 'speech' }>): Handle {
    let finish!: (r: EndReason) => void, over = false;
    const done = new Promise<EndReason>((res) => { finish = res; });
    const synth = window.speechSynthesis;
    const end = (r: EndReason) => { if (!over) { over = true; finish(r); } };
    const speak = () => {
      const voice = findVoice(synth.getVoices(), src.lang);
      if (!voice) { end('failed'); return; }
      const u = new SpeechSynthesisUtterance(src.text);
      u.voice = voice; u.lang = voice.lang; u.rate = src.rate;
      u.onend = () => { if (u === current) end('ended'); };
      u.onerror = () => { if (u === current) end('failed'); };
      current = u; synth.speak(u);
    };
    let current: SpeechSynthesisUtterance | null = null;
    this.el.pause(); synth.cancel(); speak();
    // speechSynthesis の pause は端末差が大きいため、止めて最初から言い直す。
    return { done, pause: () => { current = null; synth.cancel(); }, resume: () => { if (!over) speak(); }, stop: () => { current = null; synth.cancel(); end('stopped'); }, remaining: () => null };
  }
}

/** 該当言語の声だけを返す。クメール語を他言語の声で代用しない。 */
export function findVoice(voices: Pick<SpeechSynthesisVoice, 'lang'>[], lang: string): SpeechSynthesisVoice | undefined {
  const norm = (l: string) => l.toLowerCase().replace('_', '-');
  const want = norm(lang).split('-')[0]!;
  return voices.find((v) => norm(v.lang) === want || norm(v.lang).startsWith(want + '-')) as SpeechSynthesisVoice | undefined;
}

/** 音声一覧は遅れて届くことがあるため、変化の通知を待って取り直す。 */
export function loadVoices(timeout = 2500): Promise<SpeechSynthesisVoice[]> {
  const synth = typeof window === 'undefined' ? undefined : window.speechSynthesis;
  if (!synth) return Promise.resolve([]);
  const now = synth.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((res) => {
    const fin = () => { clearTimeout(t); synth.removeEventListener?.('voiceschanged', fin); res(synth.getVoices()); };
    const t = setTimeout(fin, timeout);
    synth.addEventListener?.('voiceschanged', fin);
  });
}
