# ADR-004: アニメーションの競合・基準値・位相

Status: Proposed / 要レビュー

|論点|選択肢|利点・欠点・用途|推奨|
|---|---|---|---|
|競合|拒否 / 最終writer / priority / additive|拒否は単純だがretarget不能。最終writerは宣言順に弱い。priorityは強調overlayに有用。additiveは揺れ+移動に有用だが型別規約増加|priority+startOrdinal、通常同channelはretarget|
|base変更|追従 / capture不変 / 相対offset再計算|追従は跳びやすい。captureは編集意図が明確。相対はlive layoutに有用だが複雑|active key不変、明示retarget、restoreで最新base|
|停止|一括 / 個別時計|一括は簡単だが説明待ちloopを止める|progression hold/content pause/instance pauseを別command|
|復元phase|保存位置 / 実経過分を加算 / reset|経過加算は時計的演出、resetは導入の再演に適する|backは保存位置、通常edgeでreset/継続を指定|
|loop方式|離散frame / 連続time|既存frame移植は容易だが境界がfpsに依存|連続μs、端点を明示|

## 推奨の影響

playback（count/direction/rate/phase/gap）とlifetime（session/state/object/manual）を分ける。fill=holdはfrozen contribution、restoreはcontribution除去。holdをbaseへの暗黙書込にしない。

phaseはfinite寿命を縮めずサンプルだけずらす。phase付きfiniteのterminal値、速度符号変更時の位置保持は操作感に関わるため、実装前に表形式の期待値fixtureをレビューする。cameraは通常propertyと同じ規則。

正本: [animation](../specs/animation.md)。未実装の新契約について既存Scenistryテスト通過だけで互換性を主張しない。
