# イベントと処理順

Status: Accepted — ADR-001/003。

## 入力と順序

Hostのキー/クリック/WS要求を `next`, `back`, `jump`, `activate`, `set-variable`, `hold-progression`, `pause-content` 等へ正規化する。任意payloadの評価やDOM eventそのものはCoreへ渡さない。authorityのみが検証後にsessionTimeUsと単調rootSeqを付ける。clientTimeは参考値であり順序の根拠にしない。過去へ遡る受理は行わない。

各通常root（`atCommitted`未指定）の処理は次の順序。確定時刻での限定救済は後述の例外に従う。

1. 直前commitからrootの時刻tまでadvance。途中のtimer・simulation・有限animation完了等を予定時刻順に処理する。同じ時刻tの予定境界もrootより先。
2. 各予定境界は(time, insertionOrdinal)順。boundaryの因果的な派生eventはFIFOでdrainし、一つのmacrostepを完了してから次の境界へ。
3. rootを適用する。同時刻の複数rootはauthority rootSeq順。一つのrootの派生queueをFIFOで安定までdrainしてから次rootへ。
4. transaction検証・commit、公開差分・private notes差分・host effect要求を発行する。

0-delay予約は現在macrostepのqueue末尾へ入れる。別のrootを割り込ませない。処理中に同時刻で生成された予約のordinalは既存より後。project初期化の登録順は正規化定義のID順、actions/handlers/transitionsは明示配列順。logの記録順はcommit順と一致する。

`advanceTo(t)`だけでも内部境界を処理しwatermarkを進める。描画のcallback、RAF回数、timer実時間発火をイベント順に使用しない。過去時刻へadvanceする要求はエラーでありseekとは別。

## 遷移の実行

現在状態でeventに一致する候補をpriority降順、同priorityは宣言順に評価する。最初にguardがtrueの一件のみ実行。単一状態モデルで意図しない複数遷移を合成しない。event handlerの非遷移actionは宣言順に実行した後にguardを評価する。action失敗時はmacrostep全体rollback。

state遷移はexit actions→state scope cleanup→transition actions→新state/visit設定→状態原稿selectorの既定設定→entry actions（明示set-notesで上書き可能）→内部queue。target無しのinternal eventはexit/entryしない。target=現在stateのreenterはexit/entryしvisitを新設する。

同一時刻の非公開条件分岐結果もauthorityが確定し、Audienceへは公開effectだけを送る。full private logとpublic traceを混同しない。

## 上限・取消

初期予算候補: 1 macrostep内の派生event/actions各10,000、pending timer 10,000、payload 64KiB、root queue 256。超過は `runtime.budget` 診断、最後の正常状態を維持し操作可能な停止へ。値は [security](security.md) の正本に従う。実時間のタイムアウト判定を論理結果に混ぜない。

予約eventにはowner/epoch/visit/instanceを付け、削除・state離脱・instance停止で取消する。Backはsnapshotの一般予約を所有者検証して戻し、animation完了予約は選択済時間から再構築する。epoch/deliveryGenerationを更新し古いnetwork command/async結果を拒否する。[履歴復元](history-restoration.md)に従う。無期限アニメーションの表示ループはeventを毎周必ず発生させず、無限同時刻event連鎖とは区別する。

## 受け入れ条件

同時刻timerとnextではtimer側が先。複数nextはseq順。handler中のraise/0-delayはFIFO。削除済ownerへの完了eventは適用しない。再入/async callbackを拒否。循環raiseは予算でtransactionをrollback。大きなadvanceと細分advanceの必須境界処理結果が一致する。

## 演出待ちとの区別

内部FIFOは受理済みrootと派生処理を安定境界まで整列する機構。Gateや視覚effect終了まで利用者操作を保存するqueueは設けない。短い同期macrostepへの配送bufferは演出待ちqueueではない。通常Back（`atCommitted`未指定）はtまで既存境界を処理した後に選択するので、tと同時刻の旧completeは先に発火し得る。復元macrostep自身はcompleteを新規発行しない。Reverse/Custom完了は論理イベントではない。

## Phase 1で具体化した配送分類

|分類|event|入口|
|---|---|---|
|外部root専用操作|back、pause-content、resume-content、emergency-stop、hold-progression|dispatchのみ。raise/scheduleはcompile時event.internal|
|一般の宣言的event|next、custom event|dispatch/raise/scheduleで同じhandler/edge意味を実行|
|Runtime生成専用|animation.complete|schedulerからのみ。dispatchはevent.root、raise/scheduleはevent.internal|

BackのrootSeq/transaction境界を内部raiseへ持ち込まないための分類。専用操作を受理してtraceだけにする挙動はない。handler/edgeがanimation.completeを受け取ることは許可するが、project側で完了通知を合成しない。

0-delayも予約UID/ordinal/epoch/owner（Stateならvisit UID、Objectならobject UID）/generationを持つ配送envelopeとしてFIFOへ入れる。実行直前に取消・epoch・ownerを検証する。通常raiseには予約所有権を付けず、両者を同じFIFO順でdrainする。取消済みIDを同macrostepで再予約した場合も新UIDとなり、古いenvelopeを新予約として扱わない。同runtimeで削除したobject IDの新規再利用は引き続き拒否する。

## 予約名の解放と保留配送のorigin

予約IDは現在有効な予約を名前で解決するためのキー、UID/ordinalは個々の登録・配送identity。owner消失/visit離脱/明示取消で失効した0-delayは同名登録を妨げない。旧FIFO entryをtombstoneとして残しても、旧entryの処理で同名の新予約を消さず、登録順・有効重複拒否・transaction rollbackを維持する。

holdのdeferredは配送済み自動event一件を現在visitに結び付ける。一般eventとRuntime生成の有限animation.completeをsourceで区別する。Back/pause/resume/emergency/holdはroot専用のまま。解除時も分類/visitを照合し、handlerを二重実行せずguardだけを再評価する。completionは配送したgeneration/targetUid/owner/startOrdinalを保持し、stop/removeやBack restart後の現recordとは区別する。保存入力にも同じ配送分類を検証する。

## 確定時刻での限定救済（Phase 2正式契約）

[ADR-003追補](../decisions/committed-rescue.md)により、通常順序を維持したまま次の例外を定義する。

|入力|配送位置|
|---|---|
|通常root（fieldなし）|従来どおりtまでの予定境界、同時刻境界、rootの順|
|atCommitted:trueのback/pause-content/emergency-stop|現在確定Tの成功prefix直後、同時刻pending境界の前|

救済は現在確定Tと一致するtimeUsだけを許可する。false/null/不正型、他のroot、内部event、未来/過去時刻には適用しない。rootSeq/expectedEpoch/expectedVisitとpayloadの検証を省略しない。一つのmacrostepを完了してから次のmacrostepとして原子的に実行し、進行中の処理へ割り込まない。Tより過去の未処理境界を飛び越えず、成功済みmacrostepを巻き戻さない。

host target取消は未確定の進行要求だけを消す。予定eventは無断破棄しない。Backのowner/visit/epochによる再構築・失効、pause後のContent予約保留、緊急停止のGate解除は正規の論理操作として区別する。救済が失敗した場合はPRNG/allocator/history/予約を含め完全rollbackし、receiptはfailed。host停止と論理rollbackは別の責務である。

Log 3のdispatch入力へatCommitted:trueを記録し、Replayでも同じ位置で実行する。完全Logの必須end検証は維持し、未対応readerは未知fieldを明示拒否する。Snapshot 3は同時刻pendingを保持し、Exact Restore後も同じ条件で救済または通常順序の進行が可能。fieldを削除して旧readerへ順序を暗黙変換しない。

将来の単一Session authorityが確定T・未確定target・seq/epoch/visit・受付receiptを管理する。未受付の通常操作は蓄積・暗黙再実行しない。正当な同時刻pendingを残す停止、救済失敗rollback、救済後の複数export/Exact/Replay、新旧readerの拒否/受理を受け入れ回帰とする。
