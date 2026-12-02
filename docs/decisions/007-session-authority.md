# ADR-007: 単一authorityと原稿付きRemote

Status: Accepted — 2026-12-03設計レビュー。初回Proposedを本決定で置換。

## 決定

単一writer、WS基本、BCは適切な同PC用途のみ、論理/順序/時計同期、role別データ、reconnectを採用。Audience/Presenter/Remoteが主要画面。

## 根拠・代替案との関係

Remoteは原稿と操作の統合端末。PC開始→一つのQR→Remote roleを一括付与し、通常接続で個別権限設定を要求しない。PC PresenterとRemoteは同じ操作group。UI modeは権限でない。毎frame画像不要。TLS/共有NW/phone制約/隔離はPhase 3で運用検証、安全でない暗黙fallbackなし。

## 契約と検証

正本: [session](../specs/session.md)、[notes](../specs/speaker-notes.md)。Phase 1への引継ぎは [受け入れ一覧](../validation/phase-1-handoff.md)。実装済みと解釈しない。
