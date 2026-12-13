# 描画方式の比較と選定

以下は既存コードとAPI特性からの設計評価であり、Simpresentaryの性能測定値ではない。

|方式|文字/複雑レイアウト|interaction/アクセシビリティ|性能/再現性|export/既存資産|判断|
|---|---|---|---|---|---|
|Canvas 2D|measureText/改行等が必要、複雑数式は事前SVG化|hit test/意味DOMを補う必要|図形・画像で十分な候補、font/OS差あり|Scenistryのlayout/renderer/inspectとPNG生成が適合|基本renderer|
|DOM/CSS|ブラウザlayout、選択・数式libraryに強い|native UIに強い|layout/font/zoom差、frame評価と混在が複雑|HTMLは自然、canvas静止画化との一貫性に追加作業|UI・意味表現に使用|
|SVG|vector/text/path、文字の組版は別問題|DOM target/labelを持てる|多数nodeで負荷、font環境差|静的vector良好、Scenistry素材利用可|安全なasset候補|
|PixiJS/WebGL|font/文字組版の方式選定が必要|独自hit test、DOM補助必要|大量sprite等に有利な候補、GPU差|Simpludify Hostは存在するがScene結合、静止画経路追加|初期非採用、実測で再評価|
|Canvas + DOM意味層|Canvasの表示とDOMの意味を対応|keyboard/読み上げ/選択UIを補完|二重layoutの一致を保証しない設計が必要|表示Canvasを制作PNGへ、意味DOMはlive画面へ|推奨hybrid|

## Canvasの責務境界

CoreのResolvedFrameは解決済み属性/graph order/cameraと意味情報を返す。browser rendererがfont/image readinessと文字layoutを所有しdrawする。Canvas 2D、文字計測、asset decode、hit test、アクセシビリティは異なるport責務として分ける。CoreにCanvasRenderingContext2Dを渡さない。

初期はCanvas 2Dを実装するために必要なResolvedFrame/asset/layout境界だけを置く。汎用renderer registryや第三者互換profileを作らない。内部で非対応featureを診断する。将来差替える場合も論理状態と描画を分ける境界を利用し、全rendererのpixel一致は求めない。

## 文字と視覚品質

明示box・同梱font hash・font weight/lineHeight・span・改行/禁則を管理。初期font候補Noto Sans JP等は実際の同梱版とSIL OFL等の条件を取得時に確認する。fallbackを黙認せずmissing glyph/font readinessを診断する。prepareFonts/prepareAssets完了前の静止画生成は禁止し、liveはreadiness表示を出す。

数式/コードは制作時compilerで安全なSVG/textへ変換し入力と生成物hashを固定する。table/chartはprimitiveへ展開。任意DOMをCanvasに強制的に混ぜる仕組みを初期導入しない。

意味DOMは公開contentからtitle、heading、text、説明、keyboard操作targetを生成し、原稿を流用しない。画面のfocus orderと図形のorderは別に定義可能。Canvasの装飾は読み上げ重複を避ける。縮小動作profileはanimationを代表値へ固定できるが、論理進行は変えない。

## 視覚検査

指定captureについて文字切れ、offscreen、重なり、低opacity、safe-zone、禁則、非等方scale、font欠落を検査。正当なcamera cropや重なりはID付き例外規則で管理。検査対象のpath/visit/time/viewport/font/renderer版を出力し、omittedと未検査範囲を明記する。有限サンプルから無限loop全体の無欠陥を主張しない。

## 受け入れ条件・再評価条件

同じ固定browser/font/viewportでliveとheadless画像一致、キー文字・日本語・emoji/結合文字・rich spanを検査。geometryは数値許容差、pixelは固定環境golden。大量object/pathと日本語長文でframe時間/メモリを測り、目標を満たさない場合にPixi等を再検討。現時点で実測FPSを保証しない。

合成のconstraint後にgraph/cameraを描画する。BackのInstant/Reverse/Customは表示専用でありlogical commitやcompleteを生成しない。[履歴復元](history-restoration.md)の適用/fallback/割込条件をPhase 2で検証する。

## Phase 2の製品対応

[Phase 2内部契約](phase-2-implementation.md)に実装API・保存形式・描画保証範囲を記録する。Acceptedの数値期待値と規範fixtureは維持する。
