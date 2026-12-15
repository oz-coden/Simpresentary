# Phase 4への引継ぎ

Phase 2は[正式確定](https://github.com/oz-coden/Simpresentary/pull/2#issuecomment-7667813462)済み。Phase 3 は[第5回監査](https://github.com/oz-coden/Simpresentary/pull/3#pullrequestreview-6319735011)と[正式受入](https://github.com/oz-coden/Simpresentary/pull/3#issuecomment-7672478346)を完了した。確定 main は 31b509f1c894aabae47d9a2de80445ae2d407bf7。

- 制作支援・編集CLIは通常のProject、既存の正規化・検証・安全IOと発表用サンプルに接続する。保存ファイルと配信可能な[公開投影](../specs/phase-3-session.md)を分ける。原稿、接続券、鍵、Snapshot、Logを公開素材や生成した診断レポートに含めない。accessの既定と公開参照の検査を維持する。
- 同じ状態名でも履歴、選択した分岐、epoch、時刻、アニメーションの継続により絵が異なる。固定時刻の検査はseed、Project hash、完全Logと末尾、復元起点、T/C、visit、viewport/DPR、フォント、表示演出を記録する。表示上の補間値をCoreの入力にしない。
- Phase 3 終了時に残った T-L01 は[Phase 4 で改善](phase-4-report.md)。pathの実形状がbase寸法と異なる場合の画面外警告を geometryBounds と空形状・座標変換を含めて改善する。精密なpath/alpha判定、全SVGや全Unicodeの組版、AD01静的検査の限界は残る。
- [性能測定](phase-3-performance.md)で300 objects / 50 tracksの進行コストと全体投影の通信量が増加した。履歴、外部入力検証、rollback、意味hash、catch-upの成功prefixを維持して分析する。回線の混雑や長時間のGPU・GC、ログ成長、終了時データの復旧は実機で再測定する。
- [実機手順](../present.md)で会場のLAN、端末間隔離、証明書の信頼、OSの権限、Wake Lock、タブ復帰、拡張画面、PC単独継続を確認する。Windows ネイティブでは NTFS 安全 IO を使用する。WSL は不要。本人PC・物理端末での性能は未確認。

## 初回監査修正からの追補

[初回指摘への対応](phase-3-repair.md)と [C16](https://github.com/oz-coden/Simpresentary/blob/735752f0928adccd282ed644e2f1c8ec2b356747/docs/specs/windows-io.md)を確認する。Windows の制作・検査でも同じ NTFS 境界と Chromium を使い、WSL 前提の呼出しを追加しない。Presenter の候補を確定経路とみなさず、検査対象の操作と時刻を明示する。receipt は操作時点、投影は最新状態を表す。生成物には非公開原稿や資格を混在させない。C16 を含む受け入れは完了した。
