# 最小CLI・Live Preview

Status: Implemented — Phase 2。単一JSONと明示的な分割JSONに対応する。

```bash
npm ci --ignore-scripts
npm run build
npm run cli -- validate --project examples/phase2/project.json
npm run cli -- inspect --project examples/phase2/project.json
npm run cli -- render --project examples/phase2/project.json --time-us 750000 --width 1280 --height 720 --dpr 1 --seed 1 --out /tmp/network.png
npm run preview
```

Previewのloopback URLをブラウザで開く。Next/Back、Play/Stop clock、Content pause/resume、Retarget/Branch、visual mode、viewport/DPR/fitを操作できる。Project未定義のcommandは契約どおり拒否/無動作となり、サンプルごとの操作はREADMEを参照する。診断は下部に表示する。Liveもheadlessも同じ評価器とCanvasを使用する。

`validate`はschema/ID/ref/属性/アニメーション、実asset/font bytes、実ブラウザreadinessと初期描画を検証し、構造化JSONを返す。`inspect`は定義と初期logical hashの概要で、全経路の視覚検査ではない。`render`はPNGと`<out>.json`を保存する。既存出力を上書きせず、metadata出力失敗時は今回作成したPNGを除去する。

実行経路は`--path operations.json`で明示する。

```json
[
  {"event":{"type":"next","payload":{},"timeUs":0,"rootSeq":1}},
  {"event":{"type":"back","payload":{},"timeUs":1000000,"rootSeq":2},"visual":{"mode":"Reverse"}}
]
```

`--snapshot state.json`または`--log run.json`/`run.jsonl`で継続できる。同時指定は拒否。Snapshot 3、完全Log 3の終端まで検証し、任意のstate IDへ経路を推測しない。`--time-us`は復元時刻以上の明示Session時刻。元の保存入力は変更せず新Runtimeを作る。capture後のmetadataはproject/logical hash、seed、state/visit、Session/Content、path/保存範囲、effect ID/offset、論理画面/viewport/DPR/fit/background、renderer/browser、assets/fonts hash、readiness、diagnostics、未検査範囲を含む。

Linux IOと固定ブラウザの準備・環境保証範囲は[開発手順](development.md)。[サンプル](../examples/phase2/README.md)と[検証報告](validation/phase-2-report.md)を参照する。batch capture/制作Patch UI/配布exportは後続範囲。

## 発表用コマンド

ビルド後に `npm run present -- --project examples/phase3/project.json`。選択したmanifestの親をRootReaderで開く。seedは既定1。LAN、証明書、保存、復元、終了のオプションは[発表手順](present.md)を参照する。Live Previewは発表用の認証境界を持たないため、発表先へ直接共有しない。
