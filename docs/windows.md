# Windows

Node.js 24 / 26 とブラウザーを用意する。PowerShell ではリポジトリ直下で 初回に `npm.cmd ci`、普段は `npm.cmd start` を実行する。既存の作業フォルダーは `npm.cmd start -- --dir "$HOME\Workspace"` で指定できる。日本語と空白を含むローカルパスは引用符で囲む。ネットワークドライブやジャンクションは避ける。通常発表で Chromium の追加導入は不要。[発表手順](present.md)
