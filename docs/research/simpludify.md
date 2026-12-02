# Simpludify コード調査

本書の固定SHA・実装事実・初回検証範囲は維持する。設計への含意は初回調査時の評価で、現行仕様/再利用の自由度は [採用ADR](../decisions/README.md) と [現行再利用方針](reuse-strategy.md) を優先する。

## 調査入力

デフォルトブランチ main、コミット `805bfd1e653d375c257d85421366d36045a77cce`。package version 0.3.0。全ツリーを列挙し、実装・テスト・設定等136ファイルを取得し Git blob SHA を照合した。全機能監査・全テスト再実行ではない。

基点: [固定コミット](https://github.com/oz-coden/Simpludify/tree/805bfd1e653d375c257d85421366d36045a77cce)。以下はソース確認事実であり、Simpresentary の提案仕様と区別する。取得一覧は [manifest](source-manifest.json)。

|領域|ソース・公開シンボル|確認結果・制約|既存テストの根拠|
|---|---|---|---|
|Core/Host|packages/core/src/runtime/engine.ts: Engine、runtime/ports.ts: RendererPort/PreparedScene/FrameDriver、packages/web/src/game.ts: Game|Core は同期、Web が非同期 prepare/ready、キャンセル、Pixi 描画と frame を所有。描画 port は Scene に結合|tests/unit/architecture.test.ts, core-boundary.test.ts, lifecycle-boundaries.test.ts|
|固定ステップ|runtime/fixed-step.ts: FixedStepRunner.advance/reset|既定1/60秒、maxSteps=8、maxFrameDelta=.25。超過分を droppedSeconds として捨てる。停止/Scene変更で蓄積リセット|fixed-step.test.ts: 30/60/144Hz の600ステップ、端数・上限・再入|
|時刻・更新順|Engine.step、scene/scene.ts: Scene.step、foundation/timers.ts|秒 delta 累積。Input → Update → Integrate → LateUpdate → post-update → simulation tween → timer → Scene callback|architecture.test.ts, tween-clocks.test.ts|
|イベント|foundation/events.ts: defineEvent/EventBus.on/emit|symbol token、登録順同期配信。同一 token 再帰拒否、途中追加は現在配信に入らず解除は即時反映。async handler 拒否|core.test.ts, architecture.test.ts|
|入力|interaction/actions.ts: ActionController、action-frame.ts: ActionFrame、input.ts: InputSystem、input-source.ts|物理入力と論理 Action を分離。source 合成、境界 capture。Replay は DOM イベントでなく論理入力 frame|replay.test.ts, fixed-step.test.ts。ツリー上に actions/unified-input tests|
|乱数|foundation/random.ts: RandomManager/RandomStream/deriveStreamSeed|LCG32 と FNV-1a UTF-16LE の名前付き stream。snapshot に algorithm/state/calls。seed省略時は crypto または Math.random 取得|random.test.ts, replay.test.ts|
|Replay|runtime/replay.ts: ReplayRecorder/ReplayPlayer、replay-data.ts: parseReplayData|新品 Engine、同seed・初期乱数消費・版・Action schema、一つの Scene に限定。dt/pause/入力を記録。補助イベントは実行しない。seek/save-stateではない|replay.test.ts: Scene置換拒否、版/seed/schema不一致、input lock、予算|
|snapshot|Engine.snapshot|stepCount、Scene状態、elapsed/paused、乱数/入力、Actorの一部transformの診断。全Component/timer/tweenの復元APIではない|replay.test.ts は再構築したEngineの比較|
|Scene/Actor/Component|scene/scene.ts, actor.ts, component.ts: defineComponent/ComponentPhase|Scene→Actor→Component所有。依存は構造要件で自動schedulerではない。追加は次step、削除/disableは後続を抑制。retain/dispose明示|architecture.test.ts, scene-retention.test.ts, lifecycle-boundaries.test.ts|
|所有者と破棄|foundation/lifetime.ts: Lifetime/cleanupAll、Scene/Actor dispose|subscription/timer/tweenの破棄を所有者に結ぶ。複数cleanup失敗収集。非同期リソースはWeb|lifecycle-boundaries.test.ts, tween-clocks.test.ts|
|Camera/Viewport|graphics/coordinates.ts: Camera/createViewTransform/worldToScreen/screenToWorld/screenToPhysical|World/Screen/Physicalの型、fit/fill/adaptive、clip。Camera x/yは公称可視領域の左上で Scenistry の中心と異なる。回転なし|core.test.ts, architecture.test.ts|
|描画|runtime/ports.ts、packages/web/src/renderer.ts: PixiRenderer|抽象RendererPortはScene依存。Webはpixi.js 8.22.0。Core採用とHost採用は独立|architecture.test.ts。ブラウザ検証は今回未実行|
|Tween|foundation/tween.ts: Tween/TweenScheduler、Scene.tweens/presentationTweens|repeat/yoyo/pause/cancel、所有者・独立時計。ただしadvanceによる更新モデル。純粋直接評価の全面互換ではない|tween.test.ts, tween-clocks.test.ts, tween-composition.test.ts|
|headless/診断|Engine、foundation/diagnostics.ts/logger.ts、scripts/core-boundary.mjs|ブラウザなしでEngine生成/step可。専用headless packageはツリーにない。構造化エラー・logger port・依存方向検査|core-boundary.test.ts, game-replay.test.ts|
|SDK|packages/core・web/package.json、core/src/index.ts、scripts/build-packages.mjs/test-packages.mjs|npm workspace、Core/Web公開exports、distと型宣言、外部tarball consumerテスト|配布検証コード確認。レジストリ公開状態は未再確認|

パスは断りなければ packages/core/src/、テストは tests/unit/ を基点とする。

## 依存・権利

Core の package.json に runtime dependencies はない。Web は @simpludify/core 0.3.0 と pixi.js 8.22.0 に依存。root は private、Core/Web は publishable。TypeScript/Vite/Vitest/Playwright/Biome の構成と lockfile を確認した。Core の型設定は DOM/Node ambient を避け、import方向も検査する。

ルート・Core LICENSE は MIT、Copyright (c) 2026 oz-coden。所有者作成コードには利用・移植許可もある。第三者依存の全配布物まで今回審査済みとはしない。

## 設計への含意

Core/Host境界、明示時刻、入力抽象化、所有者破棄、固定境界のテストは有力。一方 ECS 全体を採ると JSON復元モデルと二重化する。Replay は複数状態のseek/再接続へ直接使えず、FixedStepRunnerの時間破棄も権威時計へ持ち込めない。実験は [検証報告](../validation/phase-0-report.md)。
