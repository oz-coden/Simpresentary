# アーキテクチャ

Status: Accepted — 非公開・開発者自身の利用を対象とする。[Phase 6 まで正式確定](https://github.com/oz-coden/Simpresentary/pull/6#issuecomment-7703205714)。[統合評価](validation/phase-6-report.md)後の Remote 接続変更は [ADR-007 追補](decisions/remote-relay.md)に従う。Phase 3では session を内部 ESM モジュール、UI を browser/present、Node ホストを tools/present に置く。

## 実行構成

持続するオブジェクト集合と明示的な状態遷移を、JSON で復元できる Core が所有する。入力は検証済み project、seed、論理時刻、正規化イベント。出力は snapshot、診断、公開可能な論理投影と評価済み描画情報。描画は Core を進めない。

```mermaid
flowchart TD
  Project["project: schema / loader / patch"] --> Core["core: runtime / state / clocks / graph / animation"]
  Browser["browser: assets / Canvas / input"] --> Core
  Session["session: authority / protocol / projection"] --> Core
  Tools["tools: CLI / IO / render / review"] --> Project
  Tools --> Browser
  Tools --> Session
  Session --> Browser
  UI["browser/present: player / notes"] --> Browser
  UI --> Session
```

矢印は import 方向。project は Core の実行用契約へ compile する。Core は schema validator や loader を import しない。transport は session の port 実装である。

## 論理責務と物理分割

|初期 workspace|含む責務|禁止する依存|主な内部API境界（名称は仮）|
|---|---|---|---|
|packages/core|runtime/state/event/clock/graph/animation/camera/notes selector/snapshot/replay|DOM、Node、network、実時計、暗黙乱数、loader|createRuntime/dispatch/advanceTo/evaluate/snapshot/restore|
|packages/project|TypeBox/Ajv、参照検証、migration、compile、ID Patch|IO、UI|parse/validate/compile/applyPatch/diagnostics|
|packages/browser|Canvas、assets/fonts、viewport/input、意味的 DOM|Node、authority 内部|prepareAssets/drawResolvedFrame/input adapter|
|packages/session|protocol 型と検証、authority、再接続、公開/非公開投影、transport port|DOM/Node の直接 API|handleCommand/subscribe/resync/Transport|
|packages/tools|CLI、Node IO、HTTP/WS server、headless browser、静止画/視覚検査|studio 内部|CLI bin、限定した内部 API|
|relay|[外向き WSS の中継と静的 UI](specs/relay.md)|Project、Runtime、発表状態の保存|単体配備、Node.js と ws|
|packages/browser/present|Audience/Presenter/原稿付きRemote|独自の実行器|アプリ、公開 npm SDK ではない|

六単位を開始時から空パッケージにしない。Phase 1 は core/project、Phase 2 で browser/tools、Phase 3 で session、Phase 5 で Studio を browser/editor と tools/editor に加えた。animation/protocol/notes を各々 npm パッケージに分けない。内部の責務/依存が複雑になった場合に再評価する。外部公開用の分割や互換性保証は要求しない。

## 状態と評価

実行状態は stateId/visitId/variables/objects/baseValues/animationInstances/scheduler/prng/contentClock/simulation 等。project 定義は不変の hash 参照。内部 mutable 表現と JSON snapshot は別でよい。

`dispatch` と `advanceTo` が状態を変更する。Phase 1の`evaluate`はobject/baseとanimation時間の純粋観測。直接プロパティ評価、camera/親子行列合成、意味的表示情報はPhase 2で追加する。Canvas のフォント計測は browser に隔離し、条件遷移の入力にしない。hit test の結果は objectId を伴う意味イベントへ正規化し、ログに残す。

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

依存の最新版を無条件に指定しない。Phase 1 開始時に enginesと利用する第三者依存の互換版/lockfile/利用条件を確認し、ローカル発表とCLI起動を検証する。Simpresentary自体のライセンス確定は着手条件にしない。Phase 1ではcore/projectだけを作成し、依存版とビルド手順を固定した。実装APIと検証結果は[開発手順](development.md)、[Phase 1報告](validation/phase-1-report.md)を参照する。

## 拡張・同期

宣言的 component は compile 時に通常の object/action/track へ展開する。任意コード権限は初期 project に入れない。Host effect の結果が分岐に必要なら新たな記録イベントとして返す。

同期は単一 authority/writer。共同編集、leader 自動選出、分散合意は初期対象外。authority 消失時は操作を停止して明示復元する。同期精度、描画性能、携帯対応は [ロードマップ](roadmap.md) の測定で確定する。

## 確定した復元と合成

Backは論理復元、animation時間policy、表示effectを分離する。Session=continue、他scope=restoreが既定で、生存/ownershipを優先。完全checkpoint/reconnectはpolicy再選択なしのexact restore。base→Replace→Add→Multiply→constraintの順、RetargetはReplace段階をcaptureする。正本は [animation](specs/animation.md) と [履歴復元](specs/history-restoration.md)。

一般のrenderer差替えframeworkや拡張ABIを初期実装しない。CanvasとCoreの責務境界を保つことで将来の変更余地を確保する。HTML/PDF/ZIP、npm/OSS公開、自体のlicenseは [現在の要求外](specs/export.md)。

## Phase 1監査対応後の内部境界

transactionはprivateなmap/配列をcandidateへ複製し、変更するobject/animation/PRNG streamを置き換える。commit済み履歴・予約record・project定義は不変として共有し、外部返却時だけJSONの独立copyにする。新しいwriterは共有recordを直接編集しない。Backは保存contentの独立candidateに時間方針を適用する。

外部Snapshot/Logは完全な構造・意味検証を行う。private Runtimeの検証cacheは、不変frame/予約とcanonical表現のみ再利用し、外部入力の検証を省く根拠にしない。derived schedulerはSession/Content二つのheapとUID indexを持ち、commit後だけ差分適用し、失敗時は更新しない。Back/Restoreでは再構築する。古いheap recordはlazy取消と閾値付きcompactionで解放する。

logical hashは全意味stateを維持し、commit時に一回算出して観測から再利用する。意味状態を除外する最適化ではない。操作Logは初期完全Snapshotとbounded chunkで保存できる。[監査対応報告](validation/phase-1-report.md)と[性能](validation/phase-1-performance.md)を参照する。

## 第2回監査対応の入力・保存境界

0-delayの名前解決は現在有効なenvelopeだけを対象とし、UIDによる配送identityと分離する。失効entryはFIFOに残せるが、新予約の名前bindingへ干渉しない。候補内だけの変更とcommit後のheap journalを維持する。

deferredは配送済みeventのvisit/sourceを保存するSnapshot format 2の意味状態。一般eventとcompletionのoriginを区別し、外部importとhold解除の双方でroot-only迂回を防ぐ。visitのcurrent/history横断一意性はtrusted frameの共有時にも検査する。

Log format 3の終端manifestは保存範囲の完全性を確認する。Snapshot2/Log3の初期内部形式更新に旧形式の互換層は追加しない。COW/weak cache/heap構造は保ち、全履歴の再コピー・再検証や全Logの一括copyを復活させない。

## Phase 2の実装境界

Coreの`evaluate` → 純粋な`resolveProperties`（sample/合成）→ `resolveFrame`（graph/camera）を共有する。`browser`はasset/font準備、文字layout、Canvas、表示専用ViewController、catch-upを所有する。`tools`はNode IO、CLI、loopback Preview server、Playwright captureを所有する。Canvas/FontFace/imageはSnapshotに入らない。

RetargetはCore transactionの共通actionで、開始値・解放trackをSnapshot 3へ保存する。数値評価は実時計/DOM/IOを参照しない。ViewControllerのReverse/CustomはSession Tに対する表示overlayで、論理hash/予約/Logへeffect状態を書き込まない。capture来歴にeffect token/offsetを別記する。

Liveとheadlessは同じbundle、`capture`、`drawFrame`を使用する。固定Chromium/font/viewport/DPRの比較と独立したliteral Canvas oracleを実行する。[Phase 2内部契約](specs/phase-2-implementation.md)を参照。

## Phase 3 のプロセス境界

WSを受け取るPCのプロセス内で一組の Authority、CatchUpDriver、ViewController、Runtime を維持する。session は Node の socket や実時計を直接参照せず、tools から単調時計を受け取る。Core の sessionInfo は観測専用。UI の esbuild 入口は公開投影、受信順序、時計補正、描画だけを利用する。端末側で予測した入力の確定やリーダー昇格は行わない。[詳細](specs/phase-3-session.md)

## 発表用ホスト

Node 24 の tools が Linux の directory fd と [Windows の NTFS ハンドル](specs/windows-io.md)を切り替える。安全な相対読込みと保存の責務はホスト境界に置く。共通の Core が現在の変数を参照して遷移候補を観測し、Session は Presenter 専用の文字列に制限する。表示側は Session v1 の受信検証と Replica の整合確認後にだけ投影を使用する。
