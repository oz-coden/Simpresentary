# Simpresentary

**An AI-first, programmable presentation engine.**

**Present beyond slides.**

Simpresentary は、開発者自身が利用する非公開のプレゼンテーション制作・実行基盤です。ページを必須とせず、状態遷移、同一性を保つオブジェクト、継続アニメーション、仮想カメラを組み合わせて発表を構成します。従来型のページ表現も可能にします。

AIによる制作・部分編集・検証と、人間によるGUI編集を共通のデータで扱います。発表中はPCのPresenterと、**原稿表示とリモコンを統合したRemote**を使い、Audienceには発表内容だけを表示します。基本動作に特定クラウドやAIサービスを必要としません。

Phase 1は独立監査PASS・mainマージ済み。現在は **Phase 2の第2回独立監査残存3指摘へ対応し、最終独立差分再確認待ち**です。共通のCanvas経路でLive Previewとheadless PNGを生成します。[実装・検証報告](docs/validation/phase-2-report.md)に確認範囲と制約を記録しています。

## 開発・検証

Node.js 24系（CI: 24.22.3）、npm、Python 3を使用します。

```bash
npm ci --ignore-scripts
npm run check
npm run example
```

private npm workspacesは`core`、`project`、`browser`、`tools`です。[開発手順](docs/development.md)、[CLI](docs/cli.md)、[動くサンプル](examples/phase2/README.md)を参照してください。

```bash
npm run build
npm run test:browser
npm run preview
npm run cli -- render --project examples/phase2/project.json --time-us 750000 --out /tmp/network.png
```

Linux x64/arm64の固定Chromiumをnpm lockで取得します。Node IOの安全なファイル解決にはLinuxのdirectory fdを使用します。詳細は開発手順を参照してください。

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

GUI完成前にAI/CLIで制作し実際の発表に使えることを優先します。公開SDK、外部互換性保証、製品化のための工程は要求しません。HTML/PDF/ZIP、npm/OSS公開、プロジェクト自体のライセンスは未決定・現在の要求外です。

[Simpludify](https://github.com/oz-coden/Simpludify)・[Scenistry](https://github.com/oz-coden/Scenistry)の開発者所有コードは自由に利用・移植・改変できます。方式は技術的合理性で選び、第三者依存・フォント・素材の利用条件は個別に扱います。

初回監査FAILの解除は独立再監査で判断します。[修正・再検証記録](docs/validation/phase-2-fixes-report.md)に入力検証、停止・復旧、再現方法をまとめています。`npm run test:phase2-independent`で保存した監査runnerの回帰を再実行できます。

[残存3指摘の対応・再現手順](docs/validation/phase-2-residual-report.md)に、path bounds・SVG参照・救済仕様追補と自己検証範囲を記録します。独立監査の承認は別に必要です。
