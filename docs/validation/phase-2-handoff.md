# Phase 2 実装への引継ぎ

Current: Phase 1は独立監査PASS・main受け入れ済み。Phase 2は正式な実装指示に基づいて実装し、[Phase 2報告](phase-2-report.md)で独立レビュー待ち。現行Snapshot 3 / Log 3。以下はPhase 1時点の引継記録を保全した原文である。

## Phase 1時点の記録


Status: Phase 1独立レビュー後に着手判断。Phase 1 PRの提出はPhase 2の自動実装承認ではない。

## 利用する製品境界

- `@simpresentary/project`: compile/load/Patch/schema。GUI/CLIから別実行モデルを作らない。
- `@simpresentary/core`: createRuntime/dispatch/advanceTo/evaluate/snapshot/restore/replay。rendererはpureなviewとproject definitionだけを使い、PRNG/時計を進めない。
- `evaluate`の出力はbaseとTemporalでありresolved valueではない。任意capture時刻はcloneをadvanceしてから観測する。snapshotにfont測定値やCanvas objectを混ぜない。
- animation時間は有理数life/sample/anchorC、controlのrate/direction/pause、definitionのphase/count/gap/alternate/fill。有限completeはCore schedulerが所有し、画面frameの到達判定を使わない。
- Restore VisualはResult.visualの有限要求/epoch-generation token/cancelPrevious。Coreに完了callbackをrootとして返さない。Reverseはverified trace条件を表示側で検査し、失敗全体をInstantへfallbackする。

## 優先する実装と受け入れ

1. browser/tools workspaceを必要な時点だけ追加。Canvas2D/group/world-screen/仮想cameraと共通のnumeric/keyframe直接評価を実装する。
2. [対応表](phase-1-fixture-map.json)のPhase 2の67expectedを全て製品評価へ照合する。104/190元fixtureを維持し、Phase 1の123項目も回帰検証する。
3. Replace勝者→Add昇順left fold→Multiply昇順left fold→constraint。baseを変更せず、Retarget capture境界でAdd/Multiplyの二重適用を防ぐ。lifeとsample、scopeとhistory policyを混同しない。
4. Playback P01〜P37のvalue、delay、negative phase、reverse/alternate/gap/finite終点/fillを検証。必要なカスタムBézier/開始delay等の描画定義は共通schemaへ明示追加し、時間予約との整合を検証する。delayは宣言scheduleでstartを遅らせる既存方式でも表現可能。
5. 視覚Reverse/Custom overlayはSession Tを使う。無限loopやbase編集・owner変更を自動逆演算しない。割込取消・自然logical complete・Content pause・target消失を検証する。
6. 最小validate/inspect/render CLI、固定browser/font/DPRのPNGとcapture metadata。asset bytes/hash/MIME、SVG allowlist、font readiness、root内IO/link拒否は実際のadapterで実装する。

Coreにはprivate full snapshotのみがある。Audience用の投影とRemote認証はPhase 3へ引き継ぐ。Phase 2の静止画を非公開原稿入りの成果物として誤配布しない。HTML/PDF/ZIP/公開SDK/license決定は受け入れに含めない。

## レビュー時の確認事項

[Phase 1報告](phase-1-report.md)と[開発手順](../development.md)の成功prefix/rollback、commitSeq除外、snapshot防御、単一/分割hash、所有権/完了ledgerを維持する。最大負荷時のcopy+検証コストは未測定なので、実際の描画負荷を加えて測定する。必要になった内部最適化を決定性の緩和で解決しない。


## Phase 1監査指摘対応後の注意

[現行報告](phase-1-report.md)の自己検証と独立再監査を区別する。fixtureのPhase 1側123項目はRuntime 31/helper 90/schema 2の証拠へ分類し、67項目はPhase 2のまま。描画で使用するlive集合はfill=restoreのcompletedを含まず、保存terminalのrestartはCore側でliveへ再分類される。

immutableなprivate recordをrendererが変更しない。Snapshot/evaluate/projectの返却copyだけを参照する。Coreのwriterを追加するときもrecord置換とrollbackを維持する。phase 2でRetarget capture/slot編集を追加する際は、これらの共通Core commandへ統合する。

Log format 3/JSON Linesと圧縮advanceはlogical Replayの契約。Phase 3の配信seqや欠番検査はauthority envelopeとして別途扱い、logical hash一致を同じwire cursorとみなさない。多数境界/最大規模にはflat state hash費用が残るため、[実測](phase-1-performance.md)を基に表示/authorityのcatch-up方針を検証する。

## 第2回監査対応後の保存・復元

Snapshot format 2/Log format 3を利用する。旧形式は明示拒否。JSONLはend必須で、通常importが欠落prefixを完全保存と誤認しない。成功prefix後の保存はその確定stateを終端とする。Renderer/capture/CLIはendまで検証されたReplay結果だけを完全な保存範囲として扱う。

deferredのsourceは既に配送したeventのoriginであり、新しい予定完了の予約ではない。再配送/完了latchと混同せず、Coreが保持するvisit/sourceをrenderer側で書換えない。新commandやcapture writerもCOW/不変binding/完全import検証を維持する。

今回の変更は多数境界の同期費用を全面最適化するものではない。1000予約等のflat hash/検証費用は[追加実測](phase-1-performance.md)に残し、Phase2でboundary budgetと成功prefixによるcatch-upを検証する。独立監査FAILの解除・thread解決は実装担当の自己評価で行わない。
