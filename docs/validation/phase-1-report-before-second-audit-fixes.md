# Phase 1 実装・受け入れ検証報告

Status: Independent re-audit pending。Phase 1の監査指摘対応を実装した状態であり、独立監査のFAILを自己評価で解除しない。描画/UI/通信は未実装。

基準main/設計確定: `51d413fa30b4431439493b3fb3d63f84c6e5a462`。監査対象: `8c7551c13be29b94eefb95b6d49059fe1eb7c13a`。[独立レビュー](https://github.com/oz-coden/Simpresentary/pull/1#pullrequestreview-6167498838)のHigh 4、Medium 6、Low 1、Advisory 1に対応した。修正前の実装担当報告は[履歴資料](phase-1-report-before-audit-fixes.md)として保存する。

## 指摘別の対応

|ID|原因|実装と回帰根拠|
|---|---|---|
|H01|0-delayをevent本体だけでFIFOへ格納|予約UID/ordinal/epoch/owner/domain/generationと取消状態を保持。直前にowner/visitを照合。raiseと予約envelopeを分離。R01/R02、取消・再訪・混在FIFO・同ID再生成拒否/rollback|
|H02|Back選択候補がliveのみ|保存live/terminalを統一して選択、選択後status/fillで再分類。UID/startOrdinalを保存しgeneration/完了予約を新設。R03、scope/policy組合せ、位相100のterminal restart|
|H03|stopの存在確認がliveのみ|live/terminal共通のinstance解決。停止後のcontinue fallback、別UID非干渉、無関係ledger保持、失敗rollback。R04、P22、H03-extra|
|H04|キー照合だけでcontainer型や横断bindingを検証しない|Record/配列/必須/未知field、Gate予約、active寿命/完了印、UID/ordinal/generation/予約の不変binding、history順・owner・時計・予算を完全検証。R05〜R08と横断破損/正常pending|
|M01|root専用処理を内部配送でも受理|Back/pause/resume/emergency/holdはroot専用、animation.completeはRuntime生成専用としてraise/scheduleをcompile時に拒否。next/customは一般配送可能。R09/R10は適切なevent.internal拒否を検証|
|M02|Number中間積が丸められた後に整数検査|共通finiteSpanでBigInt計算後に最終safe範囲検査。compile/Core/Snapshotで共有。R11の寿命8000000000000003を正確に取得|
|M03|映射後の遠未来dueTをNumberへ早期変換|scheduler内の比較をBigInt化。要求終点以内の境界だけsafe整数へ変換。R12、pause/resume/Back/取消/Restoreの組合せ|
|M04|全state JSONコピー・履歴再検証・全予約sort・重複hash|明示的copy-on-write、private immutable履歴共有、検証済みframe/予約の再利用、定義索引、二つのheap、commit hash再利用、UTF-8 allocation削減。測定は[性能報告](phase-1-performance.md)|
|M05|eventだけcompile/PatchのID文法が異なる|ドットを許す共通event ID検証。builtin schemaを固定しadd/removeを拒否。R13とcustomのadd/set/remove/dry-run/参照切れ・失敗不変|
|M06|無制限の平坦操作配列を後で一括copy|no-op/連続advance圧縮、1MiB/4096記録のcanonical chunk、format 2とJSON Lines。全意味記録と初期完全Snapshotを保持し順次Replay。500001回、15000混合roots、成功prefix|
|L01|定数assertとhelper成功を一律Runtime証拠と表現|31 Runtime/90 helper/2 schema/67 Phase 2へ分類。R emitCompleteを実Back trace、E02を区別可能なイベントtrace、V logicalCommitを同期結果/state観測へ変更。R16/R22のRuntime統合追加|
|AD01|constructor chainを検出しない|静的/computed constructor accessを検出し注入test追加。完全sandboxではなく回帰防止という限界を維持|

## 不変性と検証境界

内部candidateはContentのmap/配列/clock/simulationを複製し、object/animation/streamの変更時にはrecordを置換する。予約recordとcommit済み履歴は不変。Backの編集候補は保存contentから独立に構築する。元stateと履歴は失敗transactionで変更されない。

完全な外部Snapshot/Log検証は常に行う。private Runtime内だけのWeakMap/WeakSetは、不変オブジェクトのcanonical表現・構造予算・自己検証とcommit済み履歴の検証を再利用する。現在時刻、owner、epoch、pending整合性、現stateの資源制限は引き続き確認する。外部入力にこれらの信頼cacheを与えない。

hashは従来どおり全意味stateのJCS互換正規形/SHA-256、除外はcommitSeqのみ。履歴や予約をhashから省略していない。混合操作の各段階でcache経由hashと完全Snapshotから再計算したhashも比較する。描画頻度の観測とadvance分割を別々に検証する。

## A01〜A11 修正後の自己評価

|ID|自己評価|根拠|
|---|---|---|
|A01|適合を確認|30/60/144Hz観測と別のadvance分割、不規則・逆順、固定tick、整数寿命/遠未来時計|
|A02|適合を確認|境界→root、FIFO/envelope失効、handler/guard/reenter、macrostep rollback/成功prefix|
|A03|適合を確認|完全Snapshot/Exact続行、再hash破損拒否、所有権/binding/shape、正常同時刻pending|
|A04|適合を確認|Backの離脱直前集合、非巻戻しcounter、連続Back/新枝、immutable履歴の書換え防止|
|A05|適合を確認|16 scope/policy組合せ、terminal各policy、同UID/別UID、stop/fallback、rate/方向/pause|
|A06|適合を確認|選択済み時間による新完了予約、一般T/C再アンカー、旧epoch/generation・owner失効|
|A07|適合を確認|Exact/Back分離、Replay、失敗prefix、圧縮/分割LogとJSON Linesの同値性|
|A08|適合を確認|UID/high-water、削除、GC、予算、rollback、不変データ共有と資源計測|
|A09|適合を確認|schema/ID/ref/cycle、単一/分割、Patch/dry-run/不変性、builtin配送・ID整合|
|A10|適合を確認（Phase 1契約）|有限視覚要求、fallback/token、同期論理commit、mode間logical hash一致|
|A11|適合を確認（現ソース）|ES2022/types空、AST禁止例/constructor、Core外部依存なし、headless|

独立監査の最終判定ではない。実装担当以外による修正後HEADの再監査でマージ可否を決める。

## 検証範囲と実行

製品testは154件を実行する。監査の35シナリオ（正常22・不適合13）を回帰testへ統合し、R09/R10のみ承認されたroot専用契約に従うcompile拒否を期待する。原規範JSONの104ケース・190項目は不変。

400混合操作の決定性/Exact/Replay、16 scope/policy、500001 no-op、500001進行advance、5000組のnext/back/go=15000 roots、既存の成功prefix・予算超過を検証する。生成testと固定fixtureの期待値を同じ実装ロジックで算出しない。

最終検証コマンド:

```bash
npm ci --ignore-scripts
npm run check
npm run example
python3 tools/check_docs.py
python3 experiments/design-review/check_contracts.py
```

性能測定はcheckと分け、[手順と生値](phase-1-performance.md)を参照する。テスト結果とCIの最終HEAD/件数はPRの対応コメントにも記録する。

## 維持した範囲・残存制約

- ADR-001〜008と5群の規範fixtureを変更していない。M01の配送分類・event ID文法・Log format 2・内部不変性は、既存原則に基づく明示的な具体化。
- Phase 2の描画算術、Retarget capture、camera行列、Reverse/Custom overlay、PNG/CLI/実IOは追加していない。未評価の描画をPASSと表現しない。
- flat state全量のcanonical hashと現在の生存/予約チェックは残る。多数の境界の一括消化と最大規模の同期処理には依然費用がある。実測値・実用範囲を性能報告に記録する。
- Logの意味記録量は実操作に比例する。自動checkpointで過去を捨てず、保存はJSON Linesを推奨する。プロセスの有限メモリ/ディスクという物理制約まで無限には保証しない。
- 単一Node/Linux環境での検証。実ブラウザ/phone/通信/TLS/画素の評価は後続phase。
- 旧不具合経路によるLogは新しい意味状態とhashが異なりReplayがdivergedとなり得る。外部SDK互換性や無言の旧データ書換えは提供しない。

PRNGの出典、固定vector、第三者依存版は[修正前の再利用記録](phase-1-report-before-audit-fixes.md)から変更していない。
