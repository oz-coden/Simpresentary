# Phase 2 描画設計と依存関係

Status: Implemented — 描画結果を決める規則と、その検証方法をまとめる。

|対象|規則|確認方法|
|---|---|---|
|補間|キー時刻では指定値を返す。区間内のカスタム Bézier は x 座標を 24 回二分探索する。|キーの直前、時刻一致、直後の値を比較する。|
|座標変換|親子の変換を合成し、ワールド座標の図形にカメラを適用する。|カメラ移動時に画面固定のラベルが動かないことを確認する。|
|SVG|許可した静的な要素と属性だけを受け付ける。|外部参照やスクリプトを含む素材が拒否されることを確認する。|
|文字|プロジェクトのフォントと指定した領域を使って配置する。|字形の不足、改行位置、領域からのはみ出しを調べる。|

[内部仕様](../specs/phase-2-implementation.md)・[検証結果](../validation/phase-2-report.md)

## Phase 2 時点の依存関係

追加依存はfontkit 2.0.4（MIT）、Saxes 6.0.0（ISC）、esbuild 0.28.2（MIT）、Playwright 1.57.0（Apache-2.0）、@sparticuz/chromium 143.0.4（MITの包装とChromiumの第三者条件）。package-lockで固定し、installed packageのlicense/noticesを保持する。Chromium等は第三者runtimeで、project自体のライセンス決定とは分離する。

サンプルPNG/SVGはこのサンプルのために作成。Noto Sans CJK JP / Noto Color EmojiはSIL OFL 1.1。source hash・subset corpus・内部family改名は[provenance](../../examples/phase2/font-provenance.json)、完全なfont noticesは[FONT-LICENSE](../../examples/phase2/FONT-LICENSE.txt)に保存する。サンプルsubsetを一般的な日本語coverage保証と扱わない。
