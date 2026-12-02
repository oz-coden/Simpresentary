# 発表セッションと通信

## 権威・表示・権限（推奨）

単一authorityが進行・event順序・論理時刻を所有する。同一PCの単独発表はplayerのCoreをauthorityとし、LAN同期時はNode local server内の同じCoreをauthorityにする。live authorityの無停止移譲は初期対象外。server停止時はclientが勝手にleaderにならず操作停止、checkpoint/logから明示復旧する。

modeとcapabilityを分ける。Audience/Presenter/Teleprompter/Controller/MonitorはUIであり、roleはreadPublic/readNotes/readPrivateAssets/control/admin等。スマートフォンでも任意modeを選べる。controller leaseは一台が既定、adminが移譲。複数control接続を認める場合もauthorityが一列に整列する。

|transport|使用場面|利点|制約・判断|
|---|---|---|---|
|BroadcastChannel|同origin/同storage partitionの複数window|server不要・軽い|別端末/別profileには届かず認証境界でもない。公開投影のみ。private原稿は流さない|
|WebSocket|local serverとPC/phone、必要ならrelay|順序付き双方向、再接続実装が単純|server/認証/TLS/firewallが必要。LANの既定|
|WebRTC DataChannel|将来のpeer接続|P2P経路候補|signaling/ICE/STUN/TURN、障害解析・企業NW制限が増える。初期非採用|

BroadcastChannelの範囲は [HTML Standard](https://html.spec.whatwg.org/multipage/web-messaging.html#broadcasting-to-other-browsing-contexts)、WebRTCのICE/中継条件は [W3C WebRTC](https://www.w3.org/TR/webrtc/) に基づく。BC名の秘密性でnotesを守らない。

## Protocol v1 の概念契約

wireはstrict JSON、未知version/type/fieldは明示拒否。最大message/payload/queueは [security](security.md)。全envelopeにprotocolVersion/sessionId、該当時にepoch/seqを持つ。wireのseqはCommitSeq（内部境界・watermark通知を含む配信順）、入力台帳のrootSeqとは別counter。両counterと接続状態はcontent履歴で巻き戻さない。

|message|方向|主要field・意味|
|---|---|---|
|Hello/Welcome|client→authority/応答|supported protocol/runtime、publicContentHash、lastSeq、requestedMode。認証後にroleとsession metadataを返す|
|Command/Result|client→authority/応答|commandId、clientId、expectedEpoch、expectedSeq、expectedVisit、typed operation。accepted/rejected/busy/staleと確定seq|
|Commit|authority→client|seq、sessionTimeUs、epoch、watermark、role用delta、role用stateHash。欠番はresync|
|Snapshot|authority→client|snapshotVersion/runtime/hash、seq/watermark、公開または認可済private projection|
|ClockPing/Pong/Anchor|双方向/authority→|4timestamp sample、T/C anchor、paused、uncertainty。state変更ではない|
|Resync/Ack|client→authority|last applied seq/hash。連続suffixまたはsnapshotを要求|
|Status/Error|authority→client|readiness、backlog、authority停止、構造化診断。private内容はroleで除外|

commandIdは(clientId,id)の冪等key、重複再送は同じResultを返す。dedupはsession中維持し予算上限到達時はclient leaseを更新して旧lease再送を拒否する。ackのないcommandを自動で別IDにして再実行しない。navigationにはexpectedEpoch/Visitを必須にし、同じ表示を見ていた二台のnext二重進行を防ぐ。連続操作はack後の新expected値で送る。

## 同期するデータ

public project hash、authority state、順序、T/C mapping、instance開始時刻/phase/rate、snapshot、権限を同期。画像を毎frame送らず、各端末は同じpublic projectとinstance状態をローカル評価する。

秘密変数を含むguardをAudienceへ実行させない。authorityのfull Coreだけが遷移を判定し、Audience replicaは**確定済み公開delta/snapshotを適用し同じCoreのevaluateを使うread-only経路**を使用する。public deltaは変更object/base/instance、公開stateラベル、時刻mapping等の完結した投影であり、秘密guardや生のprivate eventを必要としない。private logとpublic traceは別形式。Public hashをfull private stateから計算しない。

## 時計・遅延・再接続

authority Hostはmonotonic clockからTを供給。clientはping往路/復路からoffsetとRTTを推定し、直近低RTT sampleを優先。目標LAN位相差50ms以内（p95、RTT<=40ms・foreground、測定仮説）を置く。OS scheduling/非対称遅延下の厳密同時描画は保証しない。

表示時計は小誤差をslew、100ms超やepoch変更はsnapshot/anchorへ補正（値は後続実測）。論理event順をslewで変更しない。authority受理時刻でcommandを実行し、client時刻へ遡及しない。表示外挿は最大2秒候補、超過したら凍結し同期切れ表示。切断中の進行操作は無効、再接続後に古いクリックをqueue再生しない。

reconnectはauth→hash/version確認→連続log suffix（同epochかつ保持内）またはrole snapshot→その後のcommit。snapshot送信中のcommitをbufferし、snapshot.seqより後だけ順に適用する。gap/不一致は再snapshot。非公開assetはcapability付きendpointだけから取得する。

## 接続とオフライン

単独HTMLはnetworkなしで実行可。同一PCの公開multiwindowは同一originのlocal server/BC、private notes付きmultiwindowはlocal server認証WSまたは専用MessagePortを後続検証し、BC broadcastにnotesを載せない。file URLのorigin挙動に依存しない。

LANは明示 `serve --lan` でbind、defaultは127.0.0.1。同じserverがUI/project/WSを提供し、スマートフォンのlocalhostがPCを指すと誤解させない。QRは到達可能URLと短命・一回用join tokenをfragmentに持ち、readPublicが既定。notes/control昇格はadminが明示承認し、別capabilityを発行する。

秘密を扱うLAN構成は信頼されたHTTPS/WSSを推奨。ローカル証明書の端末信頼設定、IP到達性、firewall、Wi-Fi client isolation、browser local-network permissionはQRで解決しない。HTTP/wsの限定local公開modeは盗聴耐性を持たず、private notes/controlの標準運用にはしない。証明書なしのphone原稿運用のUXはPhase 3の要検証リスク。

browserのlocal network制約は変更されるため、[Chrome公式ガイド](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access) と対象ブラウザで接続組合せを確認する。HTTPSページから任意wsへ必ず接続可能とはしない。

端末間通信禁止NWでは手動PC操作/単独HTML、許可されたprivate hotspot、有線等へ切替。外部relayは任意の別運用であり自動接続しない。relay利用時はauth/TLS、private payloadの終端/保存範囲を別途決める。初期は自前Node serverを同プロトコルで配置できる設計までとし、外部サービス実装・deployは含めない。

## 受け入れ条件

PC+phoneでrole/mode切替、notes+control併用、重複/欠番/順序異常、stale command、再接続snapshot race、hash mismatch、clock correction、authority停止を検証。LAN50ms目標と100ms/2秒閾値は実機測定で見直す。BCは同origin公開用途のみ。原稿漏えい・外部relayなしでの単独発表・client isolation fallbackを確認する。
