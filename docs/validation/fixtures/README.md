# 規範fixtureの索引

これらは確定した契約の具体例であり、Simpresentary製品projectや実装済みruntimeのtestではない。fixtureVersion=1、IDは全fileで一意、expectedは手で定めた期待値。時間は整数μs、rateは有理数対。保存再生位置の詳細構造は内部実装で具体化する。

|fixture|検証対象|主な実装phase|
|---|---|---|
|[合成](animation-composition.json)|Replace/Add/Multiply、fold/型/constraint、Retarget capture、base|定義検証Phase1、実評価Phase2|
|[再生](animation-playback.json)|無限/有限/gap/phase/reverse/alternate/rate/pause/fill/制御変更/ceil|時間契約Phase1、実評価Phase2|
|[時間復元](animation-restoration.json)|scope defaults、S/K存在、UID、paused/terminal/速度/方向、予約|Phase1/2|
|[視覚復元](restore-visuals.json)|Instant/Reverse/Custom、適用/fallback/割込、logical complete区別|契約Phase1、表示Phase2|
|[event契約](event-contracts.json)|同時刻順、T/C予約、epoch/generation、exact restore|Phase1|

R fixtureのsaved=falseはSに存続しないinstance、targetExists/ownerExistsは論理復元後の候補に対する整合検査。壊れた保存snapshotを許容する形式ではない。deadlineのnullは予約なし。定義が同じでもUIDが違えばcontinue元にならない。

`python3 experiments/design-review/check_contracts.py`で参照算術/選択を確認する。製品event queue、validator、renderer、networkを実行せず、これだけでPhase 1/2受け入れとはしない。製品実装は同じfixtureから実際のAPI出力を検証する。

## Phase 1製品への対応

[全104ケース/190項目の対応表](../phase-1-fixture-map.json)と`tests/fixtures.test.mjs`で、123項目の製品実assertと67項目のPhase 2引継ぎを管理する。元JSONと期待値は変更しない。結果と制約は[Phase 1報告](../phase-1-report.md)を参照する。

監査対応後のPhase 1側123項目は、Runtime観測31・製品helper90・schema検証2として区別する。helper単体の成功はRuntime全体の統合保証ではない。Rの完了非発行、E02のイベント順、Vの即時commitは実API結果から検証し、R16/R22はRuntime Back経路でも回帰する。規範JSONは変更しない。
