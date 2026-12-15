# 実行構成

- Project は TypeBox の閉じたスキーマで JSON を検査し、ID、素材、グループ、時刻、同時書き込みの整合を確認する。編集を反映するたびに新しい定義を作り、使用中の定義を変更しない。
- Core は現在の Scene、Step、経過 μs、終了フラグを扱う。sequence が移動先を決め、schedule が開始時刻、終了時刻、補間の始点を計算する。frameAt は先行 Step の有限終値と現 Step の指定時刻から描画要素を構成する。グループ行列を子へ渡し、World のルートだけにカメラ行列を適用する。
- Browser は外部素材のバイト数と SHA-256 を再検査してから画像とフォントを展開し、共通の Canvas 2D 描画を行う。HTML として原稿やオブジェクトを解釈しない。
- Session の Authority が PC 上で操作を直列化する。ローカル画面には公開描画定義と時刻基準を送り、次の配信まで各画面で補間する。Remote には操作状態と当該シーンの原稿を送る。[接続と復元](specs/phase-3-session.md) を参照。
- Tools はファイル、CLI、ヘッドレス Chromium、Studio と発表用のローカルサーバーを担当する。起動済みの発表には後の編集を注入しない。

旧版の設計と当時の評価は [再構築開始時のツリー](https://github.com/oz-coden/Simpresentary/tree/76db79ca9c5000b5739e7a226b097d06b61545cd) で参照できる。
