# Phase 6 への引継ぎ

[Phase 4 正式完了](https://github.com/oz-coden/Simpresentary/pull/4#issuecomment-7675468100)と [Phase 5 実装評価](phase-5-report.md)を区別する。Phase 5 の独立判定、承認版・統合版の SHA と tree、Windows native の由来を確定してから次段の基準にする。

- O01 は Presenter 再読込直後の画素差。復旧後に論理状態、初回表示、安定表示を別々に記録する。O02 は固定 Linux Chromium の 16384×2、DPR 1 での Skia surface 生成失敗。8192×1、DPR 2 との違いを保持する。
- N03 は実443番での運用、N04 は checkpoint の commitSeq 下限、AD01 は静的依存検査の限界。既存監査の継続観測として扱う。
- Windows 11 x64 本人 PC・Node 24 のネイティブ環境で日本語 IME、フォント、DPR の違う外部画面、ドラッグ、実ファイル保存・復旧、スリープ復帰を確認する。会場の LAN、証明書、物理スマートフォンの QR・原稿の読める大きさ、再接続、投影境界を確認する。
- 10分ループ、100回の進行・Back・再入場、高負荷時の入力応答、GPU・GC・メモリ、16.7 ms の暫定目標、複数画面の同期を実機で測る。GUI はローカル HTTP 往復と全パネル更新があり、大規模 Project の連続操作は別途測定する。
- 同一プロセス内のリロード復旧とディスクに確定した版からの復旧を区別する。強制終了時は未保存内容を失う。完全 Log・Snapshot の起点ファイル、外部変更前の版、発表のチェックポイント、原稿を安全に保管する。
