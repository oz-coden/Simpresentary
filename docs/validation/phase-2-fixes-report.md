# Phase 2 初回独立監査指摘への修正・再検証

Status: READY FOR INDEPENDENT RE-AUDIT — 実装担当による自己検証。初回独立監査のFAIL、未解決threadを解除する文書ではない。

対象はPR #2、`codex/phase-2-rendering`。監査対象・作業開始HEADは`a7c232caff1307507fb521ad28a150ebfe808f00`、取得treeは`61c7de2373a1233a6bf9abbe7140afef2b86115e`。GitHubへの反映HEAD/CIはPRの対応報告とActionsを参照する。修正ソースmanifestは本報告の[証拠ディレクトリ](phase-2-fixes/)に保存する。

## 資料・取得同一性

Git cloneは認証経路が使用できず、GitHub connectorで固定HEADの206ファイルを再構成した。全ファイルのGit blob SHA-1を独立計算し、再構成treeもremote treeと一致した。通常のGit clone履歴取得とは区別する。[取得一覧](phase-2-fixes/source-acquisition.json)と[GitHubレビュー記録](phase-2-fixes/github-review-records.json)を参照。

README/AGENTS/architecture/development/roadmap、ADR8本、全仕様、規範5群、Phase 1受け入れ/性能、Phase 2仕様/報告/性能/引継ぎ/対応表、Core/Project/browser/tools/テスト/CI、指定されたPR #1/#2の完了・監査・追加レビューと12インラインコメントを取得した。

指定の監査Markdown/ZIPも取得。[原本ZIP](phase-2-first-audit.zip)には報告、再現runner、647結果、独立PNG、capture metadata、性能生値、CPU profile、SHA照合記録がある。ZIP bytesは変更していない。取得不能資料はない。

## 個別修正

|ID|根本原因|修正と製品回帰|
|---|---|---|
|H01|optional配列のtruthiness判定、captureの型だけの検証、初期位置/最終合成との分離|hasOwn、配列/record/必須未知field、track順・一意性・offset初期sample一致、mode別寄与検証、tracks再構成一致。current/history/Log initial/JSON Lines/Replay、独立再hash偽造、正常Add負値/Multiply負factor/Replace pre-clamp/Back/Exact/rollbackを検証。外部importも保存時点の最終合成constraintを確認|
|H02|全runtime.budgetを正常yieldと誤分類|transaction開始前のBoundaryYieldだけ継続。action/raise/assertion等は原因を伝播して停止。成功prefix/PRNG/予約/履歴/Log/失敗rollbackと繰返しframe無作用、明示retryを検証|
|H03|host targetとroot受付を一律backlog拒否で扱う|stop/resume/target取消/receipt/failureを分離。現在確定Tの救済rootをatCommitted:trueで記録し、同時刻pending前の原子的実行・Replayを保証。LiveのBack/pause/emergency-stop/Stop/Play、stale rAF、未受付非実行を検証|
|H04|整数μsをfloat進捗率から再構成|同速cursor−elapsed。密1000時刻、59μs、素数duration、safe integer上限付近、端点/Content pause/割込、実CLI・pixelを検証|
|M01|初期camera数だけをcompileで検証|動的createとcurrent/history importでも生存0/1台を検証。複数生成rollback、削除→生成、既定camera、Back/Replayを検証|
|M02|property metadataが色を単なるstringとして扱う|共通validatePropertyへhex6/8桁検証。定数writerはcompile、動的writer/import/合成/captureも検証。macrostep rollback、透明色・sRGBを検証|
|M03|line/pointsが0幅でもstrokeを呼ぶ|stroke呼出を正幅に統一、miterLimit=10を明示。path/line/polyline/shapeの0幅・正幅を独立pixelで確認。arrow headは独立fill|
|M04|全hit領域を[0,width]×[0,height]に固定|共通path parserからlocal geometry bounds。負座標、曲線control hull、arcの保守的楕円bounds、stroke、parent/camera/clip/visibility。手計算boundsと実pixel/pointerを照合|
|M05|FIFOがfstat前のopenでブロック|O_NONBLOCK+NOFOLLOWとfd自身のfstat。rootまでの中間componentもfdで開く。実FIFO/socket inode/directory/device/link、CLI timeout、反復fd cleanupを検証|
|M06|SVG構造allowlistだけでgeometry値を未検証|共有path文法、数値/arity/arc flag/points/viewBox/単位/transform合成/paint/enums/local参照/資源上限を検証。実decode/正常PNG、不正SVG CLI拒否、攻撃回帰|
|M07|logical metadataへtraceFrame.contentUsを混入|同一確定Runtimeのstatus/hashを使用しtraceSampleUsをviewEffectへ分離。全mode、開始/59μs/非中点/中点/終端、Snapshot/Log/JSON Lines、実CLIで照合|
|L01|CRLF graphemeをLFと一致判定しなかった|layoutだけCRLF/CR/LFを改行marker化し元UTF-16 indexを保持。空行/末尾改行/rich span/禁則/lineHeightの数値と画像を検証|

## 保存・停止・復旧の契約

Snapshot 3/Log 3の版、全意味stateのhash、COW/immutable history/cache信頼境界、owner/visit/UID/epoch/generation/PRNG/heap/deferred origin、必須Log endは維持した。より厳密な検証で従来誤受理した不正Snapshot 3を拒否する。旧Snapshot 1/2、Log 1/2は引き続き明示拒否する。

唯一の保存入力拡張は救済rootのoptional `atCommitted:true`。現在Tに限るBack/pause-content/emergency-stopだけが同時刻pending境界の前に実行できる。失敗macrostepへ割り込まず、後のTへ予約を飛び越えない。これをdispatch Logに残すことで完全Replayが成立する。旧readerは未知fieldを拒否し、旧Logの意味は変更しない。

stopはhost targetだけを取消す。pause/emergency-stopは別の論理macrostepであり、Backは従来どおり履歴・予約・時刻を復元/再構築する。未受付操作は保存せず後で実行しない。normal yield、進行完了、失敗停止、利用者停止、明示復旧をstatusで識別する。詳しい実行境界とPhase 3単一authorityの責務は[内部仕様](../specs/phase-2-implementation.md)と[引継ぎ](phase-3-handoff.md)を参照。

## 検証・再現

[実行manifest](phase-2-fixes/execution.json)、[実行ログ](phase-2-fixes/logs/)、[監査runner回帰](phase-2-fixes/independent/summary.json)を正本とする。runnerは結果JSONを確認し、exit 0だけで適合としない。

```bash
npm ci --ignore-scripts
npm run check
npm run example
python3 tools/check_docs.py
python3 experiments/design-review/check_contracts.py
npm run test:browser
npm run test:phase1-independent
npm run test:phase2-independent
```

新規製品回帰はtests/phase2-fixes.test.mjs、phase2-fixes-io.test.mjs、phase2-text-layout.test.mjs、tests/browser/phase2-fixes.test.mjsに収録。576設定×9時刻・400混合操作・16 scope/policy・heap参照・canonical/hash・規範104ケース/190項目は、元の独立/製品runnerを維持して再実行する。実際の件数はexecution/logs/各summaryを参照する。

監査原本runnerはZIP内に保持する。再実行adapterは`scripts/regress-phase2-independent.mjs`。変更はM02の定数色をcompile時点で拒否しても適合とすること、H03のStop/Back後に明示resumeClockして合成host時間を進めることだけ。from/toと原本/変更後SHA-256はsummary.jsonに記録する。実IO rootは実directoryとして配置し、CLIのimport.meta entrypoint同一性を保持する。これら配置調整を製品の不適合に数えない。

## 受け入れ項目・限界

[受け入れ再評価JSON](phase-2-fixes/acceptance.json)、[初回18不適合との対応](phase-2-fixes/recovered-18.json)を保存した。自己検証では全18件の期待結果を回復。独立再監査の承認は別途必要。

|検証|修正前|修正後|
|---|---:|---:|
|製品node:test|359/359|420/420（新規61）、fail/skip 0|
|Browser/CLI|18/18|28/28（新規10）、fail/skip 0|
|Phase 1独立runner回帰|既存記録335/335|335/335|
|Phase 2初回監査runner|647中629適合・18不適合を再現|adapter再実行647/647|
|Reverse密時刻|1000中598成功・402失敗を再現|1000/1000成功|
|直接時間評価|576設定×9時刻|同条件を再実行|
|混合操作・scope/policy|400操作・16組|保存したP20/P21と製品回帰で再実行|
|規範fixture|104ケース/190項目/5群|全項目一致、原本変更なし|

A01〜A11は各々、既存製品回帰・Phase 1独立335件・追加の再hash入力/停止/Replay検証の範囲でPASSと自己評価する。A03/A07は不正Snapshot initialを拒否し、正常保存と救済rootを含む完全Replayが一致した。

|Phase 2 ID|自己評価の根拠|
|---|---|
|B01|576×9 sample、制御・easing・sRGB・境界fixture|
|B02|寄与と最終constraintの分離、色writer、固定fold、rollback|
|B03|Retarget/部分取消/capture/releasedの正常保存と敵対import|
|B04|Scene Graph・Canvasとstroke0/正幅の実pixel|
|B05|camera一意性、path手計算bounds・実pixel・pointer・inverse|
|B06|1000密sample、素数duration、安全整数上限、割込・pause・mode間hash|
|B07|非regular有限拒否・fd cleanup・SVG文法/bytes/decode/攻撃回帰|
|B08|Live/headless PNG一致と独立literal Canvas oracle|
|B09|実CLI endpoints/非中点、同一logical metadata、Snapshot/Log capture|
|B10|正常1000tick/prefix、失敗伝播、同時刻pending救済、明示再開、Live操作|
|B11|Phase 1の335 scenario、heap参照、COW・hash・Log end回帰|
|B12|既存対応表の190項目と生成証拠、規範5群不変|
|B13|下記の共有headless計測範囲を完了。物理PC/phone目標達成は未判定|

代表PNG17枚を生成し、path-bounds、zero-stroke、text-crlf、reverse-quarterの4枚を目視確認した。[目視記録](phase-2-fixes/visual-inspection.json)と独立pixel oracleは別証拠。

## 性能・資源

同一共有Linux x64、Node v24.22.3、AMD EPYC 9V74（利用可能9CPU）、Chromium 143.0.7499.0、固定font/viewport/DPR。重いテスト完了後に修正前→修正後を逐次実行した。元harnessのwarmup/回数/測定対象は維持し、出力先を指定するoptional引数だけを追加した。[修正前生値](phase-2-fixes/performance-before.json)、[修正後生値](phase-2-fixes/performance-after.json)、[実行記録](phase-2-fixes/performance-execution.json)を参照。


固定Linux x64/Chromium/font/viewport/DPRの自己検証であり、物理PC/phone、異OS/browser、全Unicode shaping、無期限全経路、長期GPU/C++ heap、実行競合の形式的証明は含まない。path boundsは曲線/arcで保守的であり精密塗り/alpha hitではない。SVGは列挙subsetのみ。性能は共有headless生値として扱い実端末目標の達成を断定しない。通信/認証/Remoteの実装は含めていない。

|測定対象|前 p95 ms|後 p95 ms|
|---|---:|---:|
|Core advance 300 objects / 50 tracks|9.443|11.258|
|numeric evaluation and composition|0.579|0.403|
|graph and camera including numerical evaluation|1.595|1.752|
|fixed composition 50 ordered contributions|0.041|0.025|
|continuous Retarget|72.471|17.020|
|Snapshot and Exact Restore|57.485|241.679|
|24-hour logical infinite-loop jump|8.321|9.896|
|500001 advancing-time Log + export|40296.267|45692.717|
|asset/font prepare including page transport|234.507|253.219|
|Browser numericMs|0.400|0.400|
|Browser graphInclusiveMs|2.400|1.900|
|Browser textMs|1.300|1.300|
|Browser canvasInclusiveMs|3.500|3.100|
|Browser pngMs|21.400|13.000|
|Browser real rAF advance + resolve + Canvas|31.500|34.200|
|Browser real rAF frame interval|33.400|49.900|
|Browser consecutive Next/Back pairs|117.800|107.300|
|cold headless launch + readiness + PNG capture|449.723|531.486|

Snapshot/Exactのfull harnessはn=10のp95が最大値となり、修正後241.679msの外れ値を含んだ。生値を削除せず、同じ300 objects/50 tracks/33 Retarget状態・同一logical hashでABBA順に60 sampleずつ追加測定した。[focused生値](phase-2-fixes/performance-restore-focused.json)では前p50/p95=44.548/55.572ms、後46.530/61.928ms、最大値は前160.365/後156.814ms。新たな外部importの最終合成検証分も含み、中央値は約4.4%、p95は約11.4%の増加。共有host/自然GCの変動を分離できず、統計的な性能保証やリグレッションなしの断定はしない。

Core p95 9.443→11.258ms、実rAF仕事31.5→34.2ms等の変動も記録する。初回独立監査の別測定と同一数値になるとは扱わない。今回の修正は停止しない・無限再試行する等の資源不具合を解消し、全意味state/hash/外部検証を維持した。16.7msの暫定PC frame目標は未達のまま。全面性能再設計は行っていない。

500001回の進行・Log export、24時間相当jump、browser resource counts、連続capture、draw cache/resource dispose、FIFO/socket inode/deviceと失敗fd cleanupを検証した。無期限の実機GPU/GC leakを証明したとは扱わない。Phase 3では本測定の負荷と失敗停止契約を引き継ぐ。
