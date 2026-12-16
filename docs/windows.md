# Windows で使う

## PowerShell から起動する

Node.js 24 または 26 とブラウザーを用意し、リポジトリのルートで実行する。

```powershell
npm.cmd ci
npm.cmd start
```

次回からは `npm.cmd start` だけで起動できる。既存の作業フォルダーを使う場合は `npm.cmd start -- --dir "$HOME\Workspace"` のようにパスを引用符で囲む。

## 資料を開く

ZIP は先に展開する。ホームの「ファイルを開く…」または編集画面の Ctrl+O から `project.simpresentary.json` を選ぶ。Ctrl+S は選択した資料を上書きする。Windows PowerShell が使えない場合は「一覧から開く」を使う。

資料はローカルフォルダーに置き、ネットワークドライブやジャンクションを避ける。[保存先と競合時の対応](editor.md)

## 保存先

|内容|場所|
|---|---|
|資料の作業フォルダー（既定）|リポジトリ直下の `projects`|
|最近使った資料の履歴、下書き、[Remote 設定](present.md)|`%LOCALAPPDATA%\Simpresentary`|
