# 再利用方針

Status: Accepted — 方式別分類は技術的な初期評価であり選択の禁止ではない。所有者コードは直接利用/移植/改変/依存/共通化/思想継承/新規を自由に選ぶ。

再利用は保守性、責務、用途、公開API、依存の重さで決める。既存プロジェクトへの変更・共通ライブラリ化を初期条件にしない。根拠は [Simpludify](simpludify.md) と [Scenistry](scenistry.md)、固定入力は [manifest](source-manifest.json)。

## 資産の分類（推奨）

|資産|分類|ソース・テスト根拠|判断|
|---|---|---|---|
|Simpludify Core SDK全体|設計思想のみを継承|Engine/Scene/Actor、exports、Replay制約|JSON復元とECSを重ねる費用が高い。直接依存可能だが基本案では採らない|
|Core/Host/lifecycle|設計思想のみを継承|runtime/ports.ts、lifetime.ts、architecture/lifecycle tests|同期Core、非同期prepare、明示disposeを継承。Scene専用portは新設|
|固定step runner|部分的な改修を伴う移植が適切|FixedStepRunner、fixed-step.test.ts|上限/端数の考え方を活用。時刻破棄なし、整数tick/backlog/checkpointへ変更|
|名前付き乱数|部分的な改修を伴う移植が適切|RandomManager/deriveStreamSeed、random.test.ts|seed必須、restore追加。crypto/Math.randomの暗黙取得を排除|
|EventBus|設計思想のみを継承|EventBus、core/architecture tests|symbol/callbackはJSON log不適。順序/解除安全性を参考、queue新設|
|入力抽象化|設計思想のみを継承|ActionFrame/ActionController、replay.test.ts|進行command正規化へ。axis/gamepad全体は初期不要|
|Replay/snapshot|Simpresentary向けに新規設計|ReplayRecorder/Player、Scene置換拒否test|複数状態、history、seek、再接続、公開投影に不足|
|座標型/Viewport|部分的な改修を伴う移植が適切|coordinates.ts、core tests|物理/論理分離を継承。Camera中心をScenistryへ統一|
|衝突/タイル/Character/game audio|採用不要|core/game/*、Web Game/Pixi host|初期発表要件への寄与が小さく依存を増やす|
|Scenistry easing/track|部分的な改修を伴う移植が適切|timeline.ts、model/production-motion tests|補間/Bézierを活用、整数μs・連続端点・負位相・pause anchorへ|
|行列乗算/点変換|コードの移植が適切|layer-tree.ts: multiply/matrixPoint、composition tests|小さく独立。inverseは特異行列拒否を加えるため改修対象|
|graph/camera|部分的な改修を伴う移植が適切|evaluateLayerTree/cameraMatrix、production-motion tests|親子合成活用、Scene局所からproject全域object ID/lifetimeへ|
|Canvas text/layout/paint|部分的な改修を伴う移植が適切|frame.ts/rich-text.ts、composition.spec.ts|ResolvedFrameとrenderer能力へ分離、音声/動画字幕結合除外|
|SVG allowlist|部分的な改修を伴う移植が適切|svg.ts、model.test.ts|parser方式を活用、asset/寸法/予算検査を追加|
|schema検証工程|設計思想のみを継承|schema.ts/project.ts/scripts/schema.ts|仕組みを活用、有限動画schema自体は新規定義|
|bundle/hash/安全IO|部分的な改修を伴う移植が適切|model/bundle.ts、server/bundle.ts、project-files.test.ts|単一JSON/安全IO/Audience投影に必要な範囲だけ適用、OS差検証|
|Patch/authoring helper|部分的な改修を伴う移植が適切|patch.ts/sdk.ts/motion.ts、authoring.test.ts|ID操作活用、baseHash/transactionとstate/notes操作新設|
|Undo/Redo/UI|設計思想のみを継承|App History、Stage/Timeline/Inspector|snapshot履歴の単純さを採り、巨大Appの全面移植はしない|
|検査/contact sheet|部分的な改修を伴う移植が適切|review.ts、authoring.spec.ts|有限サンプル明示、path/visit/timeへ拡張|
|既存SDK配布/consumer test|採用不要（現要求）|Simpludify build/test-packages.mjs|外部SDKの公開・互換テストを現在の工程に含めない。内部依存境界は維持|
|補間/行列/診断の独立化|共通ライブラリ化の候補|上記小関数とtest|複数製品で安定契約を確認した後の候補。今はローカル移植優先|
|TypeBox/Ajv/React等|直接依存可能|両package/lockfile|個別第三者ライブラリとして採用。互換版・licenseはlock作成時固定|
|state/session/notes/protocol/capture plan|Simpresentary向けに新規設計|既存2件に同等契約なし|発表固有の意味・秘匿・権限・履歴。互換のためだけの層は設けない|

## 権利・出典

両プロジェクトの所有者作成コードはSimpresentary内で利用・移植してよいとの権利者許可がある。Scenistryのライセンスファイル不存在は移植の阻害要因ではない。Simpresentary自体のライセンス採否は未決定で現在の要求外、Phase 1着手条件にしない。

実際に移植した時点で docs/research/ported-code.md を新設し、元repo/SHA/path/symbol、移植先、変更点、対応test、権利根拠を記録する。SimpludifyのMIT表示は取り込むソースのnoticeに保持する。第三者由来の断片は元条件を引き継ぐ。

依存ソフト、フォント、素材は名称・解決版・license・同梱noticeを管理し、現に利用する範囲で条件を遵守する。権利不明なサンプル画像等は自動コピーしない。Phase 0は製品コード移植を含まない。
