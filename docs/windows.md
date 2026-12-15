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

## 更新後に資料や接続先が見つからない場合

- 既定の作業フォルダーはリポジトリ直下の `projects`。以前の `~\Simpresentary\projects` や `~\Simpresentary` にある資料は自動移動しない。直接開くか、素材を含む資料フォルダーごとコピーする。
- 履歴、下書き、Remote 設定は `%LOCALAPPDATA%\Simpresentary` に保存する。以前の保存先から自動移行しないため、接続先が空なら [Remote 設定](present.md) で再登録する。
