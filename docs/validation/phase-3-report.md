# Phase 3 発表環境の自己検証

**独立監査に提出する実装候補。正式受け入れ前。** [PR #2](https://github.com/oz-coden/Simpresentary/pull/2) のマージ 04824957410b7fa317ffcf433204e50eef041caf から作成した。親は 15bad25116b50b799228b9f1a3a3184c5fda364a と [第3回監査](https://github.com/oz-coden/Simpresentary/pull/2#pullrequestreview-6318329848) の 0c886c7b6bcad64499457a3f7fed51199ec1f7ce。tree は双方の確定時点で 5d705d7649588a85466b329e33fc051cace1566a。[正式記録](https://github.com/oz-coden/Simpresentary/pull/2#issuecomment-7667813462)・[main CI](https://github.com/oz-coden/Simpresentary/actions/runs/49078815787) を参照。

[操作手順](../present.md) · [サンプル](../../examples/phase3/README.md) · [仕様](../specs/phase-3-session.md) · [性能測定](phase-3-performance.md) · [次工程](phase-4-handoff.md)

## 製品経路と検証

以下の確認は Linux x64、Node.js 24.24.0、npm 11.21.3、headless Chromium 143.0.7499.0 で実施。単体は [authority.test.mjs](../../tests/session/authority.test.mjs)、通信は [transport.test.mjs](../../tests/session/transport.test.mjs)、画面は [ui.test.mjs](../../tests/session/ui.test.mjs) を指す。表の結果はこの条件での自己評価。端末実機への適用は別に確認する。

|条件|実装経路|結果・未検証範囲|
|---|---|---|
|C01|session/authority → CatchUpDriver、ViewController、Runtime|単体で先行予約、単一採番、保存・Replayの同一性を確認。Core追加APIは観測用。|
|C02|tools/present/cli・browser/present|画面で開始・原稿・プレビュー・台数・演出・停止を操作。通信でCLI保存と再起動。外部モニターは未確認。|
|C03|session/projection → displayAt → 共通Canvas|画面で独立タブ・openerなし、1280×720、DPR 1、T=0のAudienceとheadless PNGがバイト一致。任意GPUでの一致は未検証。|
|C04|tools/present/server の一回招待 → QRCode|実際のQR画素をjsQRで復号し別のブラウザーコンテキストからWSS認証。物理カメラ未使用。|
|C05|Remoteの原稿・分岐・固定操作|390×844で長文スクロール・文字拡大・分岐を操作。320×568と844×390でも表示範囲と重なりを検査。実機の指操作は未確認。|
|C06|Authority.command → 正規dispatch|通信で同visitに対するPCとRemoteのNext競合は実行1・stale 1。単体で履歴と末尾付きLogを照合。|
|C07|protocol.decode、ws、server の境界検査|単体・通信でversion、未知field、不正型、過大入力、Origin、命令・接続予算を検証。全入力の網羅ではない。|
|C08|listener・lease・publicScene・media|単体・通信・画面で原稿canaryのAudienceへの混入0、操作拒否、権限失効。公開素材中に作者が埋めた秘密は検出対象外。|
|C09|Ledgerとepoch/visit、旧socket失効|単体・通信で保持上限、飛び番、改変、再接続後の同一要求、旧端末拒否。通信層の順序保証とアプリ再送を区別。|
|C10|Replica.accept、snapshotとack|初期準備中の進行、ack前の連続更新、Backで新epoch、欠番、旧版、hash破損、再同期、再読込とPC継続を検証。実回線の圏外は未確認。|
|C11|ClockとtemporalAt、resolveDisplay|単体・画面でpause、カメラ、ReverseとCustom、表示補正、visibility復帰を検査。模擬遅延で位相差目標内。重負荷の目標達成は未確認。|
|C12|driverの停止と救済・checkpoint|境界yield、失敗prefix、同時刻pending前3操作、明示復旧、保存再生、緊急停止と保留解除を検証。停電時は最後の保存に依存。|
|C13|HTTPS/WSS listener、ブラウザーの点灯維持|隔離した一時CAで127.0.0.2に実TLS接続、未信頼証明書拒否、期限切れ、失効を確認。点灯維持の成功・拒否・解除とvisibilityイベントは模擬。実LAN・端末の信頼設定は未確認。|
|C14|examples/phase3 → npm run present|通常Projectで短縮・分岐、World/Screen、PC単独とRemoteを確認。Windowsネイティブの安全IOは未対応。|
|C15|既存回帰と実測スクリプト|下記の全回帰に成功。高負荷の進行コストとフレーム間隔に課題。長時間のGPU/GC、実機p95は未評価。|

## 目視と非漏えい

[Presenter](phase3/presenter.png) · [Audience](phase3/audience.png) · [Remote](phase3/remote.png) · [分岐](phase3/branch.png) · [横向き](phase3/landscape.png)

画面キャプチャでプレビューと原稿の区別、観客画面に発表内容だけが出ること、縦長画面の行送りと操作位置を目視した。横長では原稿の見える行数が減るため、スクロールが必要。点灯表示には試験用Wake Lockを使用した。資格を含むQR画像は保存しない。

通信試験では初期HTML、スクリプト、素材応答、WSの履歴と非公開field、権限の異なるBearer、パス外・未知URLを検査。画面試験ではDOM、sessionStorage、localStorage、BroadcastChannelの実メッセージも検査した。原稿の文字列を検索し、公開チャンネルの偽commandでrootSeqが変わらないことを照合した。動的な秘密データの全情報流、OSの撮影・第三者が操作する認証済み端末への対策は保証しない。

## 回帰と初回失敗

[機械可読結果とソースのblob](phase3/results.json) · [検証ログ](phase3/execution.txt) · [UI計測](phase3/ui.json)

- A01〜A11 / B01〜B13の製品459/459、Browser・CLI 33/33。規範fixtureのファイル・期待値は不変。5群104ケース190項目（123＋67）を製品検証と設計checkerで確認。P20の400操作、P21の16組、Live/headless、独立geometry/pixel oracleを含む。
- Phase 1の保存runner 335/335、Phase 2初回647/647、第2回430/430。初回の576設定×9時刻とReverse密時刻1000点（error 0）。過去の18件・5件をsuite名とIDで照合してすべてpass。既存adapterの理由と範囲は各実行ログを参照。
- 第3回の原本スクリプトはlimits 57/57、render 39/39、rescue 16/16。計112/112。終了値に加えて全行のpassと外部リクエスト0を確認した。これらは過去の独立検証の再実行。
- 新規22/22。単体13、通信・CLI 8、画面統合1。実行ログは各段階のコンソール出力から作業ディレクトリの絶対パスと環境固有のnpmプロキシ警告を除いた。画像とUI計測は通信2ケース追加前の同一製品ビルドから採取。
- 初回の320px幅で原稿枠が11px超過しCSSを修正。製品初回は458/459でA09の合成方式の診断より公開asset検査が先行した。既存の診断優先順を復元し、非公開参照拒否テストを追加。既存テストと期待値を変更せず再実行した。後から追加したサンプルREADMEの表はBiomeの書式検査で検出し整形した。Biomeの警告と情報はログに残した。
- 第3回runner初回はrunのリンク解決でCLIのエントリ判定が一致せずrender 9件失敗。実ディレクトリ化後に外部node_modulesへのリンクが異なるCoreを読み込み、例外のクラス同一性が崩れrescue 16件失敗。依存を同じツリーへ配置した。出力先を再利用した際の既存PNG上書き拒否3件も、空の出力先で再試験した。Chromium展開競合は今回観測していない。

## 独立環境での再現

PRに記載したHEADとtreeを照合する。Linuxの使い捨てcheckoutを使用する。既存runnerは履歴保存用のパスに出力するため、作業後にその出力をコミットしない。Node 24、npm、Python 3、OpenSSL 3、certutil（Debian系のlibnss3-tools）、日本語表示用システムフォントを準備する。各試験を直列に実行する。

```bash
npm ci --ignore-scripts
npm run check
npm run example
python3 tools/check_docs.py
python3 experiments/design-review/check_contracts.py
npm run test:browser
SESSION_EVIDENCE=../ui-evidence npm run test:session
npm run test:phase1-independent
npm run test:phase2-independent
node scripts/benchmark-phase3.mjs ../performance.json
node scripts/session-soak.mjs ../soak.json
```

非公開の既存監査原本を利用できる環境では次も行う。原本や接続資格はリポジトリに含めない。

1. Phase 2初回提出 a7c232caff1307507fb521ad28a150ebfe808f00 を別ディレクトリ legacy で npm ci --ignore-scripts、npm run build。第2回監査ZIPのSHA-256は 70f1a59772365d87a7f4eb9efcb840c7fb0886ce104e10a84662a95f0d3cf494。
2. 上記の新しいcheckoutを run とし、そこで `node scripts/regress-phase2-second.mjs ../second.zip ../legacy ../second-results` を実行する。出力先は空にする。
3. 第3回監査ZIPのSHA-256は 6219496a0a5973f337f1d05bedb726d7c2c414763fd51c382b68c5ac9152cad8。展開してSHA256SUMSを検証し、runと同じ階層の空のauditにcodeのみ複製する。第2回原本のsvg-reference-observations.jsonを同階層の old/audit/results に置く。
4. runの親で `node --max-old-space-size=384 audit/code/limits.mjs`、`node audit/code/render.mjs`、`node audit/code/rescue.mjs` を実行する。limits.json・rescue.jsonの配列とrender.jsonのrowsについてpassを確認する。run、legacyのworkspaceは互いのnode_modulesを共有しない。
