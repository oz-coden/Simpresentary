# 発表の進行モデル

Status: Accepted — ADR-002/003。

## 状態グラフ

flat state machineと宣言的action/reducerを採用する。branch/merge/再訪、条件・時間・animation完了・interactionイベントを扱う。階層/並行機械は必要が出た後の候補。装飾やloopは独立animationで同時に表し、並行stateを初期必須にしない。

stateはID/label/entry/exit/on/notesRef、transitionはID/event/guard/priority/target?/actions/reenter。targetなしはstate維持、同target+reenter=trueは新visit。曖昧な同targetの指定はvalidation error。object create/remove/set、animation start/stop、camera、notesは独立action。遷移のたびに全sceneを破棄しない。

通常のState scopeはvisit離脱で終了、Session/Object/Manualは所有者と明示stopに従う。[animation](animation.md)の通常lifetime規約はBackの時間policyとは別。

## Backと任意移動

実際に訪問したstateを離脱する直前（tまでadvance済み、exit action前）にsnapshotを保存する。Backは直前frameをpopし論理状態を復元、animation時間選択後に即commit、表示演出を付ける。T/通しseqは戻さずepochを増やす。entry/exit/Host effectを再実行しない。戻った後にforwardすれば新しい履歴枝、futureを破棄する。

変数/PRNG/object/base/notes/一般予約を復元する一方、animationの時間はSession既定continue、他scope既定restore、definition上書き可。全体を一律に当時の絵へ戻す契約ではない。論理復元・時間方針・Instant/Reverse/Customの条件/取消は [履歴復元の正本](history-restoration.md)。

明示的な逆方向transitionも定義できるがBackと区別する。任意jumpは明示transition、checkpoint/capture復元、初期値から指定path再生のいずれか。経路依存を許容し、stateIdだけで一意の表示とみなさない。履歴上限100frame/64MiBは実測調整可能な初期予算、打切りをUIに示す。

## 追加操作とGate

論理transitionは同期macrostepで即時確定。視覚animationは既定Retarget。操作は演出完了まで蓄積しない。受理したrootの内部FIFOと、演出待ちの発表者queueは別概念。前者は決定論的処理に必要、後者は採用しない。

Gateは制作者が指定した特定の進行eventだけをbusy拒否する。有限のSession T解除期限を必須とし、Content pauseでも期限が来る。Back/pause/緊急停止は常にGate対象外。演出割込後のcompleteはinstanceUid/epoch/deliveryGenerationで失効し、旧stateを前提としたcommandはsession層でstale拒否する。

## 簡単な制作と受け入れ

sequenceはstate一覧からnext edgeを生成し、ページ風helperはvisibility setへcompileする。別runtimeは作らない。単純なprojectは最小state/objectと省略可能な変数/entry/notesから始められる。

直線/branch/merge/reenter/internal/notes-only/visual-only、snapshot Backと明示逆edge、Session continue、別UID照合不可、scope上書き、演出中追加操作、Gate有限解除、古いcomplete拒否を検証する。[契約fixture](../validation/fixtures/animation-restoration.json)と[統合](../validation/integration-scenarios.md)を実装テストへ移す。
