# ADR-007: 単一権威と公開投影による同期

Status: Proposed / 要レビュー

|案|利点|欠点・用途|推奨|
|---|---|---|---|
|毎frame画像配信|描画環境差を隠せる|帯域・遅延、client操作/原稿は別|必須にしない|
|同project+event完全replica|軽量、独立評価|秘密guard/notesを同梱しがち、client drift|公開部分の評価のみ|
|authority確定delta+各端末直接評価|秘密条件をauthorityへ閉じる、低帯域|role別projection設計が必要|基本案|
|分散writer/自動leader|server消失に強い候補|合意・二重操作・時計移譲が複雑|初期非採用|
|WebSocket|local serverとの順序付き通信|Node/server/TLS必要|LAN基本|
|BC|同PC公開windowが簡単|同origin、秘密のアクセス境界なし|公開限定|
|WebRTC|P2P候補|signaling/ICE/TURN/NW制限|後続|

論理順序・branchは一致を要求。描画位相はLAN p95 50ms目標の測定仮説とし、pixel/完全同時描画を保証しない。100ms補正閾値や2秒外挿上限は実機検証後に固定する。

private notes/assetはrole認証、UI modeは権限と独立。QRはreadPublic参加が既定、control/readNotesは明示付与。phone私的原稿のHTTPS/WSSと証明書設定はUX上の重大リスクとしてPhase 3で検証する。BC名を秘密鍵代わりにしない。

正本: [session](../specs/session.md)、[speaker notes](../specs/speaker-notes.md)。
