# 経路の変更を説明する

「A から D へ向かう途中、B から先に進めなくなったら？」を扱う短い教材。A–B–D と A–C–D の独立した経路を簡略化している。障害検知や実プロトコルの収束時間はモデル化しない。

![通常経路、障害、迂回、復旧、補足分岐の一覧](routes.png)

## 生成して直す

[Windows の準備](../../docs/windows.md)または Linux でビルド後、リポジトリ直下で実行する。空の作業先を使う。フォントとライセンスも同じ作業先へ保存される。

```sh
mkdir rehearsal
node examples/phase6/create.mjs rehearsal/project.json
node packages/tools/dist/cli.js inspect --project rehearsal/project.json
npm run editor -- --project rehearsal/project.json
```

最初の状態の原稿を変更し、取り消しとやり直しの後、新しい名前 show.json で分割保存して開き直す。見出しを変える場合、付属フォントは部分集合なので不足文字を診断で確認する。AI から変更するなら [ID Patch](../../docs/cli.md)で notes の intro を対象に inspect の projectHash を指定し、dry-run 後に別名保存する。原稿入りのデータを外部に渡す必要はない。

```sh
mkdir rehearsal/images
node packages/tools/dist/cli.js validate --project rehearsal/show.json
node packages/tools/dist/cli.js review --project rehearsal/show.json --plan examples/phase6/plan.json
node packages/tools/dist/cli.js batch --project rehearsal/show.json --plan examples/phase6/plan.json --out rehearsal/images
node packages/tools/dist/cli.js contact-sheet --manifest rehearsal/images/batch.json --out rehearsal/images --columns 3 --rows 5 --tile-width 300
npm run present -- --project rehearsal/show.json
```

## 進行と見どころ

- 発表開始後、次へを2回。routing で通常経路の点が2秒ごとに巡る。開始時刻は最初の進入時。2経路の点を同時に開始し、使う側だけを表示する。ルーターの下を通る瞬間は点が隠れる。
- 次へで failure。B と D を拡大し、赤で使用不能な経路を示す。A とラベルが画面外になる診断は意図どおり。戻ると同じ routing の時間が続く。進み直すと failure は別の訪問になる。
- そのまま次へ、または分岐 detail で図を保ったまま原稿だけ切り替えてから次へ。rerouting で下の経路へ移り、次へで復旧、もう一度でまとめ。分岐 again で routing に再訪する。点は追加生成しない。
- [計画](plan.json)は seed 1、初期変数なし。normal の開始2操作は時刻0。2.5秒の直前側と直後側は同一時刻で steps 2 と 3 を選ぶ。通常の v3 と再訪の v8 を区別する。detail の hint は訪問を保つ原稿イベントで、経路入力から検証する。Presenter の分岐ボタンは遷移候補を扱う。
- 図は [統合試験](../../scripts/phase6-journey.mjs)の原稿編集後に生成した13枚。各画像の SHA-256 と経路は[実行結果](../../docs/validation/phase6/journey.json)を参照。実際の教材では編集ごとに出力先を変え、発表する版を必ず再検証する。
