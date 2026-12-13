# Phase 2 第2回独立監査残存3指摘への修正・検証

Status: READY FOR FINAL INDEPENDENT DIFFERENTIAL REVIEW — 実装担当による自己検証。第2回独立監査のFAIL・review threadを解除しない。

対象: PR #2、codex/phase-2-rendering。開始HEAD `3d286f5e084166a2e34f2c4644d223a99add1734`、tree `01eb47fca3f6aa95f4329f6f9597e4e0148e4329`。開始時PRはOPEN/未マージ、base/mainは`15bad25116b50b799228b9f1a3a3184c5fda364a`、監査対象以降の変更はなかった。反映後HEAD/tree・CIはPRの完了コメントを正本とする。

## 修正範囲と自己判定

|指摘|原因・修正|自己評価|
|---|---|---|
|N-M01 / M04 / B05|movetoを無条件でboundsへ含めていた。現在点更新とsegment登録を分離し、empty geometryをhit対象から除外|Resolved、5不適合中path2経路回復|
|N-M02 / M06 / B07|ID存在だけでSVG参照を受理。型付き参照・包含と参照の循環・有限予算を検証|Resolved、SVG3経路回復|
|N-L01 / H03 / A02 / B10|通常rootの境界優先と救済例外の正本が不整合。承認範囲を追補決定として明記|Resolved、製品の救済挙動は変更なし|

新たな独立監査によるPASSではない。Phase 2確定とPhase 3着手は最終独立差分再確認の承認後に判断する。

## N-M01: 描画segmentと現在点

共通parserの文法は維持し、pathBoundsがMで現在点/subpath開始点だけを更新する。L/H/V/C/S/Q/T/A/Zの実segmentでは開始点・終点・control hull/補正楕円を登録する。連続/末尾/relative moveto、暗黙lineto、有効な複数subpath、close、負座標、曲線/arcを回帰した。

描画segmentなしは`{x:0,y:0,width:0,height:0,empty:true}`で表し、geometryBoundsはstroke拡張せず、hitTestは拒否する。零長の明示line/curveはemptyにせず、cap等による描画余地を保持する。Canvasの既存butt cap/miter join/miterLimit=10は変更していない。独立round-cap Canvasで零長lineが描画され得ることも検証した。空source文字列は従来の文法拒否を維持する。movetoだけでも累積座標1e12の上限を検査する。

N-M01再現2件と原点から離れた矩形では赤画素1200、bounds=(60,30,40,30)、hit(5,5)=null、hit(80,40)=path。末尾movetoではChromium getBBox自体が余分な点を含むため、画像1200pixelと手計算boundsを期待値とし、native値も記録した。camera/group/stroke/clip/visibilityの経路も実Canvasで確認する。曲線極値やalpha hitの全面実装は追加していない。

## N-M02: 型付き参照と資源検証

各nodeの要素名・包含子・参照元属性・参照先IDを保存し、全parse後に前方参照を解決する。fill/strokeはlinearGradient/radialGradient、clip-pathはclipPathに限る。参照元はsvg/g/defs/clipPathと列挙した描画geometry要素。hrefやstop-color URL等の未対応方式は構造化診断で拒否する。

包含edgeと参照edgeを合わせて三色の反復DFSを行う。自己/相互/包含を介する循環を拒否し、完了nodeをメモ化して非循環共有参照を再展開しない。高さ64、仮想展開node数100000以下を許可し、上限を超える前にsvg.budget。costは1+包含子cost総和+参照先cost総和、heightは1+子/参照先height最大。O(V+E)で検査し、実subtreeの指数展開は行わない。

既存source4MiB・5000要素・木深さ32・path/数値/transform/属性予算を維持した。深さ64/65、仮想展開100000/100001、共有DAG、参照先型/欠落/重複ID、NaN path、script/event/foreignObject/CSS/外部参照の回帰を追加した。

N-M02の3再現はNode asset preparation、Live prepare、CLI validate/renderで拒否。実CLIはexit1/svg.reference、PNGを生成しない。正しいbytes/hash/MIMEを持つ入力でも意味不正を拒否する。正常forward linearGradientは1600pixel、正常clipは800pixelを描き、非循環な共有参照も通る。外部network要求なしを確認した。

## N-L01: 承認された仕様追補

[ADR-003追補](../decisions/committed-rescue.md)は2026-12-10 Accepted。ADR-001〜008原本を保全し、events/time-model/runtime/history-restorationの正本、実装仕様、要求対応表、開発手順、Phase 3引継ぎから参照する。[変更一覧と承認範囲](phase-2-residual/accepted-changes.json)を保存した。

通常rootは従来どおり同時刻の予定境界より後。atCommitted:trueのback/pause-content/emergency-stopだけ、現在の確定Tで成功prefix直後・同時刻pending前に一つのmacrostepとして実行する。進行中macrostepに割り込まず、過去境界を飛び越えず、成功prefixを巻き戻さない。host target取消は未確定の進行要求だけを消し、論理予約を無断破棄しない。正規Back/owner/visit/epochによる再構築・失効、pauseによるContent予約保留は別に扱う。

救済失敗は完全rollback。rootSeq/epoch/visit検証を省略せず、Log3のatCommitted・完全end・Replay順序を維持し、旧readerの暗黙fallbackを認めない。将来の単一authorityが確定T/target/receipt/順序を管理する。Core runtime/controller/logの製品挙動は変更していない。

## 最終検証

|検証|結果|
|---|---:|
|npm ci --ignore-scripts、check、example|成功|
|製品node:test|459/459（既存420+追加39）、fail0/skip0|
|Browser/CLI|33/33（既存28+追加5）、fail0/skip0|
|Phase 1独立runner回帰|335/335|
|Phase 2初回原本runner|647/647|
|初回18不適合|18/18回復維持|
|第2回原本runner|430/430（以前425/430）|
|第2回5不適合|5/5回復|
|Reverse密時刻|1000点、error0|
|規範fixture|104ケース/190項目/5群一致|
|docs/check_contracts単独|成功|

初回647件のadapterは既存2点を維持。第2回430件は原本ZIPのSHA-256を確認してローカルから選択runnerを一時展開し、元コードを変更せず実行する。唯一のadapterは、旧CLI3観測が「不正SVGを正常受理すること」を追認していた部分を、exit1/svg.referenceの拒否期待へ置換したもの。430適合性ケースの期待値は緩和しない。CLI3観測は430の件数へ加算しない。adapter理由と前後SHAはsecond-runner/summary.jsonに保持する。旧reader検証にはa7c232caff1307507fb521ad28a150ebfe808f00の独立buildを用いた。

初期の追加Browser試験には、末尾movetoのnative getBBoxを期待値にしていた箇所と、group clipのauthoring field配置の誤りがあった。実画像/手計算oracleと正式schemaへ訂正して全再実行した。製品側をその誤期待に合わせて変更していない。初期ログも区別して保持する。最終実行にETXTBSY等の環境起因失敗・skipはない。

## 性能・資源

同一Linux/Node24.22.3・固定Chromium143.0.7499.0、共有headless。開始HEADの独立buildと修正後を同harnessでABBA、warm-up20、各block60sample×20反復で測定した。resource prepareはwarm-up5+20sample、各回dispose後のimage/font数0を確認。全生値は[performance.json](phase-2-residual/performance.json)。

|対象|前 p50/p95 ms|後 p50/p95 ms|
|---|---:|---:|
|pathBounds 100 segments|0.0312 / 0.0781|0.0340 / 0.0629|
|hitTest 100 segments|0.0300 / 0.0482|0.0371 / 0.2561|
|SVG 100 shared paint/clip references|0.2713 / 0.3595|0.2915 / 0.3664|
|SVG prepare/transport + dispose|6.060 / 8.774|6.408 / 8.523|

hitTestの一次測定にはp95の増加があり、長いwarm-upとbatchでfocusedHitを追加測定した。両方の生値を残し、共有hostの揺れと修正費用を分離できる保証はしない。参照検証の無期限処理や共有先の実指数展開は確認しない。SVGの意味検証が追加する費用とNode→page transport/decodeは分けて記録する。共有hostの短期測定であり統計的保証ではない。前回の通常実rAF6.3ms/300objects・50tracks41.1msは以前の独立測定で、今回再測定した値とは扱わない。実PC/phone目標、長期GPU/GC・異OS/browserはPhase 3へ残す。

## A01〜A11 / B01〜B13自己再評価

A01〜A11は全項目で回帰なしと自己評価。整数時計、PRNG/FIFO、macrostep、Snapshot3/Log3、Retarget/captured keys/released、Back/Exact/Replay、UID/owner/visit/epoch/generation、deferred origin、COW/不変履歴/cache、正常yield/障害停止、Reverseとlogical/visual metadataの分離を既存runnerと組み合わせて評価した。AD01の静的検査限界は既知の非阻害制約として維持する。

B01〜B04/B06/B08〜B12は前回適合範囲と今回回帰から維持、B05/B07は残存経路を含め回復と自己評価。B13は今回の対象性能・資源計測範囲で適合とし、物理端末目標達成を断定しない。[acceptance.json](phase-2-residual/acceptance.json)に全IDを個別に記録する。

## 取得・保全・次回監査

固定HEADの324blobをGitHub connectorから取得し、Git blob SHAと再構成treeが開始treeに一致した。cloneは認証経路を利用できなかった。必要なPRレビュー/inline/完了記録、ADR/仕様/テスト/CIとLibrary版の第2回報告/ZIPを取得し、ZIP260ファイルのSHA-256も一致した。[acquisition.json](phase-2-residual/acquisition.json)と[validated-code.json](phase-2-residual/validated-code.json)を参照する。元Library成果物をリポジトリへ転載していない。

既存ADR原本・規範5群・Phase1/Phase2 fixture対応表・過去監査ZIPのblob不変を[protected.json](phase-2-residual/protected.json)で確認した。既存runnerが更新した歴史的生成JSONは、今回結果をphase1-runnerへ保全した後、取得済み原文へ戻した。過去性能記録は変更していない。

新規作業環境では固定HEADを取得し、基準npm check/browser、初回647 runnerを実行する。第2回430はローカルの原本ZIPとlegacy reader buildを用意し、開発手順のregress-phase2-secondを実行する。新規製品回帰・再実行script・結果・PNG/metadata・性能・仕様追補を本repoだけから参照できる。原本ZIPの再配布は不要。マージ前に最終独立差分再確認を受ける。

## Phase 3引継ぎ・制約

Session authorityの確定T/target/receipt、catch-upと明示復旧、限定救済の位置とLog/Replay、Snapshot3/Log3、Retarget保存状態、deferred origin、COW/cache、Back overlay、共通Canvas/capture metadataの境界を維持する。notesをpublic semanticへ投影しない。path空geometryとSVG typed references/有限予算を入力・準備・checkpoint以降でも尊重する。

精密path/alpha hit、SVG全仕様/任意CSS、全Unicode shaping、実PC/phone、長期GPU/C++ heap、異OS/browserは保証していない。Audience/Presenter/Remote、WebSocket/QR/role/LAN/TLSは本修正に含めず、最終独立承認後のPhase 3へ引き継ぐ。PRは通常commitで既存branchへ反映し、force/main直接更新/merge/thread解除は行わない。

追加focused hit測定（ABBA、各block warm-up200、240sample/版、100反復/sample）は前p50/p95=0.03095/0.05649ms、後0.03233/0.04264ms。一次のtail上昇を恒常的退行と断定せず、[追加生値](phase-2-residual/performance-focused.json)も保持する。代表画像path-origin/path-empty/svg-clippedを今回目視確認し、pixel数値oracleと別に記録した。
