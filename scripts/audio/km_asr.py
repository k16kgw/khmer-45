"""クメール語の聞き取り直し。Omnilingual ASR の出力をクメール文字に限り、文との一致度を求める。

score は、既知の文に続けて聞かせたときの「1文字あたりの対数確率」。0に近いほど教材の文どおりに聞こえる。
短い音声は単独では認識しにくいため、必ず既知の音声に続けて評価する。
"""
import re
import unicodedata

import numpy as np

BLANK, HOP, PAD = 0, 320, 4800  # 0番が空白。1フレーム20ms


def canon(t):
    return re.sub(r'[^\u1780-\u17dd]', '', unicodedata.normalize('NFC', t))


def sound(t):
    """綴りの違いで読みが変わらない部分をそろえた、比較用の大まかな音の形。"""
    t = canon(t)
    t = re.sub(r'[\u1780-\u17a2]៍|្[\u1780-\u17a2]៍', '', t)  # 読まない字
    for a, b in (('ឱ្យ', 'អោយ'), ('ឯ', 'អែ'), ('ឧ', 'អុ'), ('ឥ', 'អិ'), ('ឬ', 'រឺ'), ('ណ', 'ន'), ('ឡ', 'ល'), ('ឋ', 'ថ'), ('ឌ', 'ឍ'), ('ធ', 'ថ'), ('ភ', 'ព'), ('ឈ', 'ឆ')):
        t = t.replace(a, b)
    t = re.sub(r'(?<!្)រ(?![\u17b6-\u17c5្\u17c6-\u17d1])', '', t)  # 音節末のរは発音されない
    t = re.sub(r'[់៉៊ៈ៌័៏្]', '', t)
    return re.sub(r'(.)\1', r'\1', t)


def cer(a, b):
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[-1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1] / max(1, len(a))


class KhmerAsr:
    def __init__(self, directory, threads=2):
        import onnxruntime as ort
        o = ort.SessionOptions()
        o.intra_op_num_threads = threads
        self.s = ort.InferenceSession(str(next(directory.glob('model*.onnx'))), o)
        self.tok = {}
        for line in (directory / 'tokens.txt').read_text('utf-8').splitlines():
            a, b = line.rsplit(' ', 1)
            self.tok[a] = int(b)
        self.inv = {v: k for k, v in self.tok.items()}
        self.km = [i for t, i in self.tok.items() if len(t) == 1 and '\u1780' <= t <= '\u17dd']
        self.ref = None

    def logp(self, w):
        w = np.concatenate([np.zeros(PAD, np.float32), w, np.zeros(PAD, np.float32)])
        w = (w - w.mean()) / (w.std() + 1e-7)
        x = self.s.run(None, {'x': w[None].astype(np.float32)})[0][0][:, self.km + [BLANK]]
        return x - np.logaddexp.reduce(x, 1)[:, None]

    def _labels(self, t):
        pos = {i: n for n, i in enumerate(self.km)}
        out = [len(self.km)]
        for c in t:
            out += [pos[self.tok[c]], len(self.km)]
        return out

    def text(self, x):
        y, b = x.argmax(1), len(self.km)
        return ''.join(self.inv[self.km[i]] for n, i in enumerate(y) if i != b and (n == 0 or y[n - 1] != i))

    def total(self, x, t):
        L = self._labels(t)
        a = np.full(len(L), -np.inf)
        a[0], a[1] = x[0, L[0]], x[0, L[1]]
        diff = np.array([s >= 3 and s % 2 == 1 and L[s] != L[s - 2] for s in range(len(L))])
        for f in range(1, len(x)):
            b = np.logaddexp(a, np.r_[-np.inf, a[:-1]])
            skip = np.where(diff, np.r_[-np.inf, -np.inf, a[:-2]], -np.inf)
            a = np.logaddexp(b, skip) + x[f, L]
        return float(np.logaddexp(a[-1], a[-2]))

    def set_reference(self, w, t):
        self.ref = (w, canon(t), 0.0)
        self.ref = (w, canon(t), self.total(self.logp(w), canon(t)))

    def score(self, w, t):
        r, rt, base = self.ref
        t = canon(t)
        x = self.logp(np.concatenate([r, np.zeros(3200, np.float32), w]))
        heard = self.text(x)
        # 既知の文の部分を除いた聞き取り結果。区切りは編集距離が最小になる位置に置く
        cut = min(range(max(0, len(rt) - 4), min(len(heard), len(rt) + 4) + 1), key=lambda i: cer(rt, heard[:i])) if heard else 0
        return (self.total(x, rt + t) - base) / len(t), heard[cut:]
