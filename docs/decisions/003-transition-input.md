# ADR-003: 遷移中の操作

Status: Accepted — 2026-12-03設計レビュー。初回Proposedを本決定で置換。

## 決定

論理即commit、視覚Retarget既定、有限Session T期限のGate、Back/pause/緊急停止例外を採用。

## 根拠・代替案との関係

一律拒否は発表を待たせ、操作待機queueは遅延後に連続進行させる。特定eventだけGateでbusy拒否し、演出待ちqueueは設けない。Core内部の受理root/派生FIFOとは区別。旧state操作・重複commandはepoch/visit/ID、旧completeはinstance UID/generationで失効する。

## 契約と検証

正本: [events](../specs/events.md)、[state](../specs/state-machine.md)。Phase 1への引継ぎは [受け入れ一覧](../validation/phase-1-handoff.md)。実装済みと解釈しない。
