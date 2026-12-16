# 開発環境と検証手順

Windows と Linux、Node.js 24 と 26 で検証する。以下のコマンドはリポジトリのルートで実行する。

## 基本の検査

```sh
npm ci
npm run check
npm run example
```

`check` は TypeScript、Biome、Core の依存関係、生成済みスキーマ、単体テスト、ローカル文書リンクを検査する。`example` は [経路図のサンプル](../examples/network/project.simpresentary.json) をビルド後の CLI で検証する。

資料のスキーマを変更した場合は、`npm run build`、`node scripts/schema.mjs` の順で [JSON Schema](specs/project.schema.json) を更新し、差分を確認してから検査する。

## ブラウザーと通信の試験

セッション試験には OpenSSL 3 と certutil が必要。Linux では libnss3-tools を使う。Windows の試験用 CA 登録は使い捨ての GitHub ホストランナーに限定する。

```sh
npm run setup:browser
npm run test:browser
npm run test:session
```

|変更箇所|確認する動作|
|---|---|
|再生・描画|同じ位置と時刻での表示、演出途中の「次へ」、シーンをまたぐ「戻る」、反復とクローンの開始・終了|
|Studio・CLI|別名保存、外部変更との競合、下書き復旧、PNG と HTML の出力|
|発表・Relay|QR 接続、認証、再接続、失効、Audience に原稿が届かないこと、Remote 切断中も PC で操作できること|

画像比較は同一ブラウザー環境内で行う。実際の投影先や会場回線については [リハーサル手順](present.md#会場でのリハーサル) を参照。
