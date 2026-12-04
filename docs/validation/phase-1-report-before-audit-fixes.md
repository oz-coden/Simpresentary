# Phase 1 実装・受け入れ検証報告

この文書は監査対象HEAD `8c7551c13be29b94eefb95b6d49059fe1eb7c13a` の実装担当報告を保存した履歴資料。独立監査でFAILとなり、現在の受け入れ判定ではない。修正後は [現行報告](phase-1-report.md) を参照。

Status: Implemented, independent review pending。設計確定/main基準は`51d413fa30b4431439493b3fb3d63f84c6e5a462`。対象は決定論的Coreと最小project基盤。Accepted ADR-001〜008の主要挙動を変更していない。

## 成果物と判断

- private workspaceはcore/projectの二つ。CoreはES2022のみ、ProjectはTypeBox/AjvとCoreへ依存する。React/Canvas/Node IO/transport用の空packageは作成しない。
- 同期transactionでcopy→適用→不変条件→commit。rollbackの正確さを優先し、最適化や差分snapshotは後続実測で判断する。
- 整数μsのT/C対応、明示advance、名前付きPRNG、typed flat graph、declared guard/action、FIFO/予約、scope/UID、高水位採番、完全snapshot/exact restore/Back/log/replay/hashを実装した。
- animationは時間記録/制御/復元/有限完了予約/metadataまで。Replace/Add/Multiplyは定義・型・優先順位・開始順を保持し、描画算術を行わない。
- 視覚要求は即時論理commitと分離。ReverseはPhase 1にverified trace実装がないため常にInstant fallback。Customは有限template/target/取消tokenを検証して要求するだけで描画しない。
- 単一/分割JSONの共通正規化、strict schema、ID/ref/cycle/型/予算、ID Patch transaction/dry-run、明示identity migrationを実装した。

内部API、例、予算、hash正規化、成功prefix/失敗macrostepの扱いは[開発手順](../development.md)を正本とする。commitSeqを論理hashから除外し、完全snapshotには含める。Hostのadvance分割数で変わるcommitメタデータを意味状態の比較へ混入させないためで、Backで巻戻さない契約は維持する。

## A01〜A11

|ID|結果|製品側の根拠|
|---|---|---|
|A01|Pass|runtime: 30/60/144Hz、irregular/逆順/追加evaluate、固定tick分割、pause/reanchor。SHA-256をNode cryptoの100生成値と比較、PRNG原資産vector|
|A02|Pass|runtime/adversarial: 同時刻timer→root、rootSeq、FIFO/zero delay、handler→guard、priority/reenter、raise/action/boundary予算、完全rollback、成功prefix log|
|A03|Pass|runtime/adversarial: JSON snapshot roundtrip、名前付きPRNG、exact続行、再計算hashでも壊れたowner/予約/allocator/版/shapeを拒否|
|A04|Pass|runtime/adversarial: 離脱直前vars/PRNG/objects/base/notes/予約、entry/exit非再実行、T/seq/high-water維持、Back後分岐/再訪|
|A05|Pass|時間復元R01〜R24の全expected、runtimeでSession continue/State restore共存、同定義別UID、停止/完了release/paused/rate/direction、fallback/owner破棄|
|A06|Pass|restoration/playback/event fixture、runtimeでremaining/rateのceil・再予約、T残時間/C due維持、pause/完了/削除、epoch/generation delivery一致|
|A07|Pass|exactとBackの独立API、Backを含むReplay、12seed×20入力、途中境界/root失敗の成功prefix再現、版/project/hash/未知記録拒否|
|A08|Pass|ID/UID非再利用、高水位、所有者/対象削除、ledger GC、object/animation/timer/action/guard/time上限、非finite/overflow拒否|
|A09|Pass|project/adversarial: inline/split/正規形往復hash、型/ref/cycle/ID/不正JSON/path/数値/Add/Multiply拒否、Patch競合/全検証/dry-run/元データ不変、明示migration|
|A10|Pass（契約）|visual fixtureのPhase 1項目、mode enum/有限template/取消token/target fallback、表示なしBack、視覚mode間logical hash一致、自然logical完了を抑止しない|
|A11|Pass|ES2022 lib・types空でtsc、AST import/ambient検査＋禁止例を注入する製品test、Core依存packageなし、Node headless実行|

テスト実体は[tests](../../tests)。node:testは**103件成功、0件失敗、0件skip**。これはcase数でありassert呼出総数ではない。生成経路240操作や100値hash比較はそれぞれのtest内で反復する。規範fixtureの設計checker成功件数と加算しない。

## 既存fixtureとの対応

[機械可読対応表](phase-1-fixture-map.json)は元の5ファイル、104ケース、expectedの190項目すべてを列挙する。**123項目をPhase 1製品APIで照合、67項目をPhase 2へ引継ぎ**。`tests/fixtures.test.mjs`自身が元fixtureと対応表の全キー一致、Phase 1項目の実assert実行を検証する。

|group|今回の範囲|後続|
|---|---|---|
|composition 23ケース|C12/C13の非対応型error|実合成、clamp、overflow、Retarget、base/fill数値|
|playback 37ケース|P29〜P37のlife/sample/control/deadline項目|全ケースの描画value、delay/loop/alternate/fillの見た目|
|restoration 24ケース|R01〜R24全expected|描画された位相/視覚出力の確認|
|event 8ケース|E01〜E08全expected|通信/authority配送の実機適用|
|visual 12ケース|V02.effective以外の全expected（表示要求契約）|対応Reverseの実行、Custom/Reverse overlay表示|

Rのadapterは保存/現在の抽象recordを製品AnimationInstance/Temporalに変換し、製品restoreAnimation/animationDelayを呼ぶ。stopped currentは実装の不在recordへ変換する。Rの選択単体testに加え、runtimeからBackする統合testを持つ。Visual fallbackは描画適合条件の実装検証ではなく、Phase 1にtraceがない状況の要求契約である。

## 検証コマンド

Node 24.22.3 / npm 11.19.1 / Python 3、Linuxで以下を実施する。

|command|結果|
|---|---|
|`npm ci --ignore-scripts`|lockに従って導入成功|
|`npm run check`|build/typecheck、Biome、AST境界、schema一致、製品103件、文書/規範fixture成功|
|`npm run example`|next→Back→Replay一致、Session continueの時間位置一致|
|`python3 tools/check_docs.py`|内部link/ADR/schema関連文書、既存要件残存チェック、errors 0|
|`python3 experiments/design-review/check_contracts.py`|104ケース/190項目、errors 0。製品testとは別|

CIは[workflow](../../.github/workflows/verify.yml)で同じlock/checkをclean checkoutから実行する。実際のrun状態はPRのChecksを参照する。ローカル結果をCIの実施済み結果として記載しない。

## 再利用記録

|出典|対象|方式・変更|対応test|
|---|---|---|---|
|Simpludify `805bfd1e653d375c257d85421366d36045a77cce`|`packages/core/src/foundation/random.ts`のderiveStreamSeed/RandomStream.next|FNV-1a UTF16LE/LCG32を`core/random.ts`へ部分移植・改修。自動seed/manager/class lifecycleは除外、明示seed/安定stream ID/JSON状態/構造化errorへ変更|random-vectorsの3seed×3値、named stream独立、snapshot/Back/replay|
|Simpludify 同SHA|Core/Host、固定step、snapshot思想|設計継承。ゲーム用Scene/Actor/physics/replay実装への直接依存なし|固定tick・境界・host AST/ambient|
|Scenistry `59c3d3c237dc1ecc824952595b5203fee2d87294`|schema/Static、ID Patch、直接評価思想|設計継承。時間/履歴/モデル差が大きく、製品コードは新規。既存packageへ依存しない|project/fixture/temporal test|

PRNG vectorは固定SHAの元TypeScriptをNodeのtransformでメモリ内評価して取得した。最初のstrip-only試行はparameter property非対応で失敗し、transform modeで再実施して上記vectorを取得。元repoを書き換えず、CIでは保存した期待値だけを使用する。Phase 0のsource probe結果は更新していない。

## 発見・修正した問題

- BackのS時間を保存Cまでmaterializeせず、State restoreやcontinue fallbackで開始位置へ戻っていた問題を製品testで検出・修正。
- 複数予約の途中失敗で成功prefixをlogへ記録できない問題を修正。boundary監査記録から一件ずつ再実行し、同時刻の次の失敗境界を誤実行しない。
- boundary予算到達時に残り境界を飛ばしてwatermarkを進めないよう修正し、生成tickを保持。
- hold中のfalse guardを保留する/handlerを二重適用する/別visitへ古い保留を渡す問題を修正。
- snapshotの整合hashだけでは不正owner/予約欠落を防げないため、独立したshape/所有権/clock/allocator/完了予約検証を追加。
- 文書checkerが新規node_modulesの文書を走査しないよう、依存/generated/git directoryを除外。過去の結果と規範期待値は不変。

## 制約・次の判断

Phase 1の重大な仕様変更・未決事項はない。独立コードレビューでA01〜A11を再確認してからPhase 2へ進める。

- Canvas/keyframe実評価/合成算術/Retarget/camera行列/視覚演出/PNGは未実装。67項目を製品合成/描画testへ接続することがPhase 2の条件。
- asset bytes/realpath/link/保存/第三者素材の取り込み検査はIO実装とともに追加。Projectのresolverは安全なIOを代行しない。
- snapshot/logにはprivate notesを含む。Audience投影・認証・同期・Remote・TLSはPhase 3で実装/実機検証する。
- maximum budget付近の速度/heap/長時間稼働、異なるブラウザでの論理状態再現、phone/描画pixelは未測定。
- evaluateは現在の保持区間の観測。任意seek UI/CLI、capture plan/経路指定、schema旧版の非identity migrationは後続phase。

[Phase 2引継ぎ](phase-2-handoff.md)に依存境界と受け入れを整理した。
