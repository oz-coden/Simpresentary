# 時間モデル

Status: Accepted — ADR-001。

## 時計の役割

すべての論理時刻は整数microseconds（`*Us`）。CLI/UIではmsを使用し正確な小数変換で最大3桁まで受け付ける。JSON内部に単位のないtimeは設けない。safe integer範囲を超える値や計算を拒否する。

|時計|意味|停止/復元|
|---|---|---|
|Session T|authorityがHostの単調時計から与えるセッション論理時刻|単調増加。back/原稿操作で巻戻さない|
|Content C|表示内容の進行時間|Tに対するpiecewise mapping。pauseで固定、履歴復元で保存Cへreanchor|
|State|現在visitでの `C-C_entry`|reenterで0。history復元では保存値を戻す|
|Animation|instanceのanchorからの再生位置|instance pause/rate/phaseを明示、Contentから計算|
|Render|RAF等の描画サンプル時刻|Hostのみ。logical commitを作らない|
|Simulation|Contentに対応する整数tick index|historyとcheckpointで復元。更新は固定h、直接評価とは別|

追加のContent Clockは「実行内容を戻すがsession経過時間は戻さない」を表すために必要。各時計を独立したOS timerで実装する意味ではない。

## Mapping と pause

通常 `C(T)=C_anchor+(T-T_anchor)`。content pauseでは `C(T)=C_anchor`。再開は同じCを現在Tへreanchorする。初期版のcontent速度は0/1とし、任意の全体速度は後続候補。instance速度は有理数で指定できる。

`hold-progression` は自動遷移を止めるがCとanimationは進める。manual nextは許容。保留する自動遷移は最初の成立一件をvisitに紐付け、解除時にguardを再評価する。後続の自動遷移を遡って連発しない。content pauseはC依存の全animation/simulation/timerを止め、Session Tと接続処理・発表者の経過時間は進める。animation個別pauseも別に持つ。

Backは保存C/論理状態を戻して現在Tにmappingを張り直す。animation anchorはpolicy選択後にreanchorし、完了queueも再構築する。Session既定continueはKの位置を保存Cへ結び直すため、C巻戻しによって位相が戻ることはない。Session T・seq・権限は戻さない。これは古いsession時刻へadvanceする操作ではない。詳細は [state-machine](state-machine.md)。

## 必須境界と描画

`advanceTo(T)`は次のtimer、有限animation完了、simulation tickを整数の予定時刻で処理する。C停止中にCの予定境界は到来しない。期限到来後のnetwork入力を過去へ挿入しない。

animationはCから直接評価し、毎frame積分しない。完了eventはレンダラーが最終frameを描いたかに依存しない。visibility/background throttling後も同じ境界を処理する。

## 固定stepとの統合

simulation hはprojectに整数μsで固定（候補10,000μs）。tick kの境界は`C_origin+k*h`。境界到達時にそこまでの直接評価値を求め、simulationへ固定入力を渡し、tickを実行し、出力eventをmacrostepへ入れる。同時刻の他境界は共通ordinal順。simulation出力を次のanimation起動に使用可能。

端数時刻は確定済tick状態と直接animationを合成して描画。simulation補間は表示専用で論理guardに使わない。同propertyへのsimulationとtrackの二重writerはcompileエラーとする。

live処理の仕事量上限に達しても論理tickを捨てない。backlogを保持し、一旦表示を最後の確定値に止めてcatch-upし、必要ならsessionを明示pauseする。offline replay/静止画検証は全tickを処理する。任意seekはcheckpointから再実行する。SimpludifyのdroppedSeconds方針をここへ適用しない。

## 受け入れ条件

説明待ちでC/loopが進みstateが不変。hold中の自動遷移は解除時一件だけ再評価。content pause/resumeで位相連続。back後もT/seq単調、C/乱数/一般queueを復元し、位相と完了予約はscope別policyの結果になる。大きな時刻jumpで完了eventを一回だけ処理し、低FPSやbacklogでtickを捨てない。

Visual Reverse/CustomはSession T上の表示overlayで、Content/simulationを逆再生しない。exact snapshot復元とBackの時間選択を混同しない。[復元正本](history-restoration.md)。

## Phase 1実装境界

simulationは整数stepUsと宣言actionsとして実装し、予約の成功prefix後に失敗/予算到達した場合も未処理tickを捨てない。現在のviewはbase/時間記録までで、simulationへの描画評価値入力・補間はPhase 2。holdでは自動eventのhandlerを実行後に成立したedgeを保留し、解除時はhandlerを二重実行せずguardを再評価する。単体testと具体的APIは[Phase 1報告](../validation/phase-1-report.md)、[開発手順](../development.md)に記録する。

## 整数演算と遠未来予約

有限寿命`count*(durationUs+gapUs)-gapUs`は共通BigInt演算から最終safe整数へ変換する。unsafeなNumber中間積を使わない。rate/remaining/ceilも整数対/BigIntを維持する。

C予約のSession到達時刻はscheduler内で正確なBigIntとして比較し、要求されたsafe整数終点に到達する場合だけNumberへ変換する。pause/resume/Backの再アンカーで到達時刻がsafe範囲外になっても、遠未来予約が近傍のadvance/取消を妨げない。保存するT/C/dueCとcounterは引き続きsafe整数で、JSONへBigIntを出さない。

## 確定Tと救済位置

[ADR-003追補](../decisions/committed-rescue.md)と[events](events.md)の限定救済は現在の確定Tだけを使う。未確定host targetを取消してもT/成功prefix/予定境界は巻き戻さず破棄しない。同時刻pendingを残したmacrostep間でback/pause-content/emergency-stopを実行できる。通常rootとadvanceToの時刻・ordinal順は変えず、過去境界を飛び越える入口にはしない。Content pauseによる予約保留とhost clock停止を分離し、復旧は明示的に行う。
