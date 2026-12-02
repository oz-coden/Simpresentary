# アーキテクチャ（推奨）

## 実行構成

持続するオブジェクト集合と明示的な状態遷移を、JSON で復元できる Core が所有する。入力は検証済み project、seed、論理時刻、正規化イベント。出力は snapshot、診断、公開可能な論理投影と評価済み描画情報。描画は Core を進めない。

```mermaid
flowchart TD
  Project["project: schema / loader / patch"] --> Core["core: runtime / state / clocks / graph / animation"]
  Browser["browser: assets / Canvas / input"] --> Core
  Session["session: authority / protocol / projection"] --> Core
  Tools["tools: CLI / IO / render / export"] --> Project
  Tools --> Session
  UI["studio: player / notes / editor"] --> Browser
  UI --> Session
```

矢印は import 方向。project は Core の実行用契約へ compile する。Core は schema validator や loader を import しない。transport は session の port 実装である。

## 論理責務と物理分割

|初期 workspace|含む責務|禁止する依存|主な公開境界（仮）|
|---|---|---|---|
|packages/core|runtime/state/event/clock/graph/animation/camera/notes selector/snapshot/replay|DOM、Node、network、実時計、暗黙乱数、loader|createRuntime/dispatch/advanceTo/evaluate/snapshot/restore|
|packages/project|TypeBox/Ajv、参照検証、migration、compile、ID Patch|IO、UI|parse/validate/compile/applyPatch/diagnostics|
|packages/browser|Canvas、assets/fonts、viewport/input、意味的 DOM|Node、authority 内部|prepareAssets/drawResolvedFrame/input adapter|
|packages/session|protocol 型と検証、authority、再接続、公開/非公開投影、transport port|DOM/Node の直接 API|handleCommand/subscribe/resync/Transport|
|packages/tools|CLI、Node IO、HTTP/WS server、headless browser、bundle/export|studio 内部|CLI bin、限定した内部 API|
|apps/studio|player/Presenter/Teleprompter/Controller/Monitor、後続 editor|独自の実行器|アプリ、公開 npm SDK ではない|

六単位を開始時から空パッケージにしない。Phase 1 は core/project、Phase 2 で browser/tools、Phase 3 で session、Phase 5 で本格 editor を拡張する。animation/protocol/notes を各々 npm パッケージに分けない。独立利用者と計測結果を根拠に再評価する。

## 状態と評価

実行状態は stateId/visitId/variables/objects/baseValues/animationInstances/scheduler/prng/contentClock/simulation 等。project 定義は不変の hash 参照。内部 mutable 表現と JSON snapshot は別でよい。

`dispatch` と `advanceTo` が状態を変更する。`evaluate` は直接評価、camera/親子行列合成、意味的表示情報を返す。Canvas のフォント計測は browser に隔離し、条件遷移の入力にしない。hit test の結果は objectId を伴う意味イベントへ正規化し、ログに残す。

## 技術選定

|項目|推奨|根拠・留保|
|---|---|---|
|言語/構成|TypeScript strict、ESM、npm workspaces|両資産と整合。明示 exports、tree-shaking、GUI/CLI/Core の型共有|
|検証|TypeBox + Ajv、JSON Schema draft-07|Scenistry の Static/schema:check を継承。validator は境界へ隔離し、Core の不変条件は別検査|
|描画/UI|Canvas 2D + 意味的 DOM、React/Vite|文字・画像・変換・静止画資産と整合。[描画比較](specs/renderer.md)|
|サーバー|Node.js、小規模 WebSocket library は ws 候補|Core と独立。ws は調査元からの採用実績ではなく新規候補。互換版・license 確認が必要|
|テスト|node:test 基準、Playwright|最小依存と Scenistry の実践。Vitest は mock/transform が必要になれば再評価|
|品質|Biome、tsc、import/ambient 境界検査、schema 再生成差分|既存2件の実践。正規表現検査だけで境界保証しない|
|基準環境|Node 24 系候補|実験ホスト v24.22.3。Phase 1 で下限・対応 TS 版を固定。製品は tsc build し、Node 直接 TS 実行に依存しない|

依存の最新版を無条件に指定しない。Phase 1 開始時に engines、互換版、lockfile、license を固定し、ブラウザ bundle と CLI 外部 consumer を検証する。Phase 0 では package.json や空実装を作成しない。

## 拡張・同期

宣言的 component は compile 時に通常の object/action/track へ展開する。任意コード権限は初期 project に入れない。Host effect の結果が分岐に必要なら新たな記録イベントとして返す。

同期は単一 authority/writer。共同編集、leader 自動選出、分散合意は初期対象外。authority 消失時は操作を停止して明示復元する。同期精度、描画性能、携帯対応は [ロードマップ](roadmap.md) の測定で確定する。
