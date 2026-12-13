# 制作コマンドの性能と資源

[計測コード](../../scripts/benchmark-phase4.mjs) · [測定値](phase4/performance.json)

測定対象は製品コード dfde0f90 と同時点の作例（矢印の向きの修正前）。Linux x64、AMD EPYC 9V74、Node 24.24.0、Chromium 143.0.7499.0。ビルド後、他のローカル試験終了後に `node scripts/benchmark-phase4.mjs` を実行。各条件1回の経過時間で、分位点や保証値には使わない。通常例を先に測定し、次に同じプロセスで300 objects、50 tracks に増やす。生成器、素材読込み、候補検証と保存を区別する。CLI 起動や npm の時間は含まない。

|処理（ms）|24 objects / 3 tracks|300 objects / 50 tracks|
|---|---:|---:|
|定義生成・compile|13.6|22.2|
|初期描画と素材準備を含む検査|612.2|395.5|
|inspect|6.5|29.8|
|Patch dry-run|448.1|411.4|
|Patch apply 候補検証|400.2|419.6|
|分割保存・再検査|26.7|43.4|
|単一 Capture|449.6|392.6|
|Batch 8枚・保存込み|677.7|2353.8|
|うちブラウザ内の素材準備|57.1|54.4|
|review 8枚・保存なし|587.4|2264.4|
|Contact Sheet 2ページ|327.2|403.7|

960×540、DPR 1。初回検査は既に読み込んだ bundle の実ブラウザ準備と描画。Patch では参照・実素材を読み直し、候補の初期画面を実描画する。Batch と review はそれぞれ1 browser、1 page、素材準備1回。各標本の独立 Runtime で8枚とも両経路の PNG SHA-256 が一致した。review は PNG 化まで行う。Contact Sheet はページ単位で Canvas を再作成し画像を1枚ずつ処理する。画像の大きさ、キャプチャ数、経路と診断の範囲は [CLI](../cli.md) を参照する。

初期検査後と sheet 終了後の Node fd は両条件とも19→19。残留 .tmp は0。Node プロセスの累積ピーク RSS は199436 / 283244 KiB。子 Chromium や GPU の最大値を含まない。計測ディレクトリは finally で除去する。Windows は製品試験と CI の既存性能試験で確認し、この表から実機の速度を推定しない。長時間 GPU、GC、会場 LAN、フレームあたり16.7 msの達成は判定しない。
