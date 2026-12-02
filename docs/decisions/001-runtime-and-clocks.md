# ADR-001: ホスト非依存Coreと複数の概念時計

Status: Proposed / 要レビュー

## 背景と選択肢

Simpludifyは同期Core・固定step・Host portを持つが、fixed runnerは超過時間を捨てる。Scenistryは任意frameの直接評価を持つが、有限Sceneのframe列を前提とする。

|案|利点|欠点・適する用途|
|---|---|---|
|全て毎frame積分|一般simulationと統一しやすい|待機中のloopまで積分/seek再実行が必要。ゲーム的な履歴依存用途|
|全て時刻の関数|seek・headlessが簡単|物理/履歴依存状態には不十分。通常の属性演出|
|直接評価 + 必要箇所だけ固定tick|待機loopとsimulationの両立|境界順・snapshotの規約が必要。発表の推奨|

## 推奨と影響

整数μsのSession TをHostから与え、Content Cのpause/復元mappingをCoreで持つ。State/AnimationはCから導く。simulationは固定hのtickだけ更新し、animationは直接評価する。Coreのstate変更はdispatch/advance、evaluateは観測のみ。T/seqは巻き戻さない。

進行hold、content pause、instance pauseを分ける。演出が止まらず発表を待てることは基本要件、追加Content mappingはsnapshot backを採る場合の推奨実装である。simulation backlogでは時間を捨てず確定状態を維持する。

## 代償・検証

時計が一つより複雑になるが、OS timerを増やすわけではない。snapshotにmapping/tick/queue/乱数を含める。大きなadvanceと細分advance、pause/reanchor、境界同時刻、低FPS、headlessを検証する。API詳細とoverflow/rational演算はPhase 1でfixture化する。

正本: [time](../specs/time-model.md)、[runtime](../specs/runtime.md)、[determinism](../specs/determinism.md)。
