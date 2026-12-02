# Contributor instructions

Simpresentaryは開発者自身の非公開プレゼンテーション基盤。Phase 0の設計は2026-12-03レビューで確定済み。現タスクは文書・契約fixtureの整備までであり、Phase 1実装を開始しない。

## 正本と範囲

- README、docs/architecture.md、docs/decisions/README.md、担当仕様、docs/validation/phase-1-handoff.mdを読む。
- Acceptedの契約、実装裁量、将来の未決事項、実測待ちを区別する。実装済みと誤記しない。
- 日本語文書・識別子英語を基本に、このrepoだけで理解可能にする。過去の実験結果を現在の仕様に合わせて書き換えない。
- 公開SDK、外部consumer互換、HTML/PDF/ZIP、npm/OSS公開、プロジェクトライセンスの決定は現在の要求外。実装開始条件にしない。LICENSEは作成しない。
- main反映は最新HEADを再確認し、forceなし・expected SHA付き。既存変更を失わない。

## 必須境界

- CoreはDOM/Node/network/実時計/暗黙乱数に依存しない。進行と時間評価を分け、evaluateは観測のみ。
- Backは論理状態→animation時間方針→視覚演出の順。アニメーション逆再生で論理状態を戻さない。
- Sessionはcontinue、State/Object/Manualはrestoreが既定、definitionで上書き可。復元後の生存/ownershipを最優先。同definitionと同instance UIDを混同しない。
- 合成はbase→Replace→Add→Multiply→constraint、内部fold順固定。RetargetのReplace captureはAdd/Multiply前。
- 通常scope終了、Back、exact checkpoint/reconnectを区別。復元後はanimation完了予約を選択済時間から再構築し旧epoch/generationを無効化する。
- 視覚演出はInstant既定、Reverse/Customの契約はPhase 1、実装はPhase 2以降。論理commitを待たせない。
- Gateは有限T期限、Back/pause/緊急停止は対象外。演出終了まで発表者操作を蓄積する待機queueは設けない。Core内部event queueは必要。
- 標準UIはAudience/Presenter/Remote。Remoteは原稿+操作を一体化。QRの通常接続でcapabilityの個別設定を要求しない。
- 原稿をAudienceへ送らない。mode変更だけで昇格しない。安全でない通信へ暗黙fallbackしない。TLS等の運用検証はPhase 3。
- GUI/CLI/発表は同じproject/検証/command/Coreを使う。任意JSをproject runtimeで実行しない。外部TSで通常JSONを生成する方式は可。

## 再利用・検証

- Simpludify/Scenistry所有者コードは自由に利用・改変・移植・依存・共通化できる。再利用は目的にせず保守性と境界で判断。第三者条件は遵守する。
- 調査元repoは別指示がなければ読み取り専用。実移植の出典SHA/変更点/対応testを記録する。
- `python3 tools/check_docs.py` と `python3 experiments/design-review/check_contracts.py` を実行する。後者は設計算術/選択fixtureの検査であり製品runtimeのtestではない。
- 初回source実験は `node --experimental-transform-types experiments/phase-0/source-probes.mjs <source parent>`。元結果は変更しない。
- 境界fixture、snapshot、同時刻順、Back、render頻度非依存、秘匿、再接続を検証。実施/未実施/限界を明記する。
