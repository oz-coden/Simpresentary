# Phase 1 実装担当者への引継ぎ

Status: Implemented, independent review pending。以下はPhase 1の受け入れ正本。実装結果は[Phase 1報告](phase-1-report.md)、具体的APIは[開発手順](../development.md)を参照する。設計上の重大な未決事項はない。公開/配布/licenseを着手条件に追加しない。

## 確定契約

- ホスト非依存同期Core、整数μs、Session単調/Content mapping、明示seed/名前付きPRNG。render/evaluateは純粋観測。
- flat graph/宣言的actions、同時刻境界→root、FIFO macrostep、内部queueと発表者演出待ちqueueの区別。後者なし。
- Backは離脱直前snapshotの論理復元、animation時間policy、視覚要求を分離。T/rootSeq/CommitSeq/採番high-waterを戻さずepoch/generation更新。
- Sが生存集合/論理bindingを決め、同UID Kだけcontinue元。同定義別UIDを使わず、K-onlyを残さない。
- Session continue、State/Object/Manual restore既定、上書き可能。continue欠落時はS fallback、restartはdefinition初期制御/S paused、terminal/予約は正本どおり。
- composition定義とmetadataはReplace/Add/Multiply対応、base/寄与を分離。実数値の全描画評価はPhase 2、Phase 1ではフィールド・型・順序・snapshot/refを固定。
- Instant既定/Reverse条件付きfallback/Custom有限の**契約**。視覚実装はPhase 2以降。演出完了でlogical transitionを起こさない。
- 単一/分割projectを同じモデルへcompile、ID/ref/schema/Patch/明示migration。任意runtime JSなし、外部TS生成可。

## Phase 1の受け入れ

|ID|結果条件|製品で実施する検証|
|---|---|---|
|A01|同入力/時刻/seedでlogical hash一致|30/60/144Hz相当観測、逆順evaluate、余分なrender|
|A02|順序と原子性|同時刻timer→Back/next、rootSeq、raise FIFO、budget rollback|
|A03|完全snapshotとexact restore|PRNG/queue/instance/terminal ledger/allocator/history roundtrip、続行hash一致|
|A04|Back論理復元|変数/PRNG/object/base/notes/一般予約、T/seq非巻戻し、新履歴枝、entry/exit非実行|
|A05|animation選択|restoration fixture全件、scope default/上書き、S/K存続/UID、paused/complete/rate/方向|
|A06|予約再構築|animation queueをコピーせずremaining/rateからceil再計算、一般T予約のremaining rebase、旧epoch/run拒否|
|A07|checkpointとBackの区別|exact restore/reconnectでpolicy再適用なし、Back log再生はK/Sを再現して同じ結果|
|A08|生存/予算/ID|対象削除/owner失効、UID再利用なし、ledger解放、上限・非finite・overflow拒否|
|A09|project境界|単一/分割hash、型/ID/ref/cycle、composition非対応型エラー、Patch dry-run/失敗不変|
|A10|視覚要求の分離|mode enum/参照/有限性/取消token、未描画でもlogical restore成功、見た目を逆演算しない|
|A11|Host境界|DOM/Node/network/実時計/暗黙乱数importなし、内部依存方向、headless実行|

[fixture索引](fixtures/README.md)の期待値を実装テストへ移す。Phase 1で実装しないrenderer/合成算術/視覚effectは契約fixtureを維持しPhase 2で実評価と照合する。参照checkerだけを製品Coreの受け入れとしない。

## 裁量と後続リスク

TypeScript strict/ESM/npm workspace、TypeBox/Ajv、node:testを基本に、互換版/lock/内部API名をPhase 1で具体化する。必要なworkspaceだけ作る。内部schema/runtime版は誤入力検出の識別で外部長期互換の約束ではない。

TLS/phone sleep/browser/LAN隔離の実用手順はPhase 3。Canvas/フォント/性能はPhase 2/6。Deferred機能は着手判断に影響しない。新しい主要挙動が必要になった場合は既定仕様を黙って変えず、理由・選択肢・影響fixtureを記録する。
