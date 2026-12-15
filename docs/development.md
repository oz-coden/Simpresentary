# 検証手順

Windows と Linux、Node.js 24 と 26 を対象にする。リポジトリ直下で実行する。

```sh
npm ci
npm run check
npm run example
npm run setup:browser
npm run test:browser
npm run test:session
```

check は TypeScript、Biome、ホスト依存境界、生成スキーマ、Core・保存試験、文書リンクを検査する。スキーマ変更時は build 後に node scripts/schema.mjs を実行する。test:browser は実 Chromium で描画、CLI、Studio、投影を確認する。test:session は認証・再接続・失効と QR からの 3 画面操作を含む。テスト用の OpenSSL 3 と certutil が必要。Linux では libnss3-tools を使用する。Windows の試験用 CA 登録は使い捨て GitHub ホストランナーに限定する。

受入条件は同一位置・同一時刻での表示再現、途中 Next とシーン境界の Back、反復・クローンの開始終了、別名保存と競合・復旧、Audience への原稿非送出、Remote 切断中の PC 継続操作。画像は同一ブラウザー環境内で比較する。CI は実会場・個別端末の検収を代替しない。
