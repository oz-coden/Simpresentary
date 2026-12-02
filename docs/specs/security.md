# セキュリティと拡張境界

## 信頼モデル（推奨）

projectは攻撃者が作成できるデータとみなす。初期profileは宣言的JSON/assetのみ、JS/TS/expression string/eval/HTML/script URLを実行しない。guardは小さなtyped AST、componentsは有限の宣言的展開。任意コードを許容しないことと、AIが自由にprojectを生成できることは両立する。

将来の拡張は①事前compileされた宣言的component、②決定的ABIと明示stateを持つ隔離module、③信頼済Host pluginを区別する。Workerだけではnetwork遮断/決定性の保証にならない。iframeもopaque origin/CSP/capability brokerが必要。Node vmを敵対コードsandboxとみなさない。WASMでもimport/メモリ/fuel/状態保存を定義する必要がある。②③は初期リリース外、具体sandboxと権限の承認なしに有効化しない。

## 境界別対策

|脅威|対策|検証|
|---|---|---|
|JSON/refs|bytes/depth/件数、duplicate key拒否、strict schema、型付きref、循環検出|巨大nest/不明field/prototype名/参照cycle|
|SVG/HTML|静的SVG allowlist parser、DOCTYPE/entity/script/foreignObject/event/external URL拒否。Markdownはsafe subset|active SVG、CSS url/encoding、画像decoder失敗|
|network|実行assetは事前固定、URL fetch既定無効、CSP connect-srcはsession先のみ|無断外部通信がないこと|
|local IO|選択root capability、path正規化、realpath/NOFOLLOW、リンク拒否、読込サイズ固定、atomic revision|.. / drive / UNC / symlink / hardlink / folder差替え。OS差を明示|
|ZIP|stream展開、圧縮/展開総量・ratio・entry数・depth上限、絶対/.. /backslash/重複名/大小文字衝突/リンク/暗号ZIP拒否|zip slip/bomb、manifest外entry、中央/実entry不整合|
|画像/font|MIME magic、decode寸法/pixel/メモリ予算、hash固定、font配布条件|巨大pixel、偽MIME、不足glyph|
|無限処理|正の時間loopと0-time event連鎖・component再帰を区別。macrostep予算でrollback|zero delay cycle、recursive component、overflow|
|session|role capabilities、Origin/Host検査、CSRF対策、TLS、短命join token、rate/queue制限|権限昇格/偽Origin/host header/重複command|
|原稿/素材漏えい|public allowlist compile、role別snapshot/delta/asset、private cache分離・降格破棄|canaryをHTML/JS/ZIP/log/network/cache全文検索|

パストラバーサルはstringの..検査だけでは不十分。file/directoryのrace対策はプラットフォーム毎に検証する。ZIPは展開後でなくbytes生成中に上限を守り、unlistedファイルをserver static rootへ置かない。

## 初期予算候補（要実測）

|対象|上限候補|
|---|---|
|project JSON合計/単体|16MiB / 4MiB|
|JSON depth / graph depth|64 / 32|
|objects / states / animation definitions|10,000 / 2,000 / 10,000|
|active+frozen instances / pending timers|10,000 / 10,000|
|1 macrostep派生event / action|各10,000|
|control payload / wire message / queued commands|64KiB / 1MiB / 256|
|bundle圧縮 / 展開合計 / entries / ratio|64MiB / 256MiB / 20,000 / 100:1|
|asset単体 / decoded image|32MiB / 16 megapixels|
|history frame / 総容量|100 / 64MiB|
|rate limit|control 20/s/client、join 5/min/source 候補|

これらは達成済性能や絶対安全性の保証ではない。trusted/untrusted profile別の調整は明示option、無制限化を暗黙にしない。overflowは構造化診断と最後の正常commit維持で扱う。見た目の無期限loopはO(1) sampleであり周回数に比例するeventを必須としない。

## 原稿と公開成果物

公開exportはfull projectからフィールドを消すだけでなく、公開可能な型から再構成する。notes本文/ref、private variables、非公開assets、metadata自由文、source map、秘密log、URL/token、埋込編集履歴を除く。assetは公開objectからの到達closureのみ。原稿を消しても公開図形に手入力された秘密までは自動識別できないため、export manifestと画像レビューを提供する。

static HTMLに埋めた秘密をpassword UIだけで守れない。Audience profileは機能的に秘密を必要とせず、分岐が秘密条件に依存する場合は公開経路をcompileするかauthority接続を必要とすることを明示する。

## 受け入れ条件

上表の敵対fixture、role/URL/socket権限、resource budget、取消race、ZIP/IO raceを検証。原稿canary漏えい0、外部通信0のoffline test、token/log/source map検査を行う。拡張コードは無効な状態で初期基準を満たす。
