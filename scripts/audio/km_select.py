"""クメール語の文ごとに、もっとも聞き取りやすい読ませ方を選ぶ。

MMS-TTS は短い語句を単独で読ませると語頭が崩れるため、前に短い文を置いて読ませ、該当部分だけを切り出す。
乱数の種、ばらつき、読みの補助綴りを変えた候補を作り、聞き取り直しの score と、音の形の一致が最も高いものを採用する。
採用した条件は audio/km-recipes.json に残し、以後は同じ条件で再現する。
"""
import numpy as np

from km_asr import HOP, cer, sound

CARRIERS = ['សូមនិយាយថា ', 'ខ្ញុំនិយាយថា ', 'ខ្ញុំមកពីប្រទេសជប៉ុន ', '']
NOISE = [(0.3, 0.3), (0.667, 0.8), (0.1, 0.1)]
# モデルが読み誤りやすい語の、読ませるためだけの綴り。画面に出す文は変えない。
RESPELL = {
    'ឧបករណ៍': ['អុប៉ាករ', 'អុប៉ាកក'], 'សម្ពាធ': ['សម្ពៀធ'], 'វាស់': ['វ៉ាស់', 'វ័ស'], 'ដុល្លារ': ['ដុលឡា', 'ដុលលា'], 'ម្ភៃ': ['ម៉ាភៃ', 'មូភៃ'],
    'ឱ្យ': ['អោយ'], 'អគ្គិសនី': ['អាក់គីសនី', 'អ័គគិសនី'], 'បុគ្គលិក': ['បុកគលិក', 'បុក្កលិក'], 'គណិតវិទ្យា': ['គណិតវិត្យា', 'គៈនិតវិទ្យា'],
    'ពិនិត្យ': ['ពិនិត'], 'ស្រាវជ្រាវ': ['ស្រាវជ្រាវ', 'ស្រាវ ជ្រាវ'], 'មីលីម៉ែត្រ': ['មីលីម៉ែត'], 'យឺត យឺត': ['យឺតយឺត'], 'បន្ទប់': ['បនទប់'], 'ពិសោធន៍': ['ពិសោត'],
}
GOOD = -0.12
REFERENCE = 'តើអ្នកមកពីប្រទេសណា'


def spellings(text):
    hit = [w for w in RESPELL if w in text]
    out = [text]
    for n in range(max((len(RESPELL[w]) for w in hit), default=0)):
        t = text
        for w in hit:
            t = t.replace(w, RESPELL[w][min(n, len(RESPELL[w]) - 1)])
        out.append(t)
    return out


def candidates(text, first=None, seeds=(45, 46, 47)):
    if first:
        yield first
    says = spellings(text)
    for seed in seeds:
        for ns, nd in NOISE:
            for pre in CARRIERS:
                for say in says:
                    # 綴り・前置き・ばらつきを満遍なく試すため、対角線上に選ぶ
                    if (CARRIERS.index(pre) + NOISE.index((ns, nd)) + says.index(say) + seed) % 3 == 0:
                        yield {'say': say, 'pre': pre, 'seed': seed, 'ns': ns, 'nd': nd}


def quiet(w, at, lo=-2000, hi=480):
    a, b = max(0, at + lo), max(1, min(len(w) - HOP, at + hi))
    pos = range(min(a, b - 1), b, 80)
    return min(pos, key=lambda i: float(np.square(w[i:i + HOP]).mean())) + HOP // 2


def search(synth, sample_at, asr, text, rate, polish, first=None, limit=9, seeds=(45, 46, 47)):
    """synth(文, 種, ns, nd, 速度) → 16kHz波形。sample_at(文字番号, 速度) → その文字の開始位置。戻り値は (条件, score, 聞き取り結果)。"""
    if asr.ref is None:
        asr.set_reference(polish(synth(REFERENCE, 45, 0.3, 0.3, 0.9), 16000), REFERENCE)
    best = None
    for n, c in enumerate(candidates(text, first, seeds)):
        if n >= limit: break
        w = synth(c['pre'] + c['say'], c['seed'], c['ns'], c['nd'], rate)
        cut = 0
        if c['pre']:
            # 前置きの直後で、いちばん静かな位置を切れ目にする
            cut = quiet(w, sample_at(len(c['pre']), rate))
        try:
            p = polish(w[cut:], 16000)
        except Exception:
            continue
        s, heard = asr.score(p, text)
        r = {k: c[k] for k in ('say', 'pre', 'seed', 'ns', 'nd')}
        r['cut'] = int(cut)
        rank = s - 1.5 * cer(sound(text), sound(heard))
        if best is None or rank > best[3]: best = (r, s, heard, rank)
        if s > GOOD or rank == s and s > -1.2: break  # 文どおり、または同じ音に聞こえた
    if best is None: raise RuntimeError('候補をすべて作れませんでした')
    return best[:3]
