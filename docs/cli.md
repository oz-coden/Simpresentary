# コマンドで資料を扱う

リポジトリのルートで初回に `npm ci`、ソースを取得・更新した後に `npm run build` を実行する。`--project` には資料フォルダー（例 `examples/network`）か、その中の定義ファイル（`examples/network/project.simpresentary.json`）を指定する。

## サンプルをコピーして編集する

```sh
npm run cli -- copy --project examples/network --out rehearsal
npm run editor -- --project rehearsal
```

`copy` は新しいフォルダーに資料を保存する。既存の資料を残すため、未使用の名前を指定する。Studio で変更を保存したら Ctrl+C で終了する。以下はすべてこのコピーを使う。

## 検査と試写

```sh
npm run cli -- validate --project rehearsal
npm run cli -- preview --project rehearsal --port 0
```

`validate` は構造、参照、時刻と外部素材を検査する。画像やフォントがブラウザーで正しく読み込めるかは `preview` で確認する。端末に表示されたローカル URL を自分のブラウザーで開き、試写後に Ctrl+C で終了する。

## 発表する

```sh
npm run present -- --project rehearsal
```

本人専用 URL で Presenter を開き、[観客画面を投影する](present.md)。Relay を使わずに起動する場合は末尾に `--offline` を付ける。

## 閲覧用 HTML を作る

```sh
npm run cli -- handout --project rehearsal --out rehearsal.html
```

ブラウザーの追加インストールなしで [HTML Handout](editor.md#html-handout-を配布する) を新規作成する。既存ファイルは上書きしない。

## 特定の時刻を PNG に書き出す

```sh
npm run setup:browser
npm run cli -- capture --project rehearsal --scene 2 --step 3 --ms 2360 --out detour.png
```

この例では、シーン 2 のステップ 3 が始まってから 2.36 秒後の迂回路を撮影する。

|引数|数え方|省略時|
|---|---|---|
|`--scene`|最初のシーンは 1|1|
|`--step`|初期表示は 0|0|
|`--ms`|ステップ開始からの経過ミリ秒|0|

画像は資料の論理解像度で最大 16 メガピクセル。`detour.png.json` には撮影位置、資料のハッシュ、ブラウザーのバージョンや実行環境が記録される。記録上の `scene` は 0 始まりなので、この例では 1 になる。

PNG と記録用 JSON のどちらも上書きできない。導入済みの Chromium を使う場合は、`npm run setup:browser` の代わりに環境変数 `SIMPRESENTARY_CHROMIUM` で実行ファイルを指定する。
