# sfsh-tts-poc — SFSH × VOICEVOX Core WASM 読み上げ PoC

SFSH の作品ページを、ブラウザ内で動く VOICEVOX Core (WebAssembly) +
ずんだもんの声で読み上げる概念実証 (PoC) です。音声はすべて端末上で合成され、
サーバー側での音声生成は行いません。

## ⚠ 判明した制約 (2026-12-03 実測・同日再調査で精密化) — 配布モデル (vv_bin) は合成不可

エンジン初期化・辞書展開・シンセサイザ生成まではブラウザで動作しましたが、
**現在の配布音声モデル (0.vvm) のセッション生成で失敗し、実音声の合成まで到達しませんでした。**

- VOICEVOX の配布モデル (voicevox_vvm) は全て `vv_bin` 形式で、その復号は
  VOICEVOX が独自パッチした ONNX Runtime の `session.use_vv_bin` 機能に依存する
  (ネイティブ版 core は `ort` クレート経由でそのフラグを渡すだけ)。
- ブラウザ向け onnxruntime-web (公式 npm 版) に当該パッチは無く、パッチ済み
  onnxruntime の WASM ビルドは VOICEVOX / 有志のいずれからも公開されていない
  (VOICEVOX/onnxruntime-builder の配布物は android/ios/linux/win/osx のみ)。
- vvm 0.17.1 は `vvm_format_version=2` で本 WASM ビルド (fork の core) 自体が
  未対応のため、format v1 の 0.16.4 を使用。それでも vv_bin で上記の通り失敗。
- vv_bin の逆解析による ONNX への変換は、VOICEVOX 音声モデル利用規約の
  禁止事項 (リバースエンジニアリング) に当たるため行わない。

### 再調査 (2026-12-03) — 「非公式スタックで動いた」という報告の検証

市浅田氏の note 記事 (ずんだもんを Chrome 拡張で動かした記録) を根拠に再調査した。
結論として **ブロッカーは配布モデルに限った話に精密化された** が、実音声の結論は変わらない。

note 記事のスタックの実像:

- core は本 PoC と同じ sevenc-nanashi フォーク (`add/wasm-build`) の自前ビルド。
- ORT は `./onnexruntime/ort.wasm.bundle.min.mjs` — このファイル名は npm 公式
  onnxruntime-web の **1.21.0 以降** の dist にのみ存在する (1.17–1.20 には無いことを実測)。
  つまりフォーク同梱のパッチ版ではなく **Microsoft 公式ビルド** である。
- フォークの JS グルー (`wasm_library.js`) はモデル種別 (`onnx` / `vvbin`) を
  受け取るが JS 側では無視して生バイトを `InferenceSession.create` に渡す。
  **フォークにも vv_bin 処理は存在しない。** フォークの example が使う ORT は
  ローカルチェックアウトへのパス依存 (`../../../onnxruntime/js/web`) で、
  それにまつわる唯一のパッチは ONNX の shape inference バグ修正
  (onnx/onnx#6314、vv_bin とは無関係) であり、この修正は公式 onnxruntime
  **1.23 に取り込み済み** (vv_core_inference issue #27 の議論で確認)。

再現実験 (ai-server、headless Chrome 158、フォーク core は同一ビルド):

| 構成 | 結果 |
|---|---|
| ORT 1.20.1 + sample.vvm (ダミー音声・ONNX 形式) | duration/intonation は生成可、decode のセッション生成で失敗 (旧グラフの shape inference バグ) |
| ORT 1.23.2 + sample.vvm | **全セッション生成成功、TTS 完走** — WAV 2.699 秒、maxAmp 0.149 / RMS 0.0142 (無音でない)、合成 3.87 秒 (RTF ≈ 1.4) |
| ORT 1.23.2 + 配布 0.vvm (0.16.4, vv_bin) | 読み込み失敗 — `Failed to load model because protobuf parsing failed` (ERROR_CODE 7)。1.20.1 と同一で、ORT の版は無関係 |

つまり非公式スタックは **ONNX 形式のモデルであればブラウザ内で合成できる**
(ただし sample.vvm はダミー話者 dummy1–dummy4 で、ずんだもんの声ではない)。
note 記事の「WASM 版 Core: 高速だがモデルが限定的」「container2wasm: 全モデルが
使えるが超低速」というまとめ、および報告された速度 (2 秒の音声に 5 秒程度、
今回のダミー実測 RTF ≈ 1.4 と同オーダー) は、WASM Core での成功が ONNX 形式
モデルでのもので、実モデルは container2wasm (公式エンジンの QEMU エミュレーション)
側で使われたという解釈と整合する。

vv_bin 以前の実モデルが ONNX 形式で入手できるかも確認した:

- core の GitHub リポジトリ (0.15.0 / 0.17 系) に含まれるモデルは全てダミー。
- 公式エンジン 0.15.1 の Docker イメージ内の実モデルは `d0.bin` 等の
  難読化済み `.bin` (先頭バイトはランダム状) で、その復号は公式ビルド側にのみ
  存在した (公開リポジトリの `decrypt()` は恒等写像のスタブ)。取り出すには
  保護方式の逆解析が必要となり、規約・方針の両面から行わない。

**最終結論**: ブラウザ内合成の壁は「WASM 化そのもの」ではなく
「現在の配布モデルが vv_bin 形式でのみ提供され、その復号器が
VOICEVOX パッチ版 ONNX Runtime (ネイティブのみ) にしか存在しない」こと。
実現にはパッチ版 ONNX Runtime の WASM ビルドが別途必要で、これは
ONNX Runtime 本体のカスタムビルドを伴う別プロジェクト規模の作業です。
本 PoC のページは、初期化がモデル読み込みで停止する状態をそのまま公開し、
制約をページ上にも明示しています。

### プレイヤーの音声キャッシュ方針 (設計要件)

合成が可能になった場合の要件として、生成 WAV をブラウザ内に溜めない:

- 保持するのは **再生中の段落 + 先行合成 (LOOKAHEAD = 2) の最大 3 段落分** のみ。
- 段落の再生が終わったら、その Blob / object URL を revoke し参照を破棄する。
- Cache Storage / localStorage 等への音声の永続化はしない。
- 想定ピーク音声メモリ: 24kHz/16bit モノラル = 48KB/秒、段落あたり
  10–20 秒として約 0.5–1MB、ウィンドウ 3 段落で **約 1.5–3MB**。
  (現行ページは合成自体に到達しないため実音声は保持されない)

対象テキスト: SFSH『女性の解放』(J.S.ミル) の要約ページ全 17 段落
(原文 + SFSH の読み上げ用かなデータ)。

## 使い方

1. ページを開く (初回は coi-serviceworker が cross-origin isolation を
   有効化するために一度リロードします)
2. 「1. エンジンを初期化」を押す (辞書 23.6MB + モデル 58.2MB などを読み込みます)
3. 「2. 最初から再生」を押す

速度スライダ (0.5x–2.0x, 0.05 刻み):

- 再生中ではない段落: VOICEVOX Core の `speedScale` で再合成 (ピッチは自然なまま)
- 再生中の段落: `<audio>` の `playbackRate` + `preservesPitch` で即時追従

かな上書き: SFSH のかな読みを AudioQuery のモーラ列へ 1 対 1 で適用します。
モーラ数が辞書解析と一致しない段落は辞書読みのままになります (計測パネルに集計)。

## 構成

| ファイル | 内容 |
|---|---|
| `voicevox_core_wasm_api.{mjs,wasm}` | VOICEVOX Core の WASM ビルド (sevenc-nanashi フォーク `add/wasm-build` ブランチを自前ビルド) |
| `onnxruntime/` | onnxruntime-web 1.20.1 (MIT) |
| `open_jtalk_dic.zip` | OpenJTalk 辞書 open_jtalk_dic_utf_8-1.11 (23.6MB) |
| `models/0.vvm` | VOICEVOX 音声モデル (voicevox_vvm 0.16.4 の 0.vvm (vvm_format_version=1; 0.17.1 の v2 形式は本 WASM ビルド未対応)、ずんだもん ノーマル = style 3) |
| `data.json` | SFSH『女性の解放』要約ページの段落 (原文 + かな) |
| `coi-serviceworker.js` | cross-origin isolation 用 Service Worker (gzuidhof/coi-serviceworker, MIT) |

## ライセンス / クレジット

- 音声: **VOICEVOX:ずんだもん**
- VOICEVOX Core: MIT (c) Hiroshiba Kazuyuki — フォーク: sevenc-nanashi/voicevox_core
- VOICEVOX 音声モデル: VOICEVOX 音声モデル利用規約 (アプリ組み込み・再配布可、クレジット必須)
- OpenJTalk 辞書: Modified BSD (Nagoya Institute of Technology)
- onnxruntime-web: MIT (Microsoft)

## 出典と再配布条件 (2026-12-03 調査)

各コンポーネントの出所と、公開リポジトリ / GitHub Pages で再配布する際の条件。
法的判断はライセンス・規約の原文に基づく範囲でのみ記す。

| コンポーネント | 出所 | ライセンス / 規約 | 再配布 |
|---|---|---|---|
| VOICEVOX Core (本家) | VOICEVOX/voicevox_core | MIT License (Copyright (c) 2021 Hiroshiba Kazuyuki) | 可 (著作権表示とライセンス文の保持が条件) |
| WASM フォーク | sevenc-nanashi/voicevox_core (`add/wasm-build` ブランチ) | 同リポジトリの LICENSE も MIT (本家の表示のまま)。フォーク独自の追加条件は確認されず | 可 (同上) |
| onnxruntime-web | Microsoft 公式 npm パッケージ (本 PoC は 1.20.1、再調査で 1.23.2 も使用) | MIT License (Microsoft) | 可 (表示保持) |
| パッチ版 ONNX Runtime | VOICEVOX/onnxruntime-builder (ビルドスクリプト自体は MIT, Copyright (c) 2021 VOICEVOX)。生成物は Microsoft ONNX Runtime (MIT) への VOICEVOX パッチ適用版。**WASM 向け生成物は公開されていない** | MIT (ベース・ビルド系とも) | 仮に入手できれば MIT の範囲で可 (表示保持) |
| OpenJTalk 辞書 (open_jtalk_dic_utf_8-1.11) | r9y9/open_jtalk 同梱の辞書 (名古屋工業大学) | Modified BSD ライセンス | 可 (著作権表示・ライセンス文の保持等、BSD 条件に従う) |
| 音声モデル (0.vvm, voicevox_vvm 0.16.4) | VOICEVOX/voicevox_vvm | VOICEVOX 音声モデル利用規約 (同リポジトリ TERMS.txt) | **条件付き可** (下記) |

音声モデル利用規約 (TERMS.txt) の要点 (原文引用):

- 許諾内容: 「1. 商用・非商用問わず利用することができます」
  「2. アプリケーションに組み込んで再配布することができます」
- クレジット: 「ご利用の際は VOICEVOX を利用したことがわかるクレジット表記が必要です」
- ずんだもんの音声について: 「ずんだもんの音声ライブラリを用いて生成した音声は、
  『VOICEVOX:ずんだもん』とクレジットを記載すれば、商用・非商用で利用可能です」
  (詳細は https://zunko.jp/con_ongen_kiyaku.html — 公序良俗に反する利用、
  政治・宗教活動での利用、情報商材での利用等は禁止)
- 禁止事項: 「逆コンパイル・リバースエンジニアリング及びこれらの方法の公開すること」

すなわち、MIT 系コンポーネントと音声モデルはいずれも、表示・クレジットの
条件を守れば公開リポジトリ / Pages での再配布が規約上認められている。
本 PoC が合成に至らない理由はライセンスではなく、上記の技術的制約 (vv_bin) である。

## ビルドメモ (WASM コア)

ai-server (Ubuntu, 32 cores) 上でビルド:

- Rust 1.84.0 (`wasm32-unknown-emscripten` ターゲット) + emsdk 3.1.69
- `CFLAGS="-ffunction-sections -fdata-sections -fno-exceptions"` を設定し
  `cargo build -p voicevox_core_c_api --target wasm32-unknown-emscripten --profile web-release`
- `crates/voicevox_core/wasm_library.js` の `import.meta.env?.BASE_URL` を
  `new URL("./", import.meta.url).href` に変更 (GitHub Pages のサブパス配信で
  onnxruntime の wasmPaths を解決するため)
- ホスト側に gcc が無い環境だったため、ビルドスクリプト用の `cc` として
  `zig cc -target x86_64-linux-gnu` を使用。cmake はバイナリ配布、generator は Ninja。

---

## AivisSpeech 事前生成 + 音楽プレイヤー PoC (2026-12-03 追加)

方針転換 (Ren 決定): ブラウザ内合成ではなく、**ビルド時に AivisSpeech で読み上げ音声を
事前生成し、軽量 MP3 を静的配信 + 音楽プレイヤー型 UI でバックグラウンド再生**する。

- プレイヤー: [aivis-player.html](https://kokuren333.github.io/sfsh-tts-poc/aivis-player.html)
  - 再生/一時停止、シーク、段落リスト (現在段落ハイライト + タップでジャンプ)、
    速度スライダー (0.5–2.0×、preservesPitch)、Media Session (ロック画面操作) 対応
  - 配信元トグル: このサイト (Pages) 直置き / sfsh-yomiage の GitHub Release アセット
- 対象: SFSH『女性の解放』トップページ (要旨ページ) 全17段落
- 生成: ai-server の AivisSpeech Engine 1.3.0 (CPU) / kokuren_3rd ノーマル (style 1069147200)
  - 読みは SFSH の kana.json (Haiku 生成) を入力し固定、イントネーションはエンジン推定
    (`/audio_query` にかな文を渡す経路。`/accent_phrases?is_kana=true` はアクセント記号
    付きカナ表記が必須で、記号なしのかなデータでは ACCENT_NOTFOUND になることを実測)
  - 実測: 音声 289.3 秒 / 合成 wall 97.8 秒 (RTF 0.338, CPU 逐次) / MP3 (32kbps mono) 1,157,708 bytes
  - 段落キュー: `aivis/cues.json`、生成ログ: `aivis/synth_log.json`
- 読み修正の検証 (`aivis/test/` に試聴用 WAV):
  - エンジン素読みでは「大内兵衛」が「オオウチヒョオエ」になった (a_raw_text.wav)
  - ユーザー辞書 (`/user_dict_word`、クエリパラメータ形式) に
    大内兵衛=オオウチヘイベエ を登録すると読みが変わることを確認 (b_user_dict.wav)
  - かな入力経路では読みがそのまま固定される (c_kana_input.wav)

### ベンチマーク (同じ17段落・音声約281秒分、`aivis/bench.json`)

| 条件 | wall | RTF |
|---|---|---|
| CPU 逐次 (port 10101) | 103.0s | 0.366 |
| CPU 並行4リクエスト | 103.2s | 0.367 |
| CPU 並行8リクエスト | 99.1s | 0.353 |
| `--use_gpu` だが CUDA ライブラリ無し (10102) | 104.1s | 0.370 |
| **GPU (RTX 3080, CUDA ライブラリ追加後) 逐次** | **13.0s** | **0.046** |

- 公式リリース (1.3.0 / 1.4.0-dev) に GPU 専用 Linux ビルドは無く、Linux-x64 単一
  ビルドの `--use_gpu` フラグで切り替える。ただし CUDA ランタイム
  (libcublasLt.so.12 等) が別途必要で、無いと警告だけで CPU にフォールバックする
  (速度も CPU と同一になる)。ai-server では PyPI の nvidia-*-cu12 パッケージを
  `uv pip install --target` で置き LD_LIBRARY_PATH で読ませて GPU 推論を確認
  (GPU メモリ使用 852MiB)。
- CPU エンジンは同時リクエストを内部で直列処理するため、並行化しても速くならない。
  並行で詰めたい場合はエンジン自体を複数プロセス立てる必要がある。
  GPU なら1プロセスで約8倍速 (RTF 0.046)。
