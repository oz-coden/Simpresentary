# 統合検証候補: ネットワーク経路制御の解説

Status: Accepted — I01〜I22が現行シナリオ。公開配布は条件に含めない。

前半は設計時の候補。Phase 6 の実施対応は末尾に記載。実プロトコルの正確なBGP/OSPFシミュレーターではなく、障害と経路変更を説明する抽象network図を題材にする。

## 定義案

A/B/C/Dルーター、A-B-Dの通常経路とA-C-Dの代替経路。全router/link/packet/camera/HUDに安定ID。packetのpathProgressを2秒周期・無期限loopで動かす。ルーターの移動/経路学習を個別専用エンジンで実装しない。

state候補: introduction → topology → routing → failure → rerouting → recovery → conclusion。failureからdetailへのbranch、detailからreroutingへmerge。routingを再訪する経路も持つ。notes-only補足stateとstateを保つ原稿変更eventを置く。cameraは全景→B-D拡大→代替経路全景。Screen Spaceにはtitle/logo/progressを固定する。

## 基準pathとcapture

path normalは時刻付きnext/activate-link-failure/recover等とadvanceを明示。routingにContent時刻0でpacketを開始し、routing visit1 +0/500/1500/2000ms、failure entry直前/後、rerouting +750msをcaptureする。boundarySideを含め、同時刻timerとmanual操作の前後を固定する。

path detailはbranch detailを通って同じreroutingへ到達する。path revisitはroutingへ二回入り `routing:2` を指定。各planはseed、initialVariables、project hash、順序、期待state/object/instance IDを持つ。裸stateだけで同じ絵になると仮定しない。

|ID|操作/観測|受け入れ条件|検証方法・依存phase|
|---|---|---|---|
|I01 図と同一性|topology→routing→failure|router/linkのID不変、全scene再構築なし|Core ID/存在集合、Phase1/2|
|I02 無期限待機|routingで10分nextなし|state不変、packet継続、時間に比例するevent/instance蓄積なし|複数phase sample、件数/メモリtrend、Phase2|
|I03 state跨ぎloop|routing→failure|同instance継続、start/phase不変、link色だけ変更可能|instance snapshot比較、Phase2|
|I04 camera/HUD|pan/zoom/focus|worldだけ変換、HUDの論理screen位置不変、letterbox外input拒否|matrix/assert+PNG、Phase2|
|I05 障害/変更|B-D failure→rerouting|障害表示とpacket bindingが独立更新、retargetで古いcompleteが進行しない|event trace/画像、Phase1/2|
|I06 原稿独立|notes-only遷移/非遷移notes event|視覚不変で原稿更新、visual更新で原稿維持の両方|notes revision/graph hash、Phase3|
|I07 branch/merge|normal/detail二経路|到達先同stateでもpath依存差を正しく保持、captureが区別|path fixture/hash、Phase1/4|
|I08 back/reenter|failureからback、routing再訪|変数/notes復元、Session loopはcontinue、他はpolicy、T/seq単調、epoch変更、entry副作用なし|snapshot/replay比較、Phase1/3|
|I09 操作競合|phone next重複・再送・古いvisit|一回だけ進行、stale/busy診断、gate中backは可能|protocol simulator、Phase3|
|I10 Remote標準接続|PC開始→一つのQR→phone原稿+操作|個別capability設定なし、文字サイズ/scroll独立ボタン/branch/経過、PC Presenterとも操作可、Audienceにnotesなし|PC+phone実機、Phase3|
|I11 同期|RTT<=40ms foreground、10分|論理seq/hash一致、phase差p95<=50ms暫定目標|server/client timestampと同時撮影等、Phase3/6|
|I12 切断/復旧|10秒切断、epoch変更、snapshot中commit|操作無効、2秒超表示凍結、再接続連続seq/hash一致、古い操作再送なし|故障注入/実機、Phase3|
|I13 秘匿|notes/private assetにcanary|Audience project/socket/snapshot/cache/JSに0件|bytes/通信/依存closure検査、Phase3/4|
|I14 静止画|routing:1+1500ms等|liveとheadless同captureの画像一致、metadataで再現|固定browser/font/DPR、Phase2/4|
|I15 log replay|全pathを記録、途中checkpoint再開|同seq位置・時刻で論理hash一致、30/60/144Hz観測に非依存|headless test、Phase1/6|
|I16 local運用|外部回線なし、local project/PC server|クラウドなしでPC発表、Remote併用時は[外向きRelay](../specs/relay.md)に接続、PNGは指定captureに一致|local HTTP/WS経路、Phase3/4|
|I17 network制限|client isolation/permission拒否|接続不能を診断、PC単独で発表継続、未設定時は外部Relayへの接続なし|制限NW/模擬、Phase3/6|
|I18 境界/資源|0-delay循環、巨大JSON/image、asset失敗|予算で停止し最終正常commit維持、既存出力保全|敵対fixture、Phase1/4|
|I19 合成|packet揺れAdd+移動Replace、倍率Multiply|固定順、constraint、Retarget時二重寄与なし、base不変|composition fixture、Phase2|
|I20 時間復元の全境界|S-only/K-only/同UID/別UID/paused/finite completed/rate変更|scope default/上書き、ownership優先、予約再構築、旧complete拒否|restoration fixture、Phase1/2|
|I21 復元表示|Instant/Reverse/Custom、途中next/Back|論理先にcommit、Reverse不適用はInstant、旧effect取消、演出完了で遷移なし|visual fixture+browser、Phase2|
|I22 Remote実用性|長文原稿scroll、固定操作、sleep拒否/復帰、切断|可読性、誤操作抑制、sleep非対応でも利用可、古操作再送なし|phone実機、Phase3/6|

## 完了の扱い

I11の数値は設計目標。実測範囲は末尾を参照。同期補正、TLS、Android/iOS差、pixel/font差は実機で記録する。sample完成前にCore/renderer/protocolの小さなfixtureで個別検証し、失敗原因をsample内容と実行器のどちらかへ特定できる構成とする。

## Phase 1の検証済み部分

完成routing sampleは未実装。I01のID生存、I05の旧完了失効、I07/I08の経路依存/Back/再訪、I15のlog/観測頻度、I18のCore予算、不正project、I20の時間選択を製品unit/統合testで検証した。対応は[Phase 1報告](phase-1-report.md)のA01〜A11。描画、画像、phone、通信、routing sample全体の合格を意味しない。

## Phase 2の製品経路への接続

[サンプル](../../examples/phase2/README.md)は3拠点の抽象network図で、上記の4-router完全routing scenarioそのものではない。I01/I03/I04/I05/I14/I19/I20/I21の関連部分を、共通Runtime/Canvas、数値fixture、browser/CLIで検証した。対応するB01〜B13と証拠は[要求対応表](requirements-matrix.md)と[Phase 2報告](phase-2-report.md)。

I02は無期限loopの24時間相当直接jump、複数sample、実rAF進行、繰返しresource解放を測定した。10分実常駐のGC/GPU trendと全loop位相は未測定。I18はIO/画像/font/SVG/出力保存とCore予算を追加検証した。I14は固定環境でbyte一致を確認し、異browser/OS pixel一致へ拡張しない。

I06/I09〜I13/I16/I17/I22の正式発表・phone・通信・秘匿・LAN/TLS条件、I07の広範な制作capture path、I15の最終統合常駐は後続の対応範囲を維持する。暫定frame目標と実測未達も[性能報告](phase-2-performance.md)に分離し、統合I01〜I22全合格とは扱わない。

## Phase 6 実施対応

[経路教材](../../examples/phase6/README.md)は上の定義案を既存 Project と操作列で実装した。障害・復旧は next、再訪は again、起点は seed 1、同時刻の前後は steps で指定する。状態ごとの実行結果は[統合報告](phase-6-report.md)を参照。

|対象|使用した経路と観測|
|---|---|
|I01〜I05|4拠点を固定。通常と迂回の2本の経路に別々の点を用意し、表示だけ切り替える。failure の拡大と HUD 固定を画像確認。10分の実時間と601秒の論理時間で instance を照合。Retarget と旧完了は既存 Core・描画 fixture で確認。|
|I06〜I08|hint で同じ訪問の原稿を変更。detail は図を変えず別の原稿へ進む。点の移動中も原稿を維持。通常と補足経由の迂回図を同時刻で比較。Back で元の訪問、again で別の訪問に入る。|
|I09〜I12|3役と QR、モバイル相当 viewport、10秒以上の切断中の進行と Back、100往復、Session 回帰で競合・重複・欠番・旧入力・転送中更新・外挿上限を確認。位相は Phase 3 作例の2画面で測定。|
|I13〜I17|原稿検査語と公開面の検証、固定条件の PNG 比較、30/60/144 Hz 相当の観測、完全再生・途中復旧、PC 単独、TLS、オフライン模擬。会場隔離・実際の許可設定と回線断は実機票へ。|
|I18〜I21|規範104ケース・190項目と既存の予算・保存・合成・復元・表示演出の製品回帰を再利用。単一教材で全境界を発生させる構成は採らない。|
|I22|小画面操作、切断、再接続、失効はブラウザー回帰。物理端末の可読性、点灯、OS による背景制限は未検収。|
