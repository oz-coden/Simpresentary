# Remote Relay 通信仕様 v1

[ADR-007 追補](../decisions/remote-relay.md)の実装契約。アプリケーションの認可、時刻、投影、入力重複排除は [Session v1](phase-3-session.md) に従う。PC と同じ版の配布物を使う。

## 信頼とデータの所在

|主体|保持する情報と責務|
|---|---|
|PC の Node|Project、素材、Runtime、履歴、時計、保存、招待と lease、端末別 Ledger、投影。唯一の Session Authority|
|PC の表示面|別々の loopback origin で Presenter と Audience を配信。原稿・招待は Presenter 限定|
|Relay|固定 UI、登録鍵、接続中の Session ID と対応表、接続用一時 ID、制限カウンター。永続的な参加記録・メッセージ保管なし|
|電話|現在原稿、状態・分岐・時計、受付結果、再接続資格。描画 scene、画像、フォント、全原稿、保存ファイルを受信しない|

Relay は TLS 終端と UI 配信元を含む。正しい UI なら Relay が観察できるのは接続情報、時刻、長さ、乱数、資格のハッシュ、暗号文、終了コード等。配信元が改変された場合は QR や原稿を取得する JavaScript を送り得る。配信元を信頼できる専用 origin に限定し、他アプリと共有しない。通信妨害やアクセス時刻の秘匿、鍵と過去の通信記録がともに流出した場合の前方秘匿性は保証しない。端末や QR を見られた場合は全失効を行う。

## 接続

1. PC は明示した HTTPS origin を WSS に変換し、`/host/{session}` へ外向きに接続。Session ID は PC が発表ごとに32バイトの乱数から生成する。登録とペア確立には別の32バイトの登録鍵を Authorization Bearer で提示する。ブラウザー Origin 付きの登録、重複登録、リダイレクトを拒否。登録鍵は Remote の操作権を付与しない。
2. Presenter はローカルの welcome で Relay origin または null を受ける。設定時は relay メッセージの online で接続状況を更新する。QR の URL は `https://ホスト/remote/{session}#招待券`。origin・パス・資格形式を検査し、招待券は90秒、1回。ブラウザーは fragment を取得直後に履歴の現在 URL から除く。
3. 電話は専用 origin から UI を取得し `/phone/{session}` へ同一 origin の WSS を開く。ワイルドカードを許可しない。Relay は登録中の PC に一時 ID（乱数32バイト）を通知する。PC は `/pair/{id}` へ外向きに接続する。ID は使用時、5秒経過時、または切断時に破棄する。
4. PC が32バイトの乱数を送り、電話は資格文字列の SHA-256 と新しい32バイト乱数の連結を返す。資格は招待券または lease。PC は発表中の期限内 Remote 資格だけを検索する。資格のハッシュだけでは操作できない。
5. Web Crypto の HKDF-SHA-256 で資格文字列の UTF-8 から AES-256-GCM 鍵を導出する。salt は電話乱数、info は UTF-8 の `Simpresentary/relay/1/` と Session ID に PC 乱数を連結したもの。96 bit IV は方向1バイト（PC送信1、電話送信0）、ゼロ7バイト、送信方向ごとの0始まり32 bit big-endian 連番。タグは128 bit。連番周回前に停止。両端は方向別に順序を維持し、再送・改変・順序違い・認証失敗で切断する。
6. 以降は1メッセージ1バイナリフレーム相当で暗号化した JSON を渡す。PC が hello を再検証し招待を原子的に消費する。welcome の lease は最大8時間、Remote は最大8資格。再接続時は新しい鍵と connection を使用し旧接続を切る。sessionStorage に再接続資格だけを残す。ready、最新の Remote 投影 snapshot、ACK の後に操作を許可する。公開定義の digest は渡すが定義本体や media 資格は渡さない。

## 上限と異常時

|範囲|制限|
|---|---|
|Relay 全体|HTTP 接続96、WS 64、登録4、経路に一致する upgrade 試行120回 / 10秒、圧縮なし|
|Session|電話12接続まで（未認証を含む）。PC のペア用接続も12まで。参加通知30件 / 10秒超で制御接続を再確立|
|各中継方向|毎秒100件、4 MiB、相手側送信滞留2 MiB超で切断。平文の PC 受信64 KiB、電話受信1 MiB、暗号タグ16バイト。暗号処理は両方向合計100件、保持量の見積もり4 MiBまで|
|生存確認|Relay の ping 10秒、次の周期で応答なしなら切断。PC は制御 ping 途絶25秒超を2秒ごとに検出。PC の WSS 接続期限5秒。未認証5秒、認証済み15秒。電話は有効な通信の途絶7秒超で再接続|

制御接続の喪失で配下のペアを破棄する。PC は500 msから最大10秒、電話は400 msから最大5秒の待ち時間で再試行。切断時は原稿を消去し、操作を無効にして Wake Lock を解放する。結果不明の操作は再送しない。PC は進行を継続し、復帰時に現在の visit・epoch を採用する。切断中に PC で失効させた資格も再認証を通らない。切断中の端末に対する即時の遠隔消去は保証できない。発表終了は4000、交代4001、形式4002、失効等4003、上限4008を PC から通知できた場合は再試行を終了する。到達不能時や PC 強制終了時は電話のタブを閉じる。新しい発表では QR を取り直す。

[検証コード](../../tests/session/relay.test.mjs) · [接続試験](../../tests/session/transport.test.mjs) · [3画面試験](../../tests/session/ui.test.mjs) · [導入](../relay.md)
