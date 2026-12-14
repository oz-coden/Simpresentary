# 制作CLI・Live Preview

Status: Phase 4 自己検証。単一JSONと明示的な分割JSONに対応する。JSON・JSON Lines は UTF-8 で読み、不正なバイト列を拒否する。正しく符号化された U+FFFD は保持する。外側の Project ファイル名には日本語・空白を使用できる。予約名は使えない。素材と分割片の内部参照には従来どおり正規の ASCII 相対パスを使う。

```bash
npm ci --ignore-scripts
npm run build
npm run cli -- validate --project examples/phase2/project.json
npm run cli -- inspect --project examples/phase2/project.json
npm run cli -- render --project examples/phase2/project.json --time-us 750000 --width 1280 --height 720 --dpr 1 --seed 1 --out /tmp/network.png
npm run preview
```

Previewのloopback URLをブラウザで開く。Next/Back、Play/Stop clock、Content pause/resume、Retarget/Branch、visual mode、viewport/DPR/fitを操作できる。Project未定義のcommandは契約どおり拒否/無動作となり、サンプルごとの操作はREADMEを参照する。診断は下部に表示する。Liveもheadlessも同じ評価器とCanvasを使用する。

`validate`はschema/ID/ref/属性/アニメーション、実asset/font bytes、実ブラウザreadinessと初期描画を検証し、構造化JSONを返す。`inspect`は定義と初期logical hashの概要で、全経路の視覚検査ではない。`render`はPNGと`<out>.json`を保存する。既存出力を上書きせず、metadata出力失敗時は今回作成したPNGを除去する。

実行経路は`--path operations.json`で明示する。

```json
[
  {"event":{"type":"next","payload":{},"timeUs":0,"rootSeq":1}},
  {"event":{"type":"back","payload":{},"timeUs":1000000,"rootSeq":2},"visual":{"mode":"Reverse"}}
]
```

`--snapshot state.json`または`--log run.json`/`run.jsonl`で継続できる。同時指定は拒否。Snapshot 3、完全Log 3の終端まで検証し、任意のstate IDへ経路を推測しない。`--time-us`は復元時刻以上の明示Session時刻。元の保存入力は変更せず新Runtimeを作る。capture後のmetadataはproject/logical hash、seed、state/visit、Session/Content、path/保存範囲、effect ID/offset、論理画面/viewport/DPR/fit/background、renderer/browser、assets/fonts hash、readiness、diagnostics、未検査範囲を含む。

Linux IOと固定ブラウザの準備・環境保証範囲は[開発手順](development.md)。[サンプル](../examples/phase2/README.md)と[検証報告](validation/phase-2-report.md)を参照する。制作の手順は[AI制作ガイド](authoring/README.md)を参照する。

## 発表用コマンド

ビルド後に `npm run present -- --project examples/phase3/project.json`。選択したmanifestの親をRootReaderで開く。seedは既定1。Relay 設定、保存、復元、終了のオプションは[発表手順](present.md)を参照する。Live Previewは発表用の認証境界を持たないため、発表先へ直接共有しない。

## 制作コマンド

リポジトリ直下で `node packages/tools/dist/cli.js <command> --help`。引数なしの --help で一覧、--json でコンパクトな JSON を得る。機械利用では npm の見出しを避けて node を直接呼ぶ。通常は整形 JSON、help はテキスト、preview は待受 URL。--json は失敗も stdout に1件、通常の例外は stderr に JSON、Batch の部分失敗は stdout に結果を返す。終了値は 0 が完走、1 が失敗・省略あり。警告だけなら 0。正式発表は既存の別エントリを使い、機密 URL を機械ログへ流さない。

|コマンド|引数と効果|
|---|---|
|init|--out 新規.json。--id、--title、--entry、--width、--height、--background、--script、--font、--seed、--split。既定 talk、発表タイトル、start、1280×720、#f6f4ed、はじめに、同梱日本語、1、単一。seed は初期検証に使う。|
|presets|生成名と呼び方。展開は外部 TypeScript で行う。|
|validate|--project FILE。選択した経路の最終画面で実素材を検証。|
|inspect|--kind summary または objects / animations / states / camera / assets / variables / events / visuals / notes / graph と任意の --id。notes は有無のみ。paths は静的候補、runtime は実行した標本。|
|patch|--patch FILE に --dry-run または --out NEW.json。保存時のみ --split 可。|
|convert|--out NEW.json。--split があれば分割、省略は単一。|
|render|--out NEW.png。PNG と .png.json の組。|
|batch|--plan FILE --out DIR。--limit は 1〜64。|
|review|--plan FILE。Batch と同じ描画と検査を保存なしで実施。|
|contact-sheet|--manifest DIR/batch.json --out DIR。--columns 1〜6、--rows 1〜8、--tile-width 240〜1200、--gap 0〜96。既定 2、3、480、16。|
|preview|--port 既定4173。認証なしのローカル制作専用。|

--project 省略時は project.json。互換性のため validate / inspect の --out は受け付けるが保存しない。入力は指定した単体ファイルと、manifest が参照する分割要素・素材だけを読む。出力先の親ディレクトリは事前に作成する。

### 診断

diagnosticVersion 1。valid、diagnostics、outputs を確認する。失敗時の code / message は原因、path は判明した JSON 位置または /、targets は Patch の変更候補 ID。複数操作のどれが原因かは常に一意とは限らない。描画診断の /objects/ID は正規化された ID 参照。Batch は captureId と Session μs を付ける。outputs は生成物で、Batch と保存の相対名は出力先基準。未検査は uninspected、予算による省略は omitted、未使用の名前付き経路は unusedPaths を確認する。manifest 書込みに失敗した場合は manifestError を参照する。

|code の例|修正|
|---|---|
|schema.* / reference.missing|指摘された属性型、親 ID、start 先、notesRef、素材 ID を確認する。|
|patch.conflict / patch.target|編集元を inspect し直し、最新の定義に変更を移す。hash だけを置き換えない。|
|capture.ambiguous / capture.position / capture.mismatch|起点を1つにし、操作列、T、rootSeq、期待した visit を照合する。|
|asset.hash / font.glyph|使用条件を確認した素材とハッシュ、対象文字を収録したフォントを揃える。|
|save.exists / EEXIST / io.replace|空の新しい出力名を選び、残った成果物は outputs で確認する。|

### Patch と保存

[Patch 実装](../packages/project/src/index.ts)を直接使う。baseHash は inspect の projectHash。最大500操作。collection は variables、events、objects、states、animations、notes、assets、visuals。id は安定 ID、op は add / set / remove。add・set は同じ id の value 全体が必要で、remove は value を持たない。key、track は animation、transition、action は state、親、camera は object を丸ごと set する。組み込み event の削除・追加や参照切れは拒否する。原稿の更新例は次の通り。

```json
{"baseHash":"<inspectのprojectHash>","operations":[{"collection":"notes","id":"intro","op":"set","value":{"id":"intro","script":"本日のテーマを紹介します。"}}]}
```

候補をメモリで全件適用し、意味・参照・素材と初期の実描画を検査する。dry-run は保存先を開かない。apply は保存前に入力 hash を再確認し、新規名だけに書く。単一 / 分割の切替時には sequence を明示遷移へ展開する。元の空白・任意フィールドの省略や分割位置は復元しない。hash は不変。新しい素材は入力ルートの assets に先に置く。

出力親のハンドルから素材と UUID 名の分割 JSON を作り、再読込みと照合後、最後に manifest を排他的に公開する。NTFS は同一親への上書き禁止 rename、Linux は同じディレクトリで同期済み一時ファイルから link し一時名を外す。既存の同一内容の素材を再利用できる。失敗時にも元の版を残す。公開点は manifest 一つであり、複数ファイルを一括ロールバックしない。失敗・強制終了時に未参照の素材や分割片、強制終了時には一時名が残り得る。ディレクトリの耐停電性や、他プロセスによる元版の同時更新の排他制御は保証しない。自分だけが書き込める場所で扱う。編集の取り消しは以前の manifest を開く。実行履歴の Back とは独立。

## 実行条件と計画

render / validate / inspect --kind runtime は --time-us（絶対 T、既定0）、--path、--state、--visit（v2 等の実 UID）、--epoch、--content-us、--logical、--through-root を利用できる。state・visit は到達確認。起点や経路なしの名前だけでは拒否する。--seed は uint32。--seed / --log / --snapshot は排他。保存入力なら初期 seed は保存値を使い、入力バイトの SHA-256 を originHash に記録する。Snapshot と Log 本体は保管元に残す。

- 完全 Log の end まで必ず検証する。通常は終端から継続する。過去位置は --through-root N と --time-us T の組で、T より前の root を飛ばせない。同一時刻の root 数を選べる。履歴位置と追加操作は併用しない。履歴自体には表示演出の指定が残らないので Reverse / Custom 途中を確認する場合は明示操作列を使う。
- 操作列は上記 event と任意の visual、または `{"advanceUs":100000}`（絶対 T）。visual は Back の Instant / Reverse / Custom。Custom なら templateId を付ける。指定なしは Instant。表示演出を明示した場合も --logical なら論理復元先を描く。実際に成立した演出は viewEffect と診断で確認する。観測は当該 T の必須境界を処理した後。直前の整数標本は T−1。境界と同一時刻の処理前を仮定しない。
- viewport は --width、--height、--dpr、--fit fit|fill。既定 960×540、1、fit。制作 CLI は論理寸法の各辺16384以下、DPR 0.1〜8。各辺に DPR を掛けて個別に四捨五入した実寸法で、各辺1画素以上、合計16,000,000画素以下とする。別環境の画素一致は保証しない。
- inspect --kind paths は深さ6・64候補が既定。--depth 32、--limit 256 まで。再訪時に打ち切り、stop と truncated を返す。条件、内部予約、自動進行、Back は静的候補から確定できない。

[実計画](../examples/phase4/plan.json) は version 1、任意の projectHash、paths と captures。ID は ASCII の英数字で始め、英数字・ハイフン・下線の80文字以内。出力 ID は大文字小文字を無視して重複を拒否する。各標本は id、timeUs と任意の pathId、steps、expect、throughRoot、logicalOnly、maxVisits。expect は stateId / visitUid / epoch / rootSeq / sessionUs / contentUs の部分一致。指定のない経路は起点のみ。結果表示の既定値は origin。unusedPaths の集計では、件数制限内の標本が pathId で明示した経路だけを使用済みとする。steps が0でも明示参照に含む。キー境界は開始時刻、再生速度、停止を考慮して絶対 T で列挙する。

最大64経路、各256操作、計画512標本中1回64画像、24時間まで。maxVisits は起点を含め最大256で、自動遷移を含む新規 visit 採番数を各操作と最終進行の後に検査する。途中は Core の既存予算、描画実行は1件30秒の制限。Log 検証前の履歴全体を visit 数で切り捨てない。ブラウザと準備済み素材を再利用し、毎回指定起点から独立に再生する。PNG は逐次保存し、失敗時の結果も順に残す。ページ終了を伴う timeout 後は残りも失敗し得る。既存画像の上書き、失敗した対の新規 PNG の放置を避ける。再実行は新しい出力先を使う。

Contact Sheet は成功した元 PNG のハッシュと寸法を確認し、16:9 の枠に比率を保って収める。ページごとに最大16 MP・各辺8192。sheet-NN.png.json が掲載順と元画像の対応。ラベルは ID、経路、state、visit、T のみ。原稿、資格、Log を貼らない。制作向け private 画像として扱う。

## 検査範囲

参照・描画不能はエラー。text.overflow は実測の文字枠超過。review.small は実効14 CSS px 未満、review.margin は短辺4%の外周、review.crop は文字枠の切れ、review.overlap は先行最大256文字枠との重なり、review.faint / render.opacity は低い実効 opacity。review.empty は描画候補なし。render.offscreen は実 geometry と viewport、render.clipped は親 clip の保守的な外接矩形で判定する。警告は表現の意図に照らして判断する。空 geometry を除き、零長と空を区別する。精密な alpha、曲線、色の対比、アニメーションの全時刻の連続性、文章・図の意味は目視対象。

## GUI との往復

`npm run editor -- --project work/talk.json` で [Studio](editor.md) を開く。通常の ID Patch を貼り付けて適用できる。別名で保存後、inspect の projectHash を画面下端の hash（ホバーで全桁）と比較する。Studio は独立したローカルプロセスで、cli.js のサブコマンドには含めない。

## 大きな静止画

Capture は要求された論理寸法と DPR から Canvas を決める。ヘッドレスブラウザーのページは最大1280×720で、保存画像の寸法は変わらない。極端に細い画像も寸法と画素予算の両方を検査する。ブラウザー終了や描画失敗が出たら新しい保存先で標準の1280×720、DPR 1 から再確認し、PNG と metadata の両方が揃うまで採用しない。[統合計測](validation/phase-6-report.md)を参照。
