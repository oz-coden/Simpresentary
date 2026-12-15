# エクスポートの範囲

Status: Deferred — [ADR-008](../decisions/008-export-reuse-license.md)

Phase 0〜6 の受け入れ範囲には HTML・PDF への書き出しと ZIP 配布を含めない。

## 現在必要なものとの境界

静止画PNG、contact sheet、capture metadata、視覚検査、CLI編集/検証、local発表serverは制作・発表に必要な内部機能。これらを公開・配布パッケージングと一括しない。projectの単一JSON、外部asset、内部hash/明示migrationも継続要件。

Audienceへの原稿秘匿はlive sessionで必要な要件であり、公開HTML生成を前提にしない。localでcloud不要という要件から、file URLの単一HTML再生を導出しない。

[authoring](authoring.md)、[project format](project-format.md)、[session](session.md)を正本とする。旧提案の配布仕様は[初回Phase 0報告](../validation/phase-0-report-initial.md)と基準commitの履歴として参照可能だが現行契約ではない。
