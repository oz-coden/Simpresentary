# Phase 3 初回独立監査への修正と検収

起点は PR #3 の e89dffef4651048c53a7dce96a833637b87d4efa、tree 1ff943f6b0c018df66d2562331604a11c4a73600。[第1回監査の FAIL](https://github.com/oz-coden/Simpresentary/pull/3#pullrequestreview-6318728450) に対する実装側の検証。独立した再監査と受け入れ判定は別途必要。最終 SHA と実行ログは PR の提出コメントから参照する。

## 必須指摘

|ID|変更と検収|
|---|---|
|[H01](https://github.com/oz-coden/Simpresentary/pull/3#discussion_r4903071465)|[Windows NTFS 境界](https://github.com/oz-coden/Simpresentary/blob/735752f0928adccd282ed644e2f1c8ec2b356747/docs/specs/windows-io.md)、Node-API 8、専用 DACL、ハンドル相対置換、Windows 版 Chromium、CLI、両 OS の CI と [PowerShell 手順](../windows.md)。テストは tests/windows、tests/session、tests/browser と共通製品試験。|
|[M01](https://github.com/oz-coden/Simpresentary/pull/3#discussion_r4903071469)|dispatch 直後に commitSeq を確保する。予約34件中32件の prefix が34、救済が35、後続2件で37。実 WS で receipt 35、再送と接続更新後も35、Replay と最新状態の一致を検証。|
|[M02](https://github.com/oz-coden/Simpresentary/pull/3#discussion_r4903071471)|Core は guard の読取り専用観測だけを提供し、候補と既定原稿の抜粋を Presenter に限定。intro→focus、分岐、不成立、遷移なし、自動予約、pause、Back、状態不変と実画面を検証。|
|[M03](https://github.com/oz-coden/Simpresentary/pull/3#discussion_r4903071474)|receiveFrame で v1 の型、役割、接続、準備段階、ID、時刻と結果を検証。Replica が状態 digest と順序を検査。送信した ping と対応する標本だけを一度採用。未知 notice は切断し、保存・失効の成功を誤表示しない。|

## 回帰方法

廃棄可能な Linux 作業コピーで npm ci --ignore-scripts、npm run check、npm run example、npm run test:browser、npm run test:session、npm run test:phase1-independent、npm run test:phase2-independent を実行する。第2回と第3回の過去 runner の配置と CLI adapter は [初期報告](phase-3-report.md) に従う。過去の保存結果と生成物の出力先を分ける。

Phase 3 初回の非公開監査 ZIP の SHA-256 は 1e61dbb436798fb26be0ff58bbeb8dc1849d62a837d56a27108fd35c1291e407。検証対象を run に置き、空の隣接 ev/log と ev/images を用意し、原本の ev/code を複製する。run から node ../ev/code/NAME.mjs で contract、wire、boundary、fault、ui、images、observer を各1回実行。追記される JSONL は空から開始し、全行の pass を集計する。期待値の変更はない。H01 は別の Windows CI で判定する。

## 自己評価の根拠

|条件|検査内容|
|---|---|
|A01・A02|整数時刻、混合操作400、予約の順序と原子性|
|A03・A04・A05|Snapshot 3、Back、4 scope × 4 policy|
|A06・A07|heap と参照比較、完全 Log 3 の終端と Replay|
|A08・A09|予算、rollback、Project 検証、access|
|A10・A11|副作用のない観測、Core のホスト境界|
|B01・B02・B03|576設定×9時刻、合成、Retarget と解放|
|B04・B05・B06|共通 Canvas、camera、geometry、3種の Back、Reverse 密時刻1000点|
|B07・B08・B09|素材、フォント、SVG、OS別 IO、Live と capture、CLI|
|B10・B11・B12・B13|救済、旧回帰、規範5群104ケース190項目、資源計測|
|C01・C02・C03|authority、Presenter の候補と診断、独立 Audience と公開画像|
|C04・C05・C06|QR画素復号、電話相当の3画面寸法、PC と Remote の確定順序|
|C07・C08・C09|両方向の受信検証、role と原稿非配布、ledger と失効|
|C10・C11・C12|初期転送競合、再接続、時刻標本、故障時の prefix と復旧|
|C13|一時 CA、信頼済みと未信頼の区別、実 HTTPS/WSS、模擬 Wake Lock。物理端末は未確認|
|C14|5状態の通常サンプル、共通描画、保存済み地点からの再起動|
|C15|過去回帰、性能と終了時の資源解放。実機フレーム目標と長時間安定性は保留|
|C16|Windows ネイティブの hosted runner。外部画面、本人の Windows 11、スマートフォン、会場 LAN は実機検収に残る|

継続する制約は T-L01 の画面外警告精度、AD01 の静的検査範囲、SVG と Unicode の対応範囲、精密 hit test、長期 GPU と GC。Phase 4 の制作側も access と素材予算、Project 内の相対パス、同じ観測・描画経路を使用する。性能対策で完全 hash、原子性、認可、入力検証を省略しない。

## 測定と再現時の注意

Linux x64、Node 24.24.0、固定 Chromium 143.0.7499.0 で初回独立検査の再実行は 209/209。内訳は contract 84、wire 49、boundary 34、fault 7、ui 19、images 8、observer 8。旧 18 件と 5 件の回復を ID で照合。規範の期待値変更なし。旧 runner は 335/335、647/647、430/430、112/112。第3回は limits 57、render 39、rescue 16。

Linux の計測例では通常と 300 objects / 50 tracks で Core advance p95 が 3.38 / 37.59 ms、Back＋Next が 12.87 / 160.96 ms、Presenter 描画が 2.9 / 8.8 ms。通常の描画間隔 p95 は 36.10 / 36.80 ms で暫定目標に未達。同一ホストの別測定で RTT 40 ms 以下かつ foreground の315組は位相差 p95 1.31 ms。負荷と runner 依存が大きく、会場での目標達成は未確認。Windows は Playwright 1.57.0 の Chromium 143.0.7499.4 を固定し、同じ環境内で画像一致を検査する。Windows の生値は Windows ジョブの windows-performance artifact、native の来歴は win32-x64 の manifest.json に出力する。

過大フレームでは ws が開始した close 1009 の送信を直ちに terminate で破棄せず、最大500 ms後に残った接続だけを破棄する。受信上限は変更しない。実機の Ctrl+C と画面点灯、スリープ制御は [検収項目](../windows.md) とする。
