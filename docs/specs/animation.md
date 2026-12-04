# アニメーション

Status: Accepted — 2026-12-03設計レビュー反映。規範fixtureは [合成](../validation/fixtures/animation-composition.json)、[再生](../validation/fixtures/animation-playback.json)、[復元](../validation/fixtures/animation-restoration.json)。製品実装済みという意味ではない。

## 定義と実行

Definitionはtarget/property、keys(offsetUs/value/easing)、durationUs D、playback、fill、priority、composition、scope、historyTimePolicyを持つ。compositionは`Replace | Add | Multiply`、既定Replace。Instanceは不変のinstanceUid/definitionHash/targetUid/ownerUid/startOrdinal、captured keys、現在のtravel/sample anchor/lifeTravel/rate/direction/pause/status、completion latchを保持する。

instanceUidは定義IDと別で、生成時だけ採番。同じdefinitionの再startは別UID。Backで採番high-water markを戻さずUIDを再利用しない。checkpoint再開は保存されたallocatorも含む同じsessionを復元する。BackのepochとdeliveryGenerationはイベント失効用であり、instance同一性とは別。

数値trackのほか、色はsRGB channel補間、離散値はstep。keysは最初0/最後D、昇順重複なし。数値演算とconstraintsで非有限ならtransaction失敗、描画がbaseを書き換えない。cameraも同じ仕組み。

## 合成の固定順

property単位で次の一回のpipelineを使う。

1. 最新baseを読む。
2. Replace候補(active/frozen)から `(priority, startOrdinal, instanceUid, trackIndex)` の辞書順最大を一つ選ぶ。候補なしはbase。priority/startOrdinalは数値、UIDはASCII順。これを`replaceValue`とする。
3. Addを同じtupleの**昇順**でleft foldして加算する。
4. Multiplyを同tupleの**昇順**でleft foldして乗算する。
5. property固有のconstraintを一回適用して最終値を得る。

すなわち`constrain(((replaceValue + add1) + add2) * mul1 * mul2)`。Replace以外のpriorityは除外規則でなく演算順序。各Add/Multiplyは独立した寄与であり、見えないReplaceの時間も進む。浮動小数点の非結合性のため並べ替え・並列reductionを禁止する。startOrdinalはauthorityの単調な開始順、同instance内の複数trackは保存trackIndexで順序固定。同じtarget/propertyを一definitionで重複指定するのはエラー。

|property|Replace|Add / Multiply|最終constraint|
|---|---|---|---|
|x/y、camera center、rotationDeg|数値|対応|finite、project coordinate上限内|
|width/height、scaleX/Y|数値|対応|寸法は正、scaleは有限（特異変換のhit testは別診断）|
|opacity、pathProgress|数値|対応|[0,1]へclamp|
|camera zoom|数値|対応|正、設定範囲内（初期0.01..100）|
|color、text、boolean、asset/ref、enum、matrix|型に対応した補間/step|非対応|Add/Multiply指定はvalidation error|

数値に見えるだけでは許可せずproperty metadataのcomposition対応表で検証。範囲外寸法/zoom/座標とoverflowはエラー、opacity/pathProgressだけはclamp。親子group行列合成はこのproperty合成後に行う別の機構。

## Retarget と基準値

既定Retargetは同target/propertyの**Replace slot**を置き換える。tまでadvance後、変更前pipelineのstep2 `replaceValue`（Add/Multiplyと最終clampより前）をcaptureし、新Replaceの開始keyへ固定する。旧Replace寄与を取消し、Add/Multiplyはそのまま一回だけ適用する。例: base10, Replace20, Add5, Multiply2なら現在50、capture20。capture50にして110へ跳ばしてはならない。

同tickで複数propertyをretargetするtransactionは全captureを変更前状態から取得する。Addのretargetは対象Add slot自身の寄与をcapture（他Addやbaseなし）、Multiplyは対象Multiply slot自身（他寄与なし）。新規slotの省略開始値はAdd=0、Multiply=1、Replace=現在replaceValue。Add/Multiplyのキーvalueはoffset/factorであり絶対属性値ではない。別slotは明示IDで指定し、通常startとRetargetを混同しない。

base更新はactive captured keysを変えない。fill=`hold`は終端のfrozen寄与、fill=`restore`は寄与除去。holdもbaseへ書込まない。restoreは最新baseと残り寄与を再評価するため開始前の最終値へ戻る保証はない。stopは既定release、明示fill適用も可能。複数propertyの片方のRetargetはその寄与だけ取消し、他propertyは継続する。

## 直接再生評価

論理時刻はμs、D>0、gap G>=0、P=D+G。rateは符号付き有理数（safe integer分子/正分母）。演算のoverflowを検査、境界ceilは整数演算（内部BigInt可、保存はJSON整数対）。rate0は停止位置保持。sample clockと有限寿命の消費`lifeTravel`は分離する。

通常開始時の非負travel u=`abs(rate)*(C-C_anchor)+u_anchor`、位相bからq=u+b。loopは`k=floor(q/P)`, `r=q-kP`のEuclidean modulo。s=min(r,D)、gap中はその周期終端保持。direction reverse、rate負、alternateのk奇数をXORし、正ならs、逆ならD-sでkey評価する。負phaseでも数学的奇偶を使う。

単発はuを[0,D]へclamp、有限反復count=Nは総周期数、寿命L=N*P-G。phaseはsampleのみをずらし寿命を縮めない。無期限はcount省略、JSON Infinityは禁止。有限終了はlifeTravel=Lにclamp。通常開始のterminal sampleはq=L+b、qがPの倍数なら直前周期のr=D/奇偶、それ以外は通常rをDへclampする。離散frameの`stop-1`は使用しない。

pauseはtravel/sample/lifeTravelをcapture、resumeは同じ値を現在Cへreanchor。speed変更も現在位置を保つ。direction normal/reverseの実行中切替も現在位置を保ち、実効向きが反転する場合は符号変更と同じreanchorを使う。符号反転時は現周期k・sを保つため、向きを反転した新sample anchorを`k*P+(D-s)`へ変換する（gap中はs=Dとしてr'=0）。lifeTravelは減らさない。以後sample travelとlifeTravelをそれぞれ進め、有限終端は更新後のsample anchorから残りtravelを足した位置で同じterminal規則を使う。元のL+bを再使用しない。

linear/hold/cubic ease、custom cubic Bézier [0,1]の制御点とxの24回二分探索。正確なkey時刻はkey値、区間は左keyのeasing。完了は整数予定境界で決定し描画頻度に依存しない。無期限loopはcompleteなし、各周eventも初期必須にしない。

## 通常のlifetimeとBack時間方針

|scope|通常の終了|historyTimePolicy既定|
|---|---|---|
|Session|session runtime終了、またはtarget削除/明示stop|continue|
|State|開始visit離脱、またはtarget削除/明示stop|restore|
|Object|owner object削除、またはtarget削除/明示stop|restore|
|Manual|明示stop。ただしtarget削除時は必ず取消|restore|

個別definitionでcontinue/restore/restartを上書き可能。scopeは通常の存続、historyTimePolicyはBack時の時間選択であり独立。fillのrestoreとhistoryTimePolicyのrestoreは異なるfield。Back全体のアルゴリズムと全境界表は [履歴復元](history-restoration.md)。

## 受け入れ条件

合成3種、固定fold順、型エラー、constraint、Retarget二重適用なし、base不変、loop/gap/count/負phase/rate0/負rate/alternate/pause/方向変更/terminalのfixtureを通す。Session continueを含め、同じUIDと別UID、欠落/完了/停止中、予約再構築を検証。Phase 1は復元のデータ契約と参照選択、Phase 2で実評価・視覚演出を検証する。

## Phase 2の製品対応

[Phase 2内部契約](phase-2-implementation.md)に実装API・保存形式・描画保証範囲を記録する。Acceptedの数値期待値と規範fixtureは維持する。
