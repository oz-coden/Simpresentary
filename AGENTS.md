# Contributor instructions

Simpresentaryは開発者自身の非公開プレゼンテーション基盤。Phase 0設計、Phase 1とPhase 2は独立監査を経て確定済み。Phase 3発表環境とWindows対応は31b509f1c894aabae47d9a2de80445ae2d407bf7で正式確定。Phase 4は2382e4f23e7d0c7dc39b68f9cfb34ecddbe3b74fで正式確定。Phase 5は9d4c5ff24a6c783fce2952d6357eb9d3c547d145で正式確定。監査済みのPhase 2起点は04824957410b7fa317ffcf433204e50eef041caf。

## 正本と範囲

- README、docs/architecture.md、docs/decisions/README.md、担当仕様、docs/validation/phase-1-handoff.mdを読む。
- Acceptedの契約、実装裁量、将来の未決事項、実測待ちを区別する。実装済みと誤記しない。
- 日本語文書・識別子英語を基本に、このrepoだけで理解可能にする。過去の実験結果を現在の仕様に合わせて書き換えない。
- 公開SDK、外部consumer互換、HTML/PDF/ZIP、npm/OSS公開、プロジェクトライセンスの決定は現在の要求外。実装開始条件にしない。LICENSEは作成しない。
- 最新mainから実装ブランチを作成し、forceなし・expected SHA付きで反映してPRを提出する。自動マージしない。

## 必須境界

- CoreはDOM/Node/network/実時計/暗黙乱数に依存しない。進行と時間評価を分け、evaluateは観測のみ。
- Backは論理状態→animation時間方針→視覚演出の順。アニメーション逆再生で論理状態を戻さない。
- Sessionはcontinue、State/Object/Manualはrestoreが既定、definitionで上書き可。復元後の生存/ownershipを最優先。同definitionと同instance UIDを混同しない。
- 合成はbase→Replace→Add→Multiply→constraint、内部fold順固定。RetargetのReplace captureはAdd/Multiply前。
- 通常scope終了、Back、exact checkpoint/reconnectを区別。復元後はanimation完了予約を選択済時間から再構築し旧epoch/generationを無効化する。
- 視覚演出はInstant既定、Reverse/Customの契約はPhase 1、実装はPhase 2以降。論理commitを待たせない。
- Gateは有限T期限、Back/pause/緊急停止は対象外。演出終了まで発表者操作を蓄積する待機queueは設けない。Core内部event queueは必要。
- 標準UIはAudience/Presenter/Remote。Remoteは原稿+操作を一体化。QRの通常接続でcapabilityの個別設定を要求しない。
- 原稿をAudienceへ送らない。mode変更だけで昇格しない。安全でない通信へ暗黙fallbackしない。TLS等の運用検証はPhase 3。
- GUI/CLI/発表は同じproject/検証/command/Coreを使う。任意JSをproject runtimeで実行しない。外部TSで通常JSONを生成する方式は可。

## 製品開発手順

- docs/development.mdとdocs/validation/phase-1-report.mdを読み、実装済み境界と後続機能を区別する。workspaceはcore/project/browser/tools。
- `npm ci --ignore-scripts`、`npm run check`、`npm run example`を使用する。`npm run format`は書換え。schema更新後はbuild→`node scripts/schema.mjs`→差分確認。
- Coreはlib ES2022/types空で型検査。AST境界checkerの禁止例testも維持する。型assertでIOや暗黙clockを潜り込ませない。
- docs/validation/phase-1-fixture-map.jsonの全104case/190expectedを維持。Phase 1の123項目はRuntime 31/helper 90/schema 2の証拠へ分類し、67項目はPhase 2への明示引継ぎ。設計checkerだけでPassとしない。
- macrostep失敗と既に成功したadvance prefixを区別する。logのboundary記録はrootとして二重配送しない。commitSeqは完全snapshotに含み、論理hashからだけ除外する。

## 再利用・検証

- Simpludify/Scenistry所有者コードは自由に利用・改変・移植・依存・共通化できる。再利用は目的にせず保守性と境界で判断。第三者条件は遵守する。
- 調査元repoは別指示がなければ読み取り専用。実移植の出典SHA/変更点/対応testを記録する。
- `python3 tools/check_docs.py` と `python3 experiments/design-review/check_contracts.py` を実行する。後者は設計算術/選択fixtureの検査であり製品runtimeのtestではない。
- 初回source実験は `node --experimental-transform-types experiments/phase-0/source-probes.mjs <source parent>`。元結果は変更しない。
- 境界fixture、snapshot、同時刻順、Back、render頻度非依存、秘匿、再接続を検証。実施/未実施/限界を明記する。

## 監査対応後の不変性

- privateなobject/base、instance/temporal、stream、reservation、history frameを共有後に直接変更しない。writerはrecordを置換し、外部返却copyと内部candidateを区別する。
- 外部Snapshot/Logは完全検証。内部検証cacheはcommit済み不変frame/recordだけに用い、currentの時刻・owner・予約整合性を省略しない。
- Logは全意味記録を保存し、no-op/連続advanceだけを圧縮。format 3/JSON Linesの単位予算とReplayを維持する。
- 性能harnessはscripts/benchmark-phase1.mjs。測定は通常checkと逐次実行し、warm-up/反復/環境を記録する。自己検証で独立監査FAILを完了扱いにしない。

## 第2回監査対応後の境界

- 予約IDは現在有効な名前、reservation UIDは個々の配送identity。失効0-delayは名前を解放してFIFO tombstoneとして残せる。旧entryで同名新予約を取消/削除しない。
- Snapshot format 3はcaptured keys/slot解放状態を加え、deferredのvisit/sourceと完了originを保持する。root専用操作を保留eventにせず、配送済みcompletionのoriginと現在の生存/再start世代を区別する。
- current/historyに同じvisit UIDを保持しない。同じstate IDの再訪は異なるvisit。trusted frameの利用時もこの横断関係は確認する。
- 完全Log format 3はend manifestが必須。通常Replayで末尾欠落をprefixとして受理しない。旧Snapshot format 1・2/Log format 1・2は明示拒否する。

## 現在の製品検証

- `npm run test:browser`で固定ChromiumのCanvas/CLI検証、`npm run test:phase1-independent`で監査済み335scenarioの回帰を実行する。
- [Phase 2対応表](docs/validation/phase-2-fixture-map.json)は全190項目。旧Phase 1対応表と規範fixtureは保存する。
- Snapshot 3はcaptured keys/released slotsを含み、旧版を明示拒否。Log 3の必須end照合を維持する。
- pixel比較は固定環境だけ。実端末/異browser/Japanese全glyph/無限経路を検証済みとしない。新機能の受け入れは独立レビュー後。

## Phase 2初回独立監査の修正境界

- [修正記録](docs/validation/phase-2-fixes-report.md)と[内部契約](docs/specs/phase-2-implementation.md)を読む。初回独立監査FAILは自己検証で解除しない。
- catch-up継続はBoundaryYieldだけ。transaction失敗は伝播・停止し、成功prefixを保存する。
- host停止/target取消と論理pause/Backを混同しない。救済rootは現在TでatCommitted:trueを記録して同時刻pendingより先に原子的に実行する。通常rootへの迂回に使わない。
- Snapshot 3のoptional capture/releasedはhasOwnと完全な意味検証、外部入力は最終合成constraintも検査。Add/Multiplyに絶対属性の値域を適用しない。
- `npm run test:phase2-independent`は原本ZIPからrunnerを再構成する実装担当の回帰であり、独立再監査ではない。元監査、fixture、旧性能生値は改変しない。

## Phase 3 の検証と運用

- [実装契約](docs/specs/phase-3-session.md)、[手順](docs/present.md)、[自己検証](docs/validation/phase-3-report.md)を併読する。authorityはPCのNodeだけ。browserは投影を評価し、private Snapshotや原稿を公開面に送らない。
- sessionの変更時はビルド後に `npm run test:session`。OpenSSL 3とcertutilを用意する。TLS検証を無効にしない。招待URL、鍵、原稿入りcheckpointはログや画像に含めない。
- Phase 2までの保存結果を上書きしないよう、出力を伴う回帰は作業用コピーで実行する。実機の適合と模擬試験を区別する。

## C16

Windows 11 x64 のネイティブ Node 24 / 26 を主要環境とし、Linux の回帰も維持する。発表に WSL やコンパイラを要求しない。[NTFS 契約](docs/specs/windows-io.md)と [実機検収](docs/windows.md)を参照。両 OS の CI と実機運用を区別し、成果物のハッシュ、入力の検証、現在の親ハンドルからの相対 open を維持する。

## Phase 4 制作支援

通常制作は [制作ガイド](docs/authoring/README.md)から始める。CLI は引数と表示、制作の意味処理は tools、実行は Core と共通 Controller、描画は共通 Canvas に置く。任意のコードを Project から実行しない。発表中の Session に編集を注入しない。

- 変更時は build 後に npm run test:author。両 OS の CI は npm run test:session の後半で同じ検査を実行する。
- [保存と実行来歴](docs/cli.md)を維持し、出力先の同名ファイルを置き換えない。PNG と診断、原稿、接続資格を区別する。例の PNG を更新する場合は元解像度でも確認する。
- [Phase 5 引継ぎ](docs/validation/phase-5-handoff.md)を読み、自己評価と独立受入の区別を残す。

## Phase 5 GUI

- [操作手順](docs/editor.md)、[実装評価](docs/validation/phase-5-report.md)、[引継ぎ](docs/validation/phase-6-handoff.md)を参照。Phase 4 の通常 Project と Patch を使用する。
- ビルド後の npm run test:browser に GUI 編集、npm run test:author に GUI 起動から TLS Remote までの試験を含む。既存の証明書試験と同じ環境要件を守る。

## Remote Relay

- [ADR-007 追補](docs/decisions/remote-relay.md)、[通信仕様](docs/specs/relay.md)、[運用](docs/relay.md)を参照。PC の待受は loopback のみ。Relay 配布物には UI、サーバーと依存定義だけを含める。

## Phase 6 統合検証

- [統合報告](docs/validation/phase-6-report.md)と[再現手順](docs/development.md)を参照。時刻を進めた試験と実時間計測を分ける。本人端末・会場の運用承認には[実機検収票](docs/validation/phase-6-device.md)を使う。
- 既存証拠は保全し、測定は新しい非公開の作業先に出力する。公開投影と本人用の記録を分け、URL、鍵、原稿入り保存ファイルを証拠に含めない。
