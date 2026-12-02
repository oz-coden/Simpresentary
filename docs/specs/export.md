# エクスポートと配布

## 境界（推奨）

|成果物|実行できること|依存・制限|
|---|---|---|
|作者directory/ZIP|全projectを編集・発表、notesを保持可能|配布者がprivateデータを含むことを認識する|
|Audience単一HTML|公開projectをローカル評価、手動進行・loop・camera、公開interaction|全JS/font/assetsを内包、外部fetchなし。秘密条件は公開pathへcompileまたは非対応診断|
|HTML directory|同上、大型assetを分割|file originでfetchせずlocal HTTPで配布する構成を明示|
|local server package|PC/phone同期、原稿・権限、WS|Node、LAN/TLS/認証。単一HTMLからはserverを自動生成できない|
|PDF/PNG|指定captureの静止画|動的・分岐・無限loopはcapture planに縮約|
|video（後続）|記録済みpathの再生|発表待ち時間・分岐はevent log/pathで固定。初期必須ではない|

単一HTMLは必要なpublic code/data/font/assetsを内包し、file URLでもfetch/import/BCに依存しないbundleを目指す。CSPはinline script用hash等を生成時固定し、任意evalを許可しない。大容量は予算診断してdirectoryへ誘導する。offline phone操作は単一HTMLだけでは成立せず、local serverが必要。

static配布でAudienceに秘密guardを渡せない場合、明示 `publicRoute` のflatteningで分岐を固定するか、exportをエラーにする。server依存機能を静的HTMLで利用できると誤認させない。Presenter原稿入りの作者配布物はAudience成果物とは別artifactとする。

## PDF の意味

page=Stateと暗黙対応させない。handout planは順序付きcapture listであり、同stateから複数phase、異経路から同state、camera移動前後を別pageにできる。各pageはcaptureId/path/visit/offset/viewportを固定。noteは既定除外、別のprivate speaker handoutを明示生成する場合のみ含める。

初期PDFはCanvasのrasterページを採用候補とし、1920x1080等の明示解像度・紙面配置を固定する。文字選択/検索性/スクリーンリーダー情報は限定的であることを出力manifestに記録する。semantic text添付/タグ付きPDF、vector SVG exportは後続評価。見えない透明文字を安易に二重配置して読み順を壊さない。

無限loopを「最後のframe」へ変換しない。planに0/250/500ms等の代表phaseを指定し、animationの存在をcaptionで説明可能にする。未到達branchや無指定loopのPDF生成はambiguity diagnostic。

## 再現性と失敗

output manifestはpublic hash、runtime/renderer/font/browser版、capture plan hash、画像寸法、依存/notice、未対応機能、検査warningを含む。時刻/ZIP metadata等の非本質的値は固定する。入力と既存出力を既定上書きせず、tempからatomic commitする。生成途中失敗で前artifactを破壊しない。

## 受け入れ条件

network遮断したfile URLで単一HTML再生、notes/秘密asset/token/source map不在、同captureのlive/headless/PNG/PDF画像一致、branch/loopのplan必須、directory/ZIP再読込hash一致、notice同梱、未対応機能の明示拒否、生成失敗で旧artifact維持を確認する。
