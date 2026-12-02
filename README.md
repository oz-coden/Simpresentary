# Simpresentary

**An AI-first, programmable presentation engine.**

**Present beyond slides.**

Simpresentary は、AI と人間が共同で制作できるプレゼンテーション制作・実行基盤です。ページを必須とせず、論理的な状態遷移、同一性を保つオブジェクト、継続するアニメーション、仮想カメラを組み合わせて発表を構成します。従来型のスライド形式も表現対象です。

発表者が説明を続ける間もアニメーションを動かし、状態に対応する原稿をスマートフォンに表示して進行を操作する、といった使い方を目指します。ローカル実行を基本とし、クラウドや特定の AI サービスを必須にしません。

現在は **Phase 0 の設計レビュー段階**です。実行可能な製品、インストール可能な SDK、完成したエディターはまだありません。文書内の API、CLI、ファイル形式は提案であり、利用可能な機能を示すものではありません。

## 設計文書

- [理念と対象範囲](docs/vision.md)
- [アーキテクチャと技術選定](docs/architecture.md)
- [基本仕様の索引](docs/specs/README.md)
- [既存資産の調査と再利用方針](docs/research/reuse-strategy.md)
- [設計判断とレビュー事項](docs/decisions/README.md)
- [開発ロードマップ](docs/roadmap.md)
- [統合検証シナリオ](docs/validation/integration-scenarios.md)
- [Phase 0 の検証結果・限界](docs/validation/phase-0-report.md)

## 開発方針

単一のホスト非依存 Core を発表環境、エディター、CLI、ヘッドレス検証で共有します。論理状態の決定性と描画のピクセル一致は別の保証として扱います。最初に AI/CLI での制作と実際の発表を成立させ、本格的な GUI はその後に整備します。

関連技術の調査対象は [Simpludify](https://github.com/oz-coden/Simpludify) と [Scenistry](https://github.com/oz-coden/Scenistry) です。依存・移植は適合性と保守性に基づいて選択し、共通ライブラリ化を前提としません。

## ライセンス

Simpresentary の公開ライセンスは未決定です。MIT を推奨していますが、正式な採用は設計レビュー事項です。依存物と移植元の権利・表示管理は [再利用方針](docs/research/reuse-strategy.md) を参照してください。
