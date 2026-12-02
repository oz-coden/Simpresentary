# ADR-002: 状態グラフと三責務の履歴復元

Status: Accepted — 2026-12-03設計レビュー。初回Proposedを本決定で置換。

## 決定

flat graph + 宣言的action、経路依存、sequence/page helper、実訪問の離脱直前snapshot Backを採用。論理/animation時間/復元時表示を分離する。

## 根拠・代替案との関係

逆edgeは演出を設計できるが全actionを可逆化できない。entry再実行は乱数/副作用を再発生させる。Backは論理復元、逆edgeは通常遷移。Instant既定、Reverseは対応traceだけ・不適用時全体Instant、Customは有限宣言的表示effect。追加操作は待機させず旧effectを取消。Phase 1は復元契約、実演出はPhase 2以降。

## 契約と検証

正本: [state](../specs/state-machine.md)、[history](../specs/history-restoration.md)。Phase 1への引継ぎは [受け入れ一覧](../validation/phase-1-handoff.md)。実装済みと解釈しない。
