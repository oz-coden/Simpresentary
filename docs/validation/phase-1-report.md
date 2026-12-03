# Phase 1 実装・受け入れ検証報告

Status: Independent re-audit pending。第2回監査N01〜N03への追加修正を実装し、実装担当として再検証した。独立監査のFAILやreview threadを自己判断で解除しない。

設計確定/main: `51d413fa30b4431439493b3fb3d63f84c6e5a462`。今回の修正基準: 第2回監査HEAD `2835c8004381da2ab1bb283b95e7a0e9f42d9ea8`。[第1回監査](https://github.com/oz-coden/Simpresentary/pull/1#pullrequestreview-6167498838)と[第2回監査](https://github.com/oz-coden/Simpresentary/pull/1#pullrequestreview-6169791972)の過去結果は変更していない。

第1回対応時の報告は[保存版](phase-1-report-before-second-audit-fixes.md)、初回実装報告は[旧保存版](phase-1-report-before-audit-fixes.md)。両者を今回の自己検証結果へ遡って書換えない。

## N01〜N03と残存H01/H04/M01

|ID|根本原因|修正・製品経路の確認|
|---|---|---|
|N01 / H01|pending名Mapがowner失効した0-delayも配送まで有効名と扱う|登録時に同名の旧envelopeの取消/epoch/ownerを照合し、失効時だけ名前を解放。旧FIFO slotはtombstone化し、pointer/UID照合で新予約に干渉しない。State/Object、正/0 delay、再訪、複数cancel/rearm、有効duplicate拒否、heap/UID/PRNG/historyのrollbackを統合検証。|
|N02 / H04 / M01|deferredに配送元とvisitがなく、フィールド検査と生成契約が不一致。一般予約ID/visit重複の直接検証が不足|deferredのvisit/source、有限完了originのgeneration/target/owner/startOrdinalを保存・検証。root-onlyと不正生成を拒否、正規completionのstop/remove/Back restartを許容。一般予約IDをcompile/Runtime/importで共通検証。current/historyのvisit UID重複をtrusted frame共有時も拒否。|
|N03|完全Logに期待終端がなく、欠落tailをvalid prefixと区別できない|Log format3にend（chunkCount/recordCount/timeUs/rootSeq/hash）。object/JSONL共通照合とend必須化。末尾/中間欠落、重複/並替え、件数/watermark/hash違い、途中切断/余剰行を拒否。全chunkの一括copyは導入しない。|

Snapshot format2/Log format3は初期内部形式の更新。旧Snapshot1/Log1・2は明示拒否する。主要Acceptedの決定性/Back/時間policy/所有権/原子性は変更しない。ADR8本・規範5JSON/104case/190expectedは不変。

## 横断確認

Project compileのraise/schedule、Runtime schedule/cancel/deferred生成と解除、Snapshot構造/意味検証、Exact Restore、Log initial、Back後の状態を確認した。共通identifierとdeferredEventClassを利用する。root専用操作をSnapshotから一般edgeへ配送しない。

completion originは既に配送済みrunを表す。現instanceの不在を一律破損扱いせず、allocator/不変bindingで確認する。同generationのactive偽装、別UID/別definition/target/owner/startOrdinal、high-water超を拒否する。Back restart後の新generationと旧originを区別する。完全な到達可能性証明・暗号学的真正性認証は要求しない。

current/historyの同visit UIDを重複させない。同stateの再訪は異なるvisit UID、Backではpop済みframeのvisitへ復帰し、次forwardは新visit。最古frameの上限除去やsavedT順は既存契約を維持する。

## 検証結果と根拠

製品230 tests（既存154シナリオを維持+新規76）、成功230/失敗0/skip0。新規はreaudit-regressions.test.mjsの70とheap-reference.test.mjsの6。旧154のうち形式依存assertと手製Logだけ新version/endへ更新した。規範expectedは変更していない。最終コマンドとCI/最終HEADはPR対応コメントでも報告する。

- npm ci --ignore-scripts
- npm run check
- npm run example
- python3 tools/check_docs.py
- python3 experiments/design-review/check_contracts.py

機械可読の[検証記録](phase-1-second-fixes-validation.json)。第1回35、追加77、参照scheduler6、正常境界5、animation15、Log23の計161シナリオを再実行し161適合。旧400混合操作/16 scope-policyを保持する。製品テスト数と独立runner再実行数は加算しない。また、実装担当によるrunner再実行を新しい独立監査と呼ばない。

第2回の10不適合は次の製品統合testへ対応付けた。

|第2回監査case|製品回帰test prefix|
|---|---|
|N01-state-name-reuse|N01 State departure|
|N01-object-name-reuse|N01 Object removal|
|S-root-only-deferred|N02 root-only deferred pause-content|
|S-duplicated-visit-frame|N02 duplicate visit history|
|N02-deferred-root-meaning|N02 root-only deferred back|
|N02-invalid-timer-ID-isolated|N02 ordinary reservation ID|
|N02-duplicate-visit-back|N02 duplicate visit history|
|N02-deferred-through-Log-header|N02 root-only deferred back (Snapshot/Log/JSONL)|
|N03-log-tail-missing-v2|N03 object rejects last chunk|
|N03-log-tail-missing-lines|N03 JSONL rejects last chunk and end|

全ての改変Snapshotは監査側の辞書sort+Node標準SHAで整合hashを再計算してimportする。正常な同時刻pending/成功prefix、pause/hold、保留completion、revisit/Back分岐、Exact/Replay続行も確認する。外部alias/失敗macrostepの全Snapshot/Log rollback、共有historyの不変を維持する。

161 runnerの変更は対象/出力先、Log3のoperations/chunks判別・footer位置、重複visitのimport時拒否期待、正規Log3内への不正initial投入に限定した。末尾データ欠落やpayload/最終状態の条件は弱めていない。元の監査成果物・過去結果はそのまま保持する。

heap参照はpublic pendingをBigInt線形走査+(time,ordinal) sortし、派生heapのUID/timeと比較。5 seeds/1600操作/371境界で一致し、独立canonical/Node SHAを少なくとも2011回照合。観測とadvance分割は分ける。これは全到達状態の形式証明ではない。

fixture分類はRuntime31/helper90/schema2/Phase2 67を維持する。helperや参照checkerをRuntime保証へ水増ししない。R16/R22、emitComplete/E02/Vの実製品根拠は第1回対応から維持する。

## A01〜A11 実装担当の再評価

|ID|自己検証|根拠|
|---|---|---|
|A01|適合を確認|異seed/advance分割/観測、整数境界、独立hash|
|A02|適合を確認|N01の有効名/FIFO/UID分離、同時刻順、rollback/成功prefix|
|A03|適合を確認|Snapshot2の構造/意味/visit/source、再hash破損拒否、正常Exact続行|
|A04|適合を確認|離脱直前保存/seq非巻戻し/再訪/上限/Back分岐|
|A05|適合を確認|保存live/terminal、scope/policy、paused/completed、restart/stop/fallback|
|A06|適合を確認|remaining/rateの予約再構築、epoch/gen/owner、heap参照一致|
|A07|適合を確認|Exact/Back区別、完全Log3/end、圧縮/Replay/成功prefix|
|A08|適合を確認|UID/high-water、name失効、ledger/予算、COW不変性|
|A09|適合を確認|Project/schema/Patch、ID/配送分類、外部入力検証|
|A10|適合を確認（Phase1）|純粋view、同期logical commit、有限visual要求/token。描画は対象外|
|A11|適合を確認（現ソース）|ES2022/ambient/AST、Core host依存なし、Project→Core|

これは独立監査の最終判定ではなく、修正HEADを再監査へ提出する根拠である。

## 保存・性能・残存制約

完全Logの通常読込はendを必須とし、任意prefix読込APIは提供しない。失敗後の成功prefixは現在確定stateを終端とする完全Logとして保存する。明示checkpointからの新Logも開始可能。recordCountは圧縮後記録数、commitSeqは論理Replay比較対象外、完全Snapshotには保存する。

[追加性能測定](phase-1-performance.md)は同一host/同じ入力で旧HEADと本修正を比較し、生値とwarm-up/反復/メモリ方法を保存した。1000予約約3.9秒等の残存同期負荷は維持され、Phase2のcatch-up検証へ引き継ぐ。500予約のばらつきも隠さず追加確認を記録した。Logは実操作量に比例する文字列chunkを保持し、全体の無制限常駐/定メモリ性は保証しない。

実browser/phone、画素/asset/実IO/TLS、全予算同時最大、10000予約全消化、実時間長期常駐/OOM限界は未検証。静的checkerのcomputed-name constructor迂回など既知限界はAD01として維持し、sandboxの証明と扱わない。新しい依存やPhase2実装は追加していない。
