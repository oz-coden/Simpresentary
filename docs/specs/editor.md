# GUI エディター

Status: Accepted — Phase 5で実装。

## 構成

ScenistryのStage/Outline/Inspector/Timeline/MotionPanelの責務を参考にするが、App全体をコピーしない。最初はplayer/notes/control shellを作り、本格編集はCLI制作が成立してから加える。

|領域|役割|
|---|---|
|Canvas/ツリー|選択、group/親子、world/screen、visibility、順序|
|Inspector|base値とReplace/Add/Multiply contributionを区別し、set-base/retargetを明示|
|Timeline|animation instanceと定義、keys/easing/loop/scope。発表全体を一本の絶対timelineに強制しない|
|Camera|viewport/focus regionとcamera track。playerと同じ変換|
|進行|単純sequence一覧が既定、必要時にstate graphでbranch/mergeを表示|
|Notes|state refs、script/supplement/instructions、private preview|
|Assets|外部file/hash/license/readiness、未使用/Audience参照対象の確認|
|Preview|path/visit/time、capture保存、視覚検査、session起動|

## 編集データと実行状態

不変project documentと、UI選択状態、preview runtime、live sessionを分ける。document変更は共有ID command/patch transactionに通し参照検証する。editor専用の補間・state遷移・hit test座標式を持たない。previewはprojectからclone runtimeを作り、指定capture/logを再生する。

編集結果を進行中発表へ黙ってhot applyしない。liveはcontentHashに固定し、変更はrebuild/restartまたは後続の明示handoff。選択枠/補助gridはeditor overlayでありproject表示に混ぜない。

## 保存と復旧

Ctrl+S は初回だけ保存先を指定し、以後は開いているプロジェクトに保存する。Ctrl+Shift+S は独立したコピーに切り替える。編集確定時の下書き、直前の定義のバックアップ、発表の checkpoint は目的と保存先を区別する。[共通入出力](local-io.md)と[操作手順](../editor.md)を参照。

## Undo/Redo とコピー

初期はScenistry同様のproject snapshot historyをtransaction単位で保持（候補80件、総64MiB）。drag一回は一transaction、途中表示は暫定preview。undoはdocumentだけを戻しpreviewを同captureから再構築、live sessionのbackは行わない。編集後redoを破棄。asset bytesはimmutable content-addressed storageで共有しsnapshotごとに複製しない。

copy/pasteはsubtreeと参照asset/style/presetをclosureとして複製。新object IDを発行し内部refを一貫してremap。stateの複製はedge/notes ownershipを明示。外部の信頼しないclipboardはprojectと同じ検証を通す。新ID乱数は制作時のみで、生成済IDをdocumentへ保存する。

## 受け入れ条件

GUI/CLIの同command結果hash一致、group drag/reparent/camera/keys/easing/notesを編集可能、transaction undo/redoでID/ref保持、壊れたasset保存でも旧revision復旧。screen/worldのselection、DPR、keyboardとfocus、日本語入力を実browserで検証。編集previewとcapture PNGが同じCore/renderer経路を使う。

Inspectorはcomposition対応propertyだけにAdd/Multiplyを表示し、historyTimePolicyとscopeを別fieldとして編集する。Back表示modeは論理履歴と分離して選ぶ。共通アプリのPresenter/Remoteとeditor機能は表示責務を分け、Remoteには原稿+操作を標準提示する。
