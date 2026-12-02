# 開発ロードマップ

## 開始条件

Phase 0の成果物反映はPhase 1開始の自動承認ではない。ADRと重大レビュー事項の採否を記録し、後続作業範囲を承認してから実装する。各phaseは独立した受け入れ結果を残し、未検証・後送りを明記する。GUI完成前にCLIで制作し実際に発表できることを優先する。

## Phase 0: 調査と仕様レビュー

- 範囲: 固定SHAの実装/テスト/依存/権利、再利用、Core/状態/時計/描画/形式/原稿/同期/安全性/配布、ADR。
- 依存: 三repoのdefault branch、既存README、既存API。
- 成果物: docs、source manifest、限定source probesと結果、レビュー台帳。
- 受け入れ: 要求対応表、根拠ソース、決定/提案の区別、リンク/JSON整合、未決と限界、source不変更。実行機能完成を主張しない。
- テスト: blob SHA照合、既存コードの限定実験、文書検査、main上のbytes照合。
- リスク: 実装のない設計の妥当性は実証できない。レビューで重要推奨を再選択可能にする。

## Phase 1: 決定論的Coreと最小project契約

- 範囲: core/projectのみを必要時に作成。整数時計、flat machine、typed event/guard/action、queue/macrostep、PRNG、object/base、snapshot/replay/history、TypeBox/Ajv、ID/ref検査。animationは境界とinstance情報の最小契約、描画なし。
- 依存: ADR-001/002/003/004/006の採否、back保存時点、counter/time/finite loop fixtureのレビュー。
- 成果物: headless Core、生成schema、最小JSON例、reference state/log/snapshot fixture、structured diagnostics、境界検査、lock/notice。
- 受け入れ: 同event/advanceでhash一致、30/60/144Hzの観測に非依存、同時刻順、back/restore、failed transaction不変、loop budget、版/hash不一致拒否。
- テスト: node:test、property/table test、snapshot roundtrip、fuzz的な小event列、DOM/Node ambient禁止・import graph・外部consumer型検査。
- リスク: 完全snapshotの漏れ、seqとepoch混同、float guard、履歴メモリ。境界fixtureを仕様と一緒に固定する。

## Phase 2: 描画・直接評価・カメラ・最小CLI

- 範囲: numeric/color/step track、loop/phase/reverse/gap/count/rate/pause/fill/scope、group/world/screen/camera、Canvas text/shape/path/image/SVG、font readiness。ここでvalidate/inspect/renderの最小CLIを導入し描画検証を可能にする。
- 依存: Phase 1、renderer profile、animation期待値、camera中心/座標規約。
- 成果物: browser/toolsの必要単位、最小player、routing図capture、PNG+manifest、移植出典台帳、font/asset notices。
- 受け入れ: 不連続time sample一致、同property競合・retarget、state跨ぎloop、camera focusとscreen固定、live/headless同capture一致。missing fontは明示診断。
- テスト: headless属性のtable test、Playwright固定browser/font/DPR golden、座標roundtrip、readiness失敗、copy/draw後のdispose。
- リスク: font/Intl差、Canvas性能、hit testの特異行列、ラスタ出力。基準機種を記録し300object/50active tracksのp95 frame timeをPC16.7ms/phone33.3ms以下の暫定目標で測定し、採否は実測と用途でレビューする。

## Phase 3: 発表shell・原稿・端末同期

- 範囲: UI mode、notes selector、Session時計/経過、controller lease、role投影、protocol/WS/BC公開限定、local server、QR、TLS運用、再接続、clock補正。
- 依存: Phase 2とsnapshot、ADR-007、phone private接続の方針。
- 成果物: local発表アプリ、session package、認証/投影fixture、PC+phone運用手順、接続失敗diagnostics、限定NW fallback。
- 受け入れ: routing統合シナリオがphone notes+controlで成立。Audienceへの原稿canary漏えい0、重複next防止、seq gap/reconnect復旧、authority消失で二重writerなし。外部relayなしで基本発表可能。
- テスト: simulated delay/jitter/duplicate/gap/disconnect、clock offset、snapshot中commit、role変更、Origin/Host/CSRF、PC+Android実機と可能ならiOS。
- リスク: TLS信頼設定、browser local-network権限、Wi-Fi隔離、background throttling。p95 phase差50ms目標をforeground/RTT<=40ms条件で10分測定、完全同時描画は保証しない。

## Phase 4: AI制作CLIと公開配布

- 範囲: init/validate/inspect/transaction Patch/presets、capture/path/log/visit、batch PNG/sheet/review、author ZIP、Audience HTML、PDF plan、dependency lock/migration、制作ガイド/Skill。
- 依存: Phase 1–3の契約、ADR-006/008、公開licenseとnotice方針の確定。
- 成果物: CLI、AI向けJSON diagnostics、SDK helper、通常projectへcompileするpreset、offline配布、routing完成例、guide。
- 受け入れ: AIが最小定義を生成し、diagnosticを読み部分修正、capture検査、実発表、公開HTML/handoutまで完走。曖昧経路/無限探索を拒否。GUI不要で制作可能。
- テスト: CLI end-to-end、dry-run/競合/原子保存、形式往復hash、ZIP攻撃、public canary検査、network遮断file URL、PDF plan一致、外部consumer。
- リスク: 過大bundle、PDF意味/検索性低下、public branch flattening。未対応は明示エラー。

## Phase 5: GUI編集

- 範囲: tree/canvas/inspector、group/keys/easing/camera、sequence/graph、notes、assets、preview、Undo/Redo、copy/paste。高度共同編集は含めない。
- 依存: Phase 4の編集command/capture、Phase 3発表shell。
- 成果物: 同一projectをGUI/CLIで往復できるeditor、transaction履歴、autosave/recovery。
- 受け入れ: 同commandのcompiled hash一致、ID/ref保持、入力中の日本語、keyboard/focus、preview/live共通Core。編集がlive発表を黙って変更しない。
- テスト: Playwright編集経路、undo/redo、drag coalescing、clipboard refs、DPR/camera selection、保存失敗復旧。
- リスク: Appへの責務集中、timelineの絶対時刻化、履歴bytes増大。object/project/UI/runtimeを分離する。

## Phase 6: 統合・配布検証

- 範囲: routing全scenario、対応browser/OS、long session、packaged CLI/SDK/HTML/ZIP/PDF、セキュリティ予算、docs/notice/移行手順。
- 依存: 各phaseの受け入れ、残課題の明示的な採否。
- 成果物: 固定サポートmatrix、配布候補、再現fixture、性能/同期測定結果、既知制限。
- 受け入れ: 10分以上のloop/接続試験、100回navigation/back/reenter、再接続後hash一致、公開秘密0、fresh consumer成功、承認された互換範囲のチェック全通過。
- テスト: unit/contract/CLI/browser/hardware/packaging/敵対fixtureを各適用範囲で実施。実測環境と未実行matrixを記録。
- リスク: 実機不足/視覚差/証明書UX。対応外を曖昧に広げない。release/deployは別途承認する。

## 継続レビュー

[ADR台帳](decisions/README.md) の重要選択と [統合シナリオ](validation/integration-scenarios.md) の結果をphase終端で照合する。初期案の全workspaceを一括公開しない。共通library抽出は複数利用と契約安定が確認された時点、任意コード/階層state/WebRTC等は具体要件が出た時点で別ADRを作る。
