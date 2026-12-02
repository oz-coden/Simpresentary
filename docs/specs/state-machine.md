# 発表の進行モデル

## 候補比較

|候補|利点|負担・用途|推奨|
|---|---|---|---|
|平坦な状態遷移グラフ|分岐/合流/再訪を理解しやすい|重複entry処理はhelperが必要|初期モデル|
|階層状態機械|共通entry/exit、サブフロー再利用|親子の優先・history意味が増す|要望が実証された後|
|並行状態|複数独立説明の進行|組合せ爆発、競合・原稿優先が複雑|初期非採用|
|自由なReducer callback|柔軟、テスト容易|任意コード・serialization・安全性の問題|内部実装手法。projectには宣言的actions|

推奨はflat state machine + event queue +宣言的reducer。装飾やloopは独立instanceに置き、並行stateを導入せず同時表現を可能にする。状態はID/label/entry/exit/on/notesRefを持つ。transitionはID/event/guard/priority/target?/actions/reenterを持つ。

## 遷移・同一性

`next` は順序一覧の後続または明示transitionへ。条件分岐、時間、有限animation完了、object interactionはeventで表す。合流は同targetで表現。targetなしはstateを保つaction、同target+reenter=trueは新visitでentryを再実行する。reenter未指定の同targetはcompileエラーとし曖昧にしない。

objectのcreate/remove/set、animation start/stop、camera set/animate、notes selectionを別actionにする。state遷移でscene全体を破棄しない。session/object scopeのanimationは継続し、state scopeだけexit時に取消する。

## 履歴と任意移動（要レビュー: ADR-002）

既定backは逆transitionでなく**前に離れたvisitのcontent snapshot復元**を推奨。forward遷移のexit処理直前（その時刻までadvance済み）にframeを保存する。backはstackの一つ前をpopし、その時のobject/変数/PRNG/animation位相/queue/Cを復元して現在Tへreanchorする。保存時点の説明場面に戻れる。back自体は新root event、epochを増やす。content snapshot内のvisitIdは保存値、(epoch,visitId)が実行上の識別となる。

復元はentry/exit/外部effectを再実行しない。履歴は最大100 frame/総64MiB候補、古いものは明示的に打切り表示する。現在stateでの非遷移eventは新history frameを作らない。戻った後にforwardすれば新枝としfutureを破棄。編集Undoとは別系統。

逆向きの演出は明示 `transitionId` を指定する通常遷移として用意できる。back復元を逆再生と呼ばない。任意jumpは①現在contentから明示transition、②capture/checkpoint復元、③初期値から指定path再生のいずれかを要求する。裸のstateIdだけでentryを実行しない。

同じstateへの到達経路による差は許容する。持続図や分岐変数の意義を維持するためである。一意の表示を求めるstateにはauthoring helperが完全なdesired valuesを設定する。検証・PDFは必ずpath/visit/timeで特定する。

## 遷移中の操作（要レビュー: ADR-003）

論理transitionはmacrostep内で即時・原子的に確定する。視覚的な移動は独立animationであり「未確定state」を長時間持たない。既定は次のmanual操作を順に受理し、進行中の同property演出を現在の評価値からretargetする。古い完了通知はinstance IDで無効化する。

制作者が必須説明を指定する場合は有限のinputGateを使う。gate中はnavigationを`busy`で拒否し、最大deadlineをSession Tで必須にする（content pause中も解除可能）。自動queueや汎用animation合成は初期には設けない。back/pause/emergency stopはgateから除外する。複数端末のnavigationはcontroller lease所有者に限定する。

## 単純な制作

`sequence` sugarはstate ID一覧からnext edgeを生成する。省略時は変数/entry/notesなし、objectはrootに置ける。ページ型helperはstateごとのvisibility setを生成するが、projectをページ単位に分割しない。コンパイル結果は通常の状態・actionであり、別runtimeを持たない。

## 受け入れ条件

直線/分岐/合流、同state reenter、非遷移event、notesのみ遷移、視覚のみ変更が動く。backでentry副作用を二重実行しない。経路差はcaptureで指定でき、曖昧なjumpを拒否。急速nextの順序、gate拒否・期限解除、backによる古い完了取消を検証する。
