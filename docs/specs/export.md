# エクスポート・公開の扱い

Status: Deferred / 現在の要求外 — ADR-008で確定。

HTMLエクスポート、PDFエクスポート、ZIP配布、npm公開、OSS公開、Simpresentary自体のライセンスは採否未決定。必須機能、Phase 1開始条件、Phase 0–6の受け入れに含めない。ここでは形式・拡張子・コマンド・配布方式を確定しない。将来の追加は別の作業範囲として判断する。

## 現在必要なものとの境界

静止画PNG、contact sheet、capture metadata、視覚検査、CLI編集/検証、local発表serverは制作・発表に必要な内部機能。これらを公開・配布パッケージングと一括しない。projectの単一/分割JSON、外部asset、内部hash/明示migrationも継続要件。

Audienceへの原稿秘匿はlive sessionで必要な要件であり、公開HTML生成を前提にしない。localでcloud不要という要件から、file URLの単一HTML再生を導出しない。

[authoring](authoring.md)、[project format](project-format.md)、[session](session.md)を正本とする。旧提案の配布仕様は[初回Phase 0報告](../validation/phase-0-report-initial.md)と基準commitの履歴として参照可能だが現行契約ではない。
