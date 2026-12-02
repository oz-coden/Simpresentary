# ADR-003: 遷移中の操作と視覚の割込み

Status: Proposed / 要レビュー

|案|利点|欠点・用途|
|---|---|---|
|拒否|連打による誤進行を抑える|短い説明でも待たされる。必須演出やquiz回答待ち|
|待機queue|全操作を順に消化|遅延後に意図しない連続進行、backの意味が複雑|
|割込み/retarget|発表者の意図にすぐ追従|完了event取消・現在値captureが必要。通常のnext/camera移動|
|合成|複数意図を同時反映|propertyごと合成規則、予期しない見た目。高度演出|

推奨は論理transition即commit、視覚animationはretarget。Core macrostepへ次rootを割込ませない。gateを指定した演出のみbusy拒否、有限deadlineを必須にする。back/pause/emergency stopは通す。待機queue・汎用合成は初期非採用。

stale expectedEpoch/Visitと重複commandはsession層で拒否/冪等応答。単一controller leaseを既定にする。retargetで旧instanceのcompleteが新stateを動かさないことをID/ownerで検証する。

正本: [state-machine](../specs/state-machine.md)、[events](../specs/events.md)。
