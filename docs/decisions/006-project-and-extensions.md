# ADR-006: 宣言的形式と制作拡張

Status: Accepted — 2026-12-03設計レビュー。初回Proposedを本決定で置換。

## 決定

単一JSON/分割JSON+外部assets、同じ内部モデル、ID/schema/ref/Patch/版/明示migration、GUI/CLI共通を採用。

## 根拠・代替案との関係

分割はGit差分、単一は簡単な制作に適する。ZIPは未決定・現在要求外。runtime任意JSは不採用、外部TSで通常定義を生成する制作は許容。将来拡張を排除しないがABI/sandbox/任意code基盤は作らない。

## 契約と検証

正本: [project](../specs/project-format.md)、[authoring](../specs/authoring.md)、[security](../specs/security.md)。Phase 1への引継ぎは [受け入れ一覧](../validation/phase-1-handoff.md)。実装済みと解釈しない。
