# Phase 6 統合検証・実用性改善

**製品の自己評価は74条件を通過。独立受入前。本人 PC と会場での運用は未承認。** 通常規模で制作から3役の発表、障害復旧まで完走した。高負荷時は応答が遅くなるため、実際に使う資料で[運用検収票](phase-6-device.md)を実施してから本番に使う。

|対象|識別・根拠|
|---|---|
|基準 main|9d4c5ff24a6c783fce2952d6357eb9d3c547d145、tree 4bdbafd51cc61891b764ee223f677a6feb873ff4|
|既受入|[Phase 1](https://github.com/oz-coden/Simpresentary/pull/1#issuecomment-7407381921)・[2](https://github.com/oz-coden/Simpresentary/pull/2#issuecomment-7667813462)・[3](https://github.com/oz-coden/Simpresentary/pull/3#issuecomment-7672478346)・[4](https://github.com/oz-coden/Simpresentary/pull/4#issuecomment-7675468100)・[5](https://github.com/oz-coden/Simpresentary/pull/5#issuecomment-7695966772)。[直近の独立監査](https://github.com/oz-coden/Simpresentary/pull/5#pullrequestreview-6328730957)で67条件を確認|
|基準成果物|[main CI](https://github.com/oz-coden/Simpresentary/actions/runs/49266136873) の [win32-x64](https://github.com/oz-coden/Simpresentary/actions/runs/49266136873/artifacts/16740739667) ZIP SHA-256 8835be3ac6b66a0ed5f3246b2640bb81c3b0e1545e7b9dfd19d3703725ccfc04|
|実装|[013c0446](https://github.com/oz-coden/Simpresentary/commit/013c04466fef41a6c0c09dfb17a4d2baf5fed14d)。提出 HEAD、tree、push と仮マージのジョブ、native 照合は PR 本文で確定する|
|再現|[開発手順](../development.md)・[教材](../../examples/phase6/README.md)・[I01〜I22](integration-scenarios.md)・[全条件の機械可読表](phase6/acceptance.json)|

## 判断基準

[ロードマップ](../roadmap.md)、[Accepted ADR](../decisions/README.md)、[発表契約](../specs/phase-3-session.md)、[前段の引継ぎ](phase-6-handoff.md)に基づく。未変更の契約は既受入証拠と差分・製品回帰で確認した。規範 fixture、過去の期待値、Core、Project、native 実装を変更していない。

|ID|合格に必要な観測|今回の自己評価|
|---|---|---|
|A01〜A11|整数時刻、順序、履歴、復元、完全 Log、依存境界|11/11。共通回帰、旧335シナリオ、追加の境界試験|
|B01〜B13|描画・合成・表示演出・診断・旧試験・性能資料|13/13。旧647シナリオと[104ケース190項目](phase-2-fixture-map.json)を維持。123＋67項目、未対応0|
|C01〜C16|authority、役割投影・認証、制御、接続、保存、NTFS|16/16。新旧作例と Session、Windows 専用試験。会場条件は別票|
|D01〜D15|共通制作、部分編集、来歴、視覚診断、実発表|15/15。制作支援33件と新規経路、極端な寸法を再確認|
|E01〜E12|編集、履歴、競合、入力保全、発表版固定|12/12。Studio 21件と正式起動。後続ダイアログを先行応答が置換せず、エラーと値を保持|
|F01|生成・部分変更・再読込・Capture・3役を同じ版で完走|通過。PNG 完全一致、13点の経路照合|
|F02|実時間600秒以上、進行・Back・再入場100回、再生と復元一致|通過。2作例、30/60/144 Hz 相当の観測で経路ごとの終端一致|
|F03|切断時に操作不能、復帰後に最新状態、重複・旧入力の排除、保存地点から継続|通過。切断中の Back、10秒超のオフライン、緊急停止、再起動|
|F04|原稿漏えい0、認証・入出力検証、失敗時に旧版と後続入力を保全|通過。検査語、投影 closure、失効、異常入力、競合、拒否後の無再送|
|F05|規模別の実測、進行可能、終了後に待受・接続・資格を解放|通過。高負荷、GC、RSS の留保あり。速度目標は暫定|
|F06|両 OS の clean CI、対象 native と NTFS、通常権限で使える手順|通過。実機の導入・通信は未検収。実行証拠は PR を参照|
|F07|作例、診断と回復手順、実機の合否判定、未検証範囲の明示|通過。PC単独と Remote 併用を分離|

## 制作・障害復旧の実測

Linux x64、Node 24.24.0、固定 Chromium 143.0.7499.0。AI が外部の[生成プログラム](../../examples/phase6/create.mjs)と原稿1 ID の変更を作成。通常 JSON を生成し、CLI dry-run で元の hash を確認してから別名適用。GUI 原稿変更、Undo / Redo、分割保存・再読込、Preview と Capture、validate・render・review・batch・contact-sheet を実行した。[実行記録](phase6/journey.json)に3版の hash と13枚の SHA-256 を収録。GUI と CLI の1280×720、DPR 1 の先頭画像がバイト一致した。

同梱フォントにない文字を診断して投影文を修正。最初の画像一覧で拡大時に C が字幕を隠すことを確認し、カメラ中心と倍率を修正。残る4警告は failure と detail の A およびラベルの意図した画面外表示。[比較画像](../../examples/phase6/routes.png)で通常・迂回・復旧・再訪を確認した。再訪のたびに Session の点を追加生成していた作例も初回遷移でのみ開始するよう修正し、2インスタンスを維持した。

Studio から発表し、Presenter、Audience、実 QR を読み取った390×844のタッチ相当 Remote を製品サーバーへ接続。テスト CA を隔離し、TLS 検証を有効にした。電話相当画面で Next 後にオフライン化し、PCで進行・障害・Back。10.59秒の切断中は操作不能かつ原稿消去、復帰後0.84秒で再同期。自動再送0。Remote の緊急停止後に保存し、停止した同じ論理 hash から再開して failure まで進めた。Audience の53フレームと DOM で原稿検査語0件。別途 Session 試験で media、認証、同時操作、重複、欠番、古い epoch、再同期中の更新、外挿上限、失効を検証。公開データに人が直接書いた秘密までは識別できない。

[別プロセス試験](phase6/restart.json)では CLI で focus を保存し、flowing で SIGKILL。確定ファイルの SHA-256 は変化せず、次のプロセスは focus から復旧した。flowing で SIGTERM 後に3つ目のプロセスで再開し、SIGINT で正常終了。停電や NTFS の耐障害性全般を保証する試験ではない。Studio では同一プロセスのタブ再読込、タブ限定の未確定入力、ディスクの保存版を区別する。明示キャンセル前に必要な入力を控える。本人用発表開始案内は開始から10分。詳細は[編集手順](../editor.md)。

## 変更点と反証試験

|項目|修正前の確認と判断|修正後の確認|
|---|---|---|
|O01|停止中の Presenter で原稿と候補の反映前に初回描画。1280×800で710×455から710×410に変化|レイアウト反映後に描画。初回接続と5回の再読込で接続表示時と3フレーム後の PNG SHA-256 が6/6一致、論理 hash 不変|
|O02|Linux の16384×2 DPR 1でページ生成時に終了。出力0件。8192×1 DPR 2と通常寸法は成功|ヘッドレスページだけを最大1280×720にし、Canvas は要求寸法で描画。3条件とも成功、PNG の実寸を検査。実メモリの制約は残る|
|N03|Linux 作業環境では127.0.0.2:443 の bind は EACCES。高位ポートで3役検証|Windows hosted runner で実443番を待受し、既定ポートを省略した origin から信頼済み CA による WSS、招待と進行を検証。会場の443番利用可否は別|
|N04|commitSeq は論理 hash の対象外で、起点と終端を0にした保存を受理した|起点と再生終端で下限を検査。連続 advance の圧縮後も正当な大きい値を受理する。署名・改ざん防止や任意の増分検出は対象外|
|AD01|TypeScript の import equals、型 import、Project からの相対脱出を見逃す経路|AST の同じ境界規則で拒否。正当な内部型は許可。動的な別名・任意のデータフローの証明までは扱わない|
|CLI 終了|書込不能な HOME で保存失敗を表示し終了値0。起動表示直後の割込と handler 登録の競合も確認|シグナル処理を登録してからリンクを表示。保存失敗で終了値1。正常系と強制終了の試験を分離|

[修正前](phase6/before.json)・[修正後](phase6/after.json)・[回帰コード](../../tests/phase6.test.mjs)。大きな画像の失敗原因については今回観測できたページ終了までを記録し、個別ドライバーの原因までは断定しない。

## 連続運転と同期

[既存作例の実時間](phase6/loop.json)は609.55秒。進行操作なしで flowing を維持し、Remote 再接続6回、3役の最終 ACK は1683。[100往復](phase6/cycles.json)は50.22秒、202操作、再接続10回、最終 ACK は236。これらと長時間の位相測定は改修着手時の基準版で開始した。実装版は原稿変更まで済ませた新教材を使用した。

[新作例の長時間運転](phase6/routing-loop.json)は実時間607.89秒、Session 時間607.90秒。61標本で routing、root 2、a1 と a2 を維持。Remote 再接続6回。3役の最終 ACK 1700、時刻・訪問・epoch と論理 hash の照合に成功。Node RSS は約292→402 MiB、うち203〜507秒で411〜412 MiB。GC 650件、p95 27.33 ms、最大128.80 ms。fd は34→29、終了後19、サーバー・ソケット・資格・起動券は各0。

Remote の受信1,688件に対し送信 ACK は1,687件。計測時の集計から1件の発生箇所は特定できない。[追加の切断試験](phase6/race.json)で更新受信とアプリ処理の間に接続を切ったところ、旧接続は seq 15 のみ未応答、新接続は11件すべて応答し最終 seq 27 で3役が揃った。切断時に生じ得る差であり、元の1件の原因を断定しない。受付済み操作の欠落や重複、復帰後の不一致は観測していない。

[接続ごとに記録した再試験](phase6/confirm.json)は607.51秒。前回と同じ Project で6回再接続し、Remote の全7接続で各最終受信 seq と各最終 ACK が一致、未応答0。Presenter 1,703件、Audience 1,702件、Remote 1,692件の全投影に ACK があり、最終 seq は1704。完全再生・復元とも一致した。再現には session の loop を新しい出力名で実行する。

[新作例の100往復](phase6/routing-cycles.json)は54.54秒。開始後の2操作に続き、failure への進行と routing への Back を100回ずつ実行。failure 訪問100種類、最終 epoch 100、3役とも ACK 250、再接続10回。Remote の送信から結果まで p95 58.6 ms。復帰は最大483 ms。描画の変化、権限ごとの投影 digest、ACK、visit と epoch、実行中・完全 Log・Snapshot の論理 hash を検査した。役割の異なる投影どうしに同一 digest は要求しない。

[2画面の連続測定](phase6/phase.json)は603.47秒、5秒ごと120窓。前景の Presenter と Audience が実際に描いた周期2.8秒の点を、時刻差40 ms 未満の最寄りサンプルで組にして時刻差と周期折返しを補正。19,227組の位相差は p50 0.34 ms、p95 2.13 ms、最大61.94 ms。全窓のうち112窓は観測 RTT の最大値が40 ms 以下。全120窓で各窓の位相差 p95 は最大8.15 ms。暫定50 ms 目標はこの環境で達成した。個々のずれが常に50 ms 以下という意味ではない。同一ホストの時計を使うため、物理パネルや異なる端末の時計差は含まない。

## 性能と資源

[実測データ](phase6/perf.json)。Linux AMD EPYC 9V74、Chromium の前景2画面。通常は15秒、Audience 片道9 ms と揺らぎを注入。高負荷は5秒、人工遅延なし。描画欄は rAF コールバック処理時間で最大400標本、操作欄は計測区間の後に Presenter から Next と Back を10往復した送信から結果までの20標本。数値は p95、単位 ms。各構成1回の観測である。

|構成|Presenter 処理|Audience 処理|PC 操作|PC RTT|Audience RTT|Core advance|Core Back＋Next|
|---|---:|---:|---:|---:|---:|---:|---:|
|通常|2.3|1.9|19.5|3.05|31.12|3.62|8.76|
|300 objects・50 tracks|6.4|7.4|195.8|77.32|33.13|22.02|95.67|

通常の描画間隔は PC 20.6 ms、Audience 21.2 ms。処理時間が短くても16.7 ms の間隔は未達。高負荷では PC 側の更新も p95 約63 KB に達し、Core と通信を含む操作応答に余裕がない。連打せず受付表示を確認し、同時に動かす対象を減らす。図形数を減らした版でリハーサルする。正確な履歴と検証を省く最適化は採用していない。電話の33.3 ms、実 GPU、熱・バッテリーは実機で再評価する。

[Studio](phase6/studio.json)では DPR 2、同じ入力欄からの変更を各3回慣らして50回測定した。HTTP 往復とパネル更新完了までの p50 / p95 は20個で15.3 / 31.8 ms、200個で43.3 / 76.0 ms。200個の前後で明示GC後の JS 使用量は4.08→4.02 MB、DOM 2,007、リスナー362。短い観測でリーク全般の否定はできない。[独立した予算試験](phase6/resources.json)では200個を90回変更、コマンド p95 10.85 ms、履歴80件。別の作例でブラウザー更新24回の p95 は26 ms。大規模な一括変更は ID Patch の dry-run と別名保存を使う。

基準版の10分試験で Node RSS は約291→441 MiB、使用ヒープは150→80 MiB、GC 847件・p95 29.27 ms・最大124.73 ms。RSS は途中から増加が緩やかになったが、メモリが元に戻る保証はない。Node と測定用 Playwright クライアントを含み、Chromium 子プロセスの合計ではない。CDP は SwiftShader を報告し、独立 GPU プロセスの計数は空。GPU 負荷がゼロとは判断しない。Linux の初回ウォームアップ後20回の起動・終了で fd は各観測点19。Windows の同じ試験は Get-Process の HandleCount を CI ログの shutdown に記録する。

測定用ブラウザーは独立した接続を持つが同じ計算機上にある。長時間の運転と操作試験には他の試験が一部並走した。通常と高負荷の比較は上記2画面ベンチマークを単独で実施した。実機単独の性能保証、長時間の無人運転、実際のネットワーク分断や電源断に対する保証には使用しない。

## 両 OS の実装版 CI

[013c0446 の push](https://github.com/oz-coden/Simpresentary/actions/runs/49288971872) は両 OS で成功。[ジョブ、計数とダウンロード検算](phase6/ci.json)の順序は以下の通り。最終版の再実行とは分けて記録する。

- Linux は共通464、ブラウザー34、GUI 21、Session 61、制作33件を通過。過去の独立シナリオ335件と647件を再実行した。
- Windows Server 2022 は NTFS 5、Session 62（実443番を含む）、制作33、ブラウザー34、GUI 21、共通462件を通過。共通の Linux 固有 FIFO 等と POSIX の割込失敗試験は除外。各起動・終了系列の5観測点で HandleCount は220。本人 PC の値は未測定。
- Windows の通常描画処理 p95 は1.7 ms、間隔18.3 ms、操作29.8 ms。高負荷で処理6.0 ms、Core advance 19.35 ms、操作498.1 ms。重い構成では半秒程度の待ちが実際に発生した。本番の応答が必要な場面でこの規模を前提にしない。
- native ZIP の GitHub digest、zip 内部の破損、manifest と実装 commit、Node 24.22.3、N-API 8、ntfs.cc と ntfs.node の SHA-256、PE x64 を照合した。用途ごとに実際にチェックアウトした commit と同じ成功 push の成果物を使う。

## CI での表示観測の修正

[提出途中の仮マージ Windows](https://github.com/oz-coden/Simpresentary/actions/runs/49291097850/job/151658440687)で、Remote が intro に戻った後に Presenter のラベルを読み、Reverse の期待に対して Instant を観測した。元の実行の表示推移は保存されていない。別途 Linux で最初の描画用 DOM 更新と1.8秒後を比較し、初回は Reverse / Custom、後から読むと両方とも Instant になることを実測した。

[3画面試験](../../tests/session/ui.test.mjs)は操作前に MutationObserver を設置し、Presenter が intro に戻る最初の更新のラベルを保存する。先頭が Reverse または Custom であることと、Presenter・Remote 両方の intro 到達を要求する。Instant へのフォールバックでは通らない。製品の演出時間、規範期待値、状態反映要件は維持した。最終 CI ではこの変更を含む両イベントの結果を判定に使用する。
