# イベントと処理順

## 入力と順序（推奨）

Hostのキー/クリック/WS要求を `next`, `back`, `jump`, `activate`, `set-variable`, `hold-progression`, `pause-content` 等へ正規化する。任意payloadの評価やDOM eventそのものはCoreへ渡さない。authorityのみが検証後にsessionTimeUsと単調rootSeqを付ける。clientTimeは参考値であり順序の根拠にしない。過去へ遡る受理は行わない。

各受理rootの処理は次の順序。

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

予約eventにはowner/epoch/visit/instanceを付け、削除・state離脱・instance停止で取消する。content履歴復元時はqueue全体をsnapshotから置換しepochを更新、古いnetwork command/async結果を拒否する。無期限アニメーションの表示ループはeventを毎周必ず発生させず、無限同時刻event連鎖とは区別する。

## 受け入れ条件

同時刻timerとnextではtimer側が先。複数nextはseq順。handler中のraise/0-delayはFIFO。削除済ownerへの完了eventは適用しない。再入/async callbackを拒否。循環raiseは予算でtransactionをrollback。大きなadvanceと細分advanceの必須境界処理結果が一致する。
