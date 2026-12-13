# 発表セッションと原稿付きRemote

Status: Accepted — ADR-007。TLS/実機運用はPhase 3の検証項目。

## 主要画面

|画面|標準利用|必要な内部capability|
|---|---|---|
|Audience|projector/外部monitorに発表内容のみ|readPublic|
|Presenter|PCでcontent、原稿、次候補、進行、経過を見ながら操作|readPublic/readNotes/control|
|Remote|phone等で原稿を読みながら前後・branch操作|readPublic/readNotes/control|

Presenter/Remoteは同じ発表者Web appをresponsiveにしてよい。device種類でmodeを固定しない。原稿専用/操作専用等の表示調整は任意だが、別の主要製品/別々の接続を必須にしない。

Remoteは現在notes、文字サイズ、前へ/次へ、必要branch選択、現在進行、Session経過、原稿scrollから独立した固定操作領域、切断状態/再接続を標準装備。content previewは任意。対応環境では明示操作で画面スリープ抑制を要求し、非対応/拒否/visibility復帰を表示・再要求する。成功を仮定せず、この機能の失敗で操作を止めない。font sizeとscrollは端末設定で、notes本文・共有進行とは別。

## 権威と接続

authorityは単一writer。同一PCのみはlocal Core、LAN時はPC Node server内の同Coreをauthorityにする。自動leader昇格や無停止移譲は初期不要。authority停止は操作を止めsnapshot/logから明示復旧する。

通常フローはPCで発表開始→「Remote接続」一つのQR→phoneが原稿+操作の一体画面へ接続。QRは短命・一回用の到達可能URL/token（fragment）を持ち、**Remote role**としてreadNotes/controlをまとめて付与する。個別capability選択を利用者へ要求しない。必要ならPC側で一回の端末承認を行い、用途別の多数QRや昇格画面を作らない。AudienceはPC側から開く別projectionでありRemote tokenを渡さない。

内部認可はcapability分離を維持、requestedModeだけで昇格しない。Remoteの切断/認可失効は購読・cacheを破棄、再接続時に再認証。PC PresenterとRemoteは同じcontroller lease groupに属しどちらからも通常操作できる。expectedEpoch/VisitとcommandIdで同時next/再送を整理し、deviceごとのlease奪い合いを通常操作にしない。詳細は [events](events.md)。

## Transportと投影

WebSocketが端末間の基本。BroadcastChannelは同origin/storage partitionの同PC公開content/状態確認だけに使い、原稿broadcastや認証の代用にしない。WebRTC/外部relay/共同writerは現在必要ない。PC単独もLANも特定クラウドを使わず成立させる。

各端末はprojectの公開content hashと確定状態/instance anchorをローカル評価し、毎frame画像を送らない。authorityだけが秘密guardを含む遷移を判断。Audienceは確定public delta/snapshotから共通Coreのevaluateを使うread-only replica。notes/秘密変数/生private logは送らない。Presenter/Remoteへだけ認可済notesを配信する。

## 内部protocol

strict JSON、version/field/type/ref/予算を検証。versionは内部形式の識別であり第三者への長期互換保証ではない。入力台帳rootSeqと配信CommitSeq（wire seq）を分け、Backでも戻さない。

|message|主要field・規則|
|---|---|
|Hello/Welcome|session/hash/lastSeq/認証token/希望表示。serverがroleを決定|
|Command/Result|commandId/clientId/expectedEpoch/Visit、typed operation、accepted/busy/stale/denied。受理rootSeqとcommit seq|
|Commit/Snapshot|seq/T/C mapping/epoch、role別delta/snapshot/hash。選択済み復元anchorを配布|
|ClockPing/Pong/Anchor|4timestamp sample、RTT/offset/uncertainty。stateを変えない|
|Resync/Ack|lastSeq/hash、suffixまたはsnapshot要求|
|Status/Error|readiness/backlog/disconnected/structured diagnostic、role別秘匿|

重複(clientId,commandId)は同Resultを返し、未ack操作を別IDで勝手に再送しない。navigationはexpectedEpoch/Visit一致を要求。animationだけ進んだCommitSeqの違いで毎回nextをstaleにしない。expectedSeqは観測の参考で、順序/世代の正しさを別途検証する。安定境界での履歴と完全snapshotを混同しない。

reconnectはauth→hash/version→suffix（同epoch/保持範囲）またはrole snapshot→以後の連続commit。snapshot転送中のcommitをbufferしsnapshot.seq以後だけ適用、欠番/hash不一致はresnapshot。切断中は操作無効、古いクリックをqueue replayしない。

## 時刻・運用

TはHost単調時計。clientは低RTT sample優先でoffsetを推定。foreground/RTT<=40ms時に位相差p95<=50msは測定目標で完全同時描画の保証ではない。100ms超補正、最大2秒外挿/超過凍結は初期測定値。補正は表示時計だけ、event順を変えない。epoch変更は選択済snapshot/anchorを適用し、clientでBack policyを再選択しない。

server既定bindはloopback、LANは明示起動。同じPC serverからUI/assets/WSを提供する。phoneのlocalhostをPCとみなさない。QRではIP/firewall/Wi-Fi client isolation/証明書/browser許可を解決できない。

安全でないHTTP/wsへ暗黙fallbackしない。Phase 3でHTTPS/WSS、ローカル証明書のphone信頼、共有networkでの認証、browserのlocal-network制約、sleep抑制を実機で検証し実用手順を選ぶ。未構成/不達時は理由とPC単独継続/許可されたlocal networkへの切替を示す。運用方式の未検証はPhase 1のblockerではないが、Phase 3の実用性受け入れを省略する根拠にはしない。

## 受け入れ条件

一つのRemote接続フローで原稿と操作が揃い、個別権限設定なし。文字サイズ/scroll独立ボタン/branch/経過/sleep拒否/切断復旧をPC+phoneで検証。PCとRemote併用の二重操作、重複/古epoch/旧complete、snapshot race、Audience notes漏えい0、TLS不達・LAN隔離・authority停止を検査する。

## Phase 3 での具体化

[Session v1](phase-3-session.md)と[運用手順](../present.md)を参照する。Project v1 は object、asset、variable の任意 access を追加し、発表環境は role ごとに投影する。発表用の実装範囲、制約と未検証領域は[検証報告](../validation/phase-3-report.md)に記載する。
