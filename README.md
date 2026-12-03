# Simpresentary

**An AI-first, programmable presentation engine.**

**Present beyond slides.**

Simpresentary は、開発者自身が利用する非公開のプレゼンテーション制作・実行基盤です。ページを必須とせず、状態遷移、同一性を保つオブジェクト、継続アニメーション、仮想カメラを組み合わせて発表を構成します。従来型のページ表現も可能にします。

AIによる制作・部分編集・検証と、人間によるGUI編集を共通のデータで扱います。発表中はPCのPresenterと、**原稿表示とリモコンを統合したRemote**を使い、Audienceには発表内容だけを表示します。基本動作に特定クラウドやAIサービスを必要としません。

現在は **Phase 1のCore・最小project基盤を実装し、独立レビュー待ち**です。整数論理時刻、状態遷移、snapshot/Back/Replay、animation時間契約、schema/ID Patchをヘッドレスで実行できます。描画と発表用Webアプリは後続phaseです。

## 開発・検証

Node.js 24系（CI: 24.22.3）、npm、Python 3を使用します。

```bash
npm ci --ignore-scripts
npm run check
npm run example
```

private npm workspacesは`packages/core`と`packages/project`の二つです。[開発手順・内部API](docs/development.md)、[Phase 1受け入れ検証](docs/validation/phase-1-report.md)、[Phase 2引継ぎ](docs/validation/phase-2-handoff.md)を参照してください。`example`は描画なしでnext/Back/Replayを実行します。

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
