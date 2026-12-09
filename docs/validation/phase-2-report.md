# Phase 2 実装・受け入れ検証

現状の監査修正・再検証は[Phase 2初回監査対応報告](phase-2-fixes-report.md)を参照。以下は初回提出時の実装・測定記録として保持する。

Status: Implemented / self-verified — 独立レビュー待ち。Phase 1受け入れ済み状態からの拡張であり、本報告は独立監査ではない。

## 基準と実装

基準main `15bad25116b50b799228b9f1a3a3184c5fda364a`、Phase 1承認HEAD `f998cc54f898b4e39644ecf9a1cce5a19f8a2c07`、Accepted設計 `51d413fa30b4431439493b3fb3d63f84c6e5a462`。GitHubの[最終監査](https://github.com/oz-coden/Simpresentary/pull/1#pullrequestreview-6185715729)と[完了記録](https://github.com/oz-coden/Simpresentary/pull/1#issuecomment-7407381921)を照合した。118 source blobの基準treeと一致する作業copyから、新規branch `codex/phase-2-rendering`を作成。

Core/Projectを拡張し、browser/tools workspaceを追加。純粋sample/合成/graph/camera、Core Retargetとslot、Canvas text/shape/path/image/SVG/group、実IO/font readiness、ViewController、catch-up、CLI/Previewを実装した。[内部契約](../specs/phase-2-implementation.md)、[CLI](../cli.md)、[再利用](../research/phase-2-reuse.md)を参照する。

[既存要求・I01〜I22との対応](requirements-matrix.md)に、Phase 2で確認した部分と後続に残る部分を明記する。

## B01〜B13

|ID|自己検証評価|製品経路と根拠|
|---|---|---|
|B01|適合|phase2-fixtures/core: key/色/step/ease/Bézier24回、実Runtime時間状態と67項目の関連数値|
|B02|適合|compose固定tuple/fold、constraint/overflow/type、base不変・fill frozen寄与|
|B03|適合|Core Retarget: pre-state全capture、Replace step2/Add/Multiply自身、部分slot、phase/rate/pause、予約、rollback、Snapshot/Replayと偽造拒否|
|B04|適合|resolveFrameとCanvas、親子/group/clip/UID、生存復元、literal pixel oracle、resource cleanup|
|B05|適合|camera formula/center/rotation、World/Screen、fit/fill、DPR、inverse/pointer/hit/focus/singular|
|B06|適合（保守的fallback）|全12 visual fixtureの表示controller、実Reverse/Custom PNG、割込/pause/stale token/自然遷移、logical hash同一|
|B07|適合（Linux IO・font範囲明示）|NOFOLLOW/root fd、hash/MIME/budget、SVG攻撃拒否、fontkit/cmap/FontFace、実decode/readiness失敗|
|B08|適合（固定環境）|同bundleのLive/headless PNG byte一致、連続capture一致、独立literal Canvas expected|
|B09|適合|実CLI subprocess validate/inspect/render、PNG+metadata保存/競合保護、Snapshot/Log/JSONL終端拒否|
|B10|適合|rAFから独立したscheduler、32境界catch-up、成功prefix/backlog、1000 ticks、不規則時刻/hidden相当jump、未受付操作診断|
|B11|回帰検証|既存230 product testsを維持、A01〜A11範囲、123規範項目、旧独立335scenarioを別集計|
|B12|適合|104 case/190 fieldsのうち旧描画67を製品numeric/Runtime/visual-controller assertionsで検証、Canvas integrationを別記|
|B13|計測済み・実機目標未判定|[性能報告](phase-2-performance.md)に300 objects/50 tracks、文字/図形/path/画像/SVG、Retarget、loop、保存/captureと資源を記録|

最終の共有headless実rAF測定は全体処理p95 33.7ms、frame間隔p95 50.0ms。B13のPC 16.7ms/phone 33.3ms p95は暫定目標で、共有headlessホストの結果から実端末での達成を断定しない。負荷の大きい論理境界はcatch-upへ分割する。

## 規範と回帰の証拠

[全190項目対応表](phase-2-fixture-map.json)と実行結果: [旧123](phase-2-phase1-fixture-results.json)、[数値/Runtime](phase-2-numeric-fixture-results.json)、[表示controller](phase-2-visual-fixture-results.json)。104 case/190 expectedの5規範JSON、ADR-001〜008、Phase 1 fixture対応表は変更していない。数値fixtureは製品APIの結果を既存の独立定数と比較し、同じ関数で期待値を生成していない。全項目がpixel goldenであるとは扱わない。

旧独立runnerの回帰は[summary](phase2-independent/summary.json)、[出典hash](phase2-independent/source-manifest.json)、[adapter差分](phase2-independent/adapter.patch)を保存する。元の335scenarioの意味条件は維持し、出力先・対象label・Snapshot現行version確認（2→3）だけを変更。再実行者は実装担当であり、新たな独立Phase 2監査と呼ばない。独立canonical hash、400 mixed operations、16 scope/policy、heap参照を含む。

## 画像検証

[統合サンプル](../../examples/phase2/README.md)を通常Project/APIで実行する。[network](phase2-captures/network.png)、[camera](phase2-captures/camera.png)、[Retarget](phase2-captures/retarget.png)、[Reverse midpoint](phase2-captures/reverse-midpoint.png)、[geometry oracle](phase2-captures/geometry-golden.png)を生成・確認する。日本語/rich text/結合文字/emoji、画像/SVG、HUD、camera、親子transform、合成、loopを含む。

Golden方針: `tests/browser/render.test.mjs`のliteral Canvas oracleは仕様から手計算した座標/色で期待PNGを別Canvasへ描く。現出力をそのまま期待goldenへコピーしない。代表サンプルPNGはレビュー資料で、自己生成画像だけを正しさの証明にしない。更新時は数値/geometry expectationsとpixel oracleの根拠をレビューし、固定browser/font/viewport/DPR metadataを添付して同じテストを再実行する。異browser/OS pixel一致は保証しない。

## 保存・資源・問題対応

Snapshot format 3へ明示更新（Retarget captured keys/released slots）。Log format 3の圧縮・chunkと必須end照合は維持。旧版を暗黙解釈しない。Project schemaVersionは1で、既存定義の意味・正規化hashを維持するoptional属性拡張。

実画像比較で発見したCanvas線幅0の無視、連続読み戻し時の細線差、browser single-process再利用不具合を修正。strokeを明示判定、CPU読み戻しcontext、process分離を採用し回帰テストを追加した。Project path文法・非有限値・arc flagと空paint色をCanvasへ渡す前に拒否する検証も追加した。PNG+metadataの競合時には既存fileを保持し、今回の部分出力を除去する。

## 制約と次段階

Linux安全IO、固定headless Chromium、明示font subsetの範囲。全日本語/全emoji shaping、異OS/browser、物理PC/phone、長期常駐GPU/GC、全予算同時最大、全経路/無期限loop全体は未検証。bounds hitTestと保守的Reverse trace対応の範囲を明示する。AD01は既知静的検査限界のまま。新たなscope追加や主要Accepted挙動変更はしていない。

[Phase 3引継ぎ](phase-3-handoff.md)に純粋境界、deferred origin、Snapshot/Log、cache/COW、catch-up、実端末課題を記録。独立レビュー後にPhase 2受け入れを判断する。

## 最終実行結果

[機械可読結果](phase-2-execution.json): clean `npm ci --ignore-scripts`成功、`npm run check`内の製品359件（既存230を含む）全成功、browser/CLI 18件全成功、旧独立335scenario全適合、skip 0。example、schema/型/依存境界/lint、文書checker、設計参照checkerも成功。設計参照190assertは製品件数に加算しない。

代表PNGの目視では日本語・rich text・結合文字/emoji、親子カード、camera/HUD、Retarget、Customに目立つ欠落・崩れを認めなかった。pixel oracleは独立の描画指示から比較する。目視結果を全経路・全環境の保証へ拡張しない。

CIはPRとpushの実runを提出後に照合し、PRへ結果を記録する。[source照合](phase-2-source-verification.json)には基準118 blobsと変更していない16規範pathを保存した。
