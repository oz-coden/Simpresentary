# ADR-001: 決定論的Coreと時間モデル

Status: Accepted — 2026-12-03設計レビュー。初回Proposedを本決定で置換。

## 決定

ホスト非依存Core、整数μs、Session/Content分離、直接animation評価、履歴依存に限る固定step、明示event順、論理とpixel保証の分離を採用する。

## 根拠・代替案との関係

全frame積分は単純なloopにも履歴を要求し、全直接評価はsimulationを表せない。混合方式を採るがclockはOS timerの個数ではない。ContentはBackで保存値、Sessionは単調。animationは選択済時間を現在Contentへreanchorし、Session既定continueを一律巻戻さない。

## 契約と検証

正本: [time](../specs/time-model.md)、[runtime](../specs/runtime.md)、[determinism](../specs/determinism.md)。Phase 1への引継ぎは [受け入れ一覧](../validation/phase-1-handoff.md)。実装済みと解釈しない。
