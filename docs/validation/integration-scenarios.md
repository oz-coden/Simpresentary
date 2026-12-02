# 統合検証候補: ネットワーク経路制御の解説

本書は後続実装の検証設計であり、完成済みsampleではない。実プロトコルの正確なBGP/OSPFシミュレーターではなく、障害と経路変更を説明する抽象network図を題材にする。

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
|I08 back/reenter|failureからback、routing再訪|保存位相/変数/notes復元、T/seq単調、epoch変更、entry副作用なし|snapshot/replay比較、Phase1/3|
|I09 操作競合|phone next重複・再送・古いvisit|一回だけ進行、stale/busy診断、gate中backは可能|protocol simulator、Phase3|
|I10 phone modes|phoneでnotes+control、PC Audience|端末依存mode制限なし、権限なしPresenter変更でnotes取得不可|PC+Android実機、Phase3|
|I11 同期|RTT<=40ms foreground、10分|論理seq/hash一致、phase差p95<=50ms暫定目標|server/client timestampと同時撮影等、Phase3/6|
|I12 切断/復旧|10秒切断、epoch変更、snapshot中commit|操作無効、2秒超表示凍結、再接続連続seq/hash一致、古い操作再送なし|故障注入/実機、Phase3|
|I13 秘匿|notes/private assetにcanary|Audience HTML/ZIP/socket/snapshot/cache/source mapに0件|bytes/通信/依存closure検査、Phase3/4|
|I14 静止画|routing:1+1500ms等|liveとheadless同captureの画像一致、metadataで再現|固定browser/font/DPR、Phase2/4|
|I15 log replay|全pathを記録、途中checkpoint再開|同seq位置・時刻で論理hash一致、30/60/144Hz観測に非依存|headless test、Phase1/6|
|I16 offline/PDF|公開HTMLとhandout plan|network遮断file URLで動作、PDFは指定path/phase順、原稿なし|fresh browser/network deny、Phase4|
|I17 network制限|client isolation/permission拒否|接続不能を診断、PC単独で発表継続、外部relayへ自動送信なし|制限NW/模擬、Phase3/6|
|I18 境界/資源|0-delay循環、巨大ZIP、asset失敗|予算で停止し最終正常commit維持、既存出力保全|敵対fixture、Phase1/4|

## 完了の扱い

I11の数値は設計目標であり実測済みではない。同期補正、TLS、Android/iOS差、pixel/font差は実機で記録する。sample完成前にCore/renderer/protocolの小さなfixtureで個別検証し、失敗原因をsample内容と実行器のどちらかへ特定できる構成とする。
