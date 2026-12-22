#!/usr/bin/env python3
"""音源の中身を機械検査する。発音の正しさは、母語話者の確認でしか保証できない。

必須: ファイルの有無、デコード、長さ、無音、教材の文との一致。
--asr: 音声認識で聞き取り直し、文字の誤り率（CER）を台帳に記録する。低い一致は「要確認」の目印で、不合格にはしない。
"""
import argparse, json, re, subprocess, sys, tarfile, unicodedata
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from generate import ClipError, MANIFEST, MODELS, OUT, REQ, fetch, min_seconds, normalize_ja, normalize_km, probe  # noqa: E402

REL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/'
ASR = {'ja': 'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17', 'km': 'sherpa-onnx-omnilingual-asr-1600-languages-300M-ctc-int8-2025-11-12'}


def recognizer(lang):
    import sherpa_onnx
    d = MODELS / ASR[lang]
    if not d.exists():
        t = MODELS / f'{ASR[lang]}.tar.bz2'
        fetch(REL + t.name, t)
        with tarfile.open(t) as f:
            f.extractall(MODELS, filter='data')
        t.unlink()
    m = str(next(d.glob('model*.onnx')) if lang == 'km' else d / 'model.int8.onnx')
    R = sherpa_onnx.OfflineRecognizer
    if lang == 'ja':
        return R.from_sense_voice(model=m, tokens=str(d / 'tokens.txt'), language='ja', use_itn=False, num_threads=2)
    return R.from_omnilingual_asr_ctc(model=m, tokens=str(d / 'tokens.txt'), num_threads=2)


def pcm(path):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'], capture_output=True, check=True)
    return np.frombuffer(r.stdout, np.float32)


def cer(a, b):
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[-1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1] / max(1, len(a))


def canon(t, lang):
    if lang == 'ja':  # 同じ読みの別表記を誤りに数えないよう、読みで比べる
        import pyopenjtalk
        return re.sub(r'[^ァ-ヶー]', '', pyopenjtalk.g2p(t, kana=True))
    return re.sub(r'[^\u1780-\u17dd]', '', unicodedata.normalize('NFC', t))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--asr', action='store_true')
    ap.add_argument('--lang', choices=['ja', 'km', 'all'], default='all')
    ap.add_argument('--redo', action='store_true')
    a = ap.parse_args()
    m = json.loads(MANIFEST.read_text())
    text = {r['key']: r['text'] for r in json.loads(REQ.read_text())}
    bad, rec = [], {}
    es = [e for e in m['entries'] if a.lang in ('all', e['lang'])]
    for i, e in enumerate(es):
        p = OUT / e['file']
        try:
            if not p.exists(): raise ClipError('ファイルがない')
            if p.stat().st_size != e['bytes']: raise ClipError('大きさが台帳と違う')
            dur, level = probe(p)
            if level < 0.005: raise ClipError('ほぼ無音')
            if abs(dur - e['duration']) > 0.1: raise ClipError('長さが台帳と違う')
            norm = (normalize_km if e['lang'] == 'km' else normalize_ja)(e['text'])
            if e['kind'] == 'synthetic' and dur < min_seconds(norm, e['lang']): raise ClipError('文に対して短すぎる')
            if text.get(e['key']) != e['text']: raise ClipError('教材の文が変わった古い音源')
            e['machineCheck'] = 'passed'
            if a.asr and (a.redo or 'asrCer' not in e):
                if e['lang'] not in rec: rec[e['lang']] = recognizer(e['lang'])
                r = rec[e['lang']]
                s = r.create_stream(); s.accept_waveform(16000, np.concatenate([np.zeros(4800, np.float32), pcm(p), np.zeros(4800, np.float32)])); r.decode_stream(s)
                e['asrText'] = s.result.text
                e['asrCer'] = round(cer(canon(norm, e['lang']), canon(s.result.text, e['lang'])), 3)
        except ClipError as x:
            e['machineCheck'] = 'failed'; bad.append(f"{e['key']}: {x}")
        if a.asr and i % 100 == 99: print(f'{i + 1}/{len(es)}', flush=True)
    MANIFEST.write_text(json.dumps(m, ensure_ascii=False, indent=1) + '\n')
    for l in ('ja', 'km'):
        c = [e['asrCer'] for e in es if e['lang'] == l and 'asrCer' in e]
        if c: print(f'{l}: 認識し直した文字誤り率 平均 {np.mean(c):.3f} 中央値 {np.median(c):.3f} 要確認(>0.3) {sum(x > .3 for x in c)}/{len(c)}')
    if bad:
        print('\n'.join('NG ' + b for b in bad)); sys.exit(1)
    print(f'音源の機械検査: 合格 {len(es)} 件')


if __name__ == '__main__':
    main()
