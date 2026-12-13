# Phase 2 性能・資源測定

現状の監査修正・再検証は[Phase 2初回監査対応報告](phase-2-fixes-report.md)を参照。以下は初回提出時の実装・測定記録として保持する。

Status: Measured on one shared Linux headless host — 実機の達成判定ではない。

## 条件

Node v24.22.3、Linux x64、AMD EPYC 9V74 80-Core Processor、利用可能CPU 9、OS memory 10,451,402,752 bytes。Chromium 143.0.7499.0 / @sparticuz/chromium 143.0.4、Playwright 1.57.0。viewport 1280×720 / DPR 1、commit済みfont subset/hash。GPU付き実PC/物理phoneではない。

`npm run benchmark:phase2`の生値を[phase-2-raw.json](performance/phase-2-raw.json)に保存。通常10 warm-up / 60試行、Retarget 3 warm-up / 30、Restore 2 / 10、cold capture 0 / 3、長時間相当とlong Logは1試行。個々のsamples、平均、p50/p95、heap/RSS、resource参照数を含む。p95はnearest rank。共有host・wall clockで、CPU専有の保証なし。別の重いtestとは逐次実行。

300 objects / 50 tracksに図形/polyline path、日本語長文/rich text、PNG/SVG、camera/HUDを組み合わせる。Core、数値+合成、graph、text、Canvas、PNG、readinessを分離する。ただしgraphは数値評価を、Canvasは文字layoutを含む**inclusive測定**であり、単純に合計しない。実rAFで10 warm-up後60 framesのadvance→評価→Canvas全体とframe間隔も測る。連続Next/Back、Retarget、24時間相当の無期限loop jump、500001回の実時刻advance+Log、Snapshot/Restoreを測る。24時間の実常駐試験ではない。

初回profileは[別保存](performance/phase-2-first-profile.json)。warm-up/JIT/共有hostの変動でCore進行のp95が約26msとなる試行もある。最終値だけから全状況でframe目標を満たすと推定しない。

## Phase 2結果

|scenario|試行数|p50 ms|p95 ms|
|---|---:|---:|---:|
|Core advance 300 objects / 50 tracks|60|7.890|26.010|
|numeric evaluation and composition|60|0.267|0.500|
|graph and camera including numerical evaluation|60|0.878|1.562|
|fixed composition 50 ordered contributions|60|0.007|0.023|
|continuous Retarget|30|14.806|16.814|
|Snapshot and Exact Restore|10|39.094|39.785|
|24-hour logical infinite-loop jump|1|8.502|8.502|
|500001 advancing-time Log + export|1|34426.940|34426.940|
|asset/font prepare including page transport|1|240.546|240.546|
|Browser numericMs|60|0.200|0.300|
|Browser graphInclusiveMs|60|0.800|2.100|
|Browser textMs|60|0.700|1.600|
|Browser canvasInclusiveMs|60|1.700|3.800|
|Browser pngMs|60|9.400|15.600|
|Browser real rAF advance + resolve + Canvas|60|25.300|33.700|
|Browser real rAF frame interval|60|33.300|50.000|
|Browser consecutive Next/Back pairs|50|74.000|103.100|
|cold headless launch + readiness + PNG capture|3|434.152|487.190|

## Phase 1代表回帰

同じ既存`scripts/benchmark-phase1.mjs`でPhase 1承認tree→今回の順に、別process・同hostで測定した。[基準生値](performance/phase-2-phase1-baseline.json) / [今回生値](performance/phase-2-phase1-current.json)。対象を変える以外にharnessの意味は変更していない。過去のPhase 1性能報告は上書きしない。

|scenario|規模|Phase 1平均ms|Phase 2平均ms|倍率|
|---|---:|---:|---:|---:|
|object-root|100|0.731|1.241|1.70|
|object-root|1000|11.191|5.887|0.53|
|object-root|10000|81.506|84.754|1.04|
|timer-drain|100|44.369|45.235|1.02|
|timer-drain|500|898.594|897.017|1.00|
|timer-drain|1000|3949.567|3812.652|0.97|
|history-root|0|0.583|0.663|1.14|
|history-root|20|7.350|7.176|0.98|
|history-root|50|17.077|16.628|0.97|
|50-transitions|50|957.881|941.257|0.98|
|20-next-back|20|94.850|69.882|0.74|
|100-infinite-advance|100|3.543|5.829|1.65|
|one-hour-logical-jump|3600000000|3.413|6.257|1.83|
|5-snapshot-restore|5|328.359|345.102|1.05|
|500001-noop-log|500001|23.514|25.414|1.08|

履歴50件の通常root、1000予約、100 objects/50遷移は同程度。100無期限animationのadvanceは合成constraintをtransaction中に検証する追加処理により約3.54→5.83ms（1.65倍）、1時間jumpは約3.41→6.26ms。100 objects通常rootは0.73→1.24msと変動した一方、1000 objectsは小さくなった。閾値や統計的優位を作らず、生値と追加処理の影響を開示する。全面的な描画実装に伴う費用がゼロとは主張しない。

## 実用範囲と資源

PC 16.7ms / phone 33.3ms p95は暫定目標。共有headlessでの個別stageだけではend-to-end frame達成を保証できない。重いRetarget/Restore/多数境界、GC/JITを含む負荷はframeから分離し、成功prefixを維持したcatch-upとUI backlog表示で扱う。1000予約の同期消化は依然秒単位であり、破棄して解決しない。

browser resource試験は繰返しprepare/dispose後にimage/font/effect/trace参照が解放されることを確認する。path cacheは有界。Nodeのheap/RSSとbrowser JS heapはサンプル値で、GPU/C++ decode cache・長期GCの漏れ不存在は未証明。font/image bytesとdecode budget、PNG解像度予算、Snapshot/Log chunk budgetは維持する。

改善候補はCoreの検証済み不変property索引/変更propertyに絞った合成検証、Canvas文字layoutの安全なcache、camera/graphの不変部分共有。cache導入時はCOW/外部入力/hash trust境界を崩さず、新しい実測と回帰検証で評価する。実端末・異browser・長期常駐は[Phase 3引継ぎ](phase-3-handoff.md)へ残す。

## host観測APIの比較

[完全Snapshotコピーを使っていた測定](performance/phase-2-before-host-observation.json)も保全した。小さな読み取り専用statusへ置換して中央値は低下する試行があったが、p95の改善は一貫していない。GC/共有host/JITの影響を含み、操作応答性の課題は解決済みとしない。正式UIでのbusy表示・大規模projectの検証と、論理原子性を維持した処理費用の改善が必要。

最終の実rAF測定では300 objects / 50 tracksのadvance→評価→Canvas処理p95は33.7ms、frame間隔p95は50.0msだった。このheadless環境では暫定PC 16.7msの目標に未達で、phone 33.3msの実機達成も主張しない。個別Canvasだけの3.8msを全体時間と扱わない。Core全状態のtransaction/hash、複数の純粋view/graph構築、文字layoutとGCが全体費用に含まれる。描画頻度は落ちてもlogical targetと無期限sampleの進行は維持し、この測定で境界backlogは0だった。
