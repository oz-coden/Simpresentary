# ADR-006: ディレクトリバンドルと宣言的な制作

Status: Accepted — プロジェクト入出力の再設計に伴い更新。

## 決定

単一の JSON 目録と内容アドレス指定の外部素材を 1 フォルダーにまとめる。通常保存は既存の目録を置換し、別名保存時だけ独立したプロジェクトを作る。定義の ID、参照、Patch、実行時の意味ハッシュを維持する。外部 TypeScript で JSON を生成できる。プロジェクトから任意コードを実行しない。

## 選定理由

Scenistry の [モデル](https://github.com/oz-coden/Scenistry/blob/59c3d3c237dc1ecc824952595b5203fee2d87294/src/model/bundle.ts)、[保存](https://github.com/oz-coden/Scenistry/blob/59c3d3c237dc1ecc824952595b5203fee2d87294/server/bundle.ts)、[編集手順](https://github.com/oz-coden/Scenistry/blob/59c3d3c237dc1ecc824952595b5203fee2d87294/docs/editor.md)を参考に、固定名の目録、素材の重複排除、目録を最後に確定する順序を採用した。Simpresentary の素材記述子には長さ、パス、ハッシュがあるため別のファイル一覧は設けない。

フォルダーをそのまま Git と外部エディターで扱える。Studio はローカルの Node プロセスに保存を依頼できる。ZIP の展開・再圧縮や埋め込みの変換経路を持つ必要性は低い。目録が 1 つなら外部変更の照合と置換の対象も 1 つで済む。Scenistry の[プロジェクト保存](https://github.com/oz-coden/Scenistry/blob/59c3d3c237dc1ecc824952595b5203fee2d87294/server/project-files.ts)に倣い、直前の正常な定義を 1 世代残す。素材の内容は上書きせず、未使用になっても自動削除しない。ブラウザーの接続先ポートが変わっても復旧できるように Studio の下書きはホームに保存する。

標準のファイル操作で Windows と Linux の実装を共通化する。ローカルの悪意ある競合への防御を外し、通常の誤操作、壊れた入力、既存リンク、保存失敗を主な対象にする。[形式](../specs/project-format.md)・[入出力](../specs/local-io.md)・[セキュリティ](../specs/security.md)に保証範囲を記載する。
