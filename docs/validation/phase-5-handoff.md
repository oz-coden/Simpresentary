# Phase 5 への引継ぎ

[Phase 4 正式完了](https://github.com/oz-coden/Simpresentary/pull/4#issuecomment-7675468100)。[第2回独立監査 PASS](https://github.com/oz-coden/Simpresentary/pull/4#pullrequestreview-6320554574) により A01〜D15 の全55条件を受入済み。main `2382e4f23e7d0c7dc39b68f9cfb34ecddbe3b74f`、tree `b73d20afca78aff392858f5f583cc180a04780af`。以下は [実装時の引継ぎ](phase-4-report.md)。

1. GUI の作業文書には通常の ProjectDocument を使い、[共通 API](../development.md) で正規化し compiled hash を照合する。移動・文字入力は同じ ID への変更をまとめ、Patch の候補と確定版を区別する。set は entity 全体の置換。自動 cascade は行わない。Undo / Redo は文書履歴に限定する。
2. 分割時は新規 manifest を最後に作る。保存先競合、未参照片、強制終了、外部編集を UI で区別する。分割レイアウト、sequence の原文、整形の維持は別課題。実行中の発表には書き込まない。
3. 画面選択は状態名だけで記録せず、起点、root 操作、visit、epoch、T / C、論理画面か表示演出かを保持する。未探索の分岐とループは開示する。画像・診断を発表者専用データとして扱う。Audience は認証済み公開投影のみ。
4. 文字枠、余白、重なりは警告。手動で意図を確認できる表示を用意する。大規模文書の差分編集、キャッシュ、非同期中断を検討する際も schema、素材、UID、epoch、外部入力検査、成功 prefix、hash の意味は維持する。
5. [Windows 実機](../windows.md)で日本語入力、フォント、外部画面、スマートフォンの QR / LAN、負荷、スリープ、復旧を確認する。N03、N04、AD01、GPU・GC、暫定16.7 ms は継続観測する。
