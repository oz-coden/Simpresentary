# シーングラフ

Status: Accepted — 2026-12-03レビュー。

## モデル（確定）

project全域の `objectId` を主キーとするflat mapと明示順序を正規形にする。objectはkind、parentId?、space（rootのみworld/screen）、transform、opacity、visible、semantic情報、kind別payloadを持つ。IDは編集・遷移を通して維持する。stateは既存objectの属性を変更し、必要なものだけcreate/removeする。

初期objectはproject定義から生成、runtime createは既存template IDを参照しinstance IDを明示する。同runtime内で削除したIDを新しい別objectへ再利用しない。履歴復元で保存された同objectを戻すことは可能。公開資源として秘密にしたいobjectを不可視だけで隠さない。

|要素|初期方針|構成|
|---|---|---|
|text/rich text|Phase 2|明示box、font asset/style、span、改行/overflow|
|rectangle/ellipse|Phase 2|fill/stroke/radius等の基本形|
|line/arrow/path|Phase 2|線/パスprimitive、arrowは線とheadのcomponent、packetはpath-progress binding|
|image/SVG|Phase 2|外部asset ID、fit、SVG allowlist|
|group|Phase 2|子の参照寸法、親子変換、opacity、明示children順|
|formula/code|後続|制作時に安全なSVG/文字へcompile、元ソースと生成hashを保存。実行時LaTeX/JS評価なし|
|table/chart|後続|宣言的componentからgroup/text/pathへ展開|
|custom component|初期は宣言的template|パラメータと展開規則。循環参照拒否|
|interactive|Phase 3最小|対象IDのactivate等をtyped eventへ。任意HTML埋込は初期非対象|

## 親子・変換・順序

根はworld/screenの二つの順序付きlist。子のspace上書きは禁止。同一parentの子順にdrawし、group subtreeは連続する。screen rootはworld後に描く。z-indexと配列順の二重規則を設けない。reorderはID指定commandでlistを変更する。

local transformはposition、size、rotationDeg、scaleX/Y、anchor（既定0.5,0.5）。column-vectorの2D affine、`M_world = M_parent * M_local`。groupのreference寸法に対する子scaleを含む。opacity乗算、visible=falseのsubtreeは描かない。lockedは編集機能でありruntimeの安全性・秘匿ではない。

parentはgroupのみ、循環/孤立ref/深さ上限をvalidationで拒否。0 scale等の特異変換は描画可能でもhit test不可診断とし、逆行列を返さない。非有限値は禁止。reparentは既定world見た目を保持してlocal matrixを解き、分解不能ならエラー。編集時は元のまま残す。

remove-groupはsubtree全体を明示削除し、そのobject所有のanimation/予約を取消す。単独子を残す場合は先にreparentする。assetはproject所有でrendererが参照count/epochによりprepare/disposeし、state exitだけでは破棄しない。

## path binding

packet移動を専用network機能にしない。数値property `pathProgress` を汎用trackで動かし、正規化polyline/pathの位置と必要なら接線回転へ解決するbindingを提供する。距離parameter化の規則・サンプリング精度・パスhashを固定し、guardには使用しない。route切替はbindingのpathId変更として表す。

## 受け入れ条件

遷移前後でobject ID不変、session animation継続。親のrotate/scaleと子の座標合成・screen固定・draw order・reparent保持を検査。循環/孤立/重複/深さ超を拒否。remove後に予約が発火しない。巨大図でもvisible評価とasset解放が追跡できる。

## Phase 2の製品対応

[Phase 2内部契約](phase-2-implementation.md)に実装API・保存形式・描画保証範囲を記録する。Acceptedの数値期待値と規範fixtureは維持する。
