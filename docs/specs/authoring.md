# CLI と AI 向け制作

Status: Accepted — CLIの具体的名称は内部実装案。

## 制作サイクル

初期化→schema/参照検証→構造inspect→ID Patch dry-run→適用→capture画像→視覚検査→修正→local発表。CLIとGUIは同じproject validator/command/Core/rendererを使う。AI専用の隠れたruntimeやサービス接続を作らない。

以下は設計時の**提案CLI**。実装コマンドと対応範囲は [CLI](../cli.md) と [AI制作ガイド](../authoring/README.md) を正本とする。引数単位は明示し、`--time-ms`等のbare timeは設けず `--offset-ms` を使う。

```bash
simpresentary init my-presentation --template minimal
simpresentary validate my-presentation --json
simpresentary inspect my-presentation --kind objects --json
simpresentary patch my-presentation change.json --dry-run --json
simpresentary patch my-presentation change.json --output revised/
simpresentary render my-presentation --capture plans/routing.json --output routing.png
simpresentary render my-presentation --path plans/demo.json --visit routing:2 --offset-ms 1500 --output routing.png
simpresentary preview my-presentation --capture plans/routing.json
simpresentary render my-presentation --plan plans/review.json --output review/
simpresentary review my-presentation --plan plans/review.json --json
simpresentary serve my-presentation
simpresentary serve my-presentation --lan --tls-cert cert.pem --tls-key key.pem
```

`--state routing` のみはentryから一意のpathがある場合のsugar候補。一意性を証明できない場合は `capture.ambiguous` で候補を返し、任意に経路を選ばない。時間0でもentry/PRNG/来歴が異なるためstateだけで初期化しない。

## Capture / path / plan

captureはcaptureVersion、projectHash、initialSnapshotまたはseed/initialVariables、pathまたはlog、target position、viewport、renderer/font profileを固定する。pathは時刻付き外部eventと必要なadvance watermarkの列。transitionId/instanceIdなど期待結果をassert可能にする。

visit指定 `routing:2` は指定path内のrouting二回目の訪問。epochを跨ぐlogでは `(epoch, visitId)` または絶対seqも指定できる。`offsetMs`はそのvisitの復元も考慮したContent上の相対位置。完了や自動遷移でそのvisitから離れた場合はエラーにし、別stateの絵を黙って返さない。logの通し位置には `atSessionTimeUs` とroot seqの上限を指定でき、同時刻eventの前後を区別する。

sampleが内部完了境界と同時なら、既定は該当時刻の必須境界を全て処理した後。beforeが必要ならcaptureに`boundarySide: before`を明示し、検査用cloneで境界前の観測だけを行う。live操作の過去挿入とは別物。

無期限loopは有限個の位相点・期間上限をplanに列挙する。全state到達の探索はvisit上限/event上限/時間上限を必須にし、未探索範囲をreportする。分岐条件を満たす変数/interactionはpathで明示する。

## 診断と編集API

JSON diagnosticsはdiagnosticVersion、code、severity、file、JSON pointer、entityId、captureId、message、expected/actual、関連ref、omittedを持つ。stdoutは機械可読結果、stderrは人間向け進行。exit 0=成功、1=入力/実行失敗、2=指定policyのwarning、3=環境/readiness不足を推奨する。

PatchはbaseContentHashと安定ID、transaction、dry-run、出力先競合拒否を持つ。入力を既定上書きせず、明示in-place時のみbackup/revision保存する。presetは汎用track/actionへbakeし、AIが読める通常形式を出力する。

静止画は同じbrowser rendererを固定Playwrightで呼び出す。fonts/assets readinessを待ち、PNGとcapture.json（hash/path/visit/time/版/viewport）を保存する。batchはcontact sheetと全個別結果、reviewは検査範囲/omittedを返す。

## ガイド・Skillの後続構成

Phase 4で `docs/authoring/` に最小例、schema参照、ID編集、capture選定、診断修正、Audience秘匿/原稿付きRemoteの確認を整備する。`skills/presentation-authoring/` はCLIを呼ぶ薄い制作手順とし、モデル名/API key/外部AIサービスをruntime依存にしない。外部TypeScript制作helperも同じ通常projectへcompileする。

## 受け入れ条件

headlessでminimal→validate→patch→render→review→local発表/再読込が完走する。経路曖昧・無限探索・訪問不一致・時間単位違反を拒否し、dry-run/失敗時に入力不変。GUI同操作とcompiled hash一致。AIが構造化diagnosticから修正でき、見えないstateやloopを検査済みと誤報告しない。

静止画・contact sheet・検査JSONは制作/検証の成果物であり、HTML/PDF/ZIP等の公開配布機能とは別。後者は現在の要求外。Back後のcaptureはcurrentを再現するpath/logとSession位置、選択済animation anchorを使う。視覚effect中の確認はviewEffectId/Session offsetを明示、既定PNGは論理復元先のeffectなし表示を検査する。
