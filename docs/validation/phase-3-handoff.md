# Phase 3 引継ぎ

Status: Handoff — [Phase 2正式受け入れ](https://github.com/oz-coden/Simpresentary/pull/2#issuecomment-7667813462)済み。Phase 3の実装と自己検証は[現行報告](phase-3-report.md)を参照。以下は移行時に引き継いだ契約。

- Coreは純粋観測。Session authorityが正規化入力/整数時刻を与え、Rendererからprivate stateを書き換えない。
- sample/life、fixed fold、Retarget step2 capture、slot UID、finite scheduler、rollback/hashを維持する。次のwriterはSnapshot/履歴/Replay/trust境界へ同時に追加する。
- Snapshot 3 / Log 3。旧Snapshot 2は暗黙変換しない。Log endまで検証。deferred completion originは現在runの存在/UIDと同一視しない。
- Backの論理復元は即時。Reverse/CustomはSession overlay、token/interrupt/cleanupを独立管理し、root eventを生成しない。単純な対応trace以外は全体Instant fallback。正式UIはfallback理由とlogical/visual時刻の差を提示する。
- Copy-on-Write、immutable private history、検証/hash cacheの信頼境界、reservation UID/name/heap/visit/epochを維持する。
- catch-upは成功prefix/target/backlogを保持して32境界/frame。backlog中commandは未受付error。正式session authorityの入力時刻・受付UI・再接続の方針へ組み込む。境界や完了通知を破棄しない。
- Canvas/IO/文字/viewportの共通経路を正式発表画面へ接続する。原稿はCanvas semantic情報へ投影しない。hitTestは基盤のbounds精度で、画像alpha/path塗り判定は未対応。
- 固定Chromium/font/viewport/DPRのみpixel再現を検証。Linux安全IO、sample subset font、complex shaping/全emoji、Windows/macOS browser、物理PC/phone、長期常駐GPU/GCは未検証。実機frame目標を達成済みとしない。
- Phase 1のAD01（静的検査の構文的限界）を維持。新たな型escape/実行コード導入はしない。
- 全190規範expected（旧描画67を含む）はPhase 2対応表で製品経路に分類。広範な制作/視覚探索・batch/contact sheetはPhase 4へ。

[Phase 2報告](phase-2-report.md)、[性能](phase-2-performance.md)、[内部契約](../specs/phase-2-implementation.md)を実装の正本とする。Audience/Presenter/Remote、WS、QR、role投影、認証、LAN/TLSの現在の実装は[Session v1](../specs/phase-3-session.md)に記載する。

## 初回監査修正後の引継ぎ

[Phase 2修正報告](phase-2-fixes-report.md)と[停止・復旧契約](../specs/phase-2-implementation.md)を優先する。単一authorityはhost clock、catch-up target、確定T、root受付・実行receiptの唯一の所有者になる。Remoteの時刻をそのまま救済時刻にせず、authorityの確定T/epoch/visit/rootSeqへ正規化する。未受付操作は再接続時も暗黙queue化しない。

救済rootのatCommitted:trueは同時刻pendingより前の明示位置であり、通常入力や未来入力に許可しない。authority停止はtarget取消、論理pause/Back/予約再構築は別macrostep。失敗停止の原因と確定状態をUIへ出し、復旧は明示的に行う。新Log fieldを理解しない旧readerへの暗黙fallbackは禁止。

capture metadataのlogical Contentとvisual trace sampleを区別する。camera一意性・色constraint・capture/released・geometry検証を、新しいwriterとcheckpoint/reconnectにも適用する。Phase 2では物理端末性能、通信・認証・role投影は未検証。第3回独立監査で開始条件を満たした。

## 第2回監査残存指摘への対応

救済位置の正式な根拠は[ADR-003追補](../decisions/committed-rescue.md)と[events](../specs/events.md)。authorityは通常境界優先と現在Tの限定救済を区別し、receipt/target取消/論理操作/Log保存を一元管理する。Coreの既存救済挙動は変更していない。

pathのempty geometryをhit対象にせず、単独movetoと零長の実segmentを区別する。SVGは型付きlocal参照・包含を含む循環・有限依存予算をasset準備境界で検証する。固定Linux/Chromiumと実PC/phone、長期GPU/GC、異OS/browserの未検証範囲は引き続き分離する。[最終差分再確認](https://github.com/oz-coden/Simpresentary/pull/2#pullrequestreview-6318329848)はPASS。
