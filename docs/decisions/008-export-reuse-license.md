# ADR-008: 配布・PDF・再利用・公開ライセンス

Status: Proposed / 要レビュー

|判断|選択肢|利点・欠点・用途|推奨|
|---|---|---|---|
|HTML|静的単独 / server必須|単独は持運び、serverはphone同期・秘密条件・権限|公開単独HTMLを基本、server機能を分離|
|PDF|state毎一枚 / 全自動時間sampling / capture list|stateだけでは経路/phaseを失う。samplingは無限loopに終端なし|明示capture listをページ化|
|再利用|全体依存 / 小単位移植 / 全新規|全体依存はECS/動画前提、小移植は出典管理費、全新規は検証資産を失う|小単位選別、state/sessionは新規|
|共通lib|先に抽出 / local移植後判断|先行抽出は3repo調整とAPI固定が重い|必須にせず後で判断|
|license|MIT / 別license / 当面未確定|MITはSDK配布・再利用に適合、正式な公開条件は権利判断|MIT推奨、正式採用は未確定|

作者の両既存projectの所有者作成コードには利用・移植許可がある。Scenistryのライセンスファイル不存在を移植のblockerとしない。第三者依存/フォント/素材は個別条件、Simpludify MIT表示・出典管理も保持する。現時点でSimpresentaryへLICENSEを追加して正式採用を代行しない。

static成果物からnotes/private dataをallowlist生成で除外し、秘密依存branchは公開routeへのcompileまたはエラー。PDFはrasterから開始し検索性/アクセシビリティ限界を明示する。正本: [export](../specs/export.md)、[再利用](../research/reuse-strategy.md)。
