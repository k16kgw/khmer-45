import { dayId, jaKey, kmKey } from './clips';
import type { Content, Dialogue, Expression } from './schema';
import type { CustomRow, Item, Mode, SessionPlan, Settings, Skill, Step } from './types';

export interface BuildContext {
  content: Content;
  settings: Settings;
  /** 音声の長さ（秒）。未登録なら undefined。 */
  duration: (key: string) => number | undefined;
  /** 優先度順の復習候補。 */
  reviews: { id: string; skill: Skill }[];
  learned: Set<string>;
  weak: string[];
  customs: CustomRow[];
  /** クメール語の音声があるか（手元の録音を含む）。 */
  hasAudio: (id: string) => boolean;
}

const GAP = 450;

export function builder(ctx: BuildContext) {
  const { content: c, settings: s } = ctx;
  const expr = new Map(c.expressions.map((e) => [e.id, e]));
  const variants = new Map(c.substitutions.flatMap((x) => x.items).flatMap((v) => ('id' in v ? [[v.id, v] as const] : [])));
  const customs = new Map(ctx.customs.map((x) => [x.id, x]));
  const dialogues = new Map(c.dialogues.map((d) => [d.id, d]));
  const speaker = s.speaker ?? 'male';

  const phrase = (id: string) => expr.get(id) ?? variants.get(id) ?? customs.get(id);
  /** 自分が言う表現か。男女で異なる返事は、自分が使う方だけを発話練習にする。 */
  const speaks = (id: string) => {
    const e = expr.get(id);
    return e ? e.mode === 'speak' && (e.speaker === 'any' || e.speaker === speaker) : true;
  };
  const clip = (key: string, phase: Step['phase'], line?: number): Step => ({ t: 'clip', key, phase, ...(line === undefined ? {} : { line }) });
  const gap = (ms = GAP): Step => ({ t: 'wait', ms, phase: 'guide', gap: true });
  const km = (id: string) => kmKey(id, s.kmSpeed);
  const waitMs = (id: string) => {
    const n = (phrase(id)?.kana ?? '').replace(/[・\s]/g, '').length;
    return (n <= 11 ? s.waitShort : n <= 24 ? s.waitNormal : s.waitLong) * 1000;
  };
  const wait = (id: string, phase: 'repeat' | 'answer', line?: number, model?: string): Step => ({
    t: 'wait', ms: waitMs(id), phase, ...(line === undefined ? {} : { line }), ...(model ? { model } : {}),
  });
  const prompt = (id: string) => clip(jaKey(id, 'prompt'), 'guide');

  // ---------- 部品 ----------
  const guide = (label: string, keys: string[], hint?: string): Item => ({
    kind: 'guide', label, ...(hint ? { hint } : {}), steps: keys.flatMap((k) => [clip(k, 'guide'), gap()]),
  });
  const introduce = (e: Expression, first: boolean): Item => speaks(e.id)
    ? { kind: 'new', label: '新しい表現', subject: e.id, hint: e.ja, steps: [
        ...(first ? [prompt('new-speak'), gap(250)] : []), clip(jaKey(e.id, 'meaning'), 'guide'), gap(), clip(km(e.id), 'model'), wait(e.id, 'repeat'),
        clip(kmKey(e.id, 'slow'), 'model'), wait(e.id, 'repeat'), clip(km(e.id), 'model'), gap(700)] }
    : { kind: 'new', label: '相手から聞く表現', subject: e.id, steps: [
        ...(first ? [prompt('new-listen'), gap(250)] : []), clip(km(e.id), 'listen'), gap(900), clip(jaKey(e.id, 'meaning'), 'guide'), gap(),
        clip(kmKey(e.id, 'slow'), 'listen'), gap(900), clip(km(e.id), 'listen'), gap(700)] };
  const recall = (id: string, label = '思い出して言う'): Item => {
    const e = expr.get(id), own = customs.get(id);
    if (own && !ctx.hasAudio(id)) {
      return { kind: 'recall', label: '文字で復習（音声なし）', subject: id, hint: own.ja, skill: 'speak', activity: 'recalled', textOnly: true,
        steps: [wait(id, 'answer'), { t: 'wait', ms: 4000, phase: 'model' }] };
    }
    if (!speaks(id)) return listenCheck(id);
    const cue = e?.cue ? [clip(jaKey(id, 'cue'), 'guide')] : own ? [gap(1500)] : [clip(jaKey(id, 'meaning'), 'guide')];
    return { kind: 'recall', label, subject: id, hint: e?.cue ?? phrase(id)!.ja, skill: 'speak', activity: 'recalled',
      steps: [...cue, wait(id, 'answer'), clip(km(id), 'model'), gap(900)] };
  };
  const listenCheck = (id: string, label = '聞いて意味を思い出す'): Item => ({
    kind: 'listen-check', label, subject: id, skill: 'listen',
    steps: [clip(km(id), 'listen'), wait(id, 'answer'), ...(expr.has(id) || variants.has(id) ? [clip(jaKey(id, 'meaning'), 'guide')] : []), gap(500)],
  });
  const review = (r: { id: string; skill: Skill }): Item => (r.skill === 'listen' ? listenCheck(r.id, '復習：意味を思い出す') : recall(r.id, '復習：思い出して言う'));
  const substitute = (id: string, label: string): Item => ({
    kind: 'substitute', label: `入れ替え：${label}`, subject: id, hint: phrase(id)!.ja, skill: 'speak', activity: 'substituted',
    steps: [clip(jaKey(id, 'meaning'), 'guide'), wait(id, 'answer'), clip(km(id), 'model'), gap(700)],
  });
  const lines = (d: Dialogue) => d.lines.map((l) => ({ ...l, expr: l.altFemale && speaker === 'female' ? l.altFemale : l.expr }));
  const listenDialogue = (d: Dialogue, again = false): Item => ({
    kind: 'dialogue', label: again ? '会話をもう一度聞く' : '会話を聞く', hint: d.scene, dialogue: d.id,
    steps: [prompt(again ? 'listen-again' : 'listen-dialogue'), gap(), ...lines(d).flatMap((l, i) => [clip(km(l.expr), 'listen', i), gap(650)])],
  });
  const responses = (d: Dialogue): Item[] => {
    const ls = lines(d);
    return ls.flatMap((l, i): Item[] => {
      const p = ls[i - 1];
      if (l.role !== 'learner' || p?.role !== 'partner') return [];
      return [{ kind: 'respond', label: '相手に答える', subject: l.expr, prompt: p.expr, hint: phrase(l.expr)!.ja, skill: 'speak', activity: 'responded',
        steps: [clip(km(p.expr), 'listen'), wait(l.expr, 'answer'), clip(km(l.expr), 'model'), gap(700)] }];
    });
  };
  const rehearse = (d: Dialogue): Item => ({
    kind: 'rehearse', label: '会話リハーサル', hint: d.scene, dialogue: d.id, activity: undefined,
    steps: [prompt('rehearse'), gap(600), ...lines(d).map((l, i): Step => (l.role === 'partner' ? clip(km(l.expr), 'listen', i) : wait(l.expr, 'answer', i, km(l.expr))))],
  });
  const commuteItem = (id: string): Item => ({
    kind: 'commute', label: '聞き取り', subject: id, skill: 'listen',
    steps: [clip(km(id), 'listen'), gap(1800), clip(jaKey(id, 'meaning'), 'guide'), gap(600), clip(km(id), 'listen'), gap(1100)],
  });

  // ---------- 時間 ----------
  const stepSeconds = (st: Step) => (st.t === 'wait' ? st.ms / 1000 : (ctx.duration(st.key) ?? 2.2) / (st.key.startsWith('ja/') ? s.jaRate : 1));
  const seconds = (items: Item[]) => items.reduce((a, i) => a + i.steps.reduce((b, st) => b + stepSeconds(st), 0), 0);

  const plan = (mode: Mode, title: string, minutes: number, items: Item[], day?: number): SessionPlan => {
    const seen = new Set<string>();
    const rate = items.flatMap((i) => (i.subject && i.skill ? [{ id: i.subject, skill: i.skill }] : [])).filter((r) => {
      // 入れ替え文は接触履歴だけを残し、基本の表現で評価する。
      const k = `${r.id}:${r.skill}`;
      if (variants.has(r.id) || seen.has(k)) return false;
      seen.add(k); return true;
    });
    return { mode, title, minutes, items, rate, estimate: Math.round(seconds(items)), ...(day ? { day } : {}) };
  };
  /** 時間枠を超えない範囲で候補を足す。 */
  const fill = (base: Item[], extra: Item[], limit: number): Item[] => {
    const out: Item[] = []; let t = seconds(base);
    for (const x of extra) { const n = seconds([x]); if (t + n > limit) break; t += n; out.push(x); }
    return out;
  };
  const uniq = (ids: string[]) => [...new Set(ids)];

  // ---------- 各モード ----------
  function lesson(dayNo: number, minutes: number): SessionPlan {
    const day = c.days.find((d) => d.day === dayNo)!;
    const d = dialogues.get(day.dialogue)!;
    const id = dayId(day.day);
    const news = day.newExpressions.map((x) => expr.get(x)!);
    const teach: Item[] = [];
    news.forEach((e, i) => {
      const firstOfMode = news.findIndex((x) => speaks(x.id) === speaks(e.id)) === i;
      teach.push(introduce(e, firstOfMode));
      if (speaks(e.id)) teach.push(recall(e.id));
      // 別の表現を挟んでから、もう一度思い出す。
      const back = news[i - 1];
      if (back) teach.push(speaks(back.id) ? recall(back.id) : listenCheck(back.id));
    });
    const subs = day.substitutions.flatMap((sid) => {
      const sub = c.substitutions.find((x) => x.id === sid)!;
      return sub.items.flatMap((v) => ('id' in v ? [substitute(v.id, sub.label)] : v.expr === ('expr' in sub.items[0]! ? sub.items[0].expr : '') ? [] : [recall(v.expr)]));
    });
    const opening = [guide('今日の目標', [jaKey(id, 'goal'), jaKey(id, 'scene')], day.goal), listenDialogue(d)];
    const closing = [rehearse(d), guide('最後の課題', [jaKey('mission', 'prompt'), jaKey(id, 'mission')], day.mission)];
    closing[1]!.steps.push({ t: 'wait', ms: 12000, phase: 'answer' }, clip(jaKey('finish', 'prompt'), 'guide'));
    const newSet = new Set(day.newExpressions);
    const respond = responses(d);
    const responded = new Set(respond.map((r) => r.subject));
    const base = [...opening, ...teach, ...subs, ...respond, ...closing];
    const limit = minutes * 60;
    // 復習は最大で時間枠の4割。残りを今日の使い回しと2回目の会話に充てる。
    const due = fill(base, ctx.reviews.filter((r) => !newSet.has(r.id) && !responded.has(r.id)).map(review), Math.min(limit, seconds(base) + limit * 0.4));
    const dueIds = new Set(due.map((x) => x.subject));
    const reuse = uniq(day.drill).filter((x) => !newSet.has(x) && !dueIds.has(x) && !responded.has(x) && (day.day > 40 || ctx.learned.has(x) || expr.get(x)!.introducedDay < day.day));
    const drill = fill([...base, ...due], reuse.map((x) => recall(x)), limit);
    const last = fill([...base, ...due, ...drill], [listenDialogue(d, true), ...news.filter((e) => speaks(e.id)).map((e) => recall(e.id, '終わりにもう一度'))], limit);
    const items = [...opening, ...teach.slice(0, Math.ceil(teach.length / 2)), ...due.slice(0, Math.ceil(due.length / 2)), ...teach.slice(Math.ceil(teach.length / 2)),
      ...subs, ...due.slice(Math.ceil(due.length / 2)), ...drill, ...last, ...respond, ...closing];
    return plan('lesson', `Day ${day.day} ${day.title}`, minutes, items, day.day);
  }

  function evening(dayNo: number, minutes: number): SessionPlan {
    const day = c.days.find((d) => d.day === dayNo)!;
    const d = dialogues.get(day.dialogue)!;
    const today = day.newExpressions.map((x) => (speaks(x) ? recall(x, '今日の表現をもう一度') : listenCheck(x, '今日の表現をもう一度')));
    const base = [listenDialogue(d, true), ...today, ...responses(d), rehearse(d)];
    const newSet = new Set(day.newExpressions);
    const due = fill(base, ctx.reviews.filter((r) => !newSet.has(r.id)).map(review), minutes * 60);
    return plan('evening', `夜の復習　Day ${day.day}`, minutes, [base[0]!, ...today, ...due, ...responses(d), rehearse(d)], day.day);
  }

  function short(mode: 'one' | 'five', day: number): SessionPlan {
    const limit = mode === 'one' ? 75 : 300;
    if (mode === 'one') {
      const pool = uniq([...ctx.weak.filter((w) => expr.has(w)), ...ctx.reviews.map((r) => r.id)]).slice(0, 3);
      if (!pool.length) {
        const first = c.days[0]!.newExpressions.map((x) => expr.get(x)!).filter((e) => speaks(e.id));
        return plan('one', '1分　挨拶の練習', 1, [introduce(first[0]!, false), recall(first[0]!.id), recall(first.at(-1)!.id)]);
      }
      return plan('one', '1分　苦手な3問', 1, pool.map((x) => (speaks(x) ? recall(x) : listenCheck(x))));
    }
    const d = dialogues.get(c.days.find((x) => x.day === day)!.dialogue)!;
    const talk = [listenDialogue(d), rehearse(d)];
    const due = fill(talk, ctx.reviews.map(review), limit);
    return plan('five', `5分　復習とミニ会話`, 5, [...(due.length ? [guide('復習', [jaKey('review', 'prompt')])] : []), ...due, ...talk]);
  }

  function commute(minutes: number): SessionPlan {
    const learned = c.expressions.filter((e) => ctx.learned.has(e.id)).map((e) => e.id);
    const pool = uniq([...ctx.weak.filter((w) => expr.has(w)), ...ctx.reviews.map((r) => r.id).filter((x) => expr.has(x)), ...learned.reverse()]);
    const ids = pool.length ? pool : c.days[0]!.newExpressions;
    const base = [guide('通勤の聞き取り', [jaKey('commute', 'prompt')], '声に出さなくて大丈夫です')];
    // 学習済みが少ないうちは同じ表現を最大3巡し、時間に満たなくても終える。
    const items = fill(base, [...ids, ...ids, ...ids].map(commuteItem), minutes * 60);
    return plan('commute', `通勤　聞き取り${minutes}分`, minutes, [...base, ...items]);
  }

  const rehearsal = (dayNo: number): SessionPlan => {
    const d = dialogues.get(c.days.find((x) => x.day === dayNo)!.dialogue)!;
    return plan('rehearsal', `会話リハーサル　Day ${dayNo}`, 3, [listenDialogue(d), rehearse(d), rehearse(d)], dayNo);
  };
  const weak = (): SessionPlan => plan('weak', '苦手の練習', 5, fill([], ctx.weak.map((x) => (speaks(x) ? recall(x) : listenCheck(x))), 300));

  return { lesson, evening, short, commute, rehearsal, weak, seconds, lines, speaks, phrase };
}
