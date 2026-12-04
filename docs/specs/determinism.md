# 決定性・記録・再現

Status: Accepted — 外部向け互換保証ではなく同じ内部契約版での再現規約。

## 保証する範囲

同一のruntime契約版、正規化project/hash、初期状態/seed、受理済み外部イベント列と各時刻、明示的なadvance終点から、同じ**論理状態**を再現する。浮動小数点の描画中間値とpixelは別保証である。

|項目|保証・制約|
|---|---|
|イベント/同時刻|[events](events.md) の境界順・root seq・queue ordinal。network到着順を端末ごとに採用しない|
|乱数|seed必須。名前付きLCG32/FNV-1a UTF-16LE v1。algorithm/state/callsを保存・復元。renderは消費しない。暗号用途には使用しない|
|整数/数値|時刻/counterはsafe integer、JSON値はfinite。NaN/Infinity/undefined/関数/-0の不定表現を排除し-0は0へ正規化|
|float|JS binary64の基本演算を使用。超越関数・三角関数・環境の近似を論理guardに使わない。描画行列の微差は許容|
|補間|直接評価・固定反復Bézier。描画頻度に依存しない。animation完了は整数の予定境界で判定、値が目標へ近づいたかで判定しない|
|条件/遷移|型付き変数のeq/lt/and等の小さな式。評価順固定。任意JS/locale/フォント計測をguardにしない|
|serialization|順序に意味がある配列を保持、ID mapは正規化。versionと全復元要素を保存|
|異なる端末|branch/PRNG/整数時刻は同一契約で一致目標。public replicaはauthorityの確定差分を使いguardを再判断しない|
|pixel|同梱font・固定browser/viewport/DPRでgoldenを比較。OS、GPU、AA、Intl/emoji fallbackで差があり、全端末pixel一致は保証しない|

[ECMAScript Math.cos](https://tc39.es/ecma262/#sec-math.cos) は実装近似を許すため、描画行列をguardへ逆流させない。比較が必要なsimulation値は整数/固定小数点を使い、量子化規約を型ごとに固定する。

## hash

JSONの字句差と意味差を分ける。projectはdefaults展開・ref解決後の正規形を [RFC 8785 JCS](https://www.rfc-editor.org/rfc/rfc8785.html) とSHA-256で識別する。duplicate keyと不正Unicodeはparse時拒否。JCSはUnicode正規化を行わないため、文字内容を勝手にNFCへ変えない。asset hashは元bytes、font/compiled preset/plugin build等も依存manifestに含める。

論理stateHashはinteger/JSONの復元対象から作る。描画の計測値、render時刻、connection情報、token、volatile診断は除く。privateHashとpublicHashを別にし、秘密状態をpublicHash算出へ入れない。描画floatのpixel hashを決定性の代用にしない。

## Log / replay / seek

private log headerはproject/compiled/runtime版・hash、seed、初期変数、初期snapshot、time unitを記録。root eventは(rootSeq, sessionTimeUs, epoch, type, payload, commandId)、履歴restoreも新root eventとして記録する。派生timer/完了eventはCoreが再生成し、監査traceとして別に比較できる。派生eventをrootとして二重適用しない。

authorityのadvance watermark（tまで内部境界処理済み）を記録し、最後の入力後の時間進行も再現する。offline replayは境界を飛ばさない。checkpointはsnapshot+適用済rootSeq+watermark。seekは直前checkpointから必要event/境界を再実行する。履歴依存simulationの任意時刻評価を数式だけで済ませない。

stateIdだけでは表示は一意でない。複数経路・同状態再訪・loopにはcapture planかlog、epoch/visit/offsetを指定する。再接続はrole別snapshot+その後の連続commitで復元する。[authoring](authoring.md) と [session](session.md) を参照。

## 受け入れ条件

同一入力を30/60/144Hzで描いても論理hash一致。乱数消費のないevaluateを何回挟んでも同じ結果。checkpoint再開/最初からreplayが一致。逆順の任意sample評価で値一致。異runtime/projectを拒否。丸め境界、-0、巨大時刻、重複JSON key、不正Unicodeを検査する。実端末のpixel一致はこの合格条件に含めない。

## 合成・Backの再現入力

Add/Multiplyのleft fold順、Replaceのpriority/startOrdinal、instanceUid/所有者を保存する。Backを再生するにはSだけでなく直前Kが同じであることが必要。session logからKを再構築してからpolicy選択する。continue/restore/restartの選択結果をsnapshot/commitに含め、reconnectはその結果をexact適用する。視覚modeを変えても論理hash/PRNG/event順は同一。captureにはpathとSession位置を含め、Session continueがあるBack後の絵をstate/Cだけで一意とみなさない。

## Phase 1の具体化

stateHashは完全stateのうちcommitSeqだけを0へ正規化して算出する。commitSeqはHostのadvance分割で異なるcommitメタデータで、snapshotには保存しBackでも戻さない。rootSeq/epoch/allocator/予約ordinal/historyは除外しない。初期版はprivate full hashのみで、Audience向けpublic hashはPhase 3で追加する。Replayの成功boundary記録はrootではなく指定予約の再実行とhash検証に使う。[実装契約](../development.md)を参照する。

## 完全Log format 3と保存単位

全ての新規LogはformatVersion=3/runtimeVersion=1。短いLogはinitial/operations、長いLogはinitial/chunksを持ち、どちらもend manifestを必須とする。chunkはoperation配列のJSON文字列で、非空・1MiB/4096記録以内。JSON Linesはheader一行、非空chunk配列行、最後にend object一行。headerはprojectHashと初期完全Snapshot format 2を含む。全chunkを一括canonical-copyしない。旧Log format 1/2はreplay.incompatibleとして拒否する。

endは`{ kind: "end", chunkCount, recordCount, timeUs, rootSeq, hash }`。chunkCountは保存配列数（短いoperationsなら空=0/非空=1）、recordCountは圧縮後のdispatch/advance/boundary記録数。timeUs/rootSeq/hashは最終確定状態と一致させる。全counterはsafe整数、hashはlogical SHA-256。各記録のhash/境界UID順を検証したうえでendも照合する。JSONLはend後の追加行も拒否する。

末尾chunk/終端行の欠落、件数/watermark/hashの不一致をcomplete importでは拒否する。正当なprefixを禁止する意味ではないが、任意prefix読込APIは提供しない。失敗後の成功prefixは現在の確定stateまでを保存範囲とする完全Logとしてexportできる。明示checkpointをrestoreすれば、その開始stateからの新しいLogになる。endを含む全体を意図的に整合編集した入力の真正性までは認証しない。暗号署名は要求しない。

状態不変advanceは省略し、境界/dispatchを挟まない連続advanceは最後のwatermarkへ圧縮する。root/Back/境界/成功prefixを越えて圧縮せず、圧縮後の件数をendへ反映する。Hostの分割回数に由来するcommitSeqはlogical Replay/最終watermarkの比較対象に含めず、完全Snapshotでは保存する。

exportLogLinesは取得時点のheader/chunks/endを固定し、後続操作や複数exportで既存viewを変更しない。読み取りはheader 64MiB/2,000,000 nodes/depth128、各data/footer行1MiBの単位予算を守る。確定chunk文字列とReplay出力Logは実記録量に比例して保持する。JSONL化は全体一括文字列化を避けるが、無制限常駐/定メモリ処理を保証しない。catch-upの成功prefixを捨てず、必要なhost側分割はPhase2で測定する。
