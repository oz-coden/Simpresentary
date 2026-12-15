# Simpresentary

**An AI-first, programmable presentation engine.**

**Present beyond slides.**

Simpresentary は、開発者自身が利用する非公開のプレゼンテーション制作・実行基盤です。ページを必須とせず、状態遷移、同一性を保つオブジェクト、継続アニメーション、仮想カメラを組み合わせて発表を構成します。従来型のページ表現も可能にします。

AIによる制作・部分編集・検証と、人間によるGUI編集を共通のデータで扱います。発表中はPCのPresenterと、**原稿表示とリモコンを統合したRemote**を使い、Audienceには発表内容だけを表示します。基本動作に特定クラウドやAIサービスを必要としません。

Phase 0〜3は[独立監査と正式受け入れ](https://github.com/oz-coden/Simpresentary/pull/3#issuecomment-7672478346)を完了しました。[Phase 4 正式完了](https://github.com/oz-coden/Simpresentary/pull/4#issuecomment-7675468100)により全55条件が正式受入済みです。[Phase 5 正式完了](https://github.com/oz-coden/Simpresentary/pull/5#issuecomment-7695966772)で全67条件を受け入れました。[Phase 6 正式完了](https://github.com/oz-coden/Simpresentary/pull/6#issuecomment-7703205714)で当初の全74条件を受け入れました。Remote の現行接続方式は [Relay 仕様](docs/specs/relay.md)を参照してください。

## 発表する

Windows 11・Linux 共通で Node.js 24 または 26 と npm、最新の Edge または Chrome を用意します。[Windows の操作と復旧](docs/windows.md)も参照してください。

```bash
npm ci
npm run build
npm run present -- --project examples/phase3
```

端末に表示される本人専用リンクを開き、Presenter の「観客画面を開く」から Audience を外部画面へ移します。原稿と素材を確認して「発表開始」を押します。スマートフォンを使う場合は [Remote Relay の設置](docs/relay.md)と [PC の設定](docs/present.md)を済ませ、Presenter のQRを読み取ります。両端末から HTTPS/WSS で接続します。Relay 停止時も PC だけで進行できます。

[日本語の発表例](examples/phase3/README.md) · [通信と役割](docs/specs/phase-3-session.md) · [検証結果と制約](docs/validation/phase-3-report.md)

## 制作から本番まで通して試す

[経路変更の作例](examples/phase6/README.md)で、AI・CLI での生成から Studio での編集、Capture、分岐を含む正式発表まで試せます。実際の会場では、先に [Windows 11・実機検収票](docs/validation/phase-6-device.md)で PC 単独とスマートフォン併用を別々に確認してください。

[統合結果と制約](docs/validation/phase-6-report.md) · [全74条件の自己評価](docs/validation/phase6/acceptance.json)

## GUI で制作する

[Windows の準備](docs/windows.md)または Linux でビルド後、`npm run editor -- --project examples/phase5` を実行して端末の本人専用リンクを開きます。

[操作手順](docs/editor.md) · [スタックのしくみ](examples/phase5/README.md) · [検証記録](docs/validation/phase-5-report.md)

![Studio で見出しを編集](docs/validation/phase5/workspace.png)

## プロジェクトを持ち運ぶ

1 つのフォルダーが 1 つのプロジェクトです。`project.simpresentary.json` に定義、`assets/` に SHA-256 で命名した素材を保存します。原稿を含むため保管・共有先に注意してください。Studio は初回だけ保存先を選び、以後は Ctrl+S で上書きします。別プロジェクトにする場合は Ctrl+Shift+S を使います。Git には定義、必要な素材とライセンスを含め、作業用の一時ファイルやバックアップは含めません。[形式と保存手順](docs/specs/project-format.md) · [ファイルの安全性](docs/specs/local-io.md)

## AI・CLIで制作する

[制作ガイド](docs/authoring/README.md) · [CLIリファレンス](docs/cli.md) · [FIFOの作例](examples/phase4/README.md) · [検証記録](docs/validation/phase-4-report.md)

Windows の初期設定または Linux のビルド後、次の操作で通常の Project を作成し、代表経路の画像を確認できます。出力先には新しい名前を指定してください。

```sh
mkdir work
node packages/tools/dist/cli.js init --out work/talk --title キューの仕組み
npm run setup:browser
node packages/tools/dist/cli.js batch --project examples/phase4 --plan examples/phase4/plan.json --out work
node packages/tools/dist/cli.js contact-sheet --manifest work/batch.json --out work --rows 2
```

![FIFOの操作とカメラ移動](docs/validation/phase4/after/sheet-01.png)

## 開発・検証

Node.js 24 / 26（CI では 24.22.3 と 26.x）、npm、Python 3を使用します。

```bash
npm ci
npm run check
npm run example
```

private npm workspacesは`core`、`project`、`browser`、`tools`です。[開発手順](docs/development.md)、[CLI](docs/cli.md)、[動くサンプル](examples/phase2/README.md)を参照してください。

```bash
npm run build
npm run setup:browser
npm run test:browser
npm run preview
npm run cli -- render --project examples/phase2 --time-us 750000 --out /tmp/network.png
```

画像出力と描画試験では Playwright の Chromium を使用します。取得できない環境では、信頼できる Chromium 系ブラウザーの実行パスを環境変数 `SIMPRESENTARY_CHROMIUM` で指定できます。

## 設計文書

- [理念](docs/vision.md)・[アーキテクチャ](docs/architecture.md)
- [仕様索引](docs/specs/README.md)・[確定したADR](docs/decisions/README.md)
- [合成仕様](docs/specs/animation.md)・[履歴復元の三つの責務](docs/specs/history-restoration.md)
- [発表環境と原稿付きRemote](docs/specs/session.md)
- [再利用方針](docs/research/reuse-strategy.md)・[ロードマップ](docs/roadmap.md)
- [受け入れシナリオ](docs/validation/integration-scenarios.md)
- [現在のPhase 0報告](docs/validation/phase-0-report.md)・[設計レビュー記録](docs/validation/design-review.md)

## 開発方針

ホスト非依存Coreを発表・編集・CLI・ヘッドレス検証で共有します。論理状態の決定性とピクセル一致を分けます。Backは訪問履歴の論理復元、animation時間選択、表示演出を分離し、Session scopeは既定continueです。合成はReplace/Add/Multiplyを扱います。

AI/CLI と GUI で共通の Project を制作し、既存の発表環境で使用できます。公開SDK、外部互換性保証、製品化のための工程は要求しません。HTML/PDF/ZIP、npm/OSS公開、プロジェクト自体のライセンスは未決定・現在の要求外です。

[Simpludify](https://github.com/oz-coden/Simpludify)・[Scenistry](https://github.com/oz-coden/Scenistry)の開発者所有コードは自由に利用・移植・改変できます。方式は技術的合理性で選び、第三者依存・フォント・素材の利用条件は個別に扱います。

初回監査FAILの解除は独立再監査で判断します。[修正・再検証記録](docs/validation/phase-2-fixes-report.md)に入力検証、停止・復旧、再現方法をまとめています。`npm run test:phase2-independent`で保存した監査runnerの回帰を再実行できます。

[残存3指摘の対応・再現手順](docs/validation/phase-2-residual-report.md)に、path bounds・SVG参照・救済仕様追補と自己検証範囲を記録します。独立監査の承認は別に必要です。
