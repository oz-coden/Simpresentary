# ADR-002: 平坦な状態グラフと履歴復元

Status: Proposed / 要レビュー

## 選択肢

|判断|選択肢と利点|欠点・具体的用途|推奨|
|---|---|---|---|
|状態機械|flat / hierarchical / parallel / free reducer|階層は共通exit、並行は独立説明に強いが優先・原稿・履歴が複雑|flat + declarative reducer|
|back|逆transition: 逆向き演出を設計できる|全actionが可逆とは限らず分岐前の変数/乱数を戻せない。演出付き逆進行|明示edgeとして任意提供|
|back|履歴snapshot: 直前の説明内容を正確に戻す|保存容量、外部effectは戻らない。発表の言い直し|既定操作|
|back|entry再実行: 定義が簡単|経路・乱数・途中phaseを失い副作用重複|backには非採用|
|経路依存|許容: 同じ図を育てる説明に自然|stateだけでcaptureできない|許容しpath/visit指定|
|経路依存|常にcanonical state: 一意preview|全属性・instanceを毎stateで定義、連続性と簡易制作に負担|必要stateのhelperで選択|
|簡易制作|sequence/page sugar: 短い定義|展開後のsource mapが必要|同一Coreへのcompile|

## 推奨の具体性

forward exit直前までadvanceしたcontent snapshotを履歴に保存。backは直前frameを復元しT/seqを保ってCをreanchor、epochを増やす。entry/exit・外部effectは実行しない。戻った後のforwardは新枝、futureを破棄する。session scope animationも保存位相に戻す。時計の継続性より「前の説明をその時の表示で言い直す」を優先する判断なので要レビュー。

同state reenterは新visit、targetなしeventはstate維持。任意jumpは明示transitionかcapture/log復元。履歴が切れた場合をUIに示す。static一意表示にはdesired values helper、基本presentationにはsequence helperを使う。

## 検証とリスク

branch/merge/乱数/notes-only/loop継続の後backし、当時の表示・原稿・予約を復元する。外部の音声再生・ネットワークeffectsはsnapshotで戻せないので停止/再準備をHost contractで扱う。初期版で外部effectsを増やしすぎない。

正本: [state-machine](../specs/state-machine.md)。
