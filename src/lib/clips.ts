import type { Content } from './schema';

/** 音声部品の一覧。アプリ・生成スクリプト・検査が同じ関数を使い、過不足をなくす。 */
export interface ClipRequest { key: string; lang: 'ja' | 'km'; speed: 'normal' | 'slow'; text: string; day: number }

export const kmKey = (id: string, speed: 'normal' | 'slow') => `km/${id}/${speed}`;
export const jaKey = (id: string, part: 'meaning' | 'cue' | 'goal' | 'scene' | 'mission' | 'prompt') => `ja/${id}/${part}`;
export const dayId = (day: number) => `day-${String(day).padStart(2, '0')}`;

export function clipRequests(c: Content): ClipRequest[] {
  const out: ClipRequest[] = [];
  const ja = (key: string, text: string, day: number) => out.push({ key, lang: 'ja', speed: 'normal', text, day });
  const km = (id: string, text: string, day: number) => {
    out.push({ key: kmKey(id, 'normal'), lang: 'km', speed: 'normal', text, day });
    out.push({ key: kmKey(id, 'slow'), lang: 'km', speed: 'slow', text, day });
  };
  for (const p of c.prompts) ja(jaKey(p.id, 'prompt'), p.ja, 1);
  for (const d of c.days) {
    ja(jaKey(dayId(d.day), 'goal'), `今日の目標は、${d.goalSpeech ?? d.goal}ことです。`, d.day);
    ja(jaKey(dayId(d.day), 'scene'), d.sceneSpeech ?? d.scene, d.day);
    ja(jaKey(dayId(d.day), 'mission'), d.missionSpeech ?? d.mission, d.day);
  }
  for (const e of c.expressions) {
    km(e.id, e.kmSpeech ?? e.km, e.introducedDay);
    ja(jaKey(e.id, 'meaning'), e.jaSpeech ?? e.ja, e.introducedDay);
    if (e.cue) ja(jaKey(e.id, 'cue'), e.cueSpeech ?? e.cue, e.introducedDay);
  }
  for (const s of c.substitutions) for (const v of s.items) if ('id' in v) {
    km(v.id, v.kmSpeech ?? v.km, s.day);
    ja(jaKey(v.id, 'meaning'), v.jaSpeech ?? v.ja, s.day);
  }
  return out;
}
