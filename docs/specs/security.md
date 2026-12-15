# セキュリティと拡張境界

Status: Accepted — 個人利用でも入力・権限境界を検証する。将来の公開配布・汎用sandboxの実装は要求しない。

## 信頼モデル

ローカルの作業場所と OS アカウントは信頼する。外部から入手した定義や素材は検証する。同じ端末のプロセスによる検査中のパス差し替えは保証外。[ローカル入出力の制約](local-io.md)を参照。Remote と Relay の認証、暗号化、権限分離は独立した境界として維持する。

AI生成や外部素材を含むprojectを無条件に信頼しない。初期runtimeは宣言的JSON/typed guard AST/有限component展開のみ。任意JS/TS/eval/HTML/script URLを実行しない。外部TypeScriptで通常JSONを生成してvalidatorへ渡す制作は可能。

将来拡張は設計上排除しないが、今は拡張ABI、Worker/iframe/WASMの汎用sandbox、権限brokerを実装しない。後から追加する時に決定性/状態保存/隔離/権限を別途設計する。

|境界|初期対策|受け入れfixture|
|---|---|---|
|JSON/ref|bytes/depth/件数、duplicate key、strict schema、型付きref、循環拒否|巨大nest、不明field、prototype名、循環|
|SVG/Markdown|静的SVG allowlist parser、script/foreignObject/DOCTYPE/処理命令/event/外部URL拒否。Markdown safe subset|注入/encoding/外部参照|
|network|assetを事前固定、暗黙fetchなし、接続先制限|無断外部通信なし|
|local IO|[共通入出力](local-io.md)、正規相対名、リンク拒否、上限付き読込、明示的な置換と競合検出|親参照、絶対パス、リンク、特殊ファイル、競合、書込失敗|
|image/font|MIME/hash、decoded寸法/予算、必要glyph、第三者条件|偽MIME、巨大pixel、欠落glyph|
|runtime|0-time event連鎖/再帰はbudget。正の時間loopは直接sample|macrostep rollback、component cycle|
|session|認証Remote role、内部capability、Origin/Host/CSRF、短命token、rate/transport buffer制限|偽Origin、token再利用、stale/duplicate command|
|notes|Audience投影をallowlist構築、private asset endpoint、role失効cache破棄|Audience project/socket/snapshot/cache/JSに原稿canaryなし|
|Back/完了|生存/ownership先、UID照合、epoch/generation、予約再構築|別UID混同、削除target、二重complete、旧callback|

## 予算（初期値、実測調整可）

|対象|上限候補|
|---|---|
|プロジェクトJSON / nodes / depth|16MiB / 2,000,000 / 64|
|graph depth / objects / states / animation定義|32 / 10,000 / 2,000 / 10,000|
|active+frozen instances / pending timer|10,000 / 10,000|
|macrostep派生event / action|各10,000|
|command payload / wire / transport受信buffer|64KiB / 1MiB / 256|
|asset単体 / decoded image|32MiB / 16 megapixels|
|history frame / 総容量|100 / 64MiB|
|control / join rate|20/s/client、ローカル60/min/source/role、Relay 全体120/10秒|

transport bufferは通信処理の上限であって演出終了待ちの操作queueではない。overflow/不正は最後の正常commit保持と診断、無制限化しない。loop周回でeventを必ず発火させず、terminal ledgerもhistoryから参照されなくなれば解放する。

## Remoteの安全な通常接続

一つのRemote用QRから原稿+操作のroleをまとめて認証する。個別権限選択は不要でも内部検査は省略しない。Audienceへ同tokenを渡さず、mode変更で昇格させない。PC で QR を直接提示し、token期限・一回使用・失効を管理する。

Remote は [Relay の信頼境界と予算](relay.md)に従う。安全でない通信へ暗黙fallbackしない。接続失敗でもPC単独発表を継続できる。原稿が非表示だから安全という前提を置かない。

## 現在の要求外と受け入れ

ZIP/HTML/PDF/公開SDK/自体licenseは [Deferred](export.md)。その実装・攻撃fixture・公開notice作成を現在のphase条件にしない。既存のpath/asset/通信の安全性は維持する。

上表の敵対入力、予算rollback、role/URL/socket、Back予約・所有権、Audience canary、外部通信なしのlocal運用、保存失敗復旧を検証する。公開配布物の検査とlive Audience秘匿を混同しない。

## Phase 3 での具体化

[Session v1](phase-3-session.md)と[運用手順](../present.md)を参照する。Project v1 は object、asset、variable の任意 access を追加し、発表環境は role ごとに投影する。発表用の実装範囲、制約と未検証領域は[検証報告](../validation/phase-3-report.md)に記載する。
