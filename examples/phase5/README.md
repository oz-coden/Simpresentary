# スタックのしくみ

[Studio](../../docs/editor.md) で作成した 1280×720 の講義例。リポジトリ直下でビルド後に次を実行する。

```sh
npm run editor -- --project examples/phase5/project.json
```

プレビューの Next で C を取り出す。次に取り出す文字を問い、もう一度 Next で B を表示する。最初からイベント answer で解答へ分岐することもできる。戻る場合は Back を使う。原稿・操作指示は発表者専用。

[作成用 Patch の組み立て](../../tests/editor/lesson.mjs)と[GUIでの入力・保存・再読込](../../tests/editor/lesson.test.mjs)を参照。文字は Phase 4 と同じ同梱サブセットを使う。[フォント利用条件](FONT-LICENSE.txt)を参照。
