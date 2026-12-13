# 履歴復元の三つの責務

Status: Accepted — ADR-002/004。規範fixture: [時間復元](../validation/fixtures/animation-restoration.json)、[視覚演出](../validation/fixtures/restore-visuals.json)。

## A. 論理状態を先に復元する

通常Back root（`atCommitted`未指定）は現在Tまで予定境界を処理した後に実行する。限定救済Backは[events](events.md)と[ADR-003追補](../decisions/committed-rescue.md)に従い、現在確定Tのmacrostep間・同時刻pending前で実行する。forward離脱直前snapshot Sと、Back直前のcurrent Kを確保する。一transactionでSの変数/PRNG/object生存/base/notes/visit/一般予約/simulationを復元し、Cを保存Cへ戻して現在Tへreanchor、epochを増やす。T/rootSeq/CommitSeq、instance採番high-water mark、権限/接続は戻さない。entry/exit/外部effectを再実行しない。新forwardは新履歴枝、futureを破棄する。

**存続集合はSが決める。** KだけにあるinstanceはSession/continueであっても残さない。Sにあるinstanceも復元後target/owner/refが成立しなければ残さず、失効診断と関連予約取消を行う。壊れた保存snapshot自体はimport時に拒否する。Back処理で任意の欠損を生成してよいという意味ではない。

一致判定はinstanceUidとdefinitionHash/targetUid/ownerUidの一致。定義IDやobjectの見かけのIDだけでは代用しない。所有者のvisit/object UIDはsnapshot上の同一性、delivery epochとは別。UIDが同じなのにbinding不一致なら破損として復元transactionを拒否する。

## B. 生存候補の時間情報を選ぶ

論理binding、captured keys、scope、priority、composition、保存startOrdinalはSから取得する。時間情報は次のとおり。startOrdinalはBackで付け直さず競合順を変えない。

|policy|同UIDのK記録あり|K記録なし|paused/complete/制御変更|
|---|---|---|---|
|continue|KをT時点で評価したsample位置/lifeTravel/rate/direction/status/pause/completion latchをC_savedへreanchor|Sの時間情報へfallbackし`animation.continue-fallback`を記録|pausedはpaused、completeはcomplete、変更済速度/方向を維持。壁時計経過を追加しない|
|restore|Sの時間情報|Sの時間情報|保存paused/完了/速度/方向を復元|
|restart|definitionの初期phase/rate/direction、lifeTravel=0、完了印clear、Sのcaptured keysを再利用|同左|Sのpaused flagを維持（pausedを勝手に再開しない）。rate0も停止。新しいrunとして扱う|

restartでも新UIDを作らない。再生世代deliveryGenerationは新規に付ける。Sがcompletedでもrestartならactive/frozenを初期状態へ戻す。continueのK記録はliveに加え、S/historyから参照される有限完了・release済みterminal recordを含む。明示stopで存続を失ったK recordはcontinue元にしない（Sへfallback）。terminal ledgerは履歴から参照されなくなれば解放し、全セッションの全完了を永久保存しない。

|境界|確定規則|
|---|---|
|Sのみ存在|continue/restoreはS、restartは定義初期。logical resurrectionを禁止しない|
|K/S双方同UID|上表で時間を選択。C巻戻しによってcontinueが巻き戻らない|
|同じdefinition・別UID|一致扱いしない。SのUIDを使いK-onlyを削除|
|targetが復元後不在|policyに関係なく削除。存続/ownership優先|
|K paused + continue|位置とpause維持、残寿命timerなし|
|K completed + continue|terminal値/fill状態維持、完了eventを再発行しない|
|S completed + restore|保存完了印維持、完了eventなし|
|S active + restore、K completed|保存位置から再実行、新epochで後日一回complete可能|
|S completed + restart|新runの予定完了を登録、復元中にはcompleteしない|
|rate/direction変更|continueはK、restoreはS、restartはdefinitionの制御値|

## 予約と完了

Sの一般予約は所有者を検証して復元する。C domainは保存dueC、T domainは保存時のremainingUsを現在Tに加えて復元する（Gateの有限残時間も同じ）。既に満了した予約はsnapshotのpendingには入らない。C依存timerに対してK側の経過を足さない。

**animation完了予約はS/Kのqueueからそのままコピーしない。** 選択した時間情報から再構築する。activeで非pause、有限かつremaining>0なら現在C+ceil(remaining/abs(rate))。paused/rate0/infinite/completedには完了予約なし。完了印も含めて元の予約を取消してから、(epoch,instanceUid,deliveryGeneration)付きで登録する。これによりcontinueと古い保存deadlineの二重適用を防ぐ。

復元macrostepは時間を進めずcompleteを新たに発行しない。通常BackのTまでのadvanceでちょうど同時刻のcompleteが既に発火したなら、その結果をKとして選択する。選択記録がterminalならそのstatusを保存するだけ。Back中の視覚演出の完了は論理eventへ変換しない。復元commit後に進む論理animationが演出表示中に自然完了した場合は通常scheduler順で一回処理し、そこで新遷移が起きればoverlayを取消す。「視覚effect完了は無害」と「論理animation完了を抑止」は区別する。古いnetwork callback/完了通知はepoch/generationで拒否する。

checkpoint/replay/reconnectのexact restoreは記録時点の全状態を復元するもので、**Back用policy選択を再実行しない**。replayはBack rootを再実行するときだけ同じK/Sからpolicy選択する。replicaへは選択後の確定anchor/statusを送る。

## C. 視覚演出を別に付ける

論理commitと時間選択は即時完了。`restoreVisual`は表示専用の有限effect要求であり、object生存/base/notes/vars/PRNGを変更せず、完了でstate遷移しない。既定`Instant`。Phase 1はenum/参照/取消token/fallback契約、実演出はPhase 2以降。

|mode|規則|不可の場合|
|---|---|---|
|Instant|選択済み復元状態を即座に描画|常に利用可能|
|Reverse|記録した対応forward visual traceの現在sampleから開始端へ逆sample。有限・純粋・同じtarget/propertyで、sourceと復元先の端点がtraceと一致する場合のみ|全effectをInstantへfallbackしreason診断|
|Custom|検証済み宣言的な有限visual templateで現在表示→選択済み復元先を演出|実行時に対象/前提不成立ならInstant、未知template/不正定義はproject validation error|

Reverseは任意actionの逆実行ではない。create/remove、外部effect、乱数、一般timer、base編集、無限loop、値が既に別演出へretarget済み、動的Add/Multiplyやcontinue trackで端点が一致しないtraceは対応外。純粋な有限numeric/camera trackで完全なtraceと端点一致を確認できる範囲のみ対象とする。部分的に逆再生して残りを暗黙適用せず、適用条件を満たさなければ全体fallback。

Custom/ReverseはSession Tを入力とする表示overlay（または凍結source画像と復元先の合成）で、Content pause中も有限に終了できる。live targetの時間は選択policyのまま進み、effectはその上の見た目だけを補う。overlayが論理入力/guard/hit testを作らない。演出中の新操作を待機させず即時処理し、旧effectを取消、現在表示をcaptureして次のRetarget/effectへ渡す。新たなsourceがReverse前提を失えばInstantへfallback。GateはBack/pause/緊急停止を止めない。

視覚effect完了/取消はrenderer resource cleanupのみ。sessionの論理hashは視覚modeを変えても同じ。視覚設定/traceはlogの付随表示情報に保存でき、logical replayに必須としない。演出中PNGが必要な場合はcaptureにviewEffectIdとSession offsetを明示する。

## 受け入れ条件

S/Kの存在・同一性・pause/terminal/rate変更の全行、Session既定continue、scope別上書き、queue再構築、旧callback無効、Backとcheckpoint/reconnectの差、各visual modeの適用/fallback/連打をfixtureで検証する。Reverse不可でもlogical restoreは成功し、視覚modeによりPRNG/base/notes/順序が変わらない。

## Phase 1監査対応の統合境界

Sの候補はliveとterminalの両mapから列挙する。選択したcompleted+fill=restoreはterminal、activeまたはfill=holdの完了寄与はliveへ分類する。restartでactiveとなった保存terminalは同UID/startOrdinalのまま新generationを得て、選択済みlife/rateから完了予約を再構築する。明示stopはlive/terminal双方を消去する。

候補列挙・分類・予約のRuntime統合をhelper選択と別に検証する。R16/R22の対応testは[fixture対応表](../validation/phase-1-fixture-map.json)に記録する。描画実装の延期を理由に、terminal選択や明示stopを後続phaseへ延期しない。

## Phase 2の製品対応

[Phase 2内部契約](phase-2-implementation.md)に実装API・保存形式・描画保証範囲を記録する。Acceptedの数値期待値と規範fixtureは維持する。

限定救済BackのKは成功prefix直後の確定状態であり、未配送の同時刻completeを先に発火させない。Sの選択・生存/owner・時間policy・予約再構築・epoch/generation・rollbackの規則自体は通常Backと同じ。host target取消による予約の無断破棄と、復元に伴う正規失効を混同しない。配送位置はLogへ保存しReplayで維持する。
