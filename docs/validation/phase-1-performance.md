# Phase 1 監査対応前後の性能・資源測定

Status: Measured on one Node/Linux host。独立再監査の代替ではない。

## 条件

修正前は `8c7551c13be29b94eefb95b6d49059fe1eb7c13a`、修正後は本PRの監査対応実装。同じscripts/benchmark-phase1.mjsをTARGET_ROOTだけ変えて使用した。前→後を別プロセスで逐次測定し、最終比較はheavy testと同時実行していない。共有ホストであり専用CPUの保証はない。

Node v24.22.3、linux/x64、CPU AMD EPYC 9V74 80-Core Processor、利用可能CPU 9、OSメモリ約10.45GB。

global warm-upは小さなroot 20回、反復root/advanceはwarm-up 3回後に7回測定。予約は20件のwarm-upを1回後、100/500/1000件を各3回独立Runtimeで消化。50遷移・20往復も各3batch。Restoreはwarm-up後に5反復×3batch。長期Logは各1試行。時間はperformance.nowのwall time。メモリはprocess.memoryUsageの操作後サンプルとprocess.resourceUsage.maxRSS（プロセス累積peak）、global.gcを各測定group前に呼んだ。p95や根拠のない合格閾値を作らない。

[修正前の生値](performance/phase-1-before.json)・[修正後の生値](performance/phase-1-after.json)。初回独立監査の数値を上書きしたものではなく、warm-up/反復を明示して今回測り直した比較。

## 結果

|scenario|規模|修正前 平均ms / 中央ms|修正後 平均ms / 中央ms|平均の倍率|
|---|---:|---:|---:|---:|
|object-root|100|11.584 / 6.514|0.851 / 0.847|13.6×|
|object-root|1000|72.615 / 71.345|10.587 / 8.875|6.9×|
|object-root|10000|1430.530 / 1421.154|85.293 / 79.759|16.8×|
|timer-drain|100|233.642 / 233.520|44.274 / 41.022|5.3×|
|timer-drain|500|6575.590 / 6496.162|903.958 / 917.332|7.3×|
|timer-drain|1000|26772.972 / 26584.347|3933.104 / 3868.536|6.8×|
|history-root|0|6.899 / 7.005|0.581 / 0.581|11.9×|
|history-root|20|153.423 / 149.908|7.543 / 7.349|20.3×|
|history-root|50|329.472 / 328.347|18.560 / 16.560|17.8×|
|50-transitions|50|13796.481 / 13808.829|938.093 / 933.641|14.7×|
|20-next-back|20|464.180 / 448.052|70.315 / 69.608|6.6×|
|100-infinite-advance|100|20.245 / 19.981|3.475 / 3.378|5.8×|
|one-hour-logical-jump|3600000000|20.524 / 20.524|3.640 / 3.640|5.6×|
|5-snapshot-restore|5|852.461 / 844.022|334.143 / 325.525|2.6×|
|500001-noop-log|500001|31367.188 / 31367.188|23.112 / 23.112|1357.2×|

500001-noop-logは修正前exportがjson.budgetで失敗、修正後は成功。表の時間は操作列+exportの合計。修正後export bytes=857。1時間jumpは100個の無期限animationの論理jumpであり、実時間1時間の常駐測定ではない。

## 実装と計算量

- candidateのmap/配列は現在内容の浅い複製、変更recordだけを置換する。H個の履歴frameをJSONで毎回複製せず、不変frameとその検証・canonical表現を共有する。object/stream/animationの既存record変更・失敗rollback・Backで履歴が変わらないことを回帰検証した。
- definition/state/event/variableは索引で解決する。schedulerはdomain別heap+UID indexにし、次候補選択は二つのheadの比較、登録/除去はheap/lazy取消、stale recordはlive数の2倍+64を超えるとcompactする。commit後にjournalを適用し、rollbackでは更新しない。
- hashはcommitごとに1回、後続観測は保存済みdigestを返す。共有immutable subtreeの正規形を再利用し、UTF-8の一時number配列とbyte予算確認のためだけのbuffer生成を削減した。全意味stateとSHA-256規約は保持する。
- 予約を一件消化するたび全pendingをsortする処理はなくなった。ただし現在stateのpending整合性走査、timer配列の除去、全stateのcanonical hash bytes処理が残る。N件を一括消化する総費用は単純にO(N log N)にはならず、残存state bytesの合計に比例する部分がある。
- 履歴を増やす一連の遷移も全意味historyをhashに含むため完全な定数費用にはならない。Snapshotサイズはframe数に線形、historyの再帰的内包はしない。

## メモリと実用範囲

最大RSS（各プロセスの全scenario累積peak）は修正前 444.3MiB、修正後 441.8MiB。これは各scenario単独peakやGC後の永続heapではない。全heap/RSSサンプルは生値に残す。

履歴50件の通常rootは約18.6ms、1000予約の一括消化は約3.93秒であり、後者をlive UIで同期一括実行する負荷は依然大きい。既存budget.boundariesで成功prefix/未処理backlogを保持してhost側で分割catch-upする必要がある。小さな通常入力と最大規模を同じ実用性と表現しない。レンダリングを加えた実PC/phoneのframe目標はPhase 2で検証する。

10000 objectsと1000 pendingまでは測定した。全history 64MiB・全予算の同時最大・10000 pending全消化・実ブラウザ長時間GC推移・OOM限界は未検証。外部Snapshotの完全検証費用は省略していない。

## 再現

```bash
npm ci --ignore-scripts
npm run build
BENCH_OUTPUT=/tmp/after.json node --expose-gc scripts/benchmark-phase1.mjs
TARGET_ROOT=/absolute/path/to/baseline BENCH_OUTPUT=/tmp/before.json node --expose-gc scripts/benchmark-phase1.mjs
```

## 第2回監査指摘対応の追加比較

修正前は第2回監査HEAD `2835c8004381da2ab1bb283b95e7a0e9f42d9ea8`、修正後は本追加修正。上記の第1回対応の生値/結果は変更していない。以下は新しい同一hostの逐次測定で、独立監査の代替ではない。

Node v24.22.3 / Linux x64 / AMD EPYC 9V74 / 利用可能CPU 9 / OS memory 10,451,402,752 bytes。前→後を別processで順に実行し、測定中は重いtestを走らせていない。共有hostで専用CPUの保証はない。

controlled測定のwarm-up/反復は前述と同じ（global20 roots、通常3 warm-up後7試行、timer各3batch、50遷移/20往復各3batch、5 Restore×3、no-op1試行）。全samples/heap/RSSは[修正前](performance/phase-1-second-fixes-controlled-before.json)・[修正後](performance/phase-1-second-fixes-controlled-after.json)。

|scenario|規模|修正前 平均 / 中央ms|修正後 平均 / 中央ms|
|---|---:|---:|---:|
|object-root|100|1.299 / 1.304|1.278 / 1.281|
|object-root|1000|9.957 / 7.412|8.522 / 8.523|
|object-root|10000|87.134 / 88.362|77.459 / 76.849|
|timer-drain|100|44.224 / 43.022|43.130 / 43.426|
|timer-drain|500|898.857 / 901.928|1008.539 / 976.045|
|timer-drain|1000|3904.769 / 3924.664|3936.058 / 3856.764|
|history-root|0|0.619 / 0.616|0.772 / 0.680|
|history-root|20|10.584 / 8.975|7.600 / 7.363|
|history-root|50|21.846 / 18.292|17.469 / 17.419|
|50-transitions|50|994.542 / 993.063|1039.052 / 1018.678|
|20-next-back|20|100.863 / 80.377|71.116 / 72.282|
|100-infinite-advance|100|3.288 / 3.019|3.262 / 3.059|
|one-hour-logical-jump|3600000000|3.392 / 3.392|3.611 / 3.611|
|5-snapshot-restore|5|338.449 / 338.007|344.556 / 335.225|
|500001-noop-log|500001|24.212 / 24.212|26.952 / 26.952|

代表要求の履歴50rootは21.846→17.469ms、1000予約は3904.769→3936.058ms、50遷移は994.542→1039.052ms。多数境界の同期費用は残るが、本変更による顕著な構造的増大は見つからない。全state hash/現在検証を保持し、履歴全量copyやLog一括copyを復活させていない。

500予約の主groupは898.857→1008.539msと増えたため、同じ入力を20件warm-up後5独立試行で再確認した。追加平均1043.870→996.430ms、中央値953.007→989.947ms。主groupを破棄せず両方を記録し、ばらつきのある小標本から厳密な速度改善/劣化保証を作らない。[追加前](performance/phase-1-second-fixes-timer-focus-before.json)・[追加後](performance/phase-1-second-fixes-timer-focus-after.json)。

長期Logは別processで指定warm-upなし、各1試行、時刻進行→意味rootsの順。compile/initを除外し、操作/export/Replayを分離した。[前](performance/phase-1-second-fixes-long-log-before.json)・[後](performance/phase-1-second-fixes-long-log-after.json)。500001進行advanceは29169.458→29382.895ms、exportは0.396→0.329ms、Replayは1.679→1.905ms。8200意味rootsは637.316→594.070ms、Replayは681.336→593.921ms。no-op+exportの主測定は24.212→26.952ms。全て保存・Replay成功。

Log bytesは進行1記録で965→1119、8200意味rootsで1,434,757→1,434,912。増分は終端情報等の固定費で、JSONL行はheader/dataにendを一行追加する。長期processの累積maxRSSは約323.9→318.4MiB、8200 roots後GC heapは約16.29→16.33MB（単独peakや全allocationの測定ではない）。全raw値と測定方法はJSONを正本とする。

再現:

```bash
TARGET_ROOT=/absolute/before BENCH_OUTPUT=/tmp/before.json node --expose-gc scripts/benchmark-phase1.mjs
TARGET_ROOT=/absolute/after BENCH_OUTPUT=/tmp/after.json node --expose-gc scripts/benchmark-phase1.mjs
TARGET_ROOT=/absolute/after BENCH_OUTPUT=/tmp/log.json node --expose-gc scripts/benchmark-phase1-log.mjs
```

今回、全予算同時最大/実browser常駐/phone/OOMは測定していない。1000予約等の残存同期負荷はPhase2のbudget/成功prefix/catch-up検証へ引き継ぐ。
