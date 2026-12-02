# アニメーション

## 定義と実行の分離（推奨）

Definitionはtarget/property、keys（offsetUs/value/easing）、durationUs D、playback、fill、priority、scope。InstanceはinstanceId/start C/travel anchor/sample phase anchor/lifeTravel/pause/rate/owner/完了印。毎frame値を蓄積せず、現在Cから直接求める。開始/停止/速度変更/pauseはeventでinstance状態だけを変更する。

数値trackを初期対象とし、色は規定sRGB channel補間、離散値はstepのみ。複数propertyは一instanceで同時に開始・停止する。key時刻は昇順重複なし、最初0、最後D。開始値省略はstart時の合成済み値をcaptureしてkeyへ固定する。baseの毎frame再読取をしない。

## 連続時間と反復

D>0、gap G>=0、P=D+G。rateは符号付き有理数、0はpauseと同義。travel uは `abs(rate)*(C-C_anchor)+u_anchor`。phase bは正負のμsを許容し、無限反復ではq=u+b、`k=floor(q/P)`, `r=q-kP`（Euclidean moduloで0<=r<P）とする。alternateはkの数学的な奇偶（負数も含む）を用いるため負位相でも正しく反転する。rateの分子/分母はsafe integer、分母>0、演算中のoverflowも検査する。予定境界のceil除算は整数演算で行い、必要なら内部BigIntを使うがsnapshotはJSON整数対にする。

local位置s=min(r,D)。G中はその周期の終端を保持する。direction=reverse、rate<0はそれぞれ向きを反転し、alternateは奇数周期でさらに反転する（XOR）。正方向はs、逆方向はD-sをkeysへ与える。速度の符号変更は現在位置と向きを新anchorへ変換し、直前値を保つ。符号変更だけで端点へjumpさせない。実装はlifetimeの消費量lifeTravelとsample用phase anchorを別に保存し、符号変更では現在のlocal位置と周期の向きから新sample anchorを逆算する。lifeTravelは戻さず有限寿命も延長しない。

単発はuを[0,D]へclamp。repeat count=N（総再生周期数、N>=1）の稼働spanはL=N*P-G。phaseはサンプル位置だけをずらし、Lを縮めない。有限+phaseでは終了値が途中位置になり得ることを明示する。無期限はcount省略、JSONにInfinityを格納しない。

u=Lに達した有限終了ではterminal sampleを使う。q=L+bがPの倍数なら**直前周期のr=D**とその周期の向きを選ぶ。それ以外は通常rをDへclamp。これは連続時間の左極限を端点として定義する規則であり、Scenistryの`stop-1 frame`を移植しない。b=0,G=0の単発/有限normalは必ず最終key値で終わる。終了境界は整数μsでceilしてscheduleし、sampleはLにclampする。

## ライフサイクル・fill

|scope|終了条件|
|---|---|
|session|content runtimeの終了まで。state遷移をまたいで継続|
|state|開始visit離脱で取消。reenterでは旧instance終了|
|object|owner object削除まで|
|manual|明示stopまで。ただしtarget削除時は常に取消|

pauseは現在travelをcaptureしCとのanchorを外す。resumeはそのtravelを現在Cへ結ぶ。rate変更も同様。historyはanchor/travel/完了印を含むcontent snapshotを復元する。

fill=holdは終了時の値をfrozen contributionとして残す。fill=restoreは終了時contributionを除き、最新base/低priority trackを表示する。「開始前baseに巻戻す」とは限らない。stopはfill適用か即時releaseかをcommandで指定し、既定release。終了済みfrozen値もinstance予算対象、同channelの次startで置換する。

無期限loopは自然なcompleteを出さない。有限instanceは予定境界でcompleteを一回だけ出し、描画完了を待たない。各周通知は初期省略。必要なら正の周期timerとして独立に定義し無限microstepを生まない。

## 競合・基準値（要レビュー: ADR-004）

property channelごとにactive/frozen contributionのpriority最大を採用し、同priorityはauthorityが付けたstartOrdinal最新を採用する。cameraも同じ規則。隠れたinstanceの時間は進む。additive合成は型別意味と数値誤差が増えるため初期非採用。既定startは同target/property/channelの旧contributionを取消し、現在評価値からretargetする（同instanceの非競合propertyは継続する）。明示別channelのみpriority合成できる。

base変更は将来の基準値を変更する。active instanceのcaptured keyを自動変更しない。現在見える値を変えたい場合は `retarget` を使う。fill=restoreで最新baseが現れることをdiagnostic/GUIで説明する。

## 補間・検証

linear/hold/cubic ease、custom cubic Bézier [x1,y1,x2,y2]。初期は各値[0,1]、xの24回二分探索を規約化しovershootは後続。key間は左keyのeasing、正確なkey位置ではkey値を返す。配列順による曖昧な重複keyは拒否。

境界0/D/P、負phase、G、count=1/2、reverse×rate符号×alternate、pause/resume、rate変更、hold/restore、priority/retarget、state跨ぎ、delete取消をtable testにする。有限+phaseのterminal規則を特にgolden化する。これらの新契約はPhase 0では未実装である。
