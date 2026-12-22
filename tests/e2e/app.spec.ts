import { existsSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const manifestPath = 'content/audio-manifest.json';
const DAYS = Number(process.env.PREVIEW_DAYS || 45);
const entries: { key: string; lang: string; day: number }[] = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, 'utf8')).entries as { key: string; lang: string; day: number }[]).filter((e) => e.day <= DAYS) : [];
const requests: { key: string; day: number }[] = JSON.parse(readFileSync('audio/requests.json', 'utf8'));
const keys = new Set(entries.map((e) => e.key));
/** Day 1 の両言語の音声がそろっているか。そろっていなければ、該当の試験は「未実施」として報告する。 */
const day1Ready = requests.filter((r) => r.day === 1).every((r) => keys.has(r.key));

/** 音声を実ファイルのまま早送りする。 */
const fast = (page: Page, rate = 12) => page.addInitScript((r) => {
  const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate')!;
  Object.defineProperty(HTMLMediaElement.prototype, 'playbackRate', { get: d.get!, set(this: HTMLMediaElement) { d.set!.call(this, r); } });
}, rate);
/** 実際に起きた再生の開始・終了を記録し、同時再生を数える。 */
const spy = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { log: { type: string; src: string; t: number }[]; live: Set<HTMLMediaElement>; max: number };
  w.log = []; w.live = new Set(); w.max = 0;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    if (!this.dataset.spied) {
      this.dataset.spied = '1';
      this.addEventListener('playing', () => { w.live.add(this); w.max = Math.max(w.max, w.live.size); w.log.push({ type: 'start', src: this.src, t: performance.now() }); });
      for (const e of ['ended', 'pause']) this.addEventListener(e, () => { w.live.delete(this); w.log.push({ type: e, src: this.src, t: performance.now() }); });
    }
    return play.call(this);
  };
});
const log = (page: Page) => page.evaluate(() => (window as unknown as { log: { type: string; src: string; t: number }[] }).log);
const errors = (page: Page) => { const e: string[] = []; page.on('pageerror', (x) => e.push(String(x))); page.on('console', (m) => { if (m.type() === 'error') e.push(m.text()); }); return e; };
/** 最後まで進める。音声がない言語では、案内を確認して文字練習へ切り替える。 */
async function finishLesson(page: Page) {
  const done = page.getByText('おつかれさまでした。難しかった'), text = page.getByRole('button', { name: '文字練習で続ける' });
  for (let i = 0; i < 40 && !(await done.isVisible()); i++) {
    await Promise.race([done.waitFor({ timeout: 200_000 }), text.waitFor({ timeout: 200_000 })]).catch(() => undefined);
    if (await text.isVisible()) await text.click();
  }
  await expect(done).toBeVisible();
}

test('一度押すだけでDay 1が始まり、日本語の実音声が終わると次へ進む', async ({ page }) => {
  const errs = errors(page); await spy(page);
  await page.goto('./'); await expect(page.getByText('渡航まで45日')).toBeVisible(); await expect(page.getByText('渡航日は仮に')).toBeVisible();
  const go = page.getByRole('button', { name: '今日のレッスン' }); await expect(go).toBeInViewport(); await go.click();
  await expect(page.getByTestId('phase')).toHaveText('説明');
  await expect.poll(async () => (await log(page)).filter((l) => l.type === 'ended' && l.src.includes('/audio/ja/')).length, { timeout: 40_000 }).toBeGreaterThanOrEqual(2);
  const l = await log(page), first = l.findIndex((x) => x.type === 'ended' && x.src.includes('/audio/ja/'));
  expect(l[first]!.t - l.find((x) => x.type === 'start')!.t).toBeGreaterThan(1500);
  expect(l.slice(first + 1).some((x) => x.type === 'start')).toBe(true); expect(errs).toEqual([]);
});

test('両言語の実ファイルが、終わりまで鳴って次へ移る', async ({ page }) => {
  test.skip(!day1Ready, 'Day 1 のクメール語音声が未生成のため、未実施');
  await spy(page); await page.goto('./'); await page.getByRole('button', { name: '今日のレッスン' }).click();
  await expect.poll(async () => new Set((await log(page)).filter((l) => l.type === 'ended').map((l) => /audio\/(ja|km)\//.exec(l.src)?.[1]).filter(Boolean)).size, { timeout: 60_000 }).toBe(2);
  const l = await log(page), km = l.findIndex((x) => x.type === 'ended' && x.src.includes('/audio/km/')); expect(km).toBeGreaterThan(0);
  await expect.poll(async () => (await log(page)).slice(km + 1).some((x) => x.type === 'start')).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { max: number }).max)).toBe(1);
});

test('Day 1を最後まで通し、評価と再読込の後、翌日に苦手が出る', async ({ page }) => {
  const errs = errors(page); await fast(page); await spy(page); await page.clock.setSystemTime(new Date('2027-01-04T07:30:00+09:00'));
  await page.goto('./'); await page.getByRole('button', { name: /^男性/ }).click(); await page.getByRole('button', { name: '今日のレッスン' }).click();
  if (!day1Ready) { await expect(page.getByText('クメール語の音声がまだありません')).toBeVisible({ timeout: 60_000 }); await expect(page.getByText('対象: km/')).toBeVisible(); }
  await finishLesson(page);
  expect(await page.evaluate(() => (window as unknown as { max: number }).max)).toBe(1);
  const japan = page.getByRole('group', { name: '日本から来ました。の評価' });
  await japan.getByRole('button', { name: '簡単' }).click(); await japan.getByRole('button', { name: 'もう一度' }).click();
  await expect(japan.getByRole('button', { name: 'もう一度' })).toHaveAttribute('aria-pressed', 'true'); await expect(japan.locator('[aria-pressed=true]')).toHaveCount(1);
  await page.getByRole('button', { name: '終える', exact: true }).click(); await expect(page.getByRole('button', { name: '夜の復習を始める' })).toBeVisible();
  await page.reload(); await expect(page.getByText('1/45課を学習')).toBeVisible();
  await page.clock.setSystemTime(new Date('2027-01-05T07:30:00+09:00')); await page.reload();
  await expect(page.getByText('渡航まで44日')).toBeVisible(); await expect(page.getByText(/Day 2/).first()).toBeVisible();
  await page.getByRole('button', { name: /^1分/ }).click(); await expect(page.getByText('どこから来たか聞かれました')).toBeVisible({ timeout: 20_000 });
  await page.goto('./#/record'); await expect(page.getByText('学習した日', { exact: true }).last()).toBeVisible(); await expect(page.locator('.cal .did')).toHaveCount(1);
  expect(errs.filter((e) => !e.includes('404'))).toEqual([]);
});

test('一時停止・再開・連打・中断後の続きから', async ({ page }) => {
  await spy(page); await page.goto('./'); await page.getByRole('button', { name: '今日のレッスン' }).click();
  await expect.poll(async () => (await log(page)).length).toBeGreaterThan(0);
  await page.getByRole('button', { name: '一時停止' }).click(); await expect(page.getByText('一時停止中')).toBeVisible();
  const n = (await log(page)).filter((l) => l.type === 'start').length; await page.waitForTimeout(2500); expect((await log(page)).filter((l) => l.type === 'start').length).toBe(n);
  await page.getByRole('button', { name: '再生', exact: true }).click(); await expect.poll(async () => (await log(page)).filter((l) => l.type === 'start').length).toBeGreaterThan(n);
  const next = page.getByRole('button', { name: '次へ' }); for (let i = 0; i < 6; i++) await next.click({ delay: 0 }); await page.getByRole('button', { name: '前の問い' }).click();
  await page.waitForTimeout(600); expect(await page.evaluate(() => (window as unknown as { max: number }).max)).toBe(1); await expect(page.getByText(/^6／/)).toBeVisible();
  await page.getByRole('button', { name: '中断する' }).click(); await page.getByRole('link', { name: '中断して今日の画面へ' }).click();
  await page.waitForTimeout(1200); expect(await page.evaluate(() => (window as unknown as { live: Set<unknown> }).live.size)).toBe(0);
  await page.reload(); await page.getByRole('button', { name: '続きから' }).click(); await expect(page.getByText(/^6／/)).toBeVisible();
});

test('答えの文字は隠れていて、押すと段階的に出る', async ({ page }) => {
  await page.goto('./'); await page.getByRole('button', { name: '今日のレッスン' }).click(); const next = page.getByRole('button', { name: '次へ' });
  await next.click(); await next.click(); await next.click(); await page.getByRole('button', { name: '一時停止' }).click();
  await expect(page.locator('.stage [lang=km]')).toHaveCount(0); await page.getByRole('button', { name: '文字を見る' }).click(); await expect(page.locator('.stage [lang=km]')).toHaveText('ជម្រាបសួរ');
  await expect(page.getByText('チョムリアプ・スオ')).toHaveCount(0); await page.getByRole('button', { name: '発音の目安' }).click(); await expect(page.getByText('チョムリアプ・スオ')).toBeVisible();
  expect(await page.locator('.stage [lang=km]').evaluate(async (e) => { await document.fonts.ready; return getComputedStyle(e).fontFamily.includes('Noto Sans Khmer') && document.fonts.check('20px "Noto Sans Khmer"', 'ជ'); })).toBe(true);
});

test('端末にクメール語の声がないことを示し、代用しない', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => [{ lang: 'ja-JP', name: 'x' }] }); });
  await page.goto('./#/settings'); await expect(page.getByText('端末の読み上げ音声: 日本語 あり、クメール語 なし')).toBeVisible();
  await page.getByLabel('音声が足りないときだけ、端末の読み上げを使う').check();
  // 音声のない表現では、再生ボタンの代わりに欠落を示す
  const missing = requests.find((r) => /^km\/km-\d+\/normal$/.test(r.key) && !keys.has(r.key));
  if (missing) { await page.goto(`./#/phrases/${missing.key.split('/')[1]}`); await expect(page.locator('.list > li').first()).toContainText('音声なし（文字練習のみ）'); }
  if (!keys.has('km/km-0001/normal')) { await page.goto('./#/settings'); await page.getByRole('button', { name: 'クメール語を試す' }).click(); await expect(page.getByRole('alert').first()).toContainText('この音声はまだありません'); }
});

test('保存後は、オフラインで再読込・再生・シークができる', async ({ page, context }) => {
  const total = new Set(entries.map((e) => (e as unknown as { file: string }).file)).size; test.skip(total === 0, '音声が未生成');
  await spy(page); await page.goto('./#/settings'); await page.evaluate(() => navigator.serviceWorker.ready); await page.reload();
  const other = await page.evaluate(async () => { await (await caches.open('other-app')).put('/x', new Response('1')); return true; }); expect(other).toBe(true);
  const save = page.getByRole('button', { name: /すべての音声を保存/ }); const all = page.getByText(`（${total}／${total}件）`);
  // 収録日数の少ない先行版では、自動保存だけですべてそろうことがある
  await expect(save.or(all).first()).toBeVisible({ timeout: 30_000 }); if (await save.isVisible()) await save.click();
  await expect(all).toBeVisible({ timeout: 90_000 });
  await context.setOffline(true); await page.reload(); await expect(page.getByRole('heading', { name: '設定' })).toBeVisible();
  await page.getByRole('button', { name: '日本語を試す' }).click(); await expect.poll(async () => (await log(page)).some((l) => l.type === 'ended'), { timeout: 20_000 }).toBe(true);
  const seek = await page.evaluate(async () => {
    const url = (window as unknown as { log: { src: string }[] }).log[0]!.src, r = await fetch(url, { headers: { Range: 'bytes=1000-1999' } });
    const a = new Audio(url); await new Promise((ok, ng) => { a.onloadedmetadata = ok; a.onerror = ng; }); a.currentTime = a.duration / 2; await new Promise((ok) => { a.onseeked = ok; });
    return { status: r.status, size: (await r.arrayBuffer()).byteLength, range: r.headers.get('Content-Range'), at: a.currentTime };
  });
  expect(seek.status).toBe(206); expect(seek.size).toBe(1000); expect(seek.range).toMatch(/^bytes 1000-1999\//); expect(seek.at).toBeGreaterThan(0.5);
  await page.goto('./#/phrases'); await expect(page.getByRole('heading', { name: '会話帳' })).toBeVisible();
  expect(await page.evaluate(() => caches.has('other-app'))).toBe(true);
});

test('通信が切れて保存に失敗した分だけ、やり直せる', async ({ page }) => {
  test.skip(entries.length === 0, '音声が未生成'); let block = true;
  await page.addInitScript(() => { Object.defineProperty(navigator, 'serviceWorker', { value: undefined }); delete (Navigator.prototype as { serviceWorker?: unknown }).serviceWorker; });
  await page.route('**/audio/ja/*.mp3', (r, q) => (block && q.url().endsWith('0.mp3') ? r.abort() : r.continue()));
  await page.goto('./#/settings'); await page.getByRole('button', { name: /すべての音声を保存/ }).click(); const retry = page.getByRole('button', { name: '失敗した分を保存' });
  await expect(retry).toBeVisible({ timeout: 60_000 }); block = false; await retry.click(); await expect(page.getByText(/まで、通信なしで使えます|まだ、通信なしで使える課はありません/)).toBeVisible(); await expect(retry).toHaveCount(0, { timeout: 30_000 });
});

test('記録の書き出しと復元、壊れたファイルの拒否', async ({ page }) => {
  await page.goto('./#/phrases'); await page.getByLabel('日本語（言いたかったこと）').fill('相談の時間を延ばしたい'); await page.getByRole('button', { name: '追加', exact: true }).click(); await expect(page.getByText('未解決のメモ')).toBeVisible();
  await page.goto('./#/settings'); const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '記録を書き出す' }).click()]); const file = await d.path(), good = readFileSync(file);
  const input = page.getByLabel('バックアップを読み込む');
  await input.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: good.subarray(0, good.length - 40) }); await expect(page.getByRole('alert')).toContainText('今の記録は変えていません');
  await page.goto('./#/phrases'); await page.getByRole('button', { name: '削除' }).click(); await expect(page.getByText('相談の時間を延ばしたい')).toHaveCount(0);
  await page.goto('./#/settings'); await page.getByLabel('バックアップを読み込む').setInputFiles({ name: 'good.json', mimeType: 'application/json', buffer: good }); await expect(page.getByText('自作の表現 1').first()).toBeVisible(); await page.getByRole('button', { name: '今の記録と入れ替える' }).click(); await expect(page.getByText('記録を復元しました。')).toBeVisible();
  await page.reload(); await page.goto('./#/phrases'); await expect(page.getByText('相談の時間を延ばしたい')).toBeVisible();
});

test('会話帳の検索・お気に入り・未確認文の扱い', async ({ page }) => {
  await page.goto('./#/phrases'); for (const t of ['もう一度お願いします。', 'ゆっくりお願いします。', '通訳の方にお願いします。']) await expect(page.locator('.pins').getByText(t)).toBeVisible();
  const q = page.getByRole('searchbox'); await q.fill('អរគុណ'); await expect(page.getByText('ありがとうございます。', { exact: true }).first()).toBeVisible(); await q.fill('おーくん'); await expect(page.getByText('ありがとうございます。', { exact: true }).first()).toBeVisible();
  await q.fill('領収書'); await expect(page.getByText('1件', { exact: true })).toBeVisible(); await page.locator('.list summary').first().click(); await page.getByRole('button', { name: 'お気に入り', exact: true }).last().click();
  await page.getByRole('link', { name: '大きく表示' }).click(); await expect(page.getByText('相手に見せる画面には使えません')).toBeVisible();
  await page.getByRole('link', { name: '会話帳へ戻る' }).click(); await page.getByRole('button', { name: '確認済み', exact: true }).click(); await expect(page.getByText('母語話者に確認した表現は、まだありません。')).toBeVisible();
  await page.getByRole('button', { name: 'お気に入り', exact: true }).first().click(); await expect(page.getByText('領収書を1枚ください。')).toBeVisible();
});

test('自分の音源を表現に関連付けて使える', async ({ page }) => {
  const mine = entries.find((e) => e.key === 'ja/test/prompt') as unknown as { file: string } | undefined; test.skip(!mine, '音声が未生成');
  await page.goto('./#/phrases/km-0078'); await page.getByTestId('rec-km-0078').setInputFiles({ name: 'my voice.mp3', mimeType: 'audio/mpeg', buffer: readFileSync(`audio/clips/${mine!.file}`) }); await expect(page.getByText('使用中: my voice.mp3')).toBeVisible();
  await spy(page); await page.reload(); await expect(page.getByText('使用中: my voice.mp3')).toBeVisible(); await page.locator('.list > li').first().getByRole('button', { name: '通常' }).click(); await expect.poll(async () => (await log(page)).some((l) => l.type === 'start' && l.src.startsWith('blob:'))).toBe(true);
  await page.getByTestId('rec-km-0078').setInputFiles({ name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not audio') }); await expect(page.getByRole('alert')).toContainText('再生できません');
});

test('どの画面も横にはみ出さず、再読込でき、名前のない操作部品がない', async ({ page }) => {
  for (const large of [false, true]) {
    if (large) { await page.goto('./#/settings'); await page.getByLabel('文字を大きくする').check(); }
    for (const p of ['', 'course', 'day/1', 'day/45', 'phrases', 'record', 'settings', 'show/km-0001']) {
      await page.goto(`./#/${p}`); await page.reload(); await expect(page.locator('main')).toBeVisible();
      const r = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, unnamed: [...document.querySelectorAll('button,a,input:not([type=file]),select,textarea')].filter((e) => !(e.textContent?.trim() || e.getAttribute('aria-label') || (e as HTMLInputElement).labels?.length)).length, small: [...document.querySelectorAll('button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43).length }));
      expect(r, `${p} large=${large}`).toEqual({ over: expect.any(Number), unnamed: 0, small: 0 }); expect(r.over, p).toBeLessThanOrEqual(0);
    }
  }
});
