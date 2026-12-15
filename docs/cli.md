# CLI

リポジトリ直下で npm ci と npm run build を実行してから使う。--project はバンドルディレクトリまたは目録ファイルを指定する。

```sh
npm run cli -- validate --project examples/network
npm run cli -- copy --project examples/network --out demo
npm run cli -- handout --project demo --out demo.html
npm run cli -- preview --project demo --port 0
npm run setup:browser
npm run cli -- capture --project demo --scene 2 --step 1 --ms 2360 --out normal.png
```

preview は端末にローカル URL を表示する。自分専用の試写環境として使い、Ctrl+C で終了する。validate は構造・参照・時刻と外部素材を検査し、ブラウザーでのデコードは試写時に行う。copy は新規ディレクトリに保存する。

capture の Scene は 1 始まり、Step は初期表示の 0 始まり。--ms は当該 Step 開始からの経過ミリ秒。省略時は Scene 1、Step 0、0 ms。論理解像度で最大 16 MP。出力ファイルと .png.json の上書きを拒む。付随 JSON に記録する scene は内部の 0 始まり。別途インストール済みの Chromium を使うときは SIMPRESENTARY_CHROMIUM で実行ファイルを指定する。

handout は [閲覧用 HTML](editor.md) を新規作成する。既存ファイルは上書きしない。生成に追加のブラウザーは不要。
