# 開発手順・内部API

現在はprivate ESMのcore/project/browser/toolsを利用する。Phase 1時点のcore/project API記録を以下に残し、Phase 2の追加手順は末尾に記載する。公開SDKの互換契約ではない。

## 再現手順

検証環境はNode.js 24.22.3 / npm 11.19.1 / Python 3。Node enginesの下限は24、現行 CI は 24.22.3 と 26.x の両方を使う。Python checkerは標準libraryのみ。

```bash
npm ci --ignore-scripts
npm run check
npm run example
```

`check`はbuild/typecheck、Biome、AST依存境界、生成schema一致、node:test、文書と規範fixtureの順に検査する。`npm test`だけでも先にbuildする。`npm run format`は書換え、`npm run lint`は読取り検査。schemaを変えた場合は`npm run build`後に`node scripts/schema.mjs`を実行する。dist/node_modules/tsbuildinfoはcommitしない。

[最小project](../examples/minimal/project.json)と[実行例](../examples/minimal/run.mjs)は描画を必要としない。next→Back→Replayの実行結果を表示し、Session animationが800,000μsの再生位置を維持することをassertする。

## 依存と配置

|境界|実装|依存|
|---|---|---|
|Core|model、value/正規化/hash、有理数、PRNG、animation時間、delivery token、runtime、snapshot|ES2022標準のみ、外部packageなし|
|Project|TypeBox schema、Ajv構造検証、意味検証、compile、split解決、Patch、migration|Core、TypeBox 0.34.52、Ajv 8.20.0|
|開発|型/AST検査、format/lint、node:test|TypeScript 6.0.3、Biome 2.6.8|

TypeScript 7.0.2では従来Compiler APIのroot exportが利用できなかったため、AST検査に必要なAPIを備える6.0.3を採用した。新しい不安定APIの導入は不要。選定版でstrict/ESM/Composite、TypeBox/Ajvの型とschemaの一致を実行検証する。解決版とintegrityはpackage-lock.jsonを正本とする。

第三者条件: TypeScript Apache-2.0、Biome MIT OR Apache-2.0、TypeBox/Ajvとfast-deep-equal/json-schema-traverse/require-from-string MIT、fast-uri BSD-3-Clause。各installed packageのpackage.jsonと同梱licenseを確認した。開発者所有コードの再利用は[実装記録](validation/phase-1-report.md)を参照する。

## Project API

```ts
compileProject(input: unknown): CompiledProject
parseProject(text: string): CompiledProject
loadProject(input, readText: (relativePath: string) => Promise<string>): Promise<CompiledProject>
projectJson(compiled): Json
applyPatch(compiled, { baseHash, operations }, { dryRun? })
migration(input, fromVersion, toVersion)
```

型と[生成JSON Schema](specs/project.schema.json)の唯一の源は`packages/project/src/schema.ts`。文字列入力はduplicate key、不正Unicode、非finite、単体4MiB/depth64を検査する。in-memory入力にもJSON値、schema、16MiB正規化予算を適用する。

collectionはinline配列または`{ "files": ["states/a.json"] }`。fileは一entityまたはentity配列。参照先を明示順に読み、normalized collectionをID順に並べる。actions/handlers/transitions/keysの意味順は保持する。split resolverは正規化相対pathだけを受ける**IO capability**であり、自身ではファイルを開かない。呼出側の安全なrealpath/NOFOLLOW/link検査、asset bytes/hash/MIME検査、atomic保存はPhase 2/4のIO側で実装する。

初期schemaのentityはvariables/events/objects/states/animations/notes/assets/visuals。必須はschemaVersion=1/projectId/entryStateId/states。`sequence`は各隣接stateにnext edgeを展開する補助記法で、明示nextとの競合を拒否する。components/themes/plans、任意metadata/extension、公開・非公開投影はまだ追加しない。未知fieldは拒否する。

Patchのoperationは`{ collection, id, op: "set"|"add"|"remove", value? }`。setはIDを維持してentity全体を置換する。順序配列はentityの置換で明示編集する。baseHash違い、参照切れ、型違い、500操作超を拒否。原project/patchは常に不変で、新しいcompiled candidateと変更一覧を返す。dry-runも同じ全検証を行うが、呼出側は保存を行わない。migrationは明示v1→v1 identityのみで、未知版を推測しない。

## Runtime API

```ts
const runtime = createRuntime(compiled, { seed: 42 });
runtime.dispatch({ type: "next", payload: {}, timeUs: 200000, rootSeq: 1 });
runtime.advanceTo(300000);
const view = runtime.evaluate();
const checkpoint = runtime.snapshot();
const resumed = restore(compiled, checkpoint);
const verified = replay(compiled, runtime.exportLog());
```

例外は`CoreError`のcodeとdiagnostics（code/path/message）で診断できる。CompiledProjectはProject compilerを通した内部値が前提。Coreはcompiled hash/contractVersionを確認し、transactionとsnapshotに独立した不変条件検査を行う。未検証JSONを型castしてCoreへ渡す利用は対象外。

時刻はsafe整数μs、seedはuint32。名前付きstreamは安定ID文法。変数はnumber/string/boolean、式はliteral/variable/payload/clock、guardはtrue/eq/lt/gt/and/or/not。action unionは`packages/core/src/model.ts`と生成schemaに固定する。実行するJavaScript callbackはprojectに持たせない。

`next`以外の状態移動・分岐・internal処理は宣言event/edgeで定義する。builtinはback/pause-content/resume-content/emergency-stop/hold-progression/animation.complete。handlerを宣言順に適用後、guard/priorityを評価する。exit→旧State資源破棄→transition actions→state設定→notes既定→entry→FIFO。transition actionsのState資源は新visitにbindingし、State Clock式はentry時計リセット前の値を参照する。

objectは明示create/removeまでruntimeで生存し、group削除は子を再帰削除する。IDは宣言済みobjectから選び、一度使用したIDの再createは拒否する（Back復活は別）。アニメーション・予約はSession/State/Object/Manualのownerを持つ。baseは数値寄与と別の記録で、描画合成をまだ行わない。simulationとanimationの同property二重writerはcompileエラー。

`hold-progression`中もauto eventの非遷移handlerは実行し、最初の成立した遷移eventだけをvisit内に保持する。解除時はhandlerを重ねずguardを再評価し、manual遷移で保留を失効させる。これは演出待ちの発表者操作queueではない。

## 原子性・時刻・観測

root時刻までの予約を先に(time, ordinal)順に処理し、派生raise/0-delayをFIFOでdrainする。各境界とrootはそれぞれmacrostep transaction。root失敗でも、それ以前に成功した時間境界まで巻き戻さない。失敗macrostepだけは変数/PRNG/allocator/予約を含め完全rollbackする。boundary予算超過では成功prefixまで保持し、残りのtickや予約を捨てず、後続advanceでcatch-upできる。

`evaluate(t)`はcommit済みT以下で、現在保持するclock/animation anchorより前でないsampleだけを観測する。純粋で逆順sampleも可能だが、過去の別state/基準値へseekするAPIではない。任意経路のseekはcheckpoint/logを復元したcloneをadvanceする。未commit未来時刻は拒否。Phase 1のviewはobject/baseとanimation時間情報までであり、描画フレームやcamera行列は返さない。

固定stepは`simulation: { stepUs, actions }`。C_origin+k*hを飛ばさず実行する。表示補間・直接評価済みpropertyとの連携はPhase 2。rate/life/sampleは有理数対、整数deadlineはBigIntでceil計算し、JSON化できないBigIntを状態に持たない。

## Snapshot / Back / Log

snapshotはformatVersion=2/runtimeVersion=1/projectHash/state/stateHash。完全stateにT/seq/epoch/seed/clock、vars/PRNG、object/base、instance/binding/時間制御、予約、完了ledger、allocator/high-water、履歴を含める。stable境界でのみ取得する。exact restoreはそのまま復元し、Back policyを適用しない。

Backは離脱直前frameの論理集合を復元し、現在TへCを再anchor。同UIDだけをcontinue元とし、Session continue/他restore既定、restartを上書き可能。保存位置を保存Cまでmaterializeしてから選択する。一般T予約は保存remainingを現在Tへ、C予約はdueC維持。animation予約は全て再構築、epoch/generationを更新する。履歴frame数の上限では最古frameを解放し、byte予算超はtransactionを拒否する。

stateHashはJCS互換の有限JSON正規化＋SHA-256。**commitSeqのみ**を除く。commitSeqはHostのadvance分割数で増える内部commitメタデータで、snapshotには正確に保存し、Backで戻さない。同じ意味状態/同じTの比較からだけ除外する。T/rootSeq/epoch/UID/予約ordinal/PRNG/history等はhashに含む。Phase 1はprivate full state/hash/logのみ。Audienceへ渡せる投影ではない。

Logは初期完全snapshotとdispatch/advance/boundary記録。boundary記録は成功prefixを再現する内部監査で、rootに変換しない。Replayは指定UIDの予約を一つずつ再実行し、各hashを照合する。同時刻の次の境界が失敗しても、直前の成功prefixを再現できる。視覚modeは論理再現に不要。Instant/Reverse fallback/Custom requestは別Resultで、実描画と完了callbackはまだ持たない。

## 検証と限界

[実装検証報告](validation/phase-1-report.md)、[fixture全項目対応](validation/phase-1-fixture-map.json)、[Phase 2引継ぎ](validation/phase-2-handoff.md)を参照する。A01〜A11は製品APIと不変条件で検証し、設計checkerの結果と区別する。AST禁止依存検査とDOM/Node ambient無し型検査は回帰防止であり、任意JavaScriptのsandboxではない。

snapshotの外部copyと内部candidateを区別する。内部はcopy-on-writeと検証済み不変履歴の共有を利用する。監査前後の性能・資源測定は[性能報告](validation/phase-1-performance.md)を参照する。描画/画像/実機/ネットワークの品質は未検証で、それぞれ後続phaseの受け入れで確認する。


## 監査対応後の内部APIと実装規約

- object/base、animation/temporal、PRNG streamを変更するときはrecordを置換する。履歴/予約/projectから共有したrecordへ直接書き込まない。map/配列/clock/simulationはtransaction-owned。
- Snapshot/Log importは完全検証。private canonical/検証cacheを外部入力へ使わない。cached hashはcommitごとに更新し、外部Snapshotからの再計算とも比較する。
- root専用操作とRuntime completionの分類は[events](specs/events.md)。ドット付きcustom event IDはcompile/Patchで共通。
- `exportLog()`は完全Log format 3を返す（短いoperations配列または長いchunks文字列配列、必須end）。`exportLogLines()`はheader/chunks/endの安定したiteratorを返し、後続操作で取得済みviewを変更しない。
- `replay(project, log)`は両formatを検証する。`replayLogLines(project, lines)`は文字列iteratorを順に読む。headerは64MiB/200万node以内、chunkは1MiB/4096記録以内。JSON Linesを巨大な平坦配列へ戻す必要はない。
- 意味記録を自動削除しない。長い保存にはJSON Linesを逐次fileへ書くadapterを使う。実ファイルIOは後続phaseの責務。
- constructor accessのAST拒否は安価な回帰防止。動的な任意JavaScriptの完全sandboxや禁止依存の形式証明ではない。

性能測定（build後、検証コマンドとは逐次実行）:

```bash
BENCH_OUTPUT=/tmp/simpresentary-after.json node --expose-gc scripts/benchmark-phase1.mjs
# 別の固定HEADを同じharnessで測る場合
TARGET_ROOT=/absolute/path/to/baseline BENCH_OUTPUT=/tmp/simpresentary-before.json node --expose-gc scripts/benchmark-phase1.mjs
```

TypeScript/lock/PRNG出典と外部依存は監査前から変更していない。第三者依存や汎用永続データ構造libraryは追加していない。

## 第2回監査対応: 名前・保留配送・完全Log

予約名と予約UIDは異なる。macrostep内の0-delay配送がowner/visit失効で無効になった場合、同名登録時に有効性を確認して古い名前bindingを解放する。FIFOの旧entryは取消済みtombstoneとして残し、配送時のpointer/UID照合で新予約を削除しない。有効な同名予約の重複はtimer.duplicate。正のdelayも同じowner lifetimeに従う。

Snapshot format 2のdeferredは`{ type, payload, visitUid, source }`。一般eventは`source: { kind: "event" }`、有限completionは`{ kind: "animation", generation, targetUid, owner, startOrdinal }`。root専用操作は不可。payload schema/64KiB、現在visit/hold/対象edge、allocation/binding/世代を検証する。一般予約IDはcompile/Runtime/importで共通identifier。current/historyのvisit UIDは重複せず、同state再訪は別UIDとなる。

completionのsourceは既に配送したrunのoriginであって未来の予約ではない。handlerのstop/remove後にinstanceが不在でも、allocatorと保存bindingが有効なら保留を復元できる。Back restart後の新runより古いgenerationの保留も成立する。同じgenerationの未完了activeをcompletionとして持ち込むことは拒否する。これは完全到達可能性の証明や入力の真正性認証ではない。

Log format 3の詳細は[記録仕様](specs/determinism.md)。objectには必須end、JSON Linesには最後のend行を持たせる。endはchunkCount/recordCount/timeUs/rootSeq/hashを検証する。recordCountは圧縮後のdispatch/advance/boundary総数、chunkCountは非空保存配列の数（短いoperationsなら0または1）。commitSeqは最終watermarkに含めない。通常Replayは全範囲だけを受理し、欠落データをprefixと解釈しない。任意prefix読込APIは提供しない。処理失敗後の成功prefixは、その時点の確定状態をendとする完全Logとして保存できる。明示checkpointをrestoreすると、その状態をinitialとした新しい完全Logを開始する。

旧Snapshot format 1と旧Log format 1/2は明示的に非対応として拒否し、自動migrationしない。変更は初期内部形式の版更新であり、AcceptedのBack/決定性/所有権を緩和していない。

`tests/reaudit-regressions.test.mjs`は第2回10再現を含む配送/復元/完全Logを検証し、`tests/heap-reference.test.mjs`は5 seedsの単純参照scheduler、独立canonical/Node SHA照合、分割advanceを検証する。元の規範190項目とRuntime/helper/schema分類は維持する。

## Phase 2の開発・再現

```bash
npm ci --ignore-scripts
npm run check
npm run example
npm run test:browser
npm run test:phase1-independent
npm run benchmark:phase2
```

追加workspaceは`@simpresentary/browser`と`@simpresentary/tools`。Core/ProjectはstrictのままDOM/Node型を含めない。browser/toolsもstrictで、Saxes 6の外部宣言とTS6の差異に限り`skipLibCheck`を使う。TypeBox/Ajvとlockfileは継続する。Node 24.22.3、Playwright 1.57.0、Chromium package 143.0.4（browser 143.0.7499.0）、esbuild 0.28.2を固定。ブラウザはnpm package内の圧縮binaryを展開するためPlaywright CDN downloadは不要。

Node IOはLinux `/proc/self/fd`、`O_NOFOLLOW`、directory fdとinode/size/time確認を使う。Windows 11 x64 は [NTFS 仕様](specs/windows-io.md)と [準備手順](windows.md)を参照。`SIMPRESENTARY_CHROMIUM=/absolute/path`で別binaryを指定できるが、その結果は固定環境のpixel保証対象外。通常Chromeの手動Previewは可能。実端末の性能は別途測定が必要。

CIはクリーンnpm ci→check→browser/CLI→exampleを実行し、PNGをartifactに保存する。性能測定と実画像の目視はローカル記録。独立Phase 1 runnerの再実行は追加コマンドであり、Phase 2独立レビューとは呼ばない。

[CLI手順](cli.md)・[サンプル](../examples/phase2/README.md)・[Phase 2検証](validation/phase-2-report.md)・[再利用と第三者条件](research/phase-2-reuse.md)を参照。現在のSnapshotは3、Logは3。以下のPhase 1記述にあるSnapshot 2は過去の保存形式で、暗黙変換しない。

## Phase 2監査指摘への修正後

停止・救済・保存入力・geometryの最新契約は[内部仕様](specs/phase-2-implementation.md)、実行結果と初回監査原本は[修正報告](validation/phase-2-fixes-report.md)を参照する。前述のbacklog中一律未受付というPhase 2初回挙動は、Back/pause/emergency-stopについてこの契約で置き換わる。

LiveのStop clockはhost targetを取消し自動catch-upも止める。Playで明示再開し、Content pauseはResume contentで解除する。programmatic hostは`resumeClock()`後にadvanceToを呼ぶ。失敗後はinspect().hostのfailure/receipt/pendingAtCommittedを確認し、同条件で失敗する境界のretryを無限に繰り返さない。

```bash
npm run test:phase1-independent
npm run test:phase2-independent
```

第2コマンドは監査ZIPを一時領域へ展開し、実IO rootと単一Core buildを使う。定数色の早期compile拒否とStop後の明示再開だけをadapterで変更し、from/to・hashを結果へ保存する。出力先は既定でdocs/validation/phase-2-fixes/independent、別出力先はscriptの第1引数で指定できる。原本PNGや過去生値を上書きしない。

## 第2回Phase 2監査の残存指摘回帰

pathの空geometry/SVG参照意味はtests/phase2-residual.test.mjsとtests/browser/phase2-residual.test.mjsで検証する。第2回の非公開監査原本はローカルのZIP入力として使用する。`node scripts/regress-phase2-second.mjs /absolute/path/to/simpresentary-phase2-second-audit.zip /absolute/path/to/a7c232c-build`をrepo rootから実行する。legacy buildはa7c232caff1307507fb521ad28a150ebfe808f00のCore readerを使い、workspace linkを別checkoutへ誤解決させない。原本ZIPのSHA-256、adapter理由と前後hash、430件の結果を記録する。原本ZIPや元runnerをリポジトリへ複製する必要はない。

代表性能は`node scripts/benchmark-phase2-residual.mjs /absolute/path/to/before-build /absolute/path/to/after-build /absolute/path/to/performance.json`。重いtest後に逐次実行し、同じpath/SVG・ABBA順・warm-up・全生値を保持する。Shared headlessと実PC/phoneの測定は区別する。詳しい手順と結果は[残存3指摘対応報告](validation/phase-2-residual-report.md)。

## Phase 3 開発と回帰

1. Linux で過去 runner を再実行する場合は Node 24、npm、Python 3、OpenSSL 3、certutil（Debian/Ubuntuは libnss3-tools）を用意する。
2. `npm ci --ignore-scripts` と `npm run check` を実行する。ビルドでは発表用browser bundleも生成する。Phase 3 のESMモジュールはBiomeとテストで確認する。TypeScriptのstrict検査範囲は既存workspaceのTSソース。
3. `npm run test:browser`、`npm run test:session`、`npm run example`、`npm run test:phase1-independent`、`npm run test:phase2-independent` を順に実行する。保存済みの検証出力が変わるため新しい作業コピーを使う。
4. `SESSION_EVIDENCE=/tmp/phase3-shots npm run test:session` でUI画像と測定記録を取得し、`npm run benchmark:phase3 -- /tmp/phase3-perf.json` で描画・同期・資源測定を行う。テスト用CAを一時HOMEに隔離し、終了時に削除する。実利用の信頼ストアは変更しない。
5. [発表手順](present.md)と[検証報告](validation/phase-3-report.md)に沿って再確認する。jsQR 1.4.0（Apache-2.0）はQR画像の復号試験のみ、qrcode 1.5.4 と ws 8.23.2（MIT）は発表時に利用する。

## Windows の継続検証

Windows Server 2022 hosted runner で Node 24 / 26 x64、PowerShell 7、Python 3.12、MSVC、OpenSSL、Playwright Chromium を使用する。scripts/build-windows.ps1 → ZIP 化 → setup-windows.ps1 -NativeZip（検証、clean install、build、Chromium 起動と validate） → test:windows → test:session → test:browser → example → check → benchmark の順。Windows の共通テストでは Linux 固有の FIFO 等の試験と POSIX 割り込み時の保存失敗試験の2件を除外する。ファイル操作は NTFS 固有試験で補い、実機での Ctrl+C と復旧は検収票で確認する。テスト用 CA の追加と削除は使い捨ての Windows hosted runner に限定する。個人 PC での一時ルート登録は行わない。保存済み過去 runner は Linux 上で実行する。CI の生成物は win32-x64 と windows-performance に分けて保存する。

## Phase 4 の制作処理

[ガイド](authoring/README.md)と[CLI](cli.md)から始める。依存を準備した後に次を実行する。test:session はSession と [Relay](specs/relay.md) の検査後で test:author を呼ぶ。両 OS の Actions で既存の Session と同じ一時 CA と Chromium の準備を利用する。制作だけを再試験する場合も同じ環境を用意する。

```sh
npm run build
npm run test:author
node scripts/benchmark-phase4.mjs
```

tools/src/helper.ts は制作時だけの定義ビルダー。author.ts は openProject / inspect / initialize / revision / serialize / saveProject を提供する。読み込み・正規化は Project、素材の解決は RootReader と loadAssets に任せる。revision は Patch 候補を通常の実行経路で検証し、保存を呼出側に分ける。出力対象に関しても全分割を再検査する。GUI から値を直接渡せる。

plan.ts は入力検査と有限の計画、batch.ts は順次実行と private 成果物を担当する。browser/src/route.ts が既存 Replay / Restore / ViewController を呼び、Canvas の描画時に review.ts が補助診断を計算する。CommonJS の動的コードや制作スクリプトを Project に入れない。T-L01 の画素比較は固定 Linux 上で行う。検証結果の種類と残る実機作業は [自己評価](validation/phase-4-report.md)に記載する。

## Phase 5 の編集経路

[利用手順](editor.md)・[検証](validation/phase-5-report.md)。Node の packages/tools/editor が作業フォルダー、版、発表起動を管理する。ブラウザーの packages/browser/editor は UI 状態、暫定変形、経路の表示を持つ。既存 esbuild にエントリーを追加した。React / Vite も検討し、既存 Presenter と同じ ES modules、DOM と直接操作する Canvas の構成を選んだ。依存・開発用サーバーを追加しない。

- project の compileProject / applyPatch と tools の loadAssets / saveProject を共有する。操作数、旧版と素材の大きさを制限する。サーバーは単一ワークスペース。loopback の固定 Host、同一 Origin、本人用トークン、世代番号を確認し、変更中の重複リクエストを拒否する。
- stage は Core の resolveFrame で初期配置を解決し、共通 hitTest と screen の逆行列でポインターの差分を適用する。親の referenceSize、経路の接線、カメラを含める。操作中は候補だけ描画し、確定時に一括検証する。
- preview は browser の runRoute / ViewController を再利用する。固定した発表は既存 serve を呼ぶ。CLI と GUI のチェックポイント保存を present/storage.mjs に切り出した。
- [Scenistry](https://github.com/oz-coden/Scenistry/tree/59c3d3c237dc1ecc824952595b5203fee2d87294/src/editor) の Stage.tsx、edit.ts、Inspector.tsx、Timeline.tsx、App.tsx、storage.ts の責務を調査した。親座標への変換、pointer capture、操作単位の履歴、キーごとの属性編集を設計上再利用した。ソースの直接移植はない。対応試験は E02〜E05、E08。時間は個々の動きに閉じ、添字依存の選択を ID、独自保存を通常 Project の版管理に置き換えた。

## Phase 6 の再現

[統合報告](validation/phase-6-report.md)と[実機運用](validation/phase-6-device.md)は別判定。受入対象で npm ci --ignore-scripts と build を行い、リポジトリ直下から実行する。通常 CI の check、test:browser、test:session、example、Windows の test:windows、Linux の test:phase1-independent と test:phase2-independent は従来通り。過去の capture 出力先を使う試験は使い捨てコピーで行う。テスト用の CA や証明書を本人端末へ移さない。

Linux、Node 24、OpenSSL 3、certutil、固定 Chromium を準備し、以下は新しい作業先で順に実行する。長時間の2コマンドはそれぞれ約10分。測定を比較するときは並行する別試験の有無も記録する。

```bash
set -eu
umask 077
OUT=$(mktemp -d)
node scripts/phase6-probes.mjs "$OUT/surfaces.json"
node scripts/phase6-journey.mjs "$OUT/show"
node scripts/phase6-restart.mjs "$OUT/restart.json"
node scripts/phase6-session.mjs race "$OUT/race.json" "$OUT/show"
node scripts/phase6-session.mjs cycles "$OUT/cycles.json" "$OUT/show"
node scripts/phase6-session.mjs loop "$OUT/loop.json" "$OUT/show"
node scripts/phase6-phase.mjs "$OUT/phase.json"
node scripts/benchmark-phase3.mjs "$OUT/perf.json"
node --test tests/editor/budget.test.mjs > "$OUT/budget.log"
node scripts/phase6-studio.mjs "$OUT/studio.json"
node scripts/phase6-verify.mjs
```

最後のコマンドはリポジトリ内の保存済み測定と74条件の構造・整合検査。今回生成した測定は OUT 内で比較する。journey は非公開の通常 Project、分割ファイル、checkpoint を作る。共有用には計測 JSON だけを選び、作業先全体は転送しない。session の最終引数を省けば既存 Phase 3 作例を使用する。smoke は短縮確認専用。journey の --443 はそのポートを利用できる隔離環境専用で、使用不可なら既定の一時ポートで行う。実機での証明書・Firewall は Windows 手順に従う。

修正前後の再現には基準 main と実装版を別々に展開する。基準側に scripts/phase6-probes.mjs と tests/phase6.test.mjs、examples/phase6/create.mjs だけを検査用に複製し、各版をビルドして別出力で probes を実行する。連番・依存・保存失敗は `node --test --test-name-pattern 'N04|AD01|F03' tests/phase6.test.mjs` で確認する。過去の期待値、規範 fixture、保存証拠を書き換えない。

race は更新フレームを受け取った直後、アプリ処理の前に Remote の接続を切る。connections には接続単位の最終受信・ACK と切断時の未応答 seq を残す。現行の計測 JSON の `ackObservation` は ACK の観測点を示す。Remote は暗号化直前の生成数、Presenter と Audience は Playwright の framesent による送信数を記録する。生成後に切断されると送信されない場合がある。PC の受理数は計測していない。集計しかない旧計測を後から接続別に分割することはできない。
