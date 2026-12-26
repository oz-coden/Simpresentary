# コードの構成とデータの流れ

Studio で作成した資料を PC が読み込み、シーン、ステップ、経過時間から表示内容を計算する。発表中は PC が進行を決め、各画面が役割に応じた情報を受け取る。

## 変更箇所を探す

|関心ごと|場所|担当する処理|
|---|---|---|
|資料の読み込み|[packages/project](../packages/project)|TypeBox で JSON の構造を検査し、ID、素材参照、グループ、時刻、同じ属性への同時書き込みを検証する|
|進行と補間|[packages/core](../packages/core)|操作から次の位置を、位置と経過時間から描画する図形を求める|
|画面と描画|[packages/browser](../packages/browser)|Studio、発表画面、HTML Handout の UI と Canvas 2D 描画を提供する|
|発表中の同期|[packages/session](../packages/session)|操作の順序と権限を検査し、画面ごとに配信内容を分ける|
|起動と入出力|[packages/tools](../packages/tools)|CLI、保存、ヘッドレス Chromium、編集・発表用ローカルサーバーを扱う|
|スマートフォン接続|[relay](../relay)|Remote の画面を配信し、PC との通信を中継する|

## Studio の編集

[画面の起点](../packages/browser/editor/app.mjs) が編集中の資料、選択範囲、再生位置を管理する。[一覧](../packages/browser/editor/navigation.mjs)、[プロパティ](../packages/browser/editor/properties.mjs)、[ファイル操作](../packages/browser/editor/files.mjs)、[発表と接続設定](../packages/browser/editor/presentation.mjs) はそれぞれ必要な状態と操作を受け取る。

[コマンドキュー](../packages/browser/editor/commands.mjs) は原稿の確定と保存・発表開始を順に処理する。検証に失敗した場合、その編集を前提にしていた保存や発表を取り消す。[変更の反映](specs/local-io.md#studio-の差分更新)では、変更のない枝を共有し、シーンや要素の一覧は ID で行を再利用する。原稿だけを変更したときはキャンバスと一覧を更新しない。

図形のプロパティと演出の設定は[入力欄の更新処理](../packages/browser/editor/panel.mjs)を共有する。同じ項目の入力欄を再利用し、編集の応答を受け取っても次の欄に入力中の値を保つ。キャンバス上の選択は[当たり判定と選択枠の計算](../packages/browser/editor/picking.mjs)を使う。

[図形操作](../packages/browser/editor/object-actions.mjs)はコピーした図形、ロック、非表示にする前の不透明度を資料ごとに管理する。[演出パネル](../packages/browser/editor/motion.mjs)は入力値を受け取り、[演出の編集処理](../packages/browser/editor/motion-edits.mjs)が対象ごとに選べる演出、キーフレーム、視点、クローンの設定を扱う。どちらも編集用のコピーに変更を加え、コマンドキューを通して確定する。

## 資料を開いてから描画するまで

1. Tools が [定義ファイルと素材](specs/local-io.md) を読み、Project が [資料の形式](specs/project-format.md) を検査する。編集の反映時には新しい定義を作る。起動済みの発表は開始時の定義を使い続ける。
2. Core の [`sequence`](../packages/core/src/sequence.ts) が「次へ」「戻る」の移動先を決める。位置に加えて、ステップ内の経過時間（マイクロ秒）と終了状態を管理する。
3. [`schedule` と `frameAt`](../packages/core/src/playback.ts) が、演出の開始・終了時刻と補間の始点を求め、先行ステップの有限演出の終値と現在時刻から表示を組み立てる。グループの変換は子に引き継ぎ、カメラの変換はキャンバス上の要素のルートにだけ適用する。画面固定の要素はカメラを動かしても移動しない。
4. Browser は素材のバイト数と SHA-256 を再検査して画像とフォントを読み込み、Canvas に描く。原稿や図形内の文字列を任意の HTML として実行しない。

[`stepTiming`](../packages/core/src/playback.ts) はステップの演出がすべて終わる時刻と、有限の演出だけが終わる時刻を区別する。無限に繰り返す演出がある場合も、「戻る」で使うのは有限の演出の終了時刻。Presenter と Audience は[表示時刻](../packages/session/projection.mjs)が変わる間だけ連続描画する。静止中も発表時計は独立して進み、位置や画面サイズの変更時には再描画する。

各シーンの再生計画には、ステップごとに有限演出が終わった対象の最終姿勢を記録する。描画時は対象ごとに直前の終値を二分探索し、現在のステップの演出だけを補間する。ループ中の姿勢やクローンは次のステップへ持ち越さない。このため、途中から再生しても直前の描画順には依存しない。

### Markdown と数式

[構文解析](../packages/browser/src/markup.ts)は見出し、表、強調、コード、数式を行と文字列のまとまりに分ける。[原稿表示](../packages/browser/src/notes.ts)はこの結果から DOM 要素を組み立てる。原稿の解析結果はスライド用のキャッシュに残さない。

スライドの[文字配置](../packages/browser/src/text-layout.ts)はテキストと[数式の画像](../packages/browser/src/formulas.ts)を計測し、描画と選択枠、差分描画に必要な範囲を計算する。数式から表示用の MathML を作る[処理](../packages/browser/src/math.ts)は原稿とスライドで共有する。

## Canvas の更新

Studio、Presenter、Audience、HTML Handout は、画面ごとに[直前の描画結果](../packages/browser/src/canvas.ts)を管理する。Core は毎回、指定された位置と時刻から表示内容を決める。CLI の画像出力は同じ[描画処理](../packages/browser/src/paint.ts)で全面を描く。

1. [変更範囲の計算](../packages/browser/src/damage.ts)では、描画順に形状、スタイル、座標変換、不透明度を比較する。移動前後の範囲を線幅と文字のはみ出しまで含めて囲む。見える部分に変更がなければ描画を省く。
2. 変更範囲と重なる要素を、作業用 Canvas に元の順序で描く。図形の縁のアンチエイリアスを保つため、描画後に変更範囲だけを画面に転写する。
3. 画面サイズや素材の変更、文字の範囲が未確定の場合、変更範囲が画面の 60% を超える場合は全面を描く。追加のメモリーを抑えるため、作業用 Canvas は 1,000 万画素までとする。

## 発表画面と HTML 配布

[ビルド](../scripts/build-browser.mjs) は画面ごとに HTML と JavaScript を生成する。[接続処理](../packages/browser/present/client.mjs) が時計・同期・再接続を管理する。

|画面|固有の処理|共通の処理|
|---|---|---|
|[Presenter](../packages/browser/present/presenter.mjs)|招待、復旧、プレビュー生成|Audience と描画、Remote と原稿表示・進行操作を共有|
|[Audience](../packages/browser/present/audience.mjs)|全画面表示、観客画面同士の同期確認|[描画と素材の準備](../packages/browser/present/display.mjs)|
|[Remote](../packages/browser/present/remote.mjs)|Relay 接続、点灯維持、プレビュー取得|[原稿と進行操作](../packages/browser/present/controls.mjs)|

[公開用の定義](../packages/core/src/visible.ts) は、表示される要素と必要な素材・フォントを選び、原稿やファイルパスを除く。Audience と Presenter がこの定義を受け取る。[HTML Handout](../packages/tools/src/handout.ts) は同じ定義から ID を振り直し、スタイルを要素に展開して素材を埋め込む。

### 発表サーバー

[発表サーバー](../packages/tools/present/server.mjs)が各処理を接続し、発表の開始と終了を管理する。

|役割|処理|
|---|---|
|[HTTP 配信](../packages/tools/present/http.mjs)|Presenter と Audience の画面と公開用素材を別々のオリジンから配信する|
|[WebSocket 接続](../packages/tools/present/sockets.mjs)|端末の接続、受信量の制限、送受信、切断を扱う|
|[接続資格](../packages/tools/present/access.mjs)|招待の発行と消費、再接続、失効、接続ごとの素材取得を管理する|
|[状態配信](../packages/tools/present/publication.mjs)|配信の時点を決め、役割別に送信内容を用意する|
|[端末ごとの同期](../packages/session/delivery.mjs)|初回同期、受信確認、原稿の参照、時計補正、再同期の状態を接続単位で管理する|

## スマートフォンで「次へ」を押したとき

Remote の操作は Relay 経由で PC に届く。PC の [`Authority`](../packages/session/authority.mjs) が受け付けた操作を順に処理し、位置を更新する。Presenter と Audience は PC の時刻を基準に次の配信まで描画を進める。Remote は現在の原稿と操作状態を受け取る。共通ノートは接続時に別送する。プレビューを許可した場合は、[PC が要求元を確認](../packages/tools/present/preview.mjs)し、[Presenter が観客用の描画定義から縮小画像を作る](../packages/browser/present/slide-preview.mjs)。

[画面ごとの配信内容](specs/session.md) · [接続と暗号化](specs/relay.md) · [設計判断](decisions/README.md)
