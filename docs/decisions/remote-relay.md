# ADR-007 追補　Remote の外向き接続

Status: Accepted

[単一 authority](007-session-authority.md) と role 別投影を維持する。会場の端末間隔離、PC の着信規則、端末への独自 CA 配布を前提にすると、場所や端末の変更ごとに個別の準備が必要となる。Remote の接続経路を、公開 CA の HTTPS/WSS を備えた個人管理の Relay に統一する。LAN 用リスナーと証明書指定は廃止する。

- Presenter と Audience は別の loopback origin を使う。PC の Node だけが時刻・進行・履歴・認可を決定する。Relay への接続は非同期で、失敗時もローカル発表を継続できる。
- Relay は配信 UI と一時的な接続対応だけを持つ。制御接続で参加を通知し、端末ごとに PC が別の WSS を開く。個人利用での接続数増加を許容し、低速端末の送信待ちや切断を他端末から分離する。
- TLS 終端で原稿や再接続資格を平文にしないため、QR または再接続資格を使う認証付き暗号を重ねる。UI 配信元の管理者とコード更新は信頼対象に残る。
- 外部通信不能時は PC 単独で進める。Remote にはインターネット接続が必要になる。Relay 再起動を越えた認証や重複排除は PC が担当する。永続 DB と共同書き込みは不要。

[通信仕様](../specs/relay.md) · [設置手順](../relay.md) · [運用検収](../validation/phase-6-device.md)
