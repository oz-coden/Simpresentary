# Contributor instructions

- [製品方針](docs/scene-step.md)、[実行仕様](docs/specs/project-format.md)、[構成](docs/architecture.md)、[検証手順](docs/development.md) を基準にする。日本語文書と英語識別子を用いる。旧グラフ版の監査結果は当時の記録として保持する。
- 進行は Scene と Step の定義順。Core は DOM、Node、実時計、通信、暗黙乱数に依存しない。任意時刻の表示を直前の描画に依存させない。有限演出の途中スキップ、Back、クローンの寿命境界を検査する。
- Studio、CLI、Presenter、Audience は同じ検証・時刻評価・Canvas を使う。制作データからコードを実行しない。単一 JSON と外部素材、上書き競合・バックアップ・下書き復旧を維持する。
- PC のみが進行を確定する。原稿、資格情報、非公開ファイルを Audience や成果画像に含めない。Relay は [通信仕様](docs/specs/relay.md) に従い、認証・暗号化・失効・切断時の PC 単独動作を試験する。
- 変更時は npm ci、npm run check、npm run example と関連する browser / session 試験を実行する。schema 更新は build 後に node scripts/schema.mjs で反映する。検証環境と未確認事項を明示する。
- PR ブランチは期待する SHA を確認して更新し、force や自動マージを行わない。ライセンスと公開の判断は別途扱う。
