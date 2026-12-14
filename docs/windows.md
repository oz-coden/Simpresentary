# Windows 11 x64 で発表する

セットアップ後は[経路変更の教材](../examples/phase6/README.md)で通し練習し、[本人 PC・会場の検収票](validation/phase-6-device.md)に結果を記入する。Windows Server CI の成功だけで本番環境を承認しない。

ローカル固定 NTFS にリポジトリを置く。Node.js 24 x64、npm、PowerShell 7、Edge または Chrome を用意する。管理者として発表を実行する必要はない。ネットワーク共有、junction、OneDrive のプレースホルダーは避ける。空白や日本語を含む親フォルダーを使える。以下はリポジトリ直下で実行する。

## 初回と更新時

PowerShell 7.3 以降と認証済み gh では、信頼するチェックアウトで次の一括準備を使える。

```powershell
pwsh -NoProfile -File scripts/setup-windows.ps1
```

既存の配置があれば再取得せず検証する。更新時に版が異なる場合は旧フォルダーを別名で退避する。手動で取得済みなら -OfflineNative を付ける。npm と Chromium の準備には通信が必要な場合がある。対象 HEAD の成功した push、commit、N-API 8、ビルド用 Node、ソースとバイナリの SHA-256 を照合し、[作例](../examples/phase4/README.md)を validate する。Phase 4 は新規保存操作を追加したため Phase 3 バイナリを使い回さない。通常の制作・発表に MSVC は不要。

### 個別に準備する場合

GitHub CLI を使う場合は非公開リポジトリを読めるアカウントでログインしておく。対象コミットの Actions の **push** が成功したことを確認し、信頼するビルドの win32-x64 を取得する。手動の場合は同じ run の artifact を展開して ntfs.node と manifest.json を下記の $native 直下へ置き、gh の行を省く。失敗した run、別の配布元、出所が不明なバイナリは使わない。

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ((node -p "process.platform+'-'+process.arch+'-'+process.versions.node.split('.')[0]") -ne 'win32-x64-24') { throw 'Node.js 24 x64 required' }
npm.cmd ci --ignore-scripts
npx.cmd --no-install playwright install chromium
$head = git rev-parse HEAD
$native = 'packages/tools/native/win32-x64'
$run = gh run list --workflow verify.yml --event push --commit $head --status success --limit 1 --json databaseId --jq '.[0].databaseId'
if (!$run) { throw 'No verified push artifact' }
gh run download $run -n win32-x64 -D $native
$m = Get-Content "$native/manifest.json" -Raw | ConvertFrom-Json
if ($m.commit -ne $head -or $m.binary -ne (Get-FileHash "$native/ntfs.node").Hash -or $m.source -ne (Get-FileHash packages/tools/native/ntfs.cc).Hash) { throw 'native mismatch' }
npm.cmd run build
```

Actionsの保持期限切れや開発時は、Visual Studio 2022 の「C++ によるデスクトップ開発」、MSVC x64、Windows SDK、Git、tar のあるビルド機で gh の取得部分を `pwsh -NoProfile -File scripts/build-windows.ps1` に置き換える。公式 Node headers と node.lib の SHA-256 を公式 SHASUMS256.txt と照合する。生成物二つをセットで扱う。実行時もソースとバイナリの SHA-256 を確認する。manifest 自体は署名ではないため取得元の確認が必要。アドオンがない、壊れている、版が違う場合は io.native で停止する。通常の発表時にコンパイラは不要。

## PC 単独

```powershell
$p = 'examples/phase3/project.json'
npm.cmd run cli -- validate --project $p
npm.cmd run cli -- inspect --project $p
$out = Join-Path $env:TEMP ("発表 " + [guid]::NewGuid() + ".png")
npm.cmd run cli -- render --project $p --out $out
npm.cmd run cli -- preview --project $p
```

Preview のローカル URL を開き、描画確認後に Ctrl+C で止める。正式発表には次を使う。

```powershell
npm.cmd run present -- --project examples/phase3/project.json
```

Win+P で「拡張」を選ぶ。本人専用 URL を開き、素材とフォントの準備完了、原稿、次候補を確認。「観客画面を開く」で独立した画面を開き、必要ならタブを別ウィンドウにして外部ディスプレイへ移動し、表示面をクリックして全画面にする。原稿と QR は手元だけに表示する。「発表開始」、次へ、戻る、分岐、一時停止、再開を確認する。詳細は [共通の操作と障害時の手順](present.md) に従う。

## スマートフォンを使う場合

PC と電話が直接通信できる管理下の Private ネットワークだけで使用する。通常権限の PowerShell で [mkcert](https://github.com/FiloSottile/mkcert) を利用する。以下は発表用の新しい CA を作る例。再実行すると別の CA になる。秘密鍵は保護したフォルダー内に限定する。

```powershell
Get-NetConnectionProfile
Get-NetIPAddress -AddressFamily IPv4 | Format-Table InterfaceAlias,IPAddress
$ip = Read-Host 'PC LAN IPv4'
$tls = Join-Path $env:LOCALAPPDATA ("Simpresentary-" + [guid]::NewGuid())
New-Item -Type Directory -Path $tls | Out-Null
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
icacls.exe $tls /inheritance:r /grant:r ("*" + $sid + ":(OI)(CI)F")
if ($LASTEXITCODE) { throw 'ACL' }
$env:CAROOT = $tls
mkcert -cert-file "$tls/cert.pem" -key-file "$tls/key.pem" $ip
if ($LASTEXITCODE) { throw 'mkcert' }
node -e "const {X509Certificate}=require('node:crypto');for(const name of ['rootCA','cert']){const x=new X509Certificate(require('node:fs').readFileSync(process.env.CAROOT+'/'+name+'.pem'));console.log(name,x.fingerprint256,x.subjectAltName,x.validTo)}"
```

IP SAN と有効期限を確認する。信頼できる経路で **rootCA.pem だけ** を電話へ移して SHA-256 指紋を照合する。端末に CA を登録し、iOS では証明書信頼設定でも完全な信頼を有効化する。Android では CA 証明書のインストールを使う。端末側で信頼できない場合は PC 単独運用に戻す。rootCA-key.pem と key.pem は共有しない。

着信許可が必要なら、管理者 PowerShell で [New-NetFirewallRule](https://learn.microsoft.com/powershell/module/netsecurity/new-netfirewallrule) を使う。既存の広域許可がないこと、node.exe が発表に使うものと同じことを確認する。

```powershell
$pc = Read-Host 'PC LAN IPv4'
$phone = Read-Host 'Phone IPv4'
$rule = New-NetFirewallRule -DisplayName 'Simpresentary rehearsal' -Direction Inbound -Action Allow -Profile Private -Program (Get-Command node.exe).Source -Protocol TCP -LocalAddress $pc -LocalPort 8443 -RemoteAddress $phone
```

元の通常権限のウィンドウで起動する。

```powershell
npm.cmd run present -- --project examples/phase3/project.json --lan $ip --port 8443 --cert "$tls/cert.pem" --key "$tls/key.pem"
```

Remote 接続を押し、90秒以内に電話で QR を一度読み取る。原稿と操作を一緒に確認する。到達しない場合は IP 変更、Private プロファイル、ゲスト Wi-Fi の端末間隔離、VPN、端末のローカルネットワーク許可、証明書を確認する。TLS 警告を無視しない。終了後は管理者側の同じウィンドウで `$rule | Remove-NetFirewallRule` を実行し、不要な CA の信頼を電話から削除する。

## 復旧と実機検収

「復元用に保存」を押し、保存済み表示と端末の Checkpoint 行を確認する。「終了」で停止する。直接 `node packages/tools/present/cli.mjs --project examples/phase3/project.json` を実行した場合も Ctrl+C の保存完了を待つ。端末ごと閉じる、強制終了する操作では保存を期待しない。io.busy や io.replace の場合はファイルを開いたアプリを閉じて再保存する。

```powershell
$cp = Read-Host 'checkpoint.json の絶対パス（引用符なし）'
npm.cmd run present -- --project examples/phase3/project.json --restore $cp
```

- [ ] 本人の Windows 11 PC で新規セットアップし、日本語原稿、PNG、プレビュー、拡大率、拡張画面の全画面化と解除を確認する。
- [ ] 会場 Wi-Fi と電話で CA、IP、QR、縦横表示、長文スクロール、点灯維持、バックグラウンド復帰を確認する。
- [ ] 5状態を進め、分岐、Back、PC と電話の併用、電話の切断と PC 継続、再接続、全 Remote 失効を確認する。
- [ ] 緊急停止、復旧、進行保留解除、保存、終了、Ctrl+C、保存済み地点の再開を試す。再開後は新しい URL、QR を使う。
- [ ] 会場条件で描画間隔・位相差と操作遅延、長時間の資源使用を記録する。回線に問題があれば PC 単独に切り替える。

## GUI での制作

準備完了後、PowerShell で `npm run editor -- --project examples/phase5/project.json` を実行し、本人用 URL を Edge または Chrome で開く。[編集・保存・発表](editor.md)に WSL は不要。Windows Server 2022 CI と Windows 11 本人環境の検収は分ける。
