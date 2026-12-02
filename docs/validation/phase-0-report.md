# Phase 0 調査・設計・仕様確定報告

Status: Design accepted / ready for Phase 1 handoff。2026-12-03レビューを反映。製品実装は開始していない。

## 基準と過去の事実

取得した最新mainは `045cdb3779ef30a91e39d1b9cf6ff5bb34d47fe0` で指定基準と一致した。初回の調査SHA、取得222blob、既存ソースの25 assertions/9group、当時の文書検査/反映結果は [初回報告](phase-0-report-initial.md) と元の結果fileを変更せず保存した。

調査元Simpludify `805bfd1e653d375c257d85421366d36045a77cce`、Scenistry `59c3d3c237dc1ecc824952595b5203fee2d87294` の事実と公開API/依存/権利の根拠は [source manifest](../research/source-manifest.json) と各researchを参照。新たな上流全suite実行や実機確認として再報告しない。

## 反映した判断

- 非公開の開発者自身の利用。公開SDK/外部互換保証/公開配布工程を前提から除外。
- ADR-001〜008をAccepted。ホスト非依存Core、整数T/C、直接評価と必要時固定step、flat graph/経路依存、Canvas/意味DOMを採用。
- Backは離脱直前snapshotの論理復元→animation時間選択→表示演出。T/通しseq/allocatorは非巻戻し。Instant既定、条件付きReverse/CustomはPhase 2以降の表示。
- Replace/Add/Multiply、base→Replace→Add→Multiply→constraint、固定fold、Retarget captureの段階を確定。
- Session continue、State/Object/Manual restore既定、上書き可。Sの生存/参照/所有権優先、同UIDだけKから時間を選び、予約を再構築。
- 即commit/Retarget、有限GateとBack/pause/緊急停止例外。内部FIFOは維持し演出待ち操作queueは置かない。
- 単一/分割JSON・外部assets・ID/schema/ref/Patch/migration、任意runtime JSなし、外部TS生成は可。
- Audience/Presenter/**原稿付きRemote**、一つのQRと内部role一括認証、文字サイズ/固定操作/branch/経過/sleep/再接続。
- 所有者コードの利用方式は自由に合理的選択、第三者条件は維持。HTML/PDF/ZIP/npm/OSS/自体licenseは採否未決で現在要求外、LICENSEは作成しない。

## 文書とロードマップ

README/AGENTS/vision/architecture、全仕様・ADR台帳/8ADR、ロードマップ、要求対応/統合受け入れ、現行報告を更新した。[履歴復元正本](../specs/history-restoration.md)、[レビュー記録](design-review.md)、[Phase 1引継ぎ](phase-1-handoff.md)、5groupの規範fixtureと参照checkerを追加した。

Phase 1はCoreと復元/合成定義・視覚要求の契約、Phase 2で実描画/合成/復元演出、Phase 3で原稿付きRemote/同期/安全な接続運用、Phase 4でAI制作・CLI・静止画/検査、Phase 5 GUI、Phase 6統合/実用性改善。公開配布条件を全phaseから外し、GUI前の実発表を優先した。

受け入れは [A01〜A11](phase-1-handoff.md) と [I01〜I22](integration-scenarios.md)。新規/修正項目はscope別Back、UID/terminal/pause/control/予約、合成とRetarget、Reverse fallback/割込、Remote通常接続と操作性、local発表である。

## 今回の検証

- [参照checker](../../experiments/design-review/check_contracts.py): 5group、104ケース、190期待値assertion、エラー0。[結果](design-review-fixture-results.json)。実装のない契約算術・選択規則の検査であり製品runtimeのtestではない。
- [文書checker](../../tools/check_docs.py): 内部リンク/JSON/fence/必須文書、Accepted ADR対応、scope既定、旧仕様残存、現在の受け入れ範囲を検査。[今回結果](design-review-check-results.json)。初回document-check-results.jsonは初回の記録として維持。
- 初回報告の別名保存、source manifest/初回probe/results/初回文書結果/初回反映記録のbyte一致を基準commitと照合した。[保存照合結果](historical-evidence-check.json)。
- 差分の空白・想定外file・LICENSE不存在、current仕様/ADR/roadmap/fixture/引継ぎを横断確認した。main反映後のcommit/tree/blob照合は [今回反映記録](review-publication.json)。

## 新たに明確になった問題と補完

最終合成値をReplace開始値にするとAdd/Multiplyを二重適用するため、capture段階を固定した。continue後に保存完了deadlineをコピーすると二重/早期completeになるため再計算する。definition IDだけの一致は別instanceを継続させるためUIDで照合する。CだけではBack後Session continueの絵は一意にならず、captureにはpath/logとSession位置が必要。

完了済みinstanceのcontinueにはhistory参照中のterminal ledgerが必要。旧完了callbackはepoch/runで失効し、復元macrostepでcompleteを新規発行しない。復元後の論理animationが視覚effect中に完了する場合は通常処理し、表示effectの完了と区別する。合理的補完と代替案の根拠は [レビュー表](design-review.md) に記録した。

## 残る事項とPhase 1移行可否

**設計上Phase 1へ移行可能。重大な仕様未決はない。** 実装担当はAccepted仕様と規範fixture、A01〜A11を引き継ぐ。API名、生成schemaの具体化、ライブラリ版/内部lock、初期予算の調整は実装作業で扱う。

TLS/phone browser/sleep/共有network/LAN隔離はPhase 3の実機検証、Canvas/文字/pixel/性能はPhase 2/6。これらは未検証であり成功を断定しない。HTML/PDF/ZIP/npm/OSS/自体licenseはDeferredで着手条件ではない。今回は仕様確定までで、次の実装作業は別途開始する。
