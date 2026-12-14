# 設計レビュー要求と成果物の対応

現行要求は2026-12-03レビュー結果。初回要求と結果は [初回報告](phase-0-report-initial.md) に保存し、現契約と混同しない。

|今回の要求|反映先|受け入れ・後続条件|
|---|---|---|
|1 最新main/基準|design-review、review-publication.json|基準045cdb3を取得、最新HEADを照合、forceなし|
|2 非公開個人利用|README/AGENTS/vision/architecture|外部SDK/公開互換工程を要求しない|
|3 ADR-001|time/runtime/events/determinism|整数時計、直接/固定tick、T/C、順序|
|4 ADR-002|state/history-restoration|snapshot Back、三責務分離、Instant/Reverse/Custom、Phase分担|
|5 ADR-003|state/events/session|即commit/Retarget、有限Gate、例外、操作待機queueなし|
|6.1 合成|animation、composition fixture|Replace/Add/Multiply、型表、固定fold、Retarget前段capture|
|6.2 時間復元|history、restoration fixture|scope defaults、同UID/別UID、存続優先、pause/terminal/制御/予約|
|6.3 時間境界|animation、playback fixture|loop/count/gap/phase/rate/direction/pause/fill/terminal|
|7 ADR-005|renderer/camera/scene-graph|Canvas/意味DOM、world/screen、logical/pixel、過剰抽象化なし|
|8 ADR-006|project-format/authoring/security|単一/分割/外部assets、ID/schema/ref/Patch/migration、生成TS可/実行JS不可|
|9 ADR-007|session/notes/editor/integration I10/I22|原稿付きRemote、一つのQR、capability内部化、sleep/切断/経過/branch|
|10.1 再利用|research/reuse-strategy/ADR-008|方式自由、合理性と第三者条件|
|10.2 未決定|export/ADR-008/roadmap|HTML/PDF/ZIP/npm/OSS/自体licenseはDeferred、LICENSEなし|
|11 roadmap|roadmap/phase-1-handoff|0〜6、CLI/画像検査と公開配布を分離、GUI前に実発表|
|12 全文書/旧結果|全spec/ADR/報告、初回report保存|全体整合、初回source/probe結果bytes不変|
|13 検証|check_docs/check_contracts、review結果|fixture、順序/clock/UID、残存、リンク、ADR状態|
|14 main|review-publication.json|親commit/expected HEAD、force=false、反映後tree照合|
|15 最終報告|phase-0-report/design-review/最終回答|決定・限界・新問題・Phase1移行可否・commit URL|

## 受け入れの正本

[Phase 1引継ぎ](phase-1-handoff.md)、[統合I01〜I22](integration-scenarios.md)、[仕様索引](../specs/README.md)、[Accepted ADR](../decisions/README.md)。契約fixtureは製品テストへ移し、設計checkerの合格を実装検証の代替にしない。

## Phase 1実装要求の対応

|要求領域|製品/検証|状態|
|---|---|---|
|Core/時間/状態/event/object|packages/core、runtime/adversarial test|A01/A02/A08 Pass|
|snapshot/Back/Exact/log/replay/hash|runtime/snapshot/animation、生成経路test|A03〜A07 Pass|
|animation契約/予約/visual要求|animation/delivery/schema、規範fixture製品照合|A05/A06/A10 Pass、実描画はPhase 2|
|Project/schema/Patch|packages/project、project/adversarial test、生成schema|A09 Pass|
|環境/CI/host境界|tsconfig、AST checker、workflow|A11 Pass、CI状態はPR Checks|
|fixture 104/190|phase-1-fixture-map.json、fixtures.test.mjs|31 Runtime/90 helper/2 schema、67項目Phase 2|
|文書/制約/再利用/引継ぎ|development、phase-1-report、phase-2-handoff|過去の実測記録を保持|

根拠の詳細は[Phase 1報告](phase-1-report.md)にまとめる。

Phase 1のA01〜A11は第3回独立監査PASS・main受け入れ済み。[受け入れ記録](phase-1-report.md)と、当時の自己検証報告を保全した原本を区別する。

## Phase 2実装要求の対応

以下はPhase 2の自己検証と既存要求・統合候補のcrosswalk。I01〜I22全体の完了を意味せず、phone/通信等の後続条件は維持する。

|条件|既存要求・仕様|統合候補|製品証拠|
|---|---|---|---|
|B01|6.3、animation/time-model|I02/I03/I20の時間部分|phase2-fixtures/core、実Runtime sample|
|B02|6.1、animation合成|I19|compose fixed fold、数値fixture、base不変|
|B03|5/6.1、Retarget|I05/I19/I20|Core transaction/slot、保存・Replay・rollback test|
|B04|7、scene-graph/renderer|I01/I05|resolveFrame、Canvas oracle、path/clip、生存/Back browser test|
|B05|7、camera/scene-graph|I04|matrix/inverse/hit/focus、World/Screen、viewport/DPR browser test|
|B06|4、history-restoration|I21|全visual fixture、実Reverse/Custom、割込/pause/token/hash test|
|B07|7/8、security/project-format/renderer|I18のIO・resource部分|RootReader/bytes/hash/MIME、SVG/font/image readiness test|
|B08|7、renderer|I14|Live/headless byte一致、別Canvas literal pixel oracle|
|B09|8/11、authoring/project-format|I14/I18|実CLI subprocess、保存来歴、Log/JSONL end、出力保全|
|B10|3、time-model/runtime|I02/I15/I18の進行部分|rAF/catch-up/成功prefix、1000 ticks、backlog診断|
|B11|3〜8、Phase 1 A01〜A11|I01/I05/I07/I08/I15/I18/I20の既存部分|230既存testと独立335scenarioの回帰|
|B12|6.1〜6.3/13、5規範fixture群|I19/I20/I21|全190項目対応表、旧123+Phase2描画67|
|B13|7/11/13、roadmap暫定frame目標|I02/I14/I18の計測部分|stage/実rAF/resource/保存/長時間相当の生値、実機未測定|

[Phase 2報告](phase-2-report.md)、[全190対応](phase-2-fixture-map.json)、[統合候補の確認範囲](integration-scenarios.md)、[性能](phase-2-performance.md)を参照する。B01〜B12の製品自己検証、B13の計測と目標未達、独立レビュー未実施を区別する。

## Phase 2第2回監査の残存経路

N-M01/M04/B05は独立moveto・空geometry・零長segmentとbounds/hitの製品回帰、N-M02/M06/B07は型付きSVG参照・包含/参照循環・有限予算と実asset/CLI回帰に対応する。N-L01/H03/A02/B10は[ADR-003追補](../decisions/committed-rescue.md)と[events](../specs/events.md)で通常順序と限定救済を整合する。[残存3指摘対応報告](phase-2-residual-report.md)と機械可読結果を参照。既存104ケース/190項目の規範期待値・Phase 1対応表は変更しない。自己検証の回復と独立監査承認は別判定。

## Phase 3〜6

[発表と C16](phase-3-report.md)、[制作](phase-4-report.md)、[Studio](phase-5-report.md)、[統合](phase-6-report.md)を参照。A01〜F07 の全74条件と回帰根拠を[自己評価表](phase6/acceptance.json)に集約した。
