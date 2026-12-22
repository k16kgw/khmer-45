#!/usr/bin/env python3
"""教材の音声を事前生成する。

- audio/requests.json（教材から自動作成）と audio/sources.json（モデル・話者・速度の固定）を読む。
- 正規化した文・言語・声・モデル版・速度・処理版から入力ハッシュを作り、変わった分だけ生成する。
- 失敗した項目は audio/failed.json に残し、残りの生成は続ける。--retry-failed で失敗分だけやり直す。
"""
import argparse, hashlib, json, math, os, re, subprocess, sys, time, unicodedata
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
REQ, SRC, FAILED = ROOT / 'audio/requests.json', ROOT / 'audio/sources.json', ROOT / 'audio/failed.json'
OUT = ROOT / 'audio/clips'
MANIFEST = ROOT / 'content/audio-manifest.json'
MODELS = Path(os.environ.get('KHMER45_MODELS', ROOT / '.models'))
RECIPES = ROOT / 'audio/km-recipes.json'
KHMER = re.compile(r'[\u1780-\u17ff]')


class ClipError(Exception):
    """1件だけを失敗として記録し、残りを続けるための例外。"""


# ---------- 文の正規化 ----------
def normalize_km(text: str) -> str:
    t = unicodedata.normalize('NFC', text).replace('\u200b', '').replace('\u200c', '')
    if 'ៗ' in t:
        raise ClipError('反復記号「ៗ」は読み上げ用の文 kmSpeech に展開してください')
    if re.search(r'[0-9\u17e0-\u17e9A-Za-z]', t):
        raise ClipError('数字・英字は読み上げ用の文 kmSpeech にクメール語で書いてください')
    t = re.sub(r'[?!។៕,.、。()（）]', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()


def normalize_ja(text: str) -> str:
    t = unicodedata.normalize('NFKC', text)
    if re.search(r'[()\[\]{}]', t):
        raise ClipError('かっこ書きは読み上げ用の文（…Speech）で書き換えてください')
    return re.sub(r'\s+', ' ', t).strip()


# ---------- 合成 ----------
class Kokoro:
    def __init__(self, cfg):
        from kokoro_onnx import Kokoro as K
        from misaki import ja
        d = MODELS / 'kokoro'
        for f, url in cfg['download'].items():
            fetch(url, d / f, cfg['sha256'].get(f))
        self.k, self.g2p, self.cfg = K(str(d / 'kokoro-v1.0.onnx'), str(d / 'voices-v1.0.bin')), ja.JAG2P(), cfg

    def phonemes(self, text):
        """助数詞（1本・3人・何階など）を正しく読むため、読みは OpenJTalk、音素表は misaki を使う。"""
        import jaconv, pyopenjtalk
        from misaki.ja import Word
        words = []
        for w in pyopenjtalk.run_frontend(text):
            pron = w['pron'].replace('’', '').replace('ヲ', 'オ')
            if w['pos'] == '記号' or pron in ('、', '？', '！'):
                words.append(('.' if w['string'] in '。？！' else ',', True)); continue
            if not re.fullmatch(r'[ァ-ヶー]+', pron):
                raise ClipError(f'読みに変換できない語があります: {w["string"]}')
            if words and not words[-1][1] and (pron[0] in 'ーァィゥェォャュョ' or words[-1][0].endswith('ッ')):
                words[-1] = (words[-1][0] + pron, False)
            else:
                words.append((pron, False))
        out = ''
        for t, mark in words:
            out += t if mark else ' ' + self.g2p._romaji_word(Word(t, jaconv.kata2hira(t), 6))
        return out.strip()

    def __call__(self, text, speed):
        ph = self.phonemes(text)
        if not ph.strip():
            raise ClipError(f'読みに変換できない文字があります: {text}')
        return self.k.create(ph, voice=self.cfg['voice'], speed=self.cfg['speed'][speed], is_phonemes=True)


class Mms:
    def __init__(self, cfg):
        import torch
        from transformers import AutoTokenizer, VitsModel
        repo = os.environ.get('KHMER45_MMS_PATH', 'facebook/mms-tts-khm')
        self.torch, self.cfg = torch, cfg
        self.tok = AutoTokenizer.from_pretrained(repo, revision=cfg['version'])
        self.model = VitsModel.from_pretrained(repo, revision=cfg['version']).eval()
        if getattr(self.tok, 'is_uroman', False):
            raise SystemExit('このモデルはローマ字化の前処理が必要です。想定外なので停止します。')
        self.vocab = set(self.tok.get_vocab()) - {'<unk>'}
        self.recipes, self.asr, self.logd = load_recipes(), None, None
        # 文字ごとの長さをモデル内部から受け取り、前置きの終わりを正確に求める
        self.model.duration_predictor.register_forward_hook(lambda _m, _i, o: setattr(self, 'logd', o))

    def synth(self, text, seed, ns, nd, rate):
        dropped = sorted({c for c in text if c not in self.vocab})
        if dropped:
            raise ClipError('モデルが扱えず捨てられる文字: ' + ' '.join(f'{c}(U+{ord(c):04X})' for c in dropped))
        # MMS の入力は「0, 文字, 0, 文字, 0 …」。語彙の0番は下付き記号「្」と空白記号を兼ねる。
        vocab = self.tok.get_vocab()
        ids = [0]
        for c in text:
            ids += [vocab[c], 0]
        got = self.tok(text)['input_ids']
        if got != ids:
            raise ClipError(f'トークナイザの結果が文と一致しません（期待 {len(ids)}、実際 {len(got)}）')
        self.model.noise_scale, self.model.noise_scale_duration, self.model.speaking_rate = ns, nd, rate
        self.torch.manual_seed(seed)
        with self.torch.no_grad():
            return self.model(input_ids=self.torch.tensor([ids])).waveform[0].cpu().numpy()

    def sample_at(self, n, rate):
        """直前の合成で、n文字目が始まるサンプル位置。"""
        d = self.torch.ceil(self.torch.exp(self.logd[0, 0]) / rate)
        return int(d[: 2 * n].sum()) * int(np.prod(self.model.config.upsample_rates))

    def __call__(self, text, speed):
        """audio/km-recipes.json の条件で読ませる。条件がなければ候補を作って選ぶ。"""
        rate, key = self.cfg['speed'][speed], f'{speed}|{text}'
        if key not in self.recipes:
            from check import ASR_KM, asr_dir
            from km_asr import KhmerAsr
            from km_select import search
            if self.asr is None: self.asr = KhmerAsr(asr_dir(ASR_KM))
            first = self.recipes.get(f'normal|{text}') if speed == 'slow' else None
            r, score, heard = search(self.synth, self.sample_at, self.asr, text, rate, polish, first, 9 if speed == 'normal' else 6)
            self.recipes[key] = {**r, 'score': round(score, 3), 'heard': heard}
            RECIPES.write_text(json.dumps(self.recipes, ensure_ascii=False, indent=1) + '\n')
        r = self.recipes[key]
        return self.synth(r['pre'] + r['say'], r['seed'], r['ns'], r['nd'], rate)[r['cut']:], self.model.config.sampling_rate


def load_recipes():
    return json.loads(RECIPES.read_text()) if RECIPES.exists() else {}


ENGINES = {'kokoro': Kokoro, 'mms': Mms}


def fetch(url, path, sha=None):
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix('.part')
        subprocess.run(['curl', '-fsSL', '--retry', '4', '-o', str(tmp), url], check=True)
        tmp.rename(path)
    if sha:
        h = hashlib.sha256()
        with open(path, 'rb') as f:
            for b in iter(lambda: f.read(1 << 20), b''):
                h.update(b)
        if h.hexdigest() != sha:
            raise SystemExit(f'モデルのハッシュが一致しません: {path.name}')


# ---------- 後処理と検査 ----------
def polish(w, sr):
    w = np.asarray(w, dtype=np.float32).reshape(-1)
    if not np.isfinite(w).all():
        raise ClipError('波形に無効な値があります')
    win = max(1, sr // 100)
    n = len(w) // win
    if n < 5:
        raise ClipError('音声が極端に短いです')
    rms = np.sqrt((w[: n * win].reshape(n, win) ** 2).mean(1))
    loud = np.where(rms > max(rms.max() * 0.02, 1e-4))[0]
    if len(loud) == 0:
        raise ClipError('全体が無音です')
    a, b = max(0, loud[0] - 4) * win, min(n, loud[-1] + 9) * win
    w = w[a:b].copy()
    level = float(np.sqrt(np.mean(w ** 2)))
    w *= min(10 ** (-20 / 20) / level, 0.95 / float(np.abs(w).max()))
    f = sr // 100
    w[:f] *= np.linspace(0, 1, f)
    w[-f:] *= np.linspace(1, 0, f)
    pad = np.zeros(int(sr * 0.08), np.float32)
    return np.concatenate([pad, w, pad])


def min_seconds(text, lang):
    n = len(KHMER.findall(text)) if lang == 'km' else len(re.findall(r'[ぁ-んァ-ヶ一-龠ー0-9]', text))
    return max(0.25, n * (0.028 if lang == 'km' else 0.055))


def encode(w, sr, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.tmp.mp3')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(sr), '-ac', '1', '-i', '-', '-ar', '24000',
                    '-codec:a', 'libmp3lame', '-b:a', '48k', '-map_metadata', '-1', str(tmp)], input=w.tobytes(), check=True)
    dur, level = probe(tmp)
    tmp.rename(path)
    return dur, level


def probe(path):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'], capture_output=True)
    if r.returncode or r.stderr:
        raise ClipError(f'デコードできません: {path.name}')
    w = np.frombuffer(r.stdout, np.float32)
    if len(w) < 1600:
        raise ClipError(f'音声が極端に短いです: {path.name}')
    return len(w) / 16000, float(np.sqrt(np.mean(w ** 2)))


def input_hash(text, lang, speed, cfg, pv, recipe=None):
    key = [pv, lang, text, cfg['engine'], cfg['version'], cfg['voice'], cfg.get('seed'), cfg['speed'][speed], speed]
    if lang == 'km':
        key.append([recipe[k] for k in ('say', 'pre', 'seed', 'ns', 'nd', 'cut')] if recipe else None)
    return hashlib.sha256(json.dumps(key, ensure_ascii=False).encode()).hexdigest()[:16]


def load_manifest(cfg):
    m = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {'entries': []}
    return {e['key']: e for e in m['entries']}


def save_manifest(entries, cfg, order):
    src = {l: {k: cfg[l][k] for k in ('name', 'version', 'license', 'licenseUrl', 'attribution', 'url')} for l in ('ja', 'km')}
    es = sorted((e for e in entries.values() if e['key'] in order), key=lambda e: order[e['key']])
    if MANIFEST.exists():
        old = json.loads(MANIFEST.read_text())
        if old['entries'] == es and old['sources'] == src: return  # 変更がなければ日時も書き換えない
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    tmp = MANIFEST.with_suffix('.tmp')
    tmp.write_text(json.dumps({'manifestVersion': 1, 'generatedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'),
                               'sources': src, 'entries': es}, ensure_ascii=False, indent=1) + '\n')
    tmp.replace(MANIFEST)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--lang', choices=['ja', 'km', 'all'], default='all')
    ap.add_argument('--days', type=int, default=45, help='この日までに必要な音声だけを対象にする')
    ap.add_argument('--only', nargs='*', help='音声キーの一部を指定して絞る')
    ap.add_argument('--retry-failed', action='store_true')
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--count-missing', action='store_true', help='生成せず、未生成の件数だけを表示する')
    ap.add_argument('--prune', action='store_true', help='台帳にない音声ファイルを削除する')
    a = ap.parse_args()

    cfg, reqs = json.loads(SRC.read_text()), json.loads(REQ.read_text())
    order = {r['key']: i for i, r in enumerate(reqs)}
    entries = load_manifest(cfg)
    failed = json.loads(FAILED.read_text()) if FAILED.exists() else {}
    failed = {k: v for k, v in failed.items() if k in order}

    recipes = load_recipes()
    todo = []
    for r in sorted(reqs, key=lambda r: (r['day'], order[r['key']])):
        if a.lang != 'all' and r['lang'] != a.lang or r['day'] > a.days: continue
        if a.only and not any(o in r['key'] for o in a.only): continue
        if a.retry_failed and r['key'] not in failed: continue
        c = cfg[r['lang']]
        old = entries.get(r['key'])
        # 人が用意した録音は、教材の文が変わらない限り上書きしない
        if old and old['kind'] == 'recorded' and old['text'] == r['text'] and (OUT / old['file']).exists() and not a.force: continue
        try:
            norm = (normalize_km if r['lang'] == 'km' else normalize_ja)(r['text'])
        except ClipError as e:
            failed[r['key']] = str(e); continue
        h = input_hash(norm, r['lang'], r['speed'], c, cfg['pipelineVersion'], recipes.get(f"{r['speed']}|{norm}"))
        if old and old['inputHash'] == h and (OUT / old['file']).exists() and not a.force:
            failed.pop(r['key'], None); continue
        todo.append((r, norm, h))

    if a.count_missing:
        print(len(todo)); return
    print(f'生成対象 {len(todo)} 件', flush=True)
    engines, t0, done = {}, time.time(), 0
    for r, norm, h in todo:
        lang, c = r['lang'], cfg[r['lang']]
        if lang not in engines:
            engines[lang] = ENGINES[c['engine']](c)
        try:
            w, sr = engines[lang](norm, r['speed'])
            w = polish(w, sr)
            if len(w) / sr < min_seconds(norm, lang):
                raise ClipError(f'文の長さに対して音声が短すぎます（{len(w)/sr:.2f}秒）')
            if lang == 'km': h = input_hash(norm, lang, r['speed'], c, cfg['pipelineVersion'], engines[lang].recipes[f"{r['speed']}|{norm}"])
            f = f'{lang}/{h}.mp3'
            dur, level = encode(w, sr, OUT / f)
            if level < 0.005: raise ClipError('ほぼ無音です')
            old = entries.get(r['key'], {})
            entries[r['key']] = {'key': r['key'], 'lang': lang, 'speed': r['speed'], 'text': r['text'], 'day': r['day'], 'file': f,
                                 'bytes': (OUT / f).stat().st_size, 'duration': round(dur, 3), 'kind': 'synthetic', 'source': lang,
                                 'inputHash': h, 'machineCheck': 'passed', 'humanCheck': 'unverified'}
            failed.pop(r['key'], None); done += 1
        except Exception as e:  # 1件の失敗で全体を止めない
            failed[r['key']] = f'{type(e).__name__}: {e}'
            print('失敗', r['key'], failed[r['key']], flush=True)
        if done % 25 == 0:
            save_manifest(entries, cfg, order); print(f'{done}/{len(todo)} {time.time()-t0:.0f}s', flush=True)
    # 教材の文が変わった古い音源は台帳から外す
    text = {r['key']: r['text'] for r in reqs}
    entries = {k: e for k, e in entries.items() if text.get(k) == e['text']}
    save_manifest(entries, cfg, order)
    FAILED.write_text(json.dumps(failed, ensure_ascii=False, indent=1) + '\n')
    if a.prune:
        keep = {e['file'] for e in entries.values()}
        for p in OUT.glob('*/*.mp3'):
            if str(p.relative_to(OUT)) not in keep: p.unlink()
    n = {l: sum(1 for r in reqs if r['lang'] == l and r['key'] in entries) for l in ('ja', 'km')}
    t = {l: sum(1 for r in reqs if r['lang'] == l) for l in ('ja', 'km')}
    print(f"完了 {done} 件 / 失敗 {len(failed)} 件 / 台帳 日本語 {n['ja']}/{t['ja']} クメール語 {n['km']}/{t['km']}")
    sys.exit(1 if any(k in failed for k in (r['key'] for r, _, _ in todo)) else 0)


if __name__ == '__main__':
    main()
