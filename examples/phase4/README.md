# キューの仕組み

[制作ガイド](../../docs/authoring/README.md) · [作例](project.simpresentary.json) · [生成元](create.ts) · [撮影計画](plan.json) · [修正](fix.json)

ビルド済みのリポジトリ直下で次を実行する。

```sh
npm run setup:browser
node packages/tools/dist/cli.js validate --project examples/phase4
npm run present -- --project examples/phase4
```

「発表開始」→ Next で右から C を追加。quiz を選ぶと取り出す順を問いかける。Next で A を取り出し、次の Next でまとめる。PC の戻る演出を Custom · glide にして pop から戻るとカメラが以前の位置へ動く。緑の点は時間の経過を表す。Remote は [安全な接続手順](../../docs/present.md) を参照する。

![導入、移動途中、追加、クイズ](../../docs/validation/phase4/after/sheet-01.png)
![異なる訪問、Back途中、まとめ](../../docs/validation/phase4/after/sheet-02.png)

`node examples/phase4/create.ts work/new` は最終版、末尾に --draft を加えると修正前を生成する。両者を混ぜない。[canary](canary/project.simpresentary.json) は視覚診断のために故意に文字を重ね、枠を小さくしている。静的な例は CLI の init で生成できる。

Queue Sans は Noto Sans CJK JP Regular の一部を切り出し、改名した OTF。欧文、仮名、作例用の漢字を含む。元の著作権表示と SIL Open Font License は [FONT-LICENSE.txt](FONT-LICENSE.txt) に収録。
