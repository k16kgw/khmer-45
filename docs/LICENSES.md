# 音源・フォント・ソフトウェアのライセンス

## サイトで配布しているもの

| 対象 | 出典と版 | 条件 | このアプリでの扱い |
|---|---|---|---|
| 日本語音声（合成） | [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) v1.0、声 `jf_alpha` | Apache License 2.0 | 出典を設定画面に表示 |
| クメール語音声（合成） | [facebook/mms-tts-khm](https://huggingface.co/facebook/mms-tts-khm) 版 `d10bc04c` | **CC BY-NC 4.0（非営利に限る）** | 出典と加工内容（無音の除去、音量調整）を設定画面に表示 |
| クメール文字フォント | Noto Sans Khmer（The Noto Project Authors） | SIL Open Font License 1.1 | 全文を `licenses/NotoSansKhmer-OFL.txt` に同梱 |
| 画面のライブラリ | React、idb、ts-fsrs、zod、fflate | MIT / ISC | 全文を `licenses/THIRD_PARTY.txt` に同梱 |

クメール語の音声モデルは非営利条件のため、このアプリは**個人学習・教育など非営利の範囲**で使ってください。広告の掲載、有料での提供、営利サービスへの組み込みをする場合は、`audio/sources.json` のクメール語音源を、条件に合う録音または別のモデルに替えてください。生成した音声にモデルの条件がどこまで及ぶかには解釈の幅があるため、ここでは安全な側に合わせています。

## 音声を作るときだけ使うもの（サイトには含めない）

| 対象 | 用途 | 条件 |
|---|---|---|
| Open JTalk / pyopenjtalk-plus | 日本語の読みの決定 | 修正BSD / MIT |
| misaki | 音素への変換 | Apache License 2.0 |
| SenseVoice、Omnilingual ASR（sherpa-onnx 配布版） | 生成した音声の聞き取り直しによる点検 | 各モデルの条件に従う。モデルは再配布しない |

## 教材

表現、会話、課題文はこのアプリのために新しく作りました。市販教材、動画、授業の音声や台本は転載していません。挨拶、自己紹介、金額の尋ね方のうち4件は、[東京外国語大学言語モジュール](https://www.coelang.tufs.ac.jp/mt/km/)にある用例の型と照合しました（`content/expressions.json` の `basis` に記載）。同大学、Kazu Languages、Pimsleur との提携や監修の関係はありません。
