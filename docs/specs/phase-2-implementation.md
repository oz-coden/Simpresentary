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

`advanceTo(t,boundaryBudget?)`のhost予算はProject予算以下。32境界/frameの正常yieldだけを`BoundaryYield`（互換codeはruntime.budget）で識別する。action/event/resource/validation等のtransaction失敗は同じcodeでもyieldに変換せず原因を伝播し、hostを停止する。成功済みprefixは保持し、失敗macrostepだけをrollbackする。

CatchUpDriverの状態は確定T、未確定target、backlog、stopped、failure、操作receiptを別々に保持する。停止中の`advanceTo`はtargetを増やさず進行もしない。`stop(reason, retainTarget=false)`は未確定targetだけを取消し、論理時刻・予約・PRNG・履歴を変更しない。retainTarget=trueは明示再試行用。`resume(retainTarget=false)`またはLiveのPlay/`resumeClock()`でだけ再開し、失敗境界も明示再開後にだけ再試行する。古いrAF tokenは無効。失敗停止とhost停止のreason・failureはinspect/statusで観測できる。

通常操作はbacklog/未復旧failure中に未受付errorとし、蓄積・暗黙再実行しない。Back/pause-content/emergency-stopは最後の確定Tで受付可能。利用者要求を受付後、host targetを取消して自動進行を停止し、macrostep間でrootを原子的に実行する。receiptはunaccepted→accepted→executed、実行例外時failed。rootSeq/expectedEpoch/expectedVisitの検証は省略しない。未来時刻を指定した救済要求は未受付。

救済rootには`RootEvent.atCommitted:true`を明記する。Coreは救済3種かつtimeUs=現在Tだけを認め、成功prefix直後・同時刻pending境界より先に実行する。後のTのrootが未処理境界を飛び越えることはない。同時刻pending予約は消去せず、`status.pendingAtCommitted`とSnapshotで確認できる。Backによる既定の予約再構築や緊急停止のContent pauseは通常の論理操作であり、host target取消とは別。Session予約はContent pause後も保存され、再開時に通常順序で処理する。

この救済位置をLogのdispatch入力に保存しReplayでも同じ順序を実行する。Log 3/Snapshot 3の版は維持。従来Logは従来順序のまま再生し、新fieldを含むLogは旧readerが未知fieldとして明示拒否する。形式を偽装して旧readerへ渡す互換変換は行わない。待機queue、境界破棄、macrostep途中への割込みは導入しない。

## 初回監査修正後の意味検証

capturedTracksは配列/record/必須・未知key、trackIndexの昇順一意性、初期phase/rate/directionから求めるsample位置とのoffset一致を検証する。capture値は`validateContribution`で検査し、Replaceの絶対属性制約、Addのoffset、Multiplyのfactorを区別する。Replace opacity/pathProgressのpre-clamp値も許可する。releasedは存在判定にhasOwnを使い、false/nullを拒否し、昇順一意の有効track indexのみ許す。全slot解放したinstanceの保存は認めない。

Snapshot current/historyは既存のdefinition/hash/target/owner/UID/startOrdinal/generation/allocator/terminal/予約bindingも検証する。外部入力はcaptureを組み込んだ全tracks一致と保存時点の最終合成constraintまで検証し、整合hashだけを受理根拠にしない。内部cacheはcommit済み不変frame専用で、外部Snapshot/完全Log initial/JSON Linesへ流用しない。保存形式の変更はないが、従来誤受理していた不正Snapshot 3は拒否する。

cameraは生存0台なら既定camera、1台なら明示camera。2台以上はcreate・current/history importの段階で原子的に拒否する。正常なcamera animation、削除後の既定camera、Backでの復元を維持する。

色propertyは全writer/import/合成で大文字小文字を区別しない#RRGGBB/#RRGGBBAAのみ。入力の文字列表記は保存・projectHashのため保持し、補間出力は小文字hexでchannel四捨五入。透明色はalpha=00。定数set-objectはcompile、動的値はRuntimeで検証する。SVG assetのpaint subsetは別記の限定SVG文法で検証する。strokeWidthは有限非負、全primitive/path/polylineは正の幅だけstrokeする。arrow headの独立fillは0幅でも維持する。

Reverseは同速の整数cursorUs−elapsedUsでtraceをsampleし、float進捗率や丸めを経由しない。現実装はcursorUs=effect.durationUsであり、異durationへの写像は追加していない。開始・終端は明示処理し、trace範囲とsafe integer時刻を検証する。Content pauseでもSession overlayは進行する。

captureのstateId/visit/Session/Content/seed/hashは同一の確定Runtime statusとhashから取得する。表示traceはlogical Contentを上書きせず、`viewEffect.traceSampleUs`へ分離する。effect ID/mode/Session offset、fallback診断、操作path、Snapshot/Log保存範囲は従来どおり別に保持する。CRLF/CR/LFはlayoutのgraphemeだけを一改行markerとして扱い、元文字列・hash・UTF-16 span indexは変更しない。空行・末尾改行・禁則・alignment/lineHeightを維持する。

## path/SVGとIOの範囲

共通Core path parserはM/L/H/V/C/S/Q/T/A/Zと相対・反復引数を検証する。SVG資産とProject pathで同じ文法・arc flag・有限性を使う。source最大262144文字、10000segment、引数絶対値1e9以下、計算後の座標絶対値1e12以下。範囲外・非有限演算は拒否する。

path boundsは描画座標のlocal boundsを使う。線分・polylineは点のmin/max、Bézierは制御点の包絡（smooth反射controlを含む）、arcはSVGの半径補正と中心計算後の回転楕円全体で保守的に囲む。曲線の厳密な極値boundsではない。miterLimit=10に合わせpath/polylineのstrokeは半幅×10、通常shapeは半幅で拡張する。transform/parent/cameraは既存inverse経路、clipはCanvasと同じ明示box、visibility/opacity/singularの条件を適用する。精密な塗り/alpha hitは含まない。

SVGは既存Saxes構造allowlistに加えてd/points、数値・単位・寸法/viewBox、transformのarityと合成、paint/enums/local参照を検証する。lengthはunitlessまたはpx、offsetはunitlessまたは%、他のCSS長さ/任意CSS色/未対応文法は拒否。paintはhex3/4/6/8桁、none/transparent、列挙した基本色、local url(#id)のみ。数値絶対値1e9、viewBoxの幅高さは1e-6以上、transformは最大64個/合成係数絶対値1e12、数値list最大20000個、属性合計2MiB、source4MiB/5000要素/深さ32。外部参照・style/script/event/foreignObject/DOCTYPE等は引き続き拒否する。正常geometryでも透明/clip/viewport外の意図的な空画像まではエラーとしない。

Linux RootReaderは/から選択rootの各componentもdirectory fd/NOFOLLOWで開き、中間symlinkを拒否する。ファイルはO_RDONLY|O_NOFOLLOW|O_NONBLOCKで開き、fd自身のfstatでregular/nlink/byte予算を確定する。FIFO待機を防ぎ、事前statだけによるTOCTOU判定へ置換しない。失敗時も全fdを閉じる。未対応OSは明示拒否を維持する。

## 第2回監査残存指摘の具体化

救済の正式根拠は[ADR-003追補](../decisions/committed-rescue.md)、通常順序との関係は[events](events.md)を正本とする。既に適合したCore/hostの挙動を変更する追補ではない。

path boundsは描画segmentの開始/終点・control hull・補正arcを含む。独立movetoは現在点だけを更新しboundsへ含めない。描画segmentのないpathは`{x:0,y:0,width:0,height:0,empty:true}`を返し、stroke拡張もhit対象にも含めない。長さ0の明示line/curveはemptyとせず、cap等の描画余地を保持する。現在のCanvasはbutt cap/miter joinで、精密stroke/alpha hitは保証しない。

SVGのurl(#id)はfill/stroke→linearGradient/radialGradient、clip-path→clipPathだけ。参照元はsvg/g/defs/clipPathと列挙した描画geometry要素に限定し、stop-color URLやhref等の未対応方式は拒否する。前方参照を全parse後に解決し、ID重複・欠落・型不一致・包含と参照の合成グラフの循環を拒否する。共有非循環参照は許可する。

既存のsource4MiB/5000要素/木深さ32/path/数値/属性予算を維持する。依存グラフは各nodeと包含edge・参照edgeを有限回処理し、subtreeを展開しない。依存高さ64以下、仮想展開node数100000以下を許可する。各nodeのcostは1+包含子cost総和+参照先cost総和（共有先もedgeごとに加算）、heightは1+子/参照先heightの最大。飽和前に上限を検査し、超過はsvg.budget、意味不正はsvg.reference等の構造化診断。これはSVG全仕様や任意CSSの対応ではない。
