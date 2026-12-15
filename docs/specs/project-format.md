# プロジェクト形式

Status: Accepted — [ADR-006](../decisions/006-project-and-extensions.md)。Studio、Presenter、CLI は同一のディレクトリバンドルを使う。

## 版と目録

1 フォルダーが 1 版。入口は UTF-8 の `project.simpresentary.json`。コマンドの `--project` にはフォルダーまたはこの目録を指定する。新規出力はフォルダー名を指定する。最小の目録は次のとおり。

```json
{
  "schemaVersion": 1,
  "projectId": "talk",
  "entryStateId": "intro",
  "states": [{ "id": "intro" }]
}
```

[生成スキーマ](project.schema.json)が定義の正本。既定では状態、オブジェクト、原稿、素材記述子などを目録の配列に置く。大きな定義ではコレクションごとに `{ "files": ["states-0.json"] }` のように分割できる。各参照は単一の要素または要素の配列。ファイルの列挙順を使い、フォルダーを走査しない。CLI の `--split` はコレクション名と番号からファイル名を生成する。分割・再結合で意味ハッシュは変わらない。

## 外部素材と入力制限

- 素材の実体は `assets/<sha256>.<拡張子>`。SHA-256 は小文字の十六進数 64 桁。許可する拡張子は png、jpg、webp、svg、ttf、otf、woff2。同じ内容を複数の ID で参照できる。保存時は同一パスに一度だけ書き、別の版とファイルを共有しない。同梱フォントを含む版には FONT-LICENSE.txt を出力する。持ち込む素材のライセンスや関連文書は別途管理する。実例は[ネットワーク教材](../../examples/phase2/project.simpresentary.json)を参照。
- ファイルと記述子の長さ、SHA-256、MIME、ファイル形式を照合する。SVG は静的な許可要素と内部参照に限定し、スクリプト、外部 URL、イベント属性、DOCTYPE 等を拒否する。フォントは fontkit で解析する。ネットワークからの自動取得やデータの埋め込みを行わない。
- JSON は各 4 MiB、正規化した目録と分割入力の合計は 16 MiB、分割ファイルは 256 個まで。素材は 1,024 件、単体 32 MiB、参照の合計 256 MiB まで。同じ素材の複数 ID も合計に算入する。画像は描画時に 1,600 万画素まで。
- 内部参照は英数字と `_ . -` を使った相対名を `/` で区切る。絶対パス、親参照、空成分、URL、リンクは拒否する。ブラウザーへのデータ転送は保存形式に含めない。

## 編集と検証

[共通入出力](local-io.md)に従って既存の版を保護する。Git では目録と参照ファイル、必要なライセンスをまとめて管理する。ファイル名や JSON の空白は実行意味に含まれない。原稿と非公開素材を含むため、表示範囲は[セッションの投影](phase-3-session.md)で制限する。

Patchは内部APIの`baseHash/operations`で具体化し、operationはcollection/id/set-add-remove/value。setはentity全体の置換でIDは不変。index依存操作や自動cascadeはまだ提供せず、参照切れは拒否する。dry-runでも候補全体の検証を行い、入力を変更しない。詳細は[開発手順](../development.md)、製品検証は[Phase 1報告](../validation/phase-1-report.md)。

## event IDと組み込み予約

custom event IDは`[A-Za-z0-9][A-Za-z0-9_.-]{0,79}`とし、compileとID Patchで共通に検証する。prototype/constructor等の禁止名は拒否する。他collectionの既存ID文法は変えない。組み込みeventのschemaは固定し、Patchでadd/removeできない。同一schemaのsetは許容し、変更したschemaはevent.reservedで拒否する。

内部配送の可否は[events](events.md)の分類に従い、compileで検証する。型が一致するだけでroot専用操作を内部配送可能とは扱わない。

## Phase 2の製品対応

[Phase 2内部契約](phase-2-implementation.md)に実装API・保存形式・描画保証範囲を記録する。Acceptedの数値期待値と規範fixtureは維持する。

## Phase 3 での具体化

[Session v1](phase-3-session.md)と[運用手順](../present.md)を参照する。Project v1 は object、asset、variable の任意 access を追加し、発表環境は role ごとに投影する。発表用の実装範囲、制約と未検証領域は[検証報告](../validation/phase-3-report.md)に記載する。
