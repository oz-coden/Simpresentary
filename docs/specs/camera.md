# 仮想カメラと座標

Status: Accepted — 2026-12-03レビュー。

## 表現（確定）

cameraは安定IDを持つ特別な描画targetで、centerX/centerY/zoom/rotationDegを通常animation機構で評価する。初期center=(logicalWidth/2,logicalHeight/2)、zoom=1、rotation=0。中心は画面中央に映すワールド座標を表す。例えば 1920 × 1080 の画面で中心を (1200, 540) にすると、その点はズーム倍率にかかわらず画面上の (960, 540) に映る。

World→論理Screenのcamera変換は `T(W/2,H/2) * S(zoom) * R(-rotation) * T(-centerX,-centerY)`。Screen Space rootにはcameraを掛けない。objectのlocal→worldはgraphの親子合成を使う。列ベクトル、角度はdegreeで保存し計算時のみradianへ。

Viewportは実際のCSS pixel領域、logical resolutionはprojectのW/H、backing storeはCSS寸法×DPR。初期fit（letterbox）を既定とし、fillは明示指定。adaptiveは別端末で見える論理領域を変えるため初期は採らない。

論理Screen→CSS viewportはfit scaleと余白translate。CSS→backingはDPR。pointerは逆順に変換しletterbox外を拒否、最上位からhit testする。任意のdevicePixelRatioを論理値へ混ぜない。camera zoomは正、初期範囲0.01..100候補、零/非有限は拒否。

## focus・pan・zoom

`focusRegion` はrectとpaddingからcenterとzoomを計算するauthoring commandであり専用runtime演出ではない。camera trackを生成する。回転0では zoom=min((W-2p)/rect.width,(H-2p)/rect.height)。回転を指定した場合はregionをcamera軸へ投影した外接範囲から計算する。非正のrect/利用領域は拒否。

zoomを中心固定で操作するかpointer固定で操作するかはGUI commandの方針。runtimeのcamera値は同一。Pan/zoom/回転の同時制御、state transitionのstart/stop、loopも通常trackと同じ競合・scope規約に従う。

## 検証

世界点のround trip、DPR/letterbox、回転/拡大/親子、screen固定、camera keyframe、focus余白を検査。論理幅とviewport比が異なるPC/スマートフォンで同じcontentを表示する。極端なzoomでも不正逆行列を返さない。cameraの描画floatを分岐guardへ使用しない。

## Phase 2の製品対応

[Phase 2内部契約](phase-2-implementation.md)に実装API・保存形式・描画保証範囲を記録する。Acceptedの数値期待値と規範fixtureは維持する。
