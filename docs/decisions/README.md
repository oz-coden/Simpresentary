# 設計判断台帳

2026-12-03レビュー反映後。ADR-001〜008は全て **Accepted**。ADR-008で「採否を決めず現在要求から除外する」ことを採択し、HTML/PDF/ZIP/npm/OSS/自体licenseの個々の採否は **Deferred**。Acceptedは実装済み・実装開始の承認を意味しない。

|ADR|確定した判断|
|---|---|
|[001](001-runtime-and-clocks.md)|純粋Core、整数μs、Session/Content、直接評価/固定tick、順序|
|[002](002-navigation-and-history.md)|実履歴snapshot、論理/時間/表示分離、Instant/条件付きReverse/Custom|
|[003](003-transition-input.md)|即commit、Retarget、有限Gate、操作待機queueなし|
|[004](004-animation-composition.md)|Replace/Add/Multiply、固定順、scope別continue/restore/restart|
|[005](005-rendering.md)|Canvas、意味DOM、camera/world/screen、過剰抽象化なし|
|[006](006-project-and-extensions.md)|ディレクトリバンドル、ID/Patch、任意runtime JSなし、外部TS制作可|
|[007](007-session-authority.md)|単一authority/WS、Audience/Presenter/原稿付きRemote、一つのQR|
|[008](008-export-reuse-license.md)|自由な合理的再利用、公開/配布/自体licenseを現在要求外へ|

## 初回15論点の現状

|論点|ADR|現行契約|
|---|---|---|
|Backの意味|002|離脱直前snapshot、明示逆edgeとは別|
|経路依存|002|許容、captureにpath/visit/Session位置|
|遷移中操作|003|即処理・視覚Retarget、Gateは拒否|
|競合|004|Replace勝者、Add/Multiply昇順left fold|
|base変更|004|active keys不変、Retargetは合成段階を区別|
|進行/animation停止|001/004|hold/content pause/instance pause独立|
|復元phase|002/004|Session continue、他restore、definition上書き|
|固定stepと直接評価|001|必要箇所のみtick、論理時間破棄なし|
|任意code|006|runtime不採用、生成用外部TSは可|
|同期精度|007|logical順序確定、表示精度はPhase 3実測|
|簡単な制作|002|sequence/page helper、共通Core|
|静的配布|008|Deferred、現在の条件に含めない|
|PDF|008|Deferred、形式やpage対応も確定しない|
|renderer交換|005|内部境界のみ、外部互換framework不要|
|再利用|008|方式自由、技術合理性と第三者条件|

## 残る事項

Phase 1を妨げる重大な仕様未決はない。TLS等の運用はPhase 3、性能閾値は実測で調整。実ライブラリ版・内部API/JSON schema詳細はAccepted契約とfixtureに従ってPhase 1で具体化する。公開/配布/licenseはDeferredのまま。変更する場合は根拠・影響仕様・fixtureを一緒に更新する。

[レビュー記録](../validation/design-review.md)、[Phase 1引継ぎ](../validation/phase-1-handoff.md)。

## Phase 1実装との対応

ADR-001/002/003/004/006/008のPhase 1部分を実装し、全8 ADRのAccepted状態を維持した。ADR-005の描画はPhase 2、ADR-007の通信・RemoteはPhase 3。実装裁量（内部schema/API/hashメタデータ等）と検証根拠は[Phase 1報告](../validation/phase-1-report.md)に記録する。

## Phase 2後続決定

[ADR-003追補: 確定時刻での限定救済](committed-rescue.md)は2026-12-10 Accepted。ADR-001/003/007の通常規則を維持し、現在T・3救済root・macrostep間・Log記録という限定例外を正式化する。ADR-001〜008の原本は保全する。

## Remote 接続

[ADR-007 追補](remote-relay.md)は、公開 HTTPS/WSS Relay、PC 単独動作、信頼境界と障害時の挙動を定める。旧 LAN 直接接続を廃止する。
