# Phase 0 設計レビュー反映記録

Date: 2026-12-03 JST。基準・取得したmain: `045cdb3779ef30a91e39d1b9cf6ff5bb34d47fe0`。指示された設計判断を全体へ反映し、製品コードは実装しない。

## 採用と旧案の置換

ADR-001〜008はAccepted。Session一律位相復元をscope別policyへ、Add/Multiply後送りを初期合成へ、phone notes/操作の別主要modeを統合Remoteへ置換した。公開SDK/HTML/PDF/ZIP/MIT推奨/公開条件を現行ロードマップから除外した。機能採否未決のまま除外する判断を確定し、将来追加は禁止しない。

初回の実験・調査事実は [初回報告](phase-0-report-initial.md)、元source/probe結果、基準commitに保存。旧reportは同内容のまま別名保存し、現行reportからその位置付けを明示する。初回document-check-results.jsonも初回結果として維持し、今回結果は別名とする。

## 合理的に補完した技術詳細

|事項|候補・根拠|確定した補完|
|---|---|---|
|continueのK欠落|経過を推測/定義から新生成/Sへfallback。推測はログにない挙動を増やす|Sへfallbackしdiagnostic。同定義別UIDも同じ|
|K-only Session|無条件存続/Sを優先。ユーザー要件は復元後の生存優先|K-only削除、UID/target/owner一致のみ継続候補|
|restartとpause|強制再開/停止維持。restartは位置の初期化でpause操作ではない|definition初期rate/direction/phase、Sのpaused維持、captured keys再利用|
|terminal record|削除/永久保持/history参照中のみ保持|continue完了を再発行しないため参照中のみ保存|
|Add/Multiply順|宣言順/開始順。既存Replace優先と一貫しfloatの順序も固定|priority/startOrdinal/UID/trackIndex昇順left fold|
|Retarget|最終合成値/Replace段階。最終値はAdd/Multiplyを二重適用|Replace段階capture、Add/Multiplyは対象slot自身|
|予約|Sコピー/再計算。continue等でdeadlineが変わる|animation予約全取消→選択済時間から再構築、一般timerは別復元|
|Reverse不適用|error/部分逆再生/Instant。Back論理復元を失敗させない|全体Instant fallbackと理由diagnostic|
|視覚中の論理complete|一律抑止/通常実行。後者が時間契約を維持|通常schedulerへ、視覚effect完了だけはlogical eventなし|
|PC/Remoteの操作|一台lease奪い合い/発表者group|同groupで両方操作可、expected visit/epochと冪等keyで重複処理|

これらは決定済み要件を実装可能な契約へ具体化したもの。新たな主要製品判断の承認待ちはない。TLS運用等は指定されたPhaseで測定・選定する。

## 検証と限界

[契約fixture](fixtures/README.md)と[参照checker結果](design-review-fixture-results.json)、[文書checker結果](design-review-check-results.json)を確認する。checkerは算術/選択規則・リンク/ADR状態/旧仕様残存/対応表を検査し、製品runtime、browser、LAN、sleep抑制、視覚effectの実行を検証したものではない。

## 引継ぎと反映

Phase 1設計blockerなし。[引継ぎとA01〜A11](phase-1-handoff.md)を次の実装依頼の受け入れとする。最新HEADを再確認してmainに直接・forceなしで反映し、初回反映commitの60ファイルのtree/blob一致を確認した。[反映記録](review-publication.json)にその証拠を記載する。証拠追加コミットは自己参照を避けて別にし、最終HEADも反映後に照合する。
