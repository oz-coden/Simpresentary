# 理念と対象範囲

Status: Accepted — 2026-12-03設計レビュー。

Simpresentary は、発表者が図やアニメーションの進行を操作できるプレゼンテーション基盤。ページの切り替えに加え、同じ図を表示したまま説明を進められる。

論理stateは説明の進行、graphは持続object、animationは時間による属性、notesはstate/eventに対応する原稿。これらを独立に変えられる。図を保ちpacketを無期限loopさせ、障害表示、camera、原稿を個別に制御する。専用演出を増やすより汎用primitiveを組み合わせる。

## 初期の成功条件

- ページなし/ページ風の両方を制作でき、同じ入力と時計から同じ論理結果を得る。
- stateを待つ間もloopを動かし、BackでもSession既定continueを維持する。
- AI/CLIで生成・ID編集・静止画確認・視覚検査して実際の発表に使える。GUIは後から同じ形式を編集する。
- PCのPresenterとスマートフォンの原稿付きRemoteで操作し、Audienceには原稿を送らない。
- 単独PCでlocal発表でき、複数端末は必要時にlocal serverを使う。特定クラウド/AI接続を必須にしない。
- branch/再訪/loopの検査位置をpath/visit/timeで指定できる。

## 範囲と成熟度

2D、単一authority、宣言的projectを初期範囲にする。3D/共同編集/分散合意/任意runtime JSを追加しない。将来の拡張は妨げないがABI/sandbox基盤を今作らない。外部TS等で通常projectを生成する制作は認める。

静止画の生成と検査は、制作中の表示を確認するために使用する。

Acceptedは実装契約、具体的ライブラリ版/細かな内部APIは実装裁量、性能・TLS・実機範囲は後続検証。設計上Phase 1へ引継ぎ可能でも、現在の依頼は文書確定まで。[ADR](decisions/README.md)、[引継ぎ](validation/phase-1-handoff.md)に従う。
