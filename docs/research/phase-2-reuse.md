# Phase 2 再利用・第三者条件

Status: Implemented — 選定したsourceと製品差分の記録。

|出典|参照・移植箇所|Simpresentaryの変更|対応検証|
|---|---|---|---|
|Scenistry `59c3d3c237dc1ecc824952595b5203fee2d87294` `src/model/timeline.ts`|linear/cubic ease・Bézier二分探索|frame timelineを使わず、有理数microsecond sample/life・24回探索・厳密key・固定foldへ新規統合|phase2-core/fixtures|
|同commit `src/model/layer-tree.ts`|affine合成・camera中心規約|World/Screen、Core純粋ResolvedFrame、inverse/hit/clip、group referenceSize|phase2-core/browser oracle|
|同commit `src/model/svg.ts`|Saxes静的allowlist方式|予算・hash trust境界、title/desc、external/active content拒否、Node/browser共有|phase2-io/browser|
|同commit `src/render/frame.ts`|grapheme・日本語禁則・Canvas資源方式|明示project font cmap、rich span、box overflow診断、shared Live/headless|phase2-io/browser|
|同commit `src/render/path-draw.ts` / `src/render/page.ts` / `src/render/review.ts` / `server/render.ts`|path/PNG/review境界の参照|独立の最小Canvas/Preview/CLIと来歴metadataを実装、既存appへの依存は追加しない|browser/CLI|
|Simpludify `805bfd1e653d375c257d85421366d36045a77cce`|Phase 0のgeometry/host境界調査とtreeを再確認|直接移植なし。既存の描画modelを依存関係化しない|Core境界test|

開発者所有sourceを参照し、両既存repositoryへの変更は行っていない。Scenistryの旧loop/frame挙動を現行仕様と誤認せず、Accepted規範fixtureを独立期待値として使う。

追加依存はfontkit 2.0.4（MIT）、Saxes 6.0.0（ISC）、esbuild 0.28.2（MIT）、Playwright 1.57.0（Apache-2.0）、@sparticuz/chromium 143.0.4（MITの包装とChromiumの第三者条件）。package-lockで固定し、installed packageのlicense/noticesを保持する。Chromium等は第三者runtimeで、project自体のライセンス決定とは分離する。

サンプルPNG/SVGはこのサンプルのために作成。Noto Sans CJK JP / Noto Color EmojiはSIL OFL 1.1。source hash・subset corpus・内部family改名は[provenance](../../examples/phase2/font-provenance.json)、完全なfont noticesは[FONT-LICENSE](../../examples/phase2/FONT-LICENSE.txt)に保存する。サンプルsubsetを一般的な日本語coverage保証と扱わない。
