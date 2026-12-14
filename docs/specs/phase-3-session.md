# Session 実装契約 v1

[ADR-007](../decisions/007-session-authority.md) と [session](session.md) の具体化。Phase 2確定時の [停止・救済](../decisions/committed-rescue.md)、Snapshot 3、Log 3 を維持する。運用は [発表手順](../present.md) を参照。

## 単一の書き手

PC単独でもRelay接続時でも、PC内の Node プロセスだけが Runtime を更新する。入出力は tools/present、正規化・受付・投影は session、表示は browser/present に置く。Presenter は再接続可能なクライアント。表示タブに Runtime を生成しない。Presenter を閉じても時計は進む。PCの Node を終了すれば時計も停止する。

1. 25ms の起床要求と認証済み操作を Node のイベントループで直列化する。受信順に authority が単調時計の整数μsを読み、通常入力前に時刻までの予約を先に消化する。クライアントの時計をイベント時刻に採用しない。実行中の transaction に通信処理は割り込まない。
2. Runtime.sessionInfo は epoch、commitSeq、pause/hold、現在の原稿ID、予定境界の最小Tを観測する。新規writerや保存fieldはない。epoch/visit は advance 後に照合し、現在の rootSeq + 1 を正規 Core 入力に割り当てる。PCとRemoteで共通。先行操作や同時刻の自動遷移で visit が変われば後続要求を stale とする。時計だけの進行では拒否しない。
3. CatchUpDriver は1回32境界以内。正常 yield だけを次の起床で続ける。transaction 失敗時には成功prefix、確定T、target、失敗理由を保持してホストを停止する。復旧操作で保持した target まで再試行する。ホスト停止は未確定 target の取消。Content pause と区別する。
4. 通常進行中の Back は通常順。停止中・追い付き中・同時刻pending時の back / pause-content / emergency-stop だけに authority が atCommitted を付ける。確定Tの成功prefix後・同時刻pending前に原子的に実行する。成功時に未確定targetを取り消す。正常な追い付きからのBack/pauseでは確定Tからホスト時計を再始動する。障害停止は明示復旧が必要。緊急停止は時計停止、Gate解除、Content pause、自動進行保留を組み合わせる。失敗したrootはログに成功として残らない。
5. Ledger は端末ごとに最大128件の最終receiptと採番上限を維持する。コマンド単位の受付と実行は同一同期呼出しで完結する。UIでは送信中、実行済み、未受付・拒否、失敗、切断時の結果不明を区別する。操作を演出終了まで保留しない。

## 信頼境界と投影

|面|到達範囲|受け取るデータ|権限|
|---|---|---|---|
|Audience|専用loopback origin|公開scene、描画素材、表示anchor、公開semantic|表示・再同期|
|Presenter|別のloopback origin|公開描画、現在原稿、次候補、状態・診断、接続台数、招待|操作、時計、復旧、保存、招待、失効、終了|
|Remote|[外部 Relay](relay.md) への WSS|現在原稿、状態・分岐、経過・停止状態、結果|前後、分岐、pause/resume、緊急停止|

原稿は常に非公開で textContent 表示。原稿・visit・epoch の変更時のみスクロールを戻す。次状態は確定前に推測しない。Remote のプレビューは省き、表示用の画像・フォント・sceneを転送しない。全クライアントに private Snapshot / Log、guard、PRNG、変数一覧、予約、履歴を送らない。

Project v1 の object、asset、variable に任意の access（public / presenter）を追加した。従来の定義は変更せずコンパイルできる。従来object/assetは公開扱い。variableそのものは送信せず、presenter指定で公開propertyやpublic変数への直接代入も拒否する。公開側からの非公開親・path・素材・font・異なる分類の生成template参照を拒否。cameraは公開。表示情報は選択したキーから構築し、privateのobjectとそれに結び付くanimation、asset path、license等を除く。画像は参照される公開ID、フォントはtextのfallback候補となる公開フォントに限定する。発表時の公開 assetId 書換えは固定literalと列挙trackを使う。読み込む可能性のある画像を列挙できない動的なset-objectはSession開始時に拒否する。

表示内容自体、公開ラベル、公開IDや素材に原稿を複製しない。guardに応じた視覚変化から推測できる情報まで秘匿する情報流解析は提供しない。ツールのローカルファイル、Live Preview、復元ファイルは発表者専用に扱う。表示を隠すだけでは分類は変わらない。

## WSの契約

PC 表示面は HTTP/WS の 127.0.0.1 専用で /ws に接続する。Remote は [Relay 仕様](relay.md)の HTTPS/WSS と認証付き暗号を用いる。Host（port込み）と Origin の両方を検査する。クロスオリジンの許可なし。CSP、no-store、no-referrer、noopenerを設定する。静的UIと認証済み描画用 /media のみ。/media は各描画接続に一度だけ発行した Bearer を要求し、ユーザーのパスを解決しない。判定はサーバーのlistenerと発行記録から行い、希望roleの自己申告では昇格できない。

Session ID、招待、再接続用資格、接続ID、client ID はそれぞれ32バイトの暗号学的乱数をbase64url化する。PCとAudienceの起動券は600秒、Remoteは90秒。fragmentから取り出して履歴のURLを置換し、hello本文で提示する。招待の消費と権限付与は同期処理。再発行で同じroleの未使用券を無効化。再接続用資格は発行から8時間、roleごと最大8件。タブの sessionStorage に保存するのは再認証用資格だけ。原稿の永続保存、Cookie、認証の BroadcastChannel 配信は行わない。再接続で旧socketを失効させ、新しいconnectionを割り当てる。資格の盗難は本人との区別ができない。Remoteは全失効可能。セッション終了で全権限を消去する。

暗号化の内側またはローカル接続では一つのJSONテキストに一つのメッセージ。全メッセージに v=1、type、session、hello以外はconnection。クライアントからの未知field、重複キー、型違い、binary、余分なpayloadを拒否する。対象はこのリポジトリ内の組み合わせに限る。

|向き・type|追加fieldと意味|
|---|---|
|→ hello|role、token。初回券または既存資格を提示|
|← welcome|role、token、client、last、identity。描画端末にはsceneとmedia、Presenterにaudience URLと relay origin（未設定なら null）。identity は公開定義のSHA-256|
|← relay|設定済み Presenter のみ。online は PC の制御接続の状態|
|→ ready|素材検証・decode・FontFace準備完了。Remoteは原稿のみ|
|← snapshot / update|seq、state、digest。role投影の完全置換、digest は canonical(state) のSHA-256|
|→ ack / resync|ack は seq、digest。resync は引数なし。再送を待たず新しい全体投影を確定|
|→ command|id（端末ごとの正整数）、epoch、visit、op、choice。サーバー側でclientとconnectionを結合|
|← result|id、status。実行時に配信seq、論理rootならrootSeq・commitSeq・T（t）・atCommitted・display。失敗時はcode等|
|→ ping / ← pong|sent、pongはreceivedとreturnedも返す。受信端の現在時刻と合わせ4時刻|
|→ invite / revoke / save / finish|Presenter専用。新規QR、全Remote失効、保存、終了|
|← invite / paired / audience / notice / error|招待URL、ペアリング通知、新Audience URL、保存・失効通知、診断。招待はPresenter限定|

opは next / branch / back / pause-content / resume-content / emergency-stop と、PC限定の start / stop / recover / release。choice は branch の場合は宣言済み引数なし遷移event名、back は Instant / Reverse / custom:ID、それ以外は空文字。任意Core actionやtimeUs、atCommittedを受け付けない。release は hold-progression の held=false に正規化する。

結果は executed、failed、unaccepted、busy、stale、denied、gap、conflict、expired。過去128件以内の同一ID・同一要求には同一結果を返す。IDを別要求に使えばconflict、保持範囲外ならexpired。飛び番はgap。UIは応答前の多重押下を無効にする。送信直後に切れた場合も操作を自動でリトライしない。

## 同期・復旧と上限

- 25msごとの実時間進行と描画を分離する。通常は約350ms間隔、停止時は約1秒、操作・予定境界・参加時は直ちに投影する。論理commitSeq、rootSeq、投影seqを分離。1回の更新で複数の確定境界をまとめて送る。すべての論理境界はCoreのLogで検証できる。
- ready まで進んだ状態を単一イベントループで読み取り、同じ呼出しでsnapshotを送信バッファへ入れる。以後は連続したupdateを同じWebSocketで配送する。初回snapshotのack待ちでも後続updateを捨てない。巻戻ったT・epoch・同epoch内の古いvisit、重複seqを破棄し、欠番やhash不一致では操作と予測を止めresync。再接続は必ず再認証、現在の全体投影を採用。BroadcastChannelは同一SessionのAudience間の表示済みseqだけを伝え、遅れが続く場合の再同期要求に使う。
- 直近8回の低RTT標本から offset = ((received−sent)+(returned−now))/2 を推定。RTTは往復時間からサーバー処理時間を引く。100ms超の差で低RTTなら窓を更新する。authorityの整数TとCに対し、表示端末では最大2秒だけ外挿し、停止・追い付きでは凍結、Content pause ではCを固定する。非表示からの復帰で標本を捨てて再同期する。確定したinstanceとtemporalから temporalAt、resolveFrame、resolveDisplay、drawFrame を使用する。Backのpolicyを再選択しない。画面の予測値は論理hashやイベント順に影響しない。
- 1.5秒ごとのping。クライアント無応答判定7秒、サーバーは未認証5秒・認証後15秒。再接続待ちは400msから最大5秒。切断時は原稿と操作候補を消し、素材を解放する。終了4000、別接続4001、形式4002、認証や失効4003、予算4008では自動再接続しない。
- 受信64KiB、深さ4、64ノード。投影1MiB、送信滞留2MiB超で切断。毎秒100メッセージ、制御系20回まで。PC のローカル接続は1分あたり同一送信元・roleでupgrade試行60回、roleあたり16同時WS、HTTPサーバーごと40接続。再接続と実機の再読込を考慮した実装値。画面描画用素材は別HTTPで一括取得し、元バイトは既存の単体32MiB・合計256MiB以内。base64展開と一時メモリは別途必要。
- 保存時はNodeでSnapshotと完全Logを同じ確定地点から生成し、専用ディレクトリの一時ファイルに書いてrenameする。復元はRootReader、strict JSON、restore、replayLogLines、最終stateHashの一致を要求する。確認用Replayは外部接続前に終了し、発表中の書き手にはならない。

## 初回監査後の明確化

- result の rootSeq、commitSeq、t と atCommitted は root 自身が確定した時の値を保持する。後続の予約再開で変化する最新の commitSeq は状態投影で扱い、配信 seq と区別する。再送は同じ結果を新しい接続の envelope で返す。
- Presenter 投影の candidate は現時点の Next と引数なし分岐を対象とする。イベントごとに優先度と宣言順で現変数の guard を読む。単一なら到達先と任意の既定原稿の抜粋、複数なら候補を最大4件、候補なしなら「なし」を表示する。時刻、payload、handler、障害、未処理境界などに依存する場合は「未確定」。将来の原稿変更や自動遷移を確約しない。Audience と Remote には送らない。
- クライアント受信は最大 1 MiB、524288 node、深さ128で重複キーを拒否する。接続・role・準備段階と type ごとの field を検証する。digest と seq の飛びは Replica が再同期し、不正形式は同期不成立として切断する。notice の成功表示は saved、revoked だけ。pong は接続中の送信標本に一度だけ対応し、不正または古い時刻は補正に使用しない。
- Windows 環境の必須条件は [C16](windows-io.md) に従う。

## 公開投影の受理契約（第2回監査対応）

- Project v1 の projectId は表示用。先頭英数字、以降は英数字・ハイフン・下線の計1〜80文字。prototype と constructor も表示できる。collection のキーと参照は予約名を除く。event は点も許す。instance は o、a、visit は v と正の安全整数の正規表記。Session・connection・client・資格は専用の43文字、公開する接続一覧は6文字の短縮表記。
- welcome の identity は公開定義の canonical SHA-256。描画端末では一致後に定義の形、列挙値、予算、参照を検査し、全階層を凍結した定義と索引を同じ接続内だけで利用する。親は group、深さ32以下、space は根だけ。カメラは親のない world。pathBinding は点列を引き、画像とフォントは対応する公開素材を引く。実バイト・SVG・decode の検査は media 準備時にも行う。
- 公開定義の object は parentId も含める。公開 animation は描画周期に加えて targetId、fill、初期標本位置 captureUs、順序付き slots（property・composition・priority・初期位置の easing または null）と fixedKeys を含む。fixedKeys は track ごとに初期位置を除いた key 配列を並べた値の canonical SHA-256。未再生のキー値や private 定義を追加配布しない。Retarget の挿入時は直前の easing を引き継ぐ。送受とも同一ビルドを使用し、更新後はページを再読込する。
- snapshot と update は全件検査。生存 object・UID・親・base、animation の対象・有理数・C アンカー・寿命・解放 slot、実効 track の型、両端・単調性・固定部分を照合する。加算・乗算の寄与と合成後の絶対属性は区別する。完了配送待ちの端点を許し、完了済みの restore は生存一覧に含めない。Reverse は trace の投影とカーソル、Custom は source と対象、Presenter では対応する演出表示情報も検査する。完全 Snapshot の非公開情報や発生履歴は再構成しない。
- 意味検証が済んだ投影だけを Replica に渡す。古い順序は破棄し欠番・digest 不一致では再同期する。新状態を採用した場合だけ ACK する。形式・意味違反では操作と描画予測を止めて同期不成立を表示し、4010 で切断する。正常な資格が残っていれば再読込で再認証、素材準備、最新 snapshot の順に戻る。
- 招待・Host・Origin は URL の正規形を使用する。HTTPS の既定ポートは省略し、受信時のみ同じ宛先の明示 :443 も正規化する。設定した Relay origin、protocol、path、資格、Origin の照合は維持する。

## 公開描画の検証段階（第3回監査対応）

1. **構造**。上記の接続・role・予算と凍結済みの公開定義を前提に、全 snapshot/update の形と生存参照を検査する。公開 animation に初期 phaseUs・direction・rate、State scope かどうかの stateScope を含め、Core の初期標本から captureUs を照合する。旧版との混在を避けるためサーバー更新時には全画面を再読込する。
2. **局所値**。slot の initialHash は初期位置にある固定値の canonical SHA-256、キーがない場合は null。fixedKeys と合わせて通常の全キーを拘束する。Retarget では Runtime の capture 済み track 番号だけを昇順の captureSlots として投影する。未選択 track は released、選択済みも後から部分取消できる。対応する初期位置だけ値の置換・挿入を認め、型・寄与・easing は引き続き検査する。assetId の空文字はこの位置で Core の既定値として扱える。定義・明示 base・固定キーに空文字を指定することはできない。未知・非公開素材や font の画像利用は fallback の有無に関わらず拒否する。
3. **合成結果**。resolveFrame で base・実効 track・制約・親子・camera を解決する。Canvas が描く image・svg（visible かつ実効 opacity が非零）は共通の effectiveImageId で合成後の非空 assetId、次に object 定義の assetId を使う。どちらの kind も公開 image/* が必要。画像形式と SVG の安全性・readiness は既存の素材準備で別に確認する。Custom は論理 frame と、複製した view に resolveDisplay を適用した表示結果を検査する。
4. **相互整合**。現行 Reverse は遷移前に animation がなく State の数値 Replace を start する純粋遷移だけを扱う。復元先と trace の公開生存集合・UID・定義・親・base が一致し、targets は復元先の公開描画ノードと過不足なく対応する。camera は独立に照合する。非公開 object は除くため公開 animation や targets が空でもよい。trace は初期 temporal、1回・hold、公開分の必要時間が全体長以下、cursorUs は順方向経過と全体長の小さい方。復元先と開始端を Controller と同じ署名で比較し、逆再生の開始端を traceFrame で評価する。source.forward は公開 animation ごとに UID・定義・開始順と、実際の Back 直前の対象各 track の合成済み数値を保持する。camera は既存 source.camera を使う。これらを評価結果と照合する。非対応の正規遷移は従来通り authority が全体 Instant へ移す。

受信側は公開レコード間の矛盾を状態採用前に検出する。非公開の履歴・PRNG・予約、過去の capture の由来、非公開対象込みの適格性と全体長の確定は authority の責務。公開情報を一貫して別の正当な状態に置き換えた場合の真偽はこの照合や非署名 digest だけからは決まらない。Snapshot 3・Log 3 の検証範囲と保存形式は変更しない。

### Reverse の現在標本と表示予測

- 受信時は復元先、trace 先頭、Back 直前の端点に加え、公開時刻 T で実際に表示する標本を Replica 採用前に検査する。経過は整数の `T - effect.startT` で 0 以上 durationUs 未満。Reverse の標本位置は `cursorUs - 経過`。経過 0 では Back 直前の検査結果を使い、それ以外は同じ traceFrame で評価する。Content pause 中も表示演出は T に従う。
- 画像の要否はその標本の親を含む実効 visible と opacity で決める。両端で透明でも途中で描く場合がある。画像を描く標本では合成後の assetId または定義への fallback が公開画像を指す必要がある。欠落したら採用・ACK・原稿更新を行わない。
- 初回描画でも時計補正により受信時と表示位置が異なり得る。初回・再同期・後続の各描画で displayAt が返した同じフレームを使い、Canvas を変更する前に必要な画像が準備済みか確認する。未解決なら画素を保持し、操作と予測を停止して同期不成立・4010 とする。初回・再同期の描画失敗時は ACK しない。既に受理した正当な標本の ACK は将来の全予測位置の保証を含まない。予測値は論理状態に書き戻さない。

## 発表用 checkpoint の整合性

復元時に Snapshot と完全 Log の終端論理 hash を照合する。commitSeq は論理 hash の対象外。初期化と各 root が少なくとも1回ずつ commit するので、Log 起点で commitSeq > rootSeq、保存終端で commitSeq ≧ 完全再生の commitSeq を要求する。連続 advance が圧縮されるため上限や正確な元の回数は Log だけでは決められない。偽造検出・署名の機能は持たない。形式3のフィールドと Core の復元契約は維持する。
