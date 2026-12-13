# Runtime

Status: Accepted — 内部APIの名前はPhase 1で具体化する。

## 境界とAPI

Core は同期・ホスト非依存。IO、フォント読み込み、network、実時計、暗黙乱数を行わない。関数・DOM object・Promise を snapshot に含めない。概念 API は次の通り。型の細部は Phase 1 で固定する。

```ts
createRuntime(compiledProject, { seed }): Runtime
dispatch(runtime, acceptedEvent): CommitResult
advanceTo(runtime, sessionTimeUs): CommitResult
evaluate(runtime, { sessionTimeUs }): ResolvedFrame
snapshot(runtime): RuntimeSnapshot
restore(snapshot, compiledProject): Runtime
```

`advanceTo` は単調増加の Session 時刻を受け、到達時刻までの必須境界を処理する。`evaluate` は現在commit済み区間内の時刻の観測であり、未来のtimerや遷移を実行しない。未来時刻を描くCLIは先にcloneをadvanceする。live replicaは受信済み区間からの表示外挿だけが可能で、未来の分岐を確定しない。

初期化は初期objectを構築し、entry stateの一回のentry macrostepを時刻0で実行する。初期seedは必須。Hostが生成したseedはproject実行メタデータとlog headerに保存する。

## 原子性とリソース

一つのmacrostepをcandidateへ適用し、参照・数値・予算検査後にcommitする。途中失敗は最後の正常状態を保ち、構造化診断を返す。Host effectはcommit後に実行要求として渡す。外部effectをrollbackできると仮定しない。破棄は冪等、取消後の非同期結果は世代とrequestIdで無効化する。

project lifetimeは定義/asset descriptor、runtime lifetimeはobject/animation/scheduler、state lifetimeはvisitに所有される資源、browser lifetimeは画像/フォント/observer、connection lifetimeはtransportを所有する。

## Snapshot 契約

formatVersion、runtimeVersion、schemaVersion、compiled/public hash、Session/Content clock mapping、epoch、現在state/visit、変数、object existence/base値、animation instance全量（start/pause/rate/phase/fill/owner）、timer queueと挿入ordinal、simulation tick/状態/未処理入力、PRNG algorithm/各stream state/calls、完了処理済み印、内部counter、instanceUid/ownerUid/targetUid、historyTimePolicy、composition、captured keys、startOrdinal、terminal ledger、deliveryGenerationを含める。安定macrostep境界でのみ取得する。

authority seq・UID/startOrdinal採番high-water mark・権限・接続tokenはsession envelopeに置き、content履歴の巻戻し対象外。forward replay用checkpointとback用history frameは用途を区別する。historyを含めた完全復旧にはhistory frame一覧（非循環・上限あり）も保存する。historyを省いたcheckpointはbackが使えないことを明示する。

メモリ上の関数や外部asset bytesは含めずhashで依存する。compile済みprojectと版・hash不一致なら復元拒否。socket/ファイルdescriptorはHostが再作成する。

## 受け入れ条件

DOM/Node ambientなしで型検査・headless実行が通る。同一eventの再入を拒否し、失敗transactionが入力・object・PRNG・schedulerを変更しない。snapshot→restore→続行と中断なし実行の論理hashが一致する。繰り返しdispose、asset失敗、取消後の完了でも破棄漏れ・不正commitがない。

## Backと完全復元の区別

`restore(snapshot, project)`はcheckpoint/replay/reconnect用のexact restore。Backは別の`restoreHistory(target, current, command)`契約でcurrentと保存内容を比較しpolicy選択する。仕様は [履歴復元](history-restoration.md)。論理復元の完了を視覚演出終了まで待たせず、Phase 1ではInstant/Reverse/Custom enum・参照・取消/fallbackの契約だけを持つ。

Phase 1で同UID/別UID、保存のみ/現在のみ、停止/完了/制御変更、予約再構築、allocator非巻戻しを検証する。exact restore→続行の一致とBackのpolicy選択後一致は別テストとする。

## Phase 1実装

実APIはinstance methodの`runtime.dispatch/advanceTo/evaluate/snapshot/exportLog/stateHash`と`restore(project,snapshot)`/`replay(project,log)`。構造・型・例外は[開発手順](../development.md)とmodel.ts、A01〜A11の実績は[報告](../validation/phase-1-report.md)を参照する。initial variablesはproject定義に固定し、外部callbackは受け付けない。schemaVersionはhashで参照するcompiled project内に保持する。描画値/公開投影/Host effectの非同期実行は未実装。

## 監査対応後の復元・不変性

外部SnapshotはRecord/Array/primitive、必須/未知field、clock/owner/visit、high-water、live/terminal、寿命/latch、Gate予約、予約とanimationのbinding、同UIDのcurrent/history不変bindingを検証する。整合hashだけでは受理しない。正規の同時刻pendingや成功prefixは受理する。履歴内のsimulationはtick macrostep途中に保存されるため、次tick予約が未登録のframeも許容し、Backで再構築する。

保存live/terminalの全候補をBack時間選択へ渡す。選択後status/fillでlive寄与/terminalへ分類する。stopは双方を解決し、明示停止した記録をcontinue元として残さない。terminal ledgerは保存active候補から参照されなくなれば解放する。保存済みterminal自体のrestartは、そのframeの記録から選択できる。

privateなimmutable履歴を共有するcandidateと、外部返却copyは別の責務。変更時はobject/base、instance/temporal、streamを置換する。失敗したcandidateの変更を元stateへ漏らさない。外部importの完全検証は維持し、内部の検証済み不変recordだけをcacheする。

## 第2回監査対応のSnapshot format 2

formatVersion=2はdeferredのvisit/source provenanceを含む。一般event sourceと有限completion originを区別し、root専用eventを保留として受理しない。completion originはpayloadのUID/definition、generation/targetUid/owner/startOrdinalをallocatorと不変bindingに照合する。配送後stop/removeによる不在、Back restart後の別runとの併存は許容し、同generationの未完了activeの偽装は拒否する。

一般予約IDはProjectと同じidentifierで検証し、履歴の別bindingが偶然拒否することに依存しない。currentと保持historyのvisit UIDは互いに一意で、各UIDはallocator high-water以下。savedTの順序、state/clock/owner等の既存検証を維持する。正規の同state再訪/Back分岐/最古frame除去は別visitとして成立する。横断visit検査はprivate trusted frameの内容を再検証しない場合にも行う。

旧format 1は拒否する。Log初期状態にも同じ完全Snapshot検証を適用する。入力構造・意味整合性の検証であり、任意の保存状態が全過去操作から到達したことを形式的に証明するものではない。

## Phase 2の救済・停止・記録

[ADR-003追補](../decisions/committed-rescue.md)で承認した限定救済は[events](events.md)を正本とする。通常dispatchは境界優先を維持し、atCommitted:trueの3救済だけ現在Tの成功prefix直後・同時刻pending前で原子的に実行する。失敗はcandidateを完全rollbackする。正常BoundaryYieldだけをcatch-up継続とし、transaction失敗はhostへ伝播して自動retryを停止する。

Snapshot 3/Log 3を維持する。Logは救済のatCommittedをdispatch入力に保持し、Replayは同じ順序と必須endを検証する。未知fieldを理解しないreaderへ無言でfallbackしない。hostの確定T/target/backlog/stopped/failure/receiptは区別し、target取消は論理予約を削除しない。将来の単一authorityが受付とこの境界を一元管理する。
