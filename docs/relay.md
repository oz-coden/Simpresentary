# スマートフォン用 Relay を設置する

Relay はスマートフォンに Remote の画面を配信し、発表用 PC との通信を中継する。接続先と登録鍵が手元にあれば、[発表者向けの設定](present.md) に進む。

## Relay をどこで動かすか

|設置先|使える条件|会場で確認すること|
|---|---|---|
|外部サーバー|PC とスマートフォンの両方から同じ Relay に接続できる。別々の回線でも使える|会場の Wi-Fi から HTTPS と WebSocket が通ること。発表用 PC への着信許可は不要|
|発表用 PC|スマートフォンから PC の HTTPS ポートに接続でき、両端末が同じ名前で Relay を利用できる|Wi-Fi の端末間通信、名前解決、証明書、PC のファイアウォール|

### 発表用 PC に置く場合

PC 上で Relay と HTTPS 対応のリバースプロキシを起動する。Studio の起動だけでは Relay は立ち上がらない。以下は管理下の LAN で `remote.example.org` を使う例。

1. PC とスマートフォンの両方で、専用のホスト名が発表用 PC の LAN アドレスに解決されるようにする。スマートフォンの `localhost` はスマートフォン自身を指す。
2. その名前に対して PC の Node.js とスマートフォンのブラウザーが信頼できる証明書を用意する。LAN 内だけで運用する場合も HTTPS/WSS を使う。管理するドメインなら、サーバーをインターネットに公開せずに [DNS-01](https://letsencrypt.org/docs/challenge-types/#dns-01-challenge) で証明書を取得できる。
3. プロキシで LAN からの HTTPS と WebSocket（例 TCP 443）を受け、PC 内の `127.0.0.1:8787` に転送する。着信は使用する LAN の必要な範囲に限る。Relay の内部ポート、Studio、Presenter、Audience は LAN に公開しない。
4. Relay の `SIMPRESENTARY_RELAY` と PC の「Remote 設定」に同じ `https://remote.example.org` を指定し、登録鍵もそろえる。両端末を会場の Wi-Fi に接続して QR を読み、原稿表示と「次へ」「戻る」を試す。

同じ Wi-Fi でも端末間通信が遮断されていると、この構成では接続できない。外部サーバーに切り替えるか、PC 単独で発表する。

## 1. ホストと通信経路を準備する

以下は外部サーバーに設置する例。Ubuntu、systemd、Node.js 24 または 26、npm を使う。`remote.example.org` は管理下のホスト名に置き換える。

Relay が配信する JavaScript はスマートフォン上で原稿を扱う。管理者と配信コードを信頼できる専用のホスト名を使う。[通信するデータと信頼範囲](specs/relay.md)

1. **サーバー**　`node -v` と `sudo ss -lntp` で実行環境と使用中のポートを確認する。HTTPS 終端には公的に信頼される証明書と WebSocket 対応のプロキシを使う。
2. **DNS**　専用の A レコードを設定し、外部から名前解決を確認する。IPv6 で接続できる場合だけ AAAA レコードも設定する。
3. **公開ポート**　クラウド側と OS 側の両方で通信規則を確認する。Caddy の標準構成では TCP 80 と 443 を使う。共有ルールの変更が他のホストに及ばないか確認し、SSH の許可範囲は維持する。
4. **内部ポート**　Relay は `127.0.0.1:8787` だけで待ち受ける。使用中なら空きポートを選び、以下の `PORT`、疎通確認、プロキシの転送先をそろえる。

既存サイトがある場合は稼働中のプロキシに専用サイトを追加する。変更前に設定を退避し、証明書の更新方法と復旧用の管理経路を確認する。

## 2. PC と同じコミットの配布物を設置する

成功した push の GitHub Actions から `simpresentary-relay` をダウンロードする。手元で作成する場合はリポジトリのルートで次を実行する。

```sh
npm ci
npm run pack:relay
tar -czf simpresentary-relay.tgz -C dist/relay package.json package-lock.json server.mjs start.mjs protocols.mjs LICENSE public/index.html public/style.css public/present.js
```

転送するのは配布用アーカイブだけ。資料、原稿、復元ファイル、登録鍵を含めない。SHA-256 を記録し、SSH/SCP でサーバーの一般ユーザーのホームへ転送してから照合する。

サーバー上で空のフォルダーへ展開し、一般ユーザーで依存を復元する。下記は初回用。更新時は新しい release フォルダーを使う。

```bash
set -eu
mkdir "$HOME/relay-release"
cd "$HOME/relay-release"
unzip "$HOME/simpresentary-relay.zip"
# 手元で作った場合は上の unzip の代わりに次を実行
# tar -xzf "$HOME/simpresentary-relay.tgz"
npm ci --omit=dev --ignore-scripts
node --input-type=module -e "import './server.mjs'"
sudo mkdir -m 755 /opt/simpresentary-relay
sudo cp -R . /opt/simpresentary-relay/
sudo chown -R root:root /opt/simpresentary-relay
sudo chmod -R go-w,a+rX /opt/simpresentary-relay
```

## 3. 登録鍵と常駐プロセス

パスワード管理ツールなどの安全な保管先で、暗号学的乱数32バイトの base64url（パディングなし43文字）を生成する。例は記録・共有されない端末で `node -p "require('node:crypto').randomBytes(32).toString('base64url')"`。登録鍵はサーバーと PC のみに設定し、QR やコマンドライン引数には入れない。

初回は `sudo install -m 600 /dev/null /etc/simpresentary-relay.env` で空ファイルを作り、`sudoedit /etc/simpresentary-relay.env` で次の値を保存。更新時は空ファイル作成を省く。

```ini
SIMPRESENTARY_RELAY=https://remote.example.org
SIMPRESENTARY_RELAY_KEY=<生成した登録鍵>
PORT=8787
```

`sudoedit /etc/systemd/system/simpresentary-relay.service` で下記を配置する。Node のパスは一般のサービスユーザーも実行できるシステム共通の実体に合わせる。ホーム内のバージョン管理用 shim は使わない。

```ini
[Unit]
Description=Simpresentary Remote Relay
After=network.target

[Service]
Type=simple
DynamicUser=yes
WorkingDirectory=/opt/simpresentary-relay
EnvironmentFile=/etc/simpresentary-relay.env
ExecStart=/usr/bin/node start.mjs
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
LimitNOFILE=256
MemoryMax=512M

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemd-analyze verify /etc/systemd/system/simpresentary-relay.service
sudo systemctl daemon-reload
sudo systemctl enable --now simpresentary-relay
sudo systemctl status simpresentary-relay
curl -fsS -H 'Host: remote.example.org' http://127.0.0.1:8787/app.js -o /dev/null
```

## 4. HTTPS と WSS

**既存サイトと共用する場合**　変更前にサイトごとの HTTPS 応答と WebSocket の接続・送受信を記録し、reload 後も同じ項目を確認する。Caddy は既定で reload 時に既存 WebSocket を閉じるため、利用者と作業時間・再接続方法を事前に調整する。

既存サービスが復旧しない場合は退避した設定に戻し、検証後に reload して再確認する。

空きサーバーなら [Caddy 公式パッケージ](https://caddyserver.com/docs/install)を導入し、次のサイトブロックを Caddyfile に設定する。既存の Caddy なら設定を退避し、名前の重複を確認してこのブロックだけを追加する。[自動 HTTPS](https://caddyserver.com/docs/automatic-https) と [WebSocket 転送](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)を使用する。

```caddyfile
remote.example.org {
    reverse_proxy 127.0.0.1:8787
}
```

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl -fsS https://remote.example.org/app.js -o /dev/null
curl -sS -o /dev/null -w '%{http_code}\n' https://remote.example.org/media
```

最後の確認は 404 を期待する。既存 Nginx では同じ専用名に公開 CA の証明書・更新を設定し、その HTTPS server 内で次の location を使う。設定退避、`sudo nginx -t`、許可された時間の reload、既存サイトの再確認を行う。

```nginx
location / {
    access_log off;
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 60s;
}
```

プロキシは Host、Origin、Authorization と WebSocket の Sec-WebSocket-Protocol を保持する。パス・ヘッダーを収集するアクセスログ、デバッグログ、第三者のスクリプト挿入やキャッシュは無効にする。外部から証明書チェーン、名前、有効期限、自動更新を確認する。TLS 検証の無効化は行わない。

## 5. リハーサルと復旧

本番と同じ接続経路で [通し確認](present.md) を行う。外部サーバーを使う場合は、PC を会場回線、スマートフォンを携帯回線に接続した状態でも試せる。静的ファイルの GET 成功だけでは WSS の接続確認にならない。QR で原稿表示、次へ、戻る、点灯維持、通信断と再接続、全失効を試す。共通ノートやプレビューが出ない場合は、PC と Relay の版およびプロキシのサブプロトコル転送を確認する。更新時は発表を終了してから PC と Relay を同一版にそろえ、古いページを閉じて新しい QR で開く。

- **接続待ちが続く場合**　サービス状態、鍵の一致、DNS、公開証明書、外向き WSS の許可、プロキシの Upgrade とヘッダー保持を調べる。管理者に無断で会場制限を変更しない。発表は PC で継続できる。
- **鍵の漏えい**　全 Remote を失効し、Relay を停止。登録鍵を両端で交換し、配信コードの完全性を確認してからサービスと発表を新規起動する。端末の紛失時も失効を行う。

## 6. 更新と切り戻し

Remote を使う場合は発表用 PC と Relay を同じ版にそろえる。[通信仕様 v2](specs/relay.md#接続) では、PC と Relay のどちらか一方だけを v1 から更新すると接続できない。プロキシが経路を限定している場合は `/v2/host/`、`/v2/pair/`、`/v2/phone/` の転送を許可する。公開 URL と登録鍵は引き続き使える。

1. 第2節の展開先と配置先を新しい空のフォルダーに替え、同じ検証と権限設定を行う。例として配置先を `/opt/simpresentary-relay.next` とする。稼働版には上書きしない。現行の設定を安全に退避し、同じファイルシステム内の退避先 `/opt/simpresentary-relay.previous` が未使用であることを確認する。
2. 発表終了後に `sudo systemctl stop simpresentary-relay` を実行する。`sudo mv -T /opt/simpresentary-relay /opt/simpresentary-relay.previous` で旧版を退避し、`sudo mv -T /opt/simpresentary-relay.next /opt/simpresentary-relay` で新しい版を固定の WorkingDirectory に置く。各操作が成功してから進む。
3. `sudo systemctl start simpresentary-relay` 後、第3〜5節の疎通確認と同じ版の PC からの QR・操作確認を行う。転送設定が変わらなければプロキシの reload は不要。
4. 切替失敗時はこのユニットだけを停止する。新しい版が配置済みの場合は未使用の別名に退避し、`sudo mv -T /opt/simpresentary-relay.previous /opt/simpresentary-relay` で旧版を戻す。変更した設定と PC も旧版にそろえ、起動後に再確認する。

撤去は `sudo systemctl disable --now simpresentary-relay`、専用サイト設定の削除・検証・reload、専用 DNS の削除の順。ほかのサイトが使うポートや規則を削除しない。
