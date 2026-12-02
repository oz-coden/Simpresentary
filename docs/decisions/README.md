# 設計判断とレビュー台帳

すべてのADRは **Proposed / 要レビュー**。基本理念から必然となる境界と、製品の操作感を選ぶ推奨を分ける。mainへの文書反映は実装開始・ライセンス採用の承認ではない。採否変更時は理由・置換先・影響仕様を記録する。

|ADR|論点|推奨|
|---|---|---|
|[001](001-runtime-and-clocks.md)|Core、決定性、直接評価/固定step|純粋Core、整数μs、Content mapping、必要時だけ固定tick|
|[002](002-navigation-and-history.md)|状態機械、back、経路依存、簡易制作|flat graph、snapshot back、経路依存許容、sequence sugar|
|[003](003-transition-input.md)|遷移中の追加操作|論理即commit、視覚retarget、明示gateはbusy拒否|
|[004](004-animation-composition.md)|競合、基準値、停止、位相|channel優先順位、base/captured値分離、独立pause、位相復元|
|[005](005-rendering.md)|描画方式と交換可能性|Canvas + 意味DOM、共通profile、pixel保証分離|
|[006](006-project-and-extensions.md)|形式、programmability、安全性|inline/分割の同意味モデル、ZIP、初期任意codeなし|
|[007](007-session-authority.md)|authority、同期精度、通信・秘匿|単一writer、WS/BC用途限定、role投影|
|[008](008-export-reuse-license.md)|静的配布、PDF、再利用、license|独立HTML、capture PDF、小単位移植、MIT推奨|

## 必須15論点の対応

|依頼の論点|ADR|レビューで確定する内容|
|---|---|---|
|1 backは逆遷移か履歴復元か|002|既定snapshotと保存時点、履歴上限|
|2 到達経路で視覚差を許すか|002|許容、captureに経路必須|
|3 遷移中の操作|003|retarget既定、gate拒否、queue非採用|
|4 複数animation競合|004|priority/startOrdinal、additive後送り|
|5 animation中のbase変更|004|active値不変、明示retarget|
|6 進行停止とanimation停止|001/004|holdとcontent pauseとinstance pause|
|7 復元時の位相|002/004|保存位相を現在Sessionへreanchor|
|8 固定stepと直接評価|001|確定tick/直接sample、時間破棄なし|
|9 任意codeの範囲|006|初期禁止、宣言的component中心|
|10 同期の厳密性|007|論理順一致、描画phaseの目標と非保証|
|11 簡単な制作|002|sequence/page helper→通常state|
|12 静的/サーバー境界|008|HTML単独とphone同期を分ける|
|13 PDFとの対応|008|stateではなくcapture listをpage化|
|14 品質とrenderer交換|005|基本profile、固定環境golden|
|15 移植/新規の境界|008|ECS/動画全体依存を避け小単位採用|

## 実装前の重大レビュー事項

back操作の体験、経路依存の許容、有限loop+phase/速度変更/競合の意味、secret branchの静的export、phone private接続のTLS運用、公開licenseを確認する。性能予算・同期閾値・ブラウザ範囲はPhase 1/2/3の実測で更新する。階層/並行state、additive、任意code sandbox、WebRTC、共同編集は初期非採用の再評価項目であり、未実装を隠した要件ではない。
