# Simpresentary

ブラウザーで図形や文章を動かし、発表者の合図に合わせて説明を進めるプレゼンテーションソフトウェア。Scene ごとに独立したキャンバスとカメラがあり、Step ごとに 1 回のクリックで始める演出をまとめる。PC が進行を確定し、観客用の画面とスマートフォンの原稿を同期する。

![ネットワーク経路の迂回](docs/screenshots/detour.png)

## 最初の発表

Windows または Linux、Node.js 24 / 26 と現行ブラウザーを使用する。リポジトリ直下で次を実行する。

```sh
npm ci
npm run build
npm run present -- --project examples/network
```

端末に出た本人専用 URL を開き、「観客画面を開く」で別ウィンドウを表示する。観客画面だけを投影し、Presenter で「発表開始」を押す。左右キー、PageUp / PageDown または「戻る」「次へ」を使う。最後に「終了」で全端末を切断する。

|Next の回数|表示|確認できる動作|
|---:|---|---|
|0|[タイトル](docs/screenshots/intro.png)|2 経路の前提|
|1|[全体図](docs/screenshots/overview.png)|Scene 2 の初期表示|
|2|[通常](docs/screenshots/normal.png)|上の経路へ 400 ms 間隔でパケットを生成|
|3|[障害](docs/screenshots/failure.png)|障害箇所へカメラを移動、画面固定の説明は維持|
|4|[迂回](docs/screenshots/detour.png)|全体へ戻して下の経路を強調|
|5|[復旧](docs/screenshots/recovery.png)|通常経路へ復帰|
|6|[まとめ](docs/screenshots/summary.png)|Back で復旧後の画面に戻る|

## 編集・検査・画像出力

![Studio で経路図の見出しを編集する画面](docs/screenshots/studio.png)

```sh
npm run cli -- copy --project examples/network --out rehearsal
npm run editor -- --project rehearsal
```

[Studio](docs/editor.md) でシーンを選び、図形をドラッグして配置する。文字はダブルクリックで編集できる。下部の Step を選んで演出を試し、Ctrl+S で保存する。旧グラフ形式は読み込めない。新形式は [単一 JSON](examples/network/project.simpresentary.json) と外部素材で構成する。通常の制作・発表に専用ネイティブ実行ファイルは不要。

```sh
npm run cli -- validate --project rehearsal
npm run preview
npm run setup:browser
npm run cli -- capture --project rehearsal --scene 2 --step 3 --ms 2360 --out detour.png
```

Chromium の追加導入はヘッドレス画像出力とブラウザー試験で使用する。PNG と同名の付随 JSON は新規作成のみ。詳細は [CLI](docs/cli.md) を参照。

## ドキュメント

- [製品方針と実装範囲](docs/scene-step.md) · [データ形式と時間規則](docs/specs/project-format.md) · [保存と復旧](docs/specs/local-io.md)
- [発表と再開](docs/present.md) · [Remote Relay](docs/relay.md) · [Windows](docs/windows.md)
- [構成](docs/architecture.md) · [設計判断](docs/decisions/README.md) · [検証手順](docs/development.md)
