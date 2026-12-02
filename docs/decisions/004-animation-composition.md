# ADR-004: 合成と履歴時間policy

Status: Accepted — 2026-12-03設計レビュー。初回Proposedを本決定で置換。

## 決定

Replace/Add/Multiplyを初期採用、Replace既定、数値propertyの対応表・base→Replace→Add→Multiply→constraintと固定fold順を採用。Session continue、State/Object/Manual restore既定、definition上書き可能。

## 根拠・代替案との関係

Add/Multiplyを後送りする初回案を置換する。順序は非結合浮動小数点でも一意、RetargetはReplace段階値（Add/Multiply前）をcaptureし二重適用を防ぐ。baseは暗黙変更しない。BackはSの生存を先に復元し、同UID Kの時間をpolicyで選択。S-onlyはcontinueでもSへfallback、別UIDは照合しない。paused/terminal/rate/方向/予約は仕様表とfixtureを正本にする。

## 契約と検証

正本: [animation](../specs/animation.md)、[history](../specs/history-restoration.md)、[fixtures](../validation/fixtures/animation-playback.json)。Phase 1への引継ぎは [受け入れ一覧](../validation/phase-1-handoff.md)。実装済みと解釈しない。
