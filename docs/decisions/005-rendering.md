# ADR-005: Canvas 2Dと意味的DOM

Status: Accepted — 2026-12-03設計レビュー。初回Proposedを本決定で置換。

## 決定

Canvas 2D、必要に応じたsemantic DOM、world/screen/camera、論理と描画分離を採用。

## 根拠・代替案との関係

Canvasは既存文字/layout/画像/静止画経路に適合。DOMはUI・意味表現へ、SVGは安全assetへ。汎用renderer frameworkや外部profile互換のための抽象化を初期要求にしない。固定環境pixelと異端末logical決定性を区別し、性能は実測する。

## 契約と検証

正本: [renderer](../specs/renderer.md)、[camera](../specs/camera.md)。Phase 1への引継ぎは [受け入れ一覧](../validation/phase-1-handoff.md)。実装済みと解釈しない。
