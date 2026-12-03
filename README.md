# sfsh-tts-poc — SFSH × VOICEVOX Core WASM 読み上げ PoC

SFSH の作品ページを、ブラウザ内で動く VOICEVOX Core (WebAssembly) +
ずんだもんの声で読み上げる概念実証 (PoC) です。音声はすべて端末上で合成され、
サーバー側での音声生成は行いません。

## ⚠ 判明した制約 (2026-12-03 実測) — 実音声モデルは現行構成では合成不可

エンジン初期化・辞書展開・シンセサイザ生成まではブラウザで動作しましたが、
**音声モデル (0.vvm) のセッション生成で失敗し、合成まで到達しませんでした。**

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

実現には「VOICEVOX パッチ済み ONNX Runtime の WASM ビルド」が別途必要で、
これは ONNX Runtime 本体のカスタムビルドを伴う別プロジェクト規模の作業です。
本 PoC のページは、初期化がモデル読み込みで停止する状態をそのまま公開し、
制約をページ上にも明示しています。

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
