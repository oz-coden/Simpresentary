# 設計契約の参照検査

`python3 experiments/design-review/check_contracts.py`をSimpresentary rootで実行する。追加依存なし。

対象はdocs/validation/fixturesの手書き期待値。合成算術、直接再生式、時間記録の選択、予約の計算、視覚modeの適用条件、同時刻順の例だけを検査する。state machine、scheduler実行、object graph、描画、通信、project loadの実装ではない。Phase 1の製品コードとしてimport/流用する前提にしない。

fixtureは製品実装のcontract testにも使用する。[今回結果](../../docs/validation/design-review-fixture-results.json)、[引継ぎ](../../docs/validation/phase-1-handoff.md)を参照する。初回source-probesの結果と合算・置換しない。
