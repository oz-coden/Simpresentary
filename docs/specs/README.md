# 基本仕様の索引

設計レビュー反映後のAccepted契約を掲載する。製品実装済みという意味ではない。内部API/CLI名・実測予算は実装で具体化する。[ADR](../decisions/README.md)のAcceptedとDeferredを区別する。文書間で重複した説明より、各領域の正本を優先する。

|領域|正本|主な契約|
|---|---|---|
|実行|[runtime](runtime.md)|変更API・観測API・snapshot|
|再現性|[determinism](determinism.md)|保証範囲、hash、replay/seek|
|時刻|[time-model](time-model.md)|整数μs、Session/Content/State/Animation/Render/Simulation|
|進行|[state-machine](state-machine.md)|遷移、履歴、経路、割込|
|イベント|[events](events.md)|順序、macrostep、timer、上限|
|表示構造|[scene-graph](scene-graph.md)|ID、所有、親子、描画順|
|履歴復元|[history-restoration](history-restoration.md)|論理/時間/視覚の分離、policyと所有権|
|アニメーション|[animation](animation.md)|直接評価、反復、競合、lifetime|
|カメラ|[camera](camera.md)|中心座標、変換、viewport|
|描画|[renderer](renderer.md)|比較選定、文字、アクセシビリティ|
|データ|[project-format](project-format.md)|分割/単一JSON、assets、hash、migration|
|原稿|[speaker-notes](speaker-notes.md)|選択と公開境界|
|同期|[session](session.md)|authority、protocol、再接続、権限|
|Remote|[Relay](relay.md)|外向き WSS、資格、暗号、切断、資源上限|
|GUI|[editor](editor.md)|共通command、履歴、preview|
|制作|[authoring](authoring.md)|CLI、AI、経路・時刻指定|
|安全性|[security](security.md)|信頼区分、IO、予算、原稿除外|
|将来の配布|[export](export.md)|Deferred、現在の要求外|

## 用語

- Project: 不変の制作定義。projectId は名称上の識別、contentHash は内容の識別。
- State: 発表の論理的な進行点。Scene Graph とは別物。
- Visit: State に入った一回の訪問。stateId が同じでも visitId が異なる。
- Epoch: 履歴復元等で実行枝を切り替えた世代。Session の通し seq と時刻は巻き戻さない。
- Object: project 全域の安定 ID を持つ視覚要素。state 遷移で再生成を要求しない。
- Animation Definition / Instance: 不変な再生定義 / 実行中の開始位置・pause・所有者等。
- Command: 操作要求。Event: authority が受理・正規化した入力、またはCoreが派生させた内部事象。
- RootSeq / CommitSeq: 外部入力台帳の通し番号 / 内部境界・watermark通知も含めた配信commit番号。protocolのseqはCommitSeq。
- Macrostep: 一つの入力と、それに因果的に生じる内部処理を安定状態まで原子的に実行する単位。
- Snapshot: 復元可能な実行状態。診断用 inspect、project、公開投影とは異なる。
- Capture: project + 初期値 + 経路/log + 訪問位置 + 時刻を固定した評価対象。
- Session Clock: セッションの単調な論理時刻。Content Clock: 一時停止・履歴復元できる表示内容の時刻。
- Audience projection: 原稿・秘密を除いた表示用project/状態/差分。表示modeと権限は別。

`public`はAudienceに送信可能な範囲を意味し、インターネット公開・OSS・配布を意味しない。instanceUidは生成同一性、definitionIdは定義同一性、deliveryGenerationは完了通知失効用。Snapshot exact restoreとBackによる選択復元を区別する。

## Phase 3 での具体化

[Session v1](phase-3-session.md)と[運用手順](../present.md)を参照する。Project v1 は object、asset、variable の任意 access を追加し、発表環境は role ごとに投影する。発表用の実装範囲、制約と未検証領域は[検証報告](../validation/phase-3-report.md)に記載する。
