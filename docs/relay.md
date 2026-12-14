# Remote Relay の導入と更新

PC とスマートフォンが異なる回線から、同じ専用ホスト名の TCP 443 に接続する。PC の画面と制作データはローカルに残る。Relay には公的に信頼される証明書と WebSocket 対応の HTTPS 終端が必要。PC 単独の発表では [通常の起動](present.md)だけでよい。

## 1. 公開先を選ぶ

以下は OCI Compute の Ubuntu、systemd、Node.js 24 または 26、npm、公開名 `remote.example.org` の例。実際の管理下の名前に置き換える。DB、Docker、OCI SDK は不要。Relay はスマートフォンで実行する JavaScript を配信するので、管理者と配信環境を信頼できる専用 origin を選ぶ。[信頼境界と上限](specs/relay.md)を参照。

1. インスタンスの公開 IP、ルート、既存のプロキシと待受を確認する。例は `sudo ss -lntp`、`systemctl status caddy nginx apache2`、`command -v node`、`node -v`。本番サイトの稼働、管理用 SSH の経路と設定バックアップを確認する。既存の 80/443 リスナーを停止したり、別のプロキシを重ねて起動したりしない。
2. DNS に専用 A レコードを追加。IPv6 が疎通する場合だけ AAAA を追加。Cloudflare 利用時はまず DNS only とし、既存のゾーン全体の TLS 設定は変えない。外部から名前解決を確認する。
3. [OCI のセキュリティ規則](https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/securityrules.htm)で対象 VNIC の NSG とサブネットの Security List、OS ファイアウォールを確認する。Caddy の標準構成では公開 TCP 80・443 のみ不足分を追加する。SSH の許可範囲を広げない。8787 は loopback 限定。既存の HTTPS 終端を使う場合はその証明書の更新方法に従う。PC の着信設定変更や電話への CA 追加は不要。

## 2. 同じコミットの配布物を置く

成功した push の Actions から `simpresentary-relay` をダウンロードする。ローカルで作る場合は PC のリポジトリ直下で `npm ci --ignore-scripts` → `npm run pack:relay` → `tar -czf simpresentary-relay.tgz -C dist/relay package.json package-lock.json server.mjs start.mjs public/index.html public/style.css public/present.js`。転送前に SHA-256 を記録し、SSH/SCP でサーバーの一般ユーザーのホームへ送り、照合する。リポジトリ全体、Project、原稿、checkpoint、秘密情報を転送用アーカイブに含めない。

サーバー上で空のディレクトリへ展開し、一般ユーザーで依存を復元する。下記は初回用。更新時は新しい release ディレクトリを使う。

```bash
set -eu
mkdir "$HOME/relay-release"
cd "$HOME/relay-release"
unzip "$HOME/simpresentary-relay.zip"
# 手元で作った場合は上の unzip の代わりに次を実行
# tar -xzf "$HOME/simpresentary-relay.tgz"
npm ci --omit=dev --ignore-scripts
node --input-type=module -e "import './server.mjs'"
sudo install -d -m 755 /opt/simpresentary-relay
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

最後の確認は 404 を期待する。reload で既存 WebSocket が切れる場合があるため、稼働中のサービスと調整する。既存 Nginx では同じ専用名に公開 CA の証明書・更新を設定し、その HTTPS server 内で次の location を使う。設定退避、`sudo nginx -t`、許可された時間の reload、既存サイトの再確認を行う。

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

プロキシは Host、Origin、Authorization を保持する。パス・ヘッダーを収集するアクセスログ、デバッグログ、第三者のスクリプト挿入やキャッシュは無効にする。外部から証明書チェーン、名前、有効期限、自動更新を確認する。TLS 検証の無効化は行わない。

## 5. リハーサルと復旧

[PC 起動](windows.md)後、PC は会場回線、電話は携帯回線で [通し確認](validation/phase-6-device.md)を実施する。静的ファイルの GET 成功だけでは WSS の接続確認にならない。QR で原稿表示、次へ、戻る、点灯維持、通信断と再接続、全失効を試す。更新時は発表を終了してから PC と Relay を同一版にそろえ、古いページを閉じて新しい QR で開く。

- **接続待ちが続く場合**　サービス状態、鍵の一致、DNS、公開証明書、外向き WSS の許可、プロキシの Upgrade とヘッダー保持を調べる。管理者に無断で会場制限を変更しない。発表は PC で継続できる。
- **鍵の漏えい**　全 Remote を失効し、Relay を停止。登録鍵を両端で交換し、配信コードの完全性を確認してからサービスと発表を新規起動する。端末の紛失時も失効を行う。
- **切り戻し**　このユニットだけを停止し、前の release と同じ版の PC へ戻す。撤去は `sudo systemctl disable --now simpresentary-relay`、専用サイト設定の削除・検証・reload、専用 DNS の削除の順。ほかのサイトが使うポートや規則を削除しない。
