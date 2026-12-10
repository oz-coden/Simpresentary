# ADR-003追補: 確定時刻での限定救済root

Status: Accepted — 2026-12-10 Phase 2設計承認。ADR-001/003/007を補足する後続決定。

## 適用範囲

通常rootは予定境界を先に処理する従来順序を維持する。catch-upやtransaction障害から操作可能な停止へ移るため、現在の確定Session Tでのみ `atCommitted:true` の `back`、`pause-content`、`emergency-stop` を認める。既存のPhase 2実装を正式な契約として位置付ける。対象操作の拡大、通常root全般の優先順変更、製品の救済挙動の変更は含まない。

## 決定と理由

救済rootは成功済みmacrostepの後、同じTに残るpending境界の前で、一つのtransactionとして実行する。進行中のmacrostepには割り込まず、過去の未処理境界を飛び越えず、成功prefixを巻き戻さない。通常rootの失敗再試行と正常BoundaryYieldを区別することで、障害境界の再実行を繰り返さず停止・復旧できる。

host targetの取消は未確定の進行要求だけを取消す。論理予約を捨てる操作ではない。Backによるowner/visit/epochに基づく予約再構築、Content pauseによるContent予約の保留、emergency-stopによる正規のGate解除はそれぞれの論理規則に従う。救済失敗時は論理transactionを完全rollbackする。

Log 3はdispatch入力のoptional `atCommitted:true`でこの位置を保存する。Replayは同じ順序を再現し、必須endを照合する。未対応readerは未知fieldとして明示拒否し、無言の順序変更を許容しない。Snapshot 3には確定状態とpendingを保存し、host targetやreceiptを論理状態へ混入しない。

単一Session authorityが確定T・target・rootSeq/epoch/visit・受付receiptを所有する。RemoteのclientTimeで救済時刻を指定しない。通常操作を演出待ちqueueへ保存する決定ではない。

## 正本と検証

詳細は[events](../specs/events.md)、[time model](../specs/time-model.md)、[Runtime](../specs/runtime.md)、[履歴復元](../specs/history-restoration.md)。第2回独立監査N-L01の記述不整合を解消する。ADR-001〜008の原本、過去の監査記録、既存規範fixtureは保全する。通常順序・救済順序・rollback・Replayの製品回帰を証拠とし、文書checkerだけで実動作の適合を判定しない。
