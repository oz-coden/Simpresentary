# 要求と成果物の対応

|依頼項目|成果物|検証・残る条件|
|---|---|---|
|1 目的/Phase 0|vision、README、phase-0-report|製品実装は後続、実装開始はレビュー後|
|2 三repo/固定SHA/不変更|research/source-manifest.json、各research|main metadataと全tree、222テキストblob照合。調査元remote書込なし|
|3 基本理念/汎用primitive|vision、architecture、scene-graph|slide任意、持続object、clock分離、AI/GUI/ローカル|
|4 Simpludify/Scenistry実装調査|research/simpludify、scenistry、reuse-strategy|実装/公開API/test/dependency/licenseの対応表。全suiteは未実行|
|5 責務/決定性|architecture、runtime、determinism|logical vs physical package、pure Core、snapshot/log/seek/pixel限界|
|6 進行|state-machine、events、ADR-002/003|graph/HSM/parallel/reducer比較、back/branch/reenter/internal event|
|7 時刻/animation|time-model、animation、ADR-001/004|clock mapping、loop/rate/phase/gap/fill/scope/固定tick|
|8 graph/camera/描画|scene-graph、camera、renderer、ADR-005|world/screen、中心規約、描画5候補、文字/数式/拡張段階|
|9 原稿|speaker-notes|状態/event依存、notes-only、次候補、mode分離/秘匿|
|10 発表/同期|session、security、ADR-007|PC/phone任意mode、BC/WS/WebRTC、QR/TLS/LAN/再接続/権限|
|11 project|project-format、ADR-006|inline/分割/ZIP、ID/ref、migration、hash/lock、原子保存|
|12 GUI|editor、roadmap Phase5|canvas/tree/inspector/timeline/graph/notes/history/assets/common Core|
|13 CLI/AI|authoring、roadmap Phase2/4|構造化diagnostic、ID Patch、経路/訪問/時刻、画像/一括/review/Skill|
|14 security|security、session、export|任意code境界、SVG/IO/ZIP/予算/無限処理/秘密closure|
|15 重大15論点|decisions/READMEとADR-001〜008|選択肢・用途・利点/欠点・推奨・要レビューの対応表|
|16 stack/repo|architecture|6workspace候補を段階導入、Node test/Playwright、依存版後続固定|
|17 roadmap|roadmap|各phase範囲/依存/成果物/条件/test/risk、最小CLIを前倒し|
|18 sample検証設計|integration-scenarios|18シナリオ、経路制御の抽象図、phone/loop/camera/log|
|19 文書整備|README/AGENTS/docs一式|日本語、第三者に独立、local link/required file検査|
|20 品質/権利|research、ADR、report、check_docs|所有者コード利用許可、第三者条件は対象ごと確認、正式MIT未決|
|21 GitHub反映|main、publishing.json（初回反映照合記録）|更新された指示によりmain直接反映、lease付き更新。外部deployなし|
|22 最終報告/実装承認|phase-0-report、最終回答|source findings/risks/tests/limits/次条件/main URL|

文書名の正規リンクは [仕様索引](../specs/README.md)、[ADR索引](../decisions/README.md)、[README](../../README.md) に集約する。上表の短縮名はその索引に対応する。
