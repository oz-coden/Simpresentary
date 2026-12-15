# Phase 4 制作環境の実装評価

[Phase 4 正式完了](https://github.com/oz-coden/Simpresentary/pull/4#issuecomment-7675468100)・[第2回独立監査 PASS](https://github.com/oz-coden/Simpresentary/pull/4#pullrequestreview-6320554574)。以下は修正前の実装担当による提出時記録。起点は [Phase 3 正式完了](https://github.com/oz-coden/Simpresentary/pull/3#issuecomment-7672478346) の main `31b509f1c894aabae47d9a2de80445ae2d407bf7`、tree `e62fb40c4c41a562ecc3977cff9bfaafaa5a2b8d`。GitHub から 517 blob と tree を照合して復元した。承認 HEAD `69e230f6e0ee5da9ea1b2c228bed5026440994f8` と同内容。製品ソースは [dfde0f90](https://github.com/oz-coden/Simpresentary/commit/dfde0f905842977088bf6774c1ecfb20e96c7d83)。文書と検証資料を含む最終 SHA、仮マージとの tree 照合、最終 CI の実行番号は PR 本文に記録する。

[機械可読結果](phase4/result.json) · [過去試験](phase4/runner.json) · [性能](phase-4-performance.md) · [制作ガイド](../authoring/README.md) · [CLI](../cli.md) · [Phase 5](phase-5-handoff.md)

## 受入条件別の自己評価

全行で記載の範囲を通過した。試験名の D 番号は [編集](../../tests/author/editor.test.mjs)、[実描画](../../tests/author/capture.test.mjs)、[正式発表](../../tests/author/present.test.mjs) を参照する。

|ID|製品経路と期待|確認結果|限界・未検査|
|---|---|---|---|
|D01|tools の生成、編集、計画、browser の route / review を CLI 外から呼べる|型検査、境界検査、生成器とベンチから直接呼出し可|GUI の結合は次期|
|D02|init 直後に通常文書と素材で表示|単一、分割、日本語、指定フォント、競合拒否を確認|seed は実行時指定。付属書体はサブセット|
|D03|validate / inspect が権限と対象を区別|実素材と初期描画、選択 ID、経路、原稿本文の既定非表示、不正入力、JSON と終了値を確認|初期描画だけでは全経路未確認|
|D04|外部 TS から通常 JSON を作成|型検査、生成、再読込み、重複と不正時刻の拒否に成功|信頼済み制作コードのみ|
|D05|intro、arrow、reveal、focus、flow が直接編集可能|展開後の定義と参照を検証し、作例の camera track を変更|自動レイアウトなし|
|D06|ID Patch 全体を検査し baseHash で競合拒否|7操作の dry-run と apply が同じ hash。古い版、途中の参照破損で入力不変|set は要素全体|
|D07|新規名だけに確定し旧版を保護|単一、分割の衝突、素材検査、失敗と再試行、両 OS の保存を確認|公開点は manifest 一つ。強制終了や途中失敗で未参照片が残り得る|
|D08|単一と分割で意味を保つ|往復で hash、ID、原稿、素材、access 一致|字下げや分割位置の維持なし|
|D09|Core 入力から実行結果と表示を再現|複数 visit、Back、論理と Reverse / Custom、完全 Log・同時刻 root、Snapshot、矛盾拒否、反復 PNG 一致|演出は明示経路、画素一致は固定環境内|
|D10|経路候補と観測を分離し上限を表示|guard、循環、深さ、件数、時刻、自動 visit 超過、未検査を確認|自動分岐の網羅探索なし|
|D11|batch、contact-sheet で出力を保護|順序、重複、部分失敗、再実行、元 PNG 照合、寸法、改変拒否、分頁を確認|一括処理全体の原子性なし|
|D12|実際の Canvas と幾何から警告|canary と T-L01 反例で検出、最終8標本は警告なし|alpha、厳密曲線、意味、連続全時刻は未判定|
|D13|手順だけで修正を再現|下記の制作記録、実画像と再生成を照合|他の制作者による使い勝手は未評価|
|D14|作例を変更せず正式環境へ渡す|PC単独、TLS 上の QR 読取、3画面、原稿、Audience 画素、分岐、動き、Next / Back、保存後の再起動に成功|同一ホストの実ブラウザ。物理端末は未確認|
|D15|既存 Linux / Windows 実行を維持|両 OS の CI と新規28件、旧試験、Linux の2規模の計測を確認|Windows 11 本人機、初期設定スクリプトの実機通し実行、長時間負荷は未確認|

## キューの制作記録

[最小例の作成](phase4/init.json)から開始し、[生成器](../../examples/phase4/create.ts)で[下書き](phase4/generate.json)を作った。[validate](phase4/before/validate.json)、[inspect](phase4/before/inspect.json)、[単一 PNG](phase4/before/title.png)、[一括撮影](phase4/before/batch.json)、[一覧1](phase4/before/sheet-01.png)・[一覧2](phase4/before/sheet-02.png)で確認した。初稿は比較用の単一画像と一覧を残した。

初稿では下の説明が途中で切れ、追加後に出口が左端に寄り、Back 途中に文字枠の重なり候補があった。[11件の警告](phase4/before/review.json)と目視を基に [7操作](../../examples/phase4/fix.json)で caption 幅を405から1110、pan / returnPan と quiz の中心を716から676へ変更。glide はカメラだけを対象にした。5操作後に警告は消えたが、目視で入口と出口の矢印が右を向き、キューの進行方向と逆になっていることを確認した。in と out を中心回りに180度回転する2操作を加え、初稿から再実行した。[dry-run](phase4/dry-run.json) と [apply](phase4/apply.json) は共に bacf56f1… → 5c0aa76f…。元の版を保持して [再検証](phase4/after/validate.json) と [再撮影](phase4/after/batch.json) を実施した。

![修正後の導入・移動途中・追加・分岐](phase4/after/sheet-01.png)
![修正後の異なる訪問・Back途中・まとめ](phase4/after/sheet-02.png)

一覧と[追加後の原寸](phase4/after/add.png)を確認した。説明が行末まで読め、出口と A、B、C の順序を識別できる。移動途中でも見出しは画面に固定される。クイズ経由と直進で pop の visit が変わる。[再診断](phase4/after/review.json)は8標本、警告0、省略0。別の [canary](../../examples/phase4/canary/project.simpresentary.json) では小さい文字、枠超過、外周、重なり、薄い表示を確認。警告の有無で内容の正しさは判断しない。

T-L01 は従来の矩形と実 path が離れた2方向の反例で、警告だけが正しい方向に変わり Linux の PNG hash が一致した。geometryBounds と stroke、親、空 / 零長、表示・透明度、World / Screen、camera、viewport、clip を使う。描画と hit test の意味は維持した。


## 既存保証と再現手順

[Phase 1 A01〜A11](phase-1-report.md)、[Phase 2 B01〜B13](phase-2-report.md)、[Phase 3 C01〜C16](phase-3-report.md) の正本と期待値を維持した。Core、Project、Session、規範5群104ケース190項目と既存試験は変更なし。整数時刻、Snapshot 3、完全 Log 3、履歴と Back、成功 prefix、描画と投影、権限、原稿秘匿、安全 IO を製品経路で回帰した。Live と headless、Audience と headless の既存比較を含む。

1. 新規 checkout の HEAD と tree を PR 本文に照合する。Node 24、[Windows 準備](../windows.md) または [Linux 環境](../development.md) を用意する。新規出力先に書き込める権限が必要。
2. `npm ci --ignore-scripts`、`npm run build`、`npm run check`（文書・設計・fixture 込み）、`npm run example`、`npm run test:browser`、`npm run test:session`。最後のコマンドは既存61件の後に `npm run test:author` も実行する。Windows はさらに `npm run test:windows`。
3. [制作手順](../authoring/README.md)を実行し、最終 hash、一覧の原画像との対応、未検査項目を確認する。正式発表には [発表手順](../present.md) を使う。性能の再測定は `node scripts/benchmark-phase4.mjs`。
4. 旧試験は非公開監査資料の別コピーで行う。simpresentary-phase3-fifth-audit.zip の README と scripts/reg.sh、round4.sh を基に、Phases 1〜3 各回の原本、比較用 checkout、現在の run/ を別配置する。出力済み jsonl は退避し、旧成果物を書き換えない。Phase 3 第2回の tests/windows.mjs 用固定パス reg/artifacts/16665602898 には、今回のソースに一致する検証済み ntfs.node と manifest.json を置く。Linux での require モデル48件である。第5回 new/samples.mjs と new/browser.mjs、fourth/after/observe-split.mjs の観測は別集計する。

[実装 CI](https://github.com/oz-coden/Simpresentary/actions/runs/49115059410) とクリーン Linux の実績は Linux 459、Windows 458（Linux 固有の FIFO 等1件を除外）、Windows NTFS 5、各 OS Browser/CLI 33、Session 61、新規28。Windows はネイティブ CI。対象ビルドの [成果物](https://github.com/oz-coden/Simpresentary/actions/runs/49115059410/artifacts/16677007951) は ZIP の digest、manifest の commit、Node、N-API、C++ と PE x64 バイナリの SHA-256 を確認した。基準 main の 16675395874 も指定の digest と一致。異なる HEAD の成果物をセットアップに流用しない。

|過去独立試験の再実行|通過/対象|確認内容|
|---|---:|---|
|Phase 1|335/335|P20 の400混合操作、P21 の16設定|
|Phase 2 初回|647/647|576設定×9時刻、Reverse 密1000点、回復18件|
|Phase 2 第2回|430/430|回復5件、SVG 拒否を含む|
|Phase 2 第3回|112/112|limits、render、rescue|
|Phase 3 初回|209/209|旧4件の回復、通信、表示|
|Phase 3 第2回|310/310|旧8件の回復、実画面、IO と Windows モデル|
|Phase 3 第3回|200/200|logic、browser、roles|
|Phase 3 第4回|215/215|matrix、ui、initial、trace|
|合計|2458/2458|過去の試験を実装担当が再実行|

Phase 1 と Phase 2 は既存 adapter を含む。Snapshot 形式、Stop 後の再開、SVG の svg.reference 拒否など、確定時の判定を維持した。Phase 3 第5回は別に112標本で896受信（不正96拒否）、実ブラウザ10件が合致。観測専用コピーの受信2092件でモード、タグ、番号、判定、digest 整合、role、種別の列が第5回と一致。正規生成276点（240＋21＋15、追加 inspect 3回を除く）、従来35種類69受信（29＋40拒否）と N08 の追加56拒否を区別した。全点の画素比較を意味しない。

## 初回試行と再実行

- ローカルの初回 clean は旧 runner の複製による空き容量不足。作業用の重複依存を整理し、再インストールから通過。新規試験の初稿では PC 発表開始操作の不足と、Back 後さらに300000 μs 進めた C の期待の誤りを修正した。旧製品試験の期待は変更していない。
- [初回 CI](https://github.com/oz-coden/Simpresentary/actions/runs/49114660755) の Windows で既存の共通引数 --out を validate が拒否した。読み取り専用で受理し出力を作らない契約を復旧し試験を追加した。
- 実装 CI 初回の既存 Windows Session UI が Custom の期待で Instant を観測した。短時間の演出の観測時刻が影響した可能性があるが原因未確定。同一 SHA、同一試験、同一期待値で再実行し成功した。旧 Windows モデルの初回には過去バイナリが存在せず、現行ビルドの検証後に上記の通り再実行した。

## 設計に利用した資産

- Scenistry [59c3d3c2](https://github.com/oz-coden/Scenistry/tree/59c3d3c237dc1ecc824952595b5203fee2d87294) の server/author-cli.ts、src/authoring/sdk.ts と motion.ts を確認。外部生成、動きの部品化、一覧から原寸への確認手順を採用。動画のフレーム番号に代えて起点、操作列、visit、T / C と表示演出を記録する。
- Simpludify [805bfd1e](https://github.com/oz-coden/Simpludify/tree/805bfd1e653d375c257d85421366d36045a77cce) の docs/ja/specs/replay.md と examples/headless/main.ts を確認。入力と観測を分け、既存 Core で経路を再生する。別の固定ステップや乱数器を持ち込まない。
- 両者の実装の直接転用や新規 npm 依存はない。作例の日本語書体は Noto Sans CJK JP Regular を fontTools でサブセット化し Queue Sans に改名した。[ライセンス](../../examples/phase4/FONT-LICENSE.txt)を同梱する。

既知の N03（実443番）、N04（checkpoint の commitSeq 下限）、AD01（静的依存検査）、高負荷応答性、16.7 ms 目標、長時間 GPU / GC と会場の実機確認を [引継ぎ](phase-5-handoff.md) に残す。
