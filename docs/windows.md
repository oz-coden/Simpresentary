# Windows 11 で発表する

Node.js 24 または 26、npm、最新の Edge または Chrome を用意する。自分のアカウントだけで使うローカルフォルダーにリポジトリを置き、通常権限の PowerShell を開く。Smart App Control はそのまま使用する。PowerShell が npm.ps1 の実行を制限している場合も npm.cmd を使える。

## 初回と更新時

リポジトリ直下で実行する。初回の依存取得には通信が必要。ビルド後の PC 単独発表はオフラインでも利用できる。

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run present -- --project examples/phase3
```

Win+P で「拡張」を選ぶ。本人専用 URL を開き、素材とフォントの準備完了、原稿、次候補を確認。「観客画面を開く」で独立した画面を開き、必要ならタブを別ウィンドウにして外部ディスプレイへ移動し、表示面をクリックして全画面にする。原稿と QR は手元だけに表示する。「発表開始」、次へ、戻る、分岐、一時停止、再開を確認する。詳細は [共通の操作と障害時の手順](present.md) に従う。

## スマートフォンを使う場合

先に [Relay を設置](relay.md)して PC と同じ版を使う。登録鍵のマスク入力に対応する PowerShell 7.1 以降で URL を実際の HTTPS origin に置き換え、登録鍵をマスク入力する。PC の着信許可、同一 LAN、スマートフォンへの証明書追加は不要。

```powershell
$env:SIMPRESENTARY_RELAY = 'https://remote.example.org'
$env:SIMPRESENTARY_RELAY_KEY = Read-Host 'Relay 登録鍵' -MaskInput
try {
  npm.cmd run present -- --project examples/phase3
} finally {
  Remove-Item Env:SIMPRESENTARY_RELAY, Env:SIMPRESENTARY_RELAY_KEY -ErrorAction SilentlyContinue
}
```

Studio から使う場合は起動行を `npm.cmd run editor -- --project examples/phase5` に変更する。Presenter の「Remote 接続」で QR を読み、原稿と操作を確認する。[失効・再接続・障害対応](present.md)を参照。

## 復旧と実機検収

「復元用に保存」を押し、保存済み表示と端末の Checkpoint 行を確認する。「終了」で停止する。直接 `node packages/tools/present/cli.mjs --project examples/phase3` を実行した場合も Ctrl+C の保存完了を待つ。端末ごと閉じる、強制終了する操作では保存を期待しない。EBUSY、EPERM、EACCES の場合はファイルを開いたアプリと保存先のアクセス権を確認し、再保存する。

```powershell
$cp = Read-Host 'checkpoint.json の絶対パス（引用符なし）'
npm.cmd run present -- --project examples/phase3 --restore $cp
```

- [ ] 本人の Windows 11 PC で新規セットアップし、日本語原稿、PNG、プレビュー、拡大率、拡張画面の全画面化と解除を確認する。
- [ ] 会場回線と携帯回線で HTTPS/WSS、QR、縦横表示、長文スクロール、点灯維持、バックグラウンド復帰を確認する。
- [ ] 5状態を進め、分岐、Back、PC と電話の併用、電話の切断と PC 継続、再接続、全 Remote 失効を確認する。
- [ ] 緊急停止、復旧、進行保留解除、保存、終了、Ctrl+C、保存済み地点の再開を試す。再開後は新しい URL、QR を使う。
- [ ] 会場条件で描画間隔・位相差と操作遅延、長時間の資源使用を記録する。回線に問題があれば PC 単独に切り替える。

## GUI での制作

準備完了後、PowerShell で `npm run editor -- --project examples/phase5` を実行し、本人用 URL を Edge または Chrome で開く。[編集・保存・発表](editor.md)に WSL は不要。Windows Server 2022 CI と Windows 11 本人環境の検収は分ける。

## 追加の描画機能

PNG、Studio の Capture、CLI の validate など実描画を伴う操作に限り、事前に `npm.cmd run setup:browser` を実行する。取得できない場合は、既存の Edge を指定できる。実際のインストール先に合わせる。

```powershell
$env:SIMPRESENTARY_CHROMIUM = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
npm.cmd run cli -- validate --project examples/phase3
```

ファイルが読めない場合は端末のエラーコードとパスを確認する。同期中のファイルやリンクを避け、バンドル全体をローカルにコピーする。管理者権限やセキュリティ設定の変更は不要。[実機検収票](validation/phase-6-device.md)
