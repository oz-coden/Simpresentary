# ADR-006: プロジェクト形式と拡張の境界

Status: Proposed / 要レビュー

|案|利点|欠点・用途|推奨|
|---|---|---|---|
|単一JSON|小さな発表やAI生成が簡単|大規模Git競合|inline表現として許容|
|分割JSON+assets|部分編集・notes分離・可読diff|loader/保存原子性|制作推奨|
|ZIP|portableな一式配布|展開attackと予算|配布形、意味モデルは共通|
|任意JS|自由なcomponentとlogic|決定性/安全性/復元を暗黙に失う|初期無効|
|宣言的AST/template|検証・compile・serializeが可能|表現範囲を設計する必要|初期採用|
|隔離module ABI|計算拡張と能力制御|sandbox/fuel/状態保存の追加負担|後続要レビュー|

schemaVersion/contentHash/runtimeVersion/revisionを区別、generated schemaとStatic型を同一源へ。ID ref、baseHash付きtransaction Patch、assetsのhash/lock、明示migrationを推奨する。pages単位分割は必須にしない。

programmatic authoringは安全な通常projectを生成する外部SDKでも成立する。任意runtime codeを必須にしない。将来のWorker/iframe/WASMは名前だけでsandbox保証にならない。正本: [形式](../specs/project-format.md)、[security](../specs/security.md)。
