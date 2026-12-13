# プロジェクト形式

Status: Accepted — ADR-006。単一/分割の共通意味モデル。

## 選択と正規形

|候補|利点|制約|位置付け|
|---|---|---|---|
|単一JSON + 外部asset|入門・AI生成・交換が簡単|大規模diff/conflict|正規形式のinline表現として許容|
|manifest + ID単位分割JSON + assets|Git差分、部分編集、原稿分離|ref/原子保存の検査が必要|制作の推奨形|
|base64内包JSON|小さな素材の記述|巨大diff/重複/メモリ増加|限定import、通常保存では使わない|

正規の**意味モデルは一つ**。manifestの各collectionはinline配列または明示file ref listのどちらかで、loaderがID-keyed正規形へ解決する。directory scan/globの順序を実行意味に使わない。同じcollectionのinline/ref混在は禁止。ファイルは一entityまたは明示entity list、page単位分割は不要。

```text
presentation/
  project.json
  objects/network.json
  states/introduction.json
  animations/packet-flow.json
  notes/introduction.json
  components/  themes/  plans/
  assets/<sha256>.<ext>
  dependencies.lock.json
```

この配置は推奨であり全directoryを必須にしない。最小projectは一つのproject.jsonと外部assetだけでよい。object/state/animation/notes/component/themeはそれぞれ安定ID。ID文法候補 `[A-Za-z0-9][A-Za-z0-9_-]{0,79}`、project全体で同種ID一意、型の異なるrefは明示fieldで区別する。ファイル移動はIDを変えない。

情報分類は表示visibilityと別の`access: public | presenter`で宣言する。notesは常にpresenter、変数/asset/object/metadataの秘密部分も明示分類する。public objectからpresenter assetへの参照はAudience投影時に拒否し、非表示objectだから安全とは扱わない。秘密guardはauthorityだけが判断し、Audienceには確定public差分を渡す。アクセス分類は通常projectの検証対象であり、実際の認証はsession側が担当する。

## Manifest 契約

schemaVersion=1、projectId、metadata、logicalViewport、entryStateId、objects/states/animations/notes/components/themes、assets、sequence?、plans?、dependencyLockを持つ。各entity schemaの形はPhase 1で生成schemaとfixtureに固定する。projectの版、runtime契約版、contentHash、編集revisionは別物とする。

refはproject rootからのPOSIX相対pathのみ。file/http/data URL、..、絶対path、backslash、NUL、drive/UNC、重複正規化pathは禁止。symbolic/hard linkは選択root内でも拒否を基本とする。manifestが明示したentityだけ読む。unknown fieldとunsupported schemaVersionを拒否し、将来拡張はnamespaced extension領域だけ許容する。

## 検証と保存

parse予算・duplicate JSON key/Unicode→schema→ID/ref→親子循環/ownership→state/event/animation契約→asset hash/size/MIME/font→compile→診断の順に検証する。TypeBoxを型源、Ajvを構造検証、意味検証は独立。generated JSON SchemaをコミットしCIで再生成差分を確認する。

canonicalizationはdefaults/ref解決後、定義mapはID順、actions/keys/children/transition配列は意味順を保持。[determinism](determinism.md)のJCS/SHA-256規約を使う。directoryとinlineを往復してcompiled hashが一致する。

assetは外部bytes、descriptorはid/path/hash/bytes/mime/dimensions/license/provenance。network依存はimport時に明示取得・固定し、実行時に暗黙fetchしない。lockはfont、compiler、preset、実際に使用する依存packageの解決版とhashを記録する。作者の自由文metadataをAudience投影に無条件でコピーしない。

PatchはpatchVersion/baseContentHash/operationsを持ち、object/state/animation/notes IDでset/add/remove/reorder等を指定する。配列indexの位置依存APIを基本にしない。dry-runは候補全体を検証し、成功時だけtransaction commit。参照切れ削除は明示cascadeまたは拒否。baseHash不一致は競合として拒否する。

directory保存は新revision stagingへ書いて検証後manifest参照を最後に原子置換し、以前のmanifestが参照するbytesを先に消さない。ブラウザの複数file保存にはOS全体の原子性がないためrevision directory + pointer方式と復旧手順を採る。失敗時は旧revisionを保持する。

## 明示migration

migrationは明示コマンドで旧→新へ純粋変換、入力backupと変更report、不可逆箇所diagnosticを残す。読込時に無言上書きしない。将来版を推測して読むことはしない。

## 受け入れ条件

単一/分割でhash一致。ID維持、patch部分更新、dry-run/失敗不変、競合拒否、migration fixture、asset変更検知、link/path攻撃拒否、保存中断復旧、Audienceへnotesと秘密素材を渡さないことを検証する。

Animation定義にはcomposition/historyTimePolicyを持ち [animation](animation.md)の型対応表・既定値をcompile時検証する。BackのrestoreVisualはInstant既定、Reverse/Customのtemplate参照と有限性を検証する。ZIP/HTML/PDFや拡張ABIは現在の契約に含めない。外部TypeScript等から通常JSONを生成して同じvalidatorを通す制作は許容する。

## Phase 1で固定した最小契約

[生成schema](project.schema.json)とTypeBox定義を実装の正本とする。最小manifestの必須fieldはschemaVersion/projectId/entryStateId/states。variables/events/objects/animations/notes/assets/visuals、sequence、simulation、budgetを必要時に追加できる。components/themes/plans/metadata/dependencyLockやaccess分類・public投影、実asset bytes検証/安全な保存は、利用する後続phaseで同じモデルへ追加する。未知fieldは拒否する。

Patchは内部APIの`baseHash/operations`で具体化し、operationはcollection/id/set-add-remove/value。setはentity全体の置換でIDは不変。index依存操作や自動cascadeはまだ提供せず、参照切れは拒否する。dry-runでも候補全体の検証を行い、入力を変更しない。詳細は[開発手順](../development.md)、製品検証は[Phase 1報告](../validation/phase-1-report.md)。

## event IDと組み込み予約

custom event IDは`[A-Za-z0-9][A-Za-z0-9_.-]{0,79}`とし、compileとID Patchで共通に検証する。prototype/constructor等の禁止名は拒否する。他collectionの既存ID文法は変えない。組み込みeventのschemaは固定し、Patchでadd/removeできない。同一schemaのsetは許容し、変更したschemaはevent.reservedで拒否する。

内部配送の可否は[events](events.md)の分類に従い、compileで検証する。型が一致するだけでroot専用操作を内部配送可能とは扱わない。

## Phase 2の製品対応

[Phase 2内部契約](phase-2-implementation.md)に実装API・保存形式・描画保証範囲を記録する。Acceptedの数値期待値と規範fixtureは維持する。

## Phase 3 での具体化

[Session v1](phase-3-session.md)と[運用手順](../present.md)を参照する。Project v1 は object、asset、variable の任意 access を追加し、発表環境は role ごとに投影する。発表用の実装範囲、制約と未検証領域は[検証報告](../validation/phase-3-report.md)に記載する。
