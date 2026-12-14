# Windows 11 x64 で発表する

セットアップ後は[経路変更の教材](../examples/phase6/README.md)で通し練習し、[本人 PC・会場の検収票](validation/phase-6-device.md)に結果を記入する。Windows Server CI の成功だけで本番環境を承認しない。

ローカル固定 NTFS にリポジトリを置く。Node.js 24 / 26 x64、Git、npm、PowerShell 7.3 以降、Edge または Chrome を用意する。管理者として発表を実行する必要はない。ネットワーク共有、junction、OneDrive のプレースホルダーは避ける。空白や日本語を含む親フォルダーを使える。以下はリポジトリ直下で実行する。

## 初回と更新時

### GitHub CLI を使わず準備する

1. Git で取得したリポジトリ直下で `git rev-parse HEAD` を実行する。ブラウザーで [Actions](https://github.com/oz-coden/Simpresentary/actions/workflows/verify.yml) にログインし、そのコミットの成功した **push** 実行を開く。PR 検証では仮マージが使われるため区別する。
2. Artifacts の **win32-x64** をダウンロードする。表示された ZIP の SHA-256 と下記の出力を照合してからセットアップする。旧版の配置がある場合は `packages/tools/native/win32-x64` をリポジトリ外へ退避する。

```powershell
$zip = Join-Path $HOME 'Downloads/win32-x64.zip'
Get-FileHash -LiteralPath $zip -Algorithm SHA256
pwsh -NoProfile -File scripts/setup-windows.ps1 -NativeZip $zip
```

スクリプトは ZIP 内の ntfs.node と manifest.json、HEAD、Node-API 8、ビルド版、ソースとバイナリの SHA-256 を確認する。Node 26 でもビルド用ヘッダーの版は 24.22.3 のまま。検証済みの配置があれば `-OfflineNative` で再利用する。認証済み gh がある場合は引数なしで自動取得もできる。npm とブラウザーの初回取得には通信が必要。

### Playwright のダウンロードが止まる場合

固定したローカル CLI を直接使い、必要な Chromium 本体だけを要求する。ダウンロード時の無通信タイムアウトは120秒に設定する。Node 26 環境で Chromium が未導入の場合、取得処理だけに公式配布の一時的な Node 24.22.3 を使用する。SHA-256 を公式 SHASUMS256.txt と照合し、処理後に削除する。PATH を変更せず、起動確認・描画・製品実行にはその PC の Node 26 を使う。ダウンロード障害があっても、依存導入・ビルド・inspect まで成功していれば通常のブラウザーによる発表は可能。初回からダウンロードを省く場合は上のコマンドに `-SkipBrowser` を追加する。validate、PNG、Capture、ブラウザー試験には Chromium が必要。

```powershell
$env:PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT = '180000'
pwsh -NoProfile -File scripts/setup-browser.ps1
```

[公式のプロキシ・証明書設定](https://playwright.dev/docs/browsers)に従い、必要な環境だけ `HTTPS_PROXY` と管理者指定の `NODE_EXTRA_CA_CERTS` を設定する。証明書検証を無効にしない。ダウンロードが許可されない場合は、既にインストール済みの信頼できるブラウザーで試せる。以下は Edge の例。実際のパスに合わせる。

```powershell
$env:SIMPRESENTARY_CHROMIUM = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
if (!(Test-Path -LiteralPath $env:SIMPRESENTARY_CHROMIUM)) { throw 'Check Edge path' }
pwsh -NoProfile -File scripts/setup-browser.ps1
```

別の PowerShell で描画する場合も変数を設定する。固定ブラウザーとの画素一致は保証されない。標準に戻すときは `Remove-Item Env:SIMPRESENTARY_CHROMIUM` を実行する。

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

先に [Relay を設置](relay.md)して PC と同じ版を使う。専用の PowerShell で URL を実際の HTTPS origin に置き換え、登録鍵をマスク入力する。PC の着信許可、同一 LAN、スマートフォンへの証明書追加は不要。

```powershell
$env:SIMPRESENTARY_RELAY = 'https://remote.example.org'
$env:SIMPRESENTARY_RELAY_KEY = Read-Host 'Relay 登録鍵' -MaskInput
try {
  npm.cmd run present -- --project examples/phase3/project.json
} finally {
  Remove-Item Env:SIMPRESENTARY_RELAY, Env:SIMPRESENTARY_RELAY_KEY -ErrorAction SilentlyContinue
}
```

Studio から使う場合は起動行を `npm.cmd run editor -- --project examples/phase5/project.json` に変更する。Presenter の「Remote 接続」で QR を読み、原稿と操作を確認する。[失効・再接続・障害対応](present.md)を参照。

## 復旧と実機検収

「復元用に保存」を押し、保存済み表示と端末の Checkpoint 行を確認する。「終了」で停止する。直接 `node packages/tools/present/cli.mjs --project examples/phase3/project.json` を実行した場合も Ctrl+C の保存完了を待つ。端末ごと閉じる、強制終了する操作では保存を期待しない。io.busy や io.replace の場合はファイルを開いたアプリを閉じて再保存する。

```powershell
$cp = Read-Host 'checkpoint.json の絶対パス（引用符なし）'
npm.cmd run present -- --project examples/phase3/project.json --restore $cp
```

- [ ] 本人の Windows 11 PC で新規セットアップし、日本語原稿、PNG、プレビュー、拡大率、拡張画面の全画面化と解除を確認する。
- [ ] 会場回線と携帯回線で HTTPS/WSS、QR、縦横表示、長文スクロール、点灯維持、バックグラウンド復帰を確認する。
- [ ] 5状態を進め、分岐、Back、PC と電話の併用、電話の切断と PC 継続、再接続、全 Remote 失効を確認する。
- [ ] 緊急停止、復旧、進行保留解除、保存、終了、Ctrl+C、保存済み地点の再開を試す。再開後は新しい URL、QR を使う。
- [ ] 会場条件で描画間隔・位相差と操作遅延、長時間の資源使用を記録する。回線に問題があれば PC 単独に切り替える。

## GUI での制作

準備完了後、PowerShell で `npm run editor -- --project examples/phase5/project.json` を実行し、本人用 URL を Edge または Chrome で開く。[編集・保存・発表](editor.md)に WSL は不要。Windows Server 2022 CI と Windows 11 本人環境の検収は分ける。
