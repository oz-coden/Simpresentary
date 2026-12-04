# Phase 2 製品内部契約

Status: Implemented — Accepted仕様を具体化した内部API。規範fixture/ADRの期待値は変更していない。

## 評価・合成・Retarget

`core/evaluation`は有理数のlifeTravel/sampleからEuclidean moduloで反復位置を求める。phaseは寿命を変えず、gapは終端sample、有限寿命の周期境界は直前cycleの終端を用いる。左keyのlinear/hold/cubic ease/custom Bézierを使い、Bézierは[0,1]の4 controlsと24回x二分探索。正確なkey時刻を先に返す。色は#RRGGBB/#RRGGBBAAのsRGB channelで補間し四捨五入、非数値は左step。

各propertyはbase→辞書順最大Replace→tuple昇順Add left fold→Multiply left fold→constraint。tupleはpriority/startOrdinal/ASCII instanceUid/trackIndex。opacity/pathProgressだけ最終clamp。baseを書き換えない。

Core action `{op:"retarget",id,sourceUid?,properties?,paused?}`は同transactionの変更前pipelineから全captureする。ReplaceはAdd/Multiply前、Add/Multiplyは指定source slot自身（無ければ0/1）。新定義の初期sample位置へcaptured keyを挿入し、同propertyの旧Replaceまたは指定source slotを解放する。複数trackの未対象部分は継続。`release-slot`はinstance UID/propertyで取消。全slot解放はinstance/完了予約を除去する。失敗は全rollback。

captured keysとreleased indicesは論理継続状態であり、Snapshot/hash/history/Replayで検証する。Snapshot format **3**、Log format **3**、runtimeVersion 1。Snapshot 1/2とLog 1/2は明示拒否。Log 3に含まれる旧Snapshot 2も拒否し、暗黙の意味変更を行わない。Logの必須end・chunk/record/time/rootSeq/hash照合は維持する。

## Scene Graph・Canvas

`resolveFrame`はUID/definition ID、解決property、graph順、親、local/world/screen行列、opacity/visibility、camera、assets、semantic順とdiagnosticsを返す。column-vectorのaffine [a,b,c,d,e,f]、角度degree。localは `T(x+anchorX*w,y+anchorY*h) R(rotation) S(scaleX,scaleY) T(-anchorX*w,-anchorY*h)`。既定anchorは0.5、x/yは非回転時の左上。group referenceSizeに対する寸法比を子の前に合成する。

兄弟は明示`order`昇順、同値はID ASCII。subtreeは連続し、world roots→screen roots。入力配列順で描画順を変えない。意味情報は独立したsemantic.order順で、notesから生成しない。

cameraは一つの安定target。既定centerは論理画面中心。world→screenは `T(W/2,H/2) S(zoom) R(-rotation) T(-centerX,-centerY)`。Screen rootはcameraを通らない。CSS fit/letterbox（既定）またはfill→DPRのbacking変換を最後に適用。`pointerLogical`はletterbox外を拒否し、hitTestは最前面から逆行列で判定する。現段階のpath/image/SVG hitTestはbounding box基盤で、alphaやpath塗り形状の厳密判定ではない。clip ancestorを尊重し、singularは診断してhit不可。

ProjectでSVG pathの文法・有限数・arc flagと色形式を検証し、Canvasの黙示的な無視を入力の受理根拠にしない。

shapeはrect/ellipse/line/arrow、pathは静的SVG pathまたはpolyline、pathBindingはpolyline arc-length。text/image/SVG/groupを同じ描画順で処理。Canvas save/restore、明示strokeWidth、clip、alpha、resource cacheを隔離。固定CPU読み戻しcontextを使用し、連続PNGと新規headlessの差を防ぐ。

## 文字・IO・readiness

文字は明示box、font family/weight/size/lineHeight、align、改行、UTF-16 span範囲、grapheme単位の日本語禁則と結合文字/emojiを扱う。box overflow/cropを診断する。projectに列挙したfontのcmapがgrapheme全codepointを満たす場合だけ選び、FontFace準備後に描画する。OSの暗黙fallbackは使わない。cmap検証は全ての複雑なshaping/emoji ZWJ表示の正しさを証明しない。実際のpixelと対応環境は別に検証する。

Node IOはrootのdirectory fdに固定して各path componentをNOFOLLOWで開く。symlink/hardlink、traversal、非regular、途中差替えを拒否。bytes/hash/MIME/type/budgetを検査し、画像はbrowser decodeとpixel budget、fontはfontkit decode/cmapとFontFace readinessを検証。SVGはSaxes allowlistで静的geometryとtitle/descのみ。DOCTYPE/PI/CDATA、script、外部参照、foreignObject、event/styleを拒否する。browser trust boundaryでもbytes/hash/SVGとfont cmapを実bytesから再検証。

## Back表示演出とhost進行

Instantは即時表示。Reverseは有限・純視覚・対応trace・source/destination全端点一致を確認した場合だけ逆sampleする。現在の実装は一回のState Replace track開始による単純transitionをtrace化し、外部effect/create/remove/base edit/general timer/continue/Add/Multiply/既存animation等は演出全体をInstantへfallbackする。CustomはProjectで検証した有限target templateを表示overlayにする。未知templateはvalidation error、対象消滅/前提不成立はfallback。

Core Result.visualはtraceを持たない保守的な要求であり、実表示の選択はViewController.dispatchのdisplay.effectiveMode/effectMetadataに返す。Coreの要求と実overlayを同一視しない。表示診断は操作ごとに更新し、無制限に蓄積しない。

overlayはSession Tで進み、Content pauseで止まらない。Next/Back割込時は現在表示をcaptureし旧tokenを取消。古い完了通知は無効。論理visit変化・対象消失で取消、cleanupしても論理rootを生成しない。captureにはeffect ID/mode/start/offsetを含め、同じlogical hashでも表示来歴が違うことを区別する。

`advanceTo(t,boundaryBudget?)`のhost予算はProject予算以下。CatchUpDriverはframeごとに32境界までcommitし、成功prefix/target/backlogを保持して次frameで続行する。未処理境界をskipしない。backlog中の新操作は明示エラー（未受付）にし、時刻の遡及や待機queueへ蓄積しない。rAFはSession targetを与えるだけで完了判定しない。
