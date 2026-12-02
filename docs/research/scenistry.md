# Scenistry コード調査

本書の固定SHA・実装事実・初回検証範囲は維持する。設計への含意は初回調査時の評価で、現行仕様/再利用の自由度は [採用ADR](../decisions/README.md) と [現行再利用方針](reuse-strategy.md) を優先する。

## 調査入力

main のコミット `59c3d3c237dc1ecc824952595b5203fee2d87294`、package version 0.4.0。全ツリー列挙後、実装・テスト・設定等85テキストファイルを取得し blob SHA を照合した。以下は確認事実であり提案仕様ではない。

基点: [固定コミット](https://github.com/oz-coden/Scenistry/tree/59c3d3c237dc1ecc824952595b5203fee2d87294)。取得一覧は [manifest](source-manifest.json)。

|領域|ソース・シンボル|実装の実態・制約|既存テストの根拠|
|---|---|---|---|
|形式と型|src/model/schema.ts: projectSchema/Project/Scene/Layer、project.ts: validateProject/parseProject/serializeProject|TypeBoxからStatic型、Ajv構造検証と独自意味検証。schemaVersion=1、composition/fpsと有限Scene列|tests/model.test.ts, composition.test.ts|
|Schema整合|scripts/schema.ts|project/patch/bundle/preset schemaを同じ型源から生成、--checkでJSON差分検出。生成JSONの全取得・再生成は今回未実施|package.json: schema:check、CI check|
|外部素材|src/model/bundle.ts: prepareBundle/hydrateBundle、server/bundle.ts: readBundle/writeBundle/atomicOutput|単一JSONはbase64/inline SVG、外部形式はSHA-256 assets・サイズ・digest manifest。hydrate後は内包形式。directory bundleでありZIPそのものではない|workflow.test.ts, project-files.test.ts|
|安全IO|server/project-files.ts, server/bundle.ts|選択folder capability、realpath/lstat/NOFOLLOW、サイズ・inode、Linux directory fd pin。OS分岐あり|project-files.test.ts: traversal/link/folder差替え/書込失敗|
|レイヤー/親子|src/model/layer-tree.ts: groupChildren/evaluateLayerTree/layerMatrix/multiply/inverseMatrix/matrixBounds|flat ID/parentId。兄弟配列順、opacity乗算、group reference寸法に対する拡縮。validatorは循環・別Scene親・16階層超拒否。inverseMatrix単独には特異行列検査なし|composition.test.ts, production-motion.test.ts|
|補間|src/model/timeline.ts: evaluateTrack/evaluateAnimation/ease|frame直接評価、左key easing。custom Bézierはxを24回二分探索、制御点全て[0,1]|model.test.ts: 非連続フレーム評価、production-motion.test.ts|
|ループ|timeline.ts: repeatBounds/evaluateAnimation、schema.ts: Repeat|count/untilFrame/gapFrames/phaseFrames、normal/reverse/alternate、finish hold/base。周期last-first+1、終了stop-1。count省略でも有限Scene/outFrameに制限|production-motion.test.ts: 境界・位相・逆順評価|
|Camera/座標|layer-tree.ts: cameraMatrix/makeNode、src/authoring/sdk.ts: cameraForRegion|中心x/yとzoom track。screenSpace/overlay rootはcamera非適用、子は親変換継承。カメラ回転なし|production-motion.test.ts: camera/group/HUD/overlay|
|テキスト|src/render/frame.ts: wrapLines/textLayout/textInkBounds、model/rich-text.ts|measureText、改行/禁則/shrink/grow/clip、部分書式・背景・stroke。UTF-16 spanのgrapheme境界検証。Intl.Segmenter/フォント環境差あり|composition.test.ts、ブラウザcomposition.spec.ts|
|Canvas描画|frame.ts: prepareAssets/prepareFonts/paintSceneLayer/drawFrame、render/path-draw.ts|HTMLImageElement/document.fonts/Path2D等。rectangle/ellipse/text/image/svg/group。線・矢印はhelper。汎用数式/表/HTMLの専用モデルなし|production-motion.spec.ts, composition.spec.ts（未実行）|
|SVG|src/model/svg.ts: validateSvg/drawableSvgPaths|saxes allowlist、script/foreignObject/DOCTYPE/処理命令/外部参照拒否、数/深さ上限。path抽出は直下単一輪郭等に限定|model.test.ts, production-motion.test.ts|
|GUI|src/editor/App.tsx, Stage.tsx, Timeline.tsx, Inspector.tsx, MotionPanel.tsx, Outline.tsx|React/Vite。モデル・描画・編集helper共有。App約62KBにUI/履歴/操作が集中|editor.spec.ts, productivity.spec.ts, composition.spec.ts|
|Undo/Redo|App.tsx: History/undo/redo、historyLimit=80|past/current/futureのProject snapshot。編集でfuture破棄。実行状態復元・分散履歴ではない|editor.spec.ts, composition.spec.ts|
|Patch/command|src/authoring/patch.ts: patchSchema/applyPatch、edit-commands.ts/groups.ts|sceneId/layerId操作、順次適用、結果validate、入力不変、replaceはID維持。set-keys時のloop置換等を継承前に吟味|authoring.test.ts, composition.test.ts|
|SDK/preset|authoring/sdk.ts: text/card/grid/arrow/cameraForRegion、motion.ts/animation-preset.ts|普通のv1 JSONにbake。fps変換/relative placement。root private、独立公開npm SDK exportsなし|authoring.test.ts, composition.test.ts|
|CLI/画像|server/author-cli.ts/render-page.ts、src/render/page.ts|patch --dry-run、inspect、frames、sheet。Playwrightのlocal render pageで画像生成。timeは秒→frame|authoring.test.ts, authoring.spec.ts, workflow.test.ts|
|視覚検査|src/render/review.ts: inspectLayout/sampleLayer/planContactSheet/contactSheet、server/audit.ts|offscreen/clipped/overlap/禁則/safe-zone等。キー・周期境界・中点の有限サンプル。全時刻/全経路の証明ではない。warnings/omittedを返す|authoring.spec.ts, production-motion.spec.ts（未実行）|

## 依存・権利

package はprivate、Node >=24。runtimeにTypeBox/Ajv/fflate/saxes/React/React DOM/lucide-react、Noto Sans/Serif JPのfontsource。開発時にVite/TypeScript/Biome/Playwright/pngjs等。package/lockfileを取得した。ルートLICENSEとpackage license宣言はツリーにない。

所有者作成コードについて利用・移植の明示許可があるため、licenseファイル不存在を停止理由にはしない。第三者ライブラリ・フォント・アイコン・素材には各条件が適用される。Simpresentaryの公開license確定とは別問題である。

## 設計への含意

直接評価関数、行列、schema生成、ID編集、Canvas文字評価と検査は有力。一方、有限動画、音声同期、Scene所属、巨大Appの前提を全体依存で引き継がない。持続object、連続時間、state machine、非公開原稿、同期は新規設計する。

`+1`/`stop-1`/`%` は離散フレームの仕様。frameを単純にmsへ換えると端点・負位相・終了値が変わるため、テストを伴う改修とする。
