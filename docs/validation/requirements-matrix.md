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

監査対応後のA01〜A11は実装担当の自己検証であり、独立再監査とマージ判断は未完了。[現行報告](phase-1-report.md)参照。
