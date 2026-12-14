# 開発ロードマップ

Status: Accepted — 2026-12-03レビュー反映。Phase 0〜5確定。Phase 6は独立受入前。公開/配布/自体licenseはどのphaseの必須条件にも含めない。

## Phase 0: 調査・設計・仕様確定

- 範囲/成果物: 固定SHA調査、採用ADR、各仕様、規範fixture、受け入れ・引継ぎ、旧結果の保存。
- 依存: 基準commitと設計レビュー決定。受け入れ: 相互整合、source事実と現行契約の区別、現要求の全対応、Phase 1 blockerなし。
- 検証: 文書checker、fixture算術/選択checker、残存検索、履歴結果のbyte一致、main tree照合。
- リスク: 文書/参照checkerの合格は製品実装の正しさを実証しない。

## Phase 1: 決定論的Core・最小project契約

- 範囲/成果物: core/projectを必要時に作成。整数時計、flat state、typed event/guard/action、macrostep、PRNG、object/base、snapshot/log/replay/Back、最小schema/ref/Patch、内部hash。animationはcomposition/timePolicy/UID/temporal record/予約/視覚mode等の契約と選択処理。描画/視覚演出の実装は行わない。
- 依存: Accepted ADRと[引継ぎ](validation/phase-1-handoff.md)。受け入れ: 同入力/時刻のlogical hash、exact restoreとBack選択の区別、scope defaults/UID/terminal/paused/予約整合、時刻/採番非巻戻し、transaction失敗不変、予算拒否。
- 検証: node:test/テーブルfixture、30/60/144Hz相当の観測、同時刻順、checkpoint/replay、rollback、型/import ambient境界、単一/分割project一致。ライブラリ互換版とlockを内部利用範囲で固定する。
- リスク: snapshot漏れ、UID/定義ID混同、continueと保存deadlineの不整合、演出待ちqueue混入。fixtureを製品テストに移す。公開SDK/ライセンス決定は着手条件でない。

Phase 1の実績: [監査対応と230製品test・A01〜A11](validation/phase-1-report.md)。独立監査PASS・mainへの受け入れ済み。規範190項目中123をRuntime/helper/schemaの証拠へ分類、67をPhase 2へ明示引継ぎ。[性能測定](validation/phase-1-performance.md)を追加した。

## Phase 2: 描画・アニメーション・仮想カメラ・最小CLI

- 範囲/成果物: Canvas text/shape/path/image/SVG/group、World/Screen/camera、直接評価、Replace/Add/Multiply、Retarget、loop/rate/phase/gap/pause/fill、Instant/Reverse/Customの表示専用演出、font/asset readiness。validate/inspect/render最小CLIとPNG/capture metadata。
- 依存: Phase 1と[animation](specs/animation.md)/[history](specs/history-restoration.md)のfixture。受け入れ: 合成固定順/型エラー/二重寄与なし、直接sample非依存、復元modeによるlogical差なし、Reverse fallback/割込、camera/HUD、live/headless同capture。
- 検証: 数値期待値全件、Playwright固定font/browser/DPR画像、readiness失敗、座標roundtrip、Retarget/削除/取消。300object/50tracksでPC16.7ms/phone33.3ms p95は暫定計測目標。
- リスク: float/fold、文字/Intl/OS差、overlayとlogical stateの混同、Canvas性能。過剰な交換frameworkは作らず実測で見直す。

[Phase 2実装・検証](validation/phase-2-report.md)と[Phase 3引継ぎ](validation/phase-3-handoff.md)を参照する。[PR #2 の正式受け入れ](https://github.com/oz-coden/Simpresentary/pull/2#issuecomment-7667813462)で確定。

## Phase 3: 発表環境・原稿付きRemote・端末同期

[操作手順](present.md)・[実装契約](specs/phase-3-session.md)・[自己検証](validation/phase-3-report.md)・[Phase 4引継ぎ](validation/phase-4-handoff.md)。[PR #3 と C16 は正式受入済み](https://github.com/oz-coden/Simpresentary/pull/3#issuecomment-7672478346)。会場の実機検収は別途行う。

- 範囲/成果物: Audience/Presenter/Remote、PC開始→一つのQR→原稿+操作、文字サイズ/固定操作/branch/経過/任意preview/sleep抑制、単一authority/WS、BC用途限定、role投影、再接続、clock補正、安全なlocal運用手順。
- 依存: Phase 2とexact snapshot。受け入れ: 通常接続で個別capability設定不要、PC+Remote操作共存、Audience notes漏えい0、重複/stale/旧complete拒否、snapshot転送race復旧、切断表示と古操作未再生。
- 検証: PC+phone実機、遅延/jitter/dup/gap、pause/Back後の選択済anchor同期、HTTPS/WSS/証明書/共有network/permission/client isolation、sleep失敗、PC単独fallback。RTT<=40ms foregroundの位相差p95<=50msは検証目標。
- リスク: TLS/phone制約の運用はこのphaseで決める。安全でない暗黙fallback禁止。未対応環境と回避手順を明記する。

## Phase 4: CLI・AI向け制作・検証環境

- 範囲/成果物: init/validate/inspect/Patch dry-run/presets、path/log/visit/Session時刻capture、batch PNG/contact sheet/review、通常JSONを生成する外部TS helper、AI制作ガイド。node/GUIとの共通データ。
- 依存: Phase 1–3。受け入れ: AIが生成→診断→ID部分編集→静止画/視覚検査→Remote付き実発表まで完走、GUI不要。曖昧経路・無限探索・単位違反を拒否。
- 検証: CLI E2E、入力不変/dry-run/競合/原子保存、単一/分割往復hash、Back+continueのcapture再現、canary/検査omitted。
- リスク: 実行来歴を省いたcapture、未検査loopの誤断定。HTML/PDF/ZIP/npm/OSS等は範囲・受け入れから除外する。

[Phase 4 正式完了](https://github.com/oz-coden/Simpresentary/pull/4#issuecomment-7675468100)・[第2回独立監査 PASS](https://github.com/oz-coden/Simpresentary/pull/4#pullrequestreview-6320554574)・[制作手順](authoring/README.md)・[自己評価](validation/phase-4-report.md)・[引継ぎ](validation/phase-5-handoff.md)。

## Phase 5: GUIエディター

- 範囲/成果物: canvas/tree/inspector、group、keys/easing/composition/timePolicy、camera、sequence/graph、notes/assets、preview、Undo/Redo、copy/paste、保存復旧。
- 依存: Phase 4の共通command/captureとPhase 3発表app。受け入れ: GUI/CLI同commandのhash一致、ID/ref維持、編集Undoと発表Back分離、live発表を黙って変更しない。
- 検証: Playwright編集/履歴/drag/clipboard、DPR/camera、focus/日本語入力、save失敗、合成段階とscope/timePolicyを別項目として編集。
- リスク: 巨大App/二重runtime/無制限履歴。役割を分け、bytesはhash共有する。

[Phase 5 正式完了](https://github.com/oz-coden/Simpresentary/pull/5#issuecomment-7695966772)・[GUI 手順](editor.md)・[実装評価](validation/phase-5-report.md)・[引継ぎ](validation/phase-6-handoff.md)。

## Phase 6: 統合検証・実用性改善

- 範囲/成果物: routing全scenario、手元PC/phoneの対応範囲、10分loop/同期、100回navigation/Back/reenter、診断・復旧手順、実測報告と既知制限。
- 依存: Phase 1–5の適用部分。GUI前の実発表も先行検証する。受け入れ: 再接続hash、原稿秘匿、合成/復元fixture、Remote可読性/操作性、安全な接続手順、長時間資源の安定。
- 検証: unit/contract/CLI/browser/実機/敵対入力。試した環境と未試験を明示。公開パッケージング/第三者互換試験を要求しない。
- リスク: 実機差/文字差/ネットワーク運用。利用する環境での実用性を優先し、性能閾値・UIを結果から改善する。

[統合報告と F01〜F07](validation/phase-6-report.md)・[経路変更の教材](../examples/phase6/README.md)・[74条件の自己評価](validation/phase6/acceptance.json)。製品の独立受入と、本人 PC・会場での[運用承認](validation/phase-6-device.md)を分けて記録する。

## 継続判断

新しい主要挙動はADR/仕様/fixture/受け入れを一緒に更新する。実装上の関数名・依存版は内部裁量。Deferred項目を既存phaseへ黙って復活させない。

## Phase 3 追加受け入れ条件 C16

[Windows ネイティブの正式発表](specs/windows-io.md)を必須とする。Windows 11 x64、Node 24、ローカル NTFS が主要対象。Linux の継続回帰と両 OS の CI 成功が前提。会場への投入には [本人の端末と会場での確認](windows.md)を別に行う。
