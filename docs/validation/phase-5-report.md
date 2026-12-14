# Phase 5 GUI エディター実装評価

実装担当の評価は E01〜E12 を下表の範囲で通過。正式受入の判定は独立監査に委ねる。[前段の正式完了](https://github.com/oz-coden/Simpresentary/pull/4#issuecomment-7675468100) の main `2382e4f23e7d0c7dc39b68f9cfb34ecddbe3b74f`、tree `b73d20afca78aff392858f5f583cc180a04780af` から開始。実装・試験・作例は [90d03d2c](https://github.com/oz-coden/Simpresentary/commit/90d03d2c0bc0f6d81ffc6e6048dd4de29a720c5f)。提出 HEAD、tree、push / PR CI の最終結果は PR 本文に記録する。

[操作手順・実画面4枚](../editor.md) · [内部構成と再利用元](../development.md) · [機械可読結果](phase5/result.json) · [作例](../../examples/phase5/README.md) · [Phase 6](phase-6-handoff.md)

## 第1回独立監査後の差分

[第1回レビュー](https://github.com/oz-coden/Simpresentary/pull/5#pullrequestreview-6321188029) の対象は 70546ca0。E09・E10・E12 は独立再確認待ち。以下の初回実装評価と計測値は当時の記録として保存する。[追加回帰](../../tests/editor/recovery.test.mjs) は npm run test:editor で実行する。

- H01・H02 は欄ごとの下書きと確定した Project を分離。送信した入力だけを受理し、直前の変更を反映した欄から次の操作を構築する。プレビューは確定後の版に固定し、Capture でも照合する。
- M01・M02 は完全 Log の検証で次の配送境界を取得。再生用 Controller と復帰用 Controller を分け、再構築の前に停止する。時計と原稿を同じ Runtime から更新する。
- M03 は終了時に受付を閉じ、描画中の処理を待ち、発表サーバーの各起動境界で中止を確認する。Studio 用 Chromium のシグナル処理を Studio に集約する。過去の Windows CI の停止原因は確定していない。
- M04 は素材の準備失敗と復旧方法をダイアログ外に表示する。登録前デコードは行わない。L01 は Presenter から終了した状態を次の文書応答や再読込で反映する。

## 操作試験と判定基準

[ポインターと異常系](../../tests/editor/interactions.test.mjs)、[講義の制作](../../tests/editor/lesson.test.mjs)、[履歴・計測](../../tests/editor/budget.test.mjs) はビルド後に npm run test:editor で実行する。[正式発表](../../tests/author/studio.test.mjs) は既存の TLS 試験と同じ npm run test:author 内で実行する。使い捨ての Windows CI 以外では Windows のテスト CA 登録は行わない。

|ID|成功条件|確認内容・範囲|
|---|---|---|
|E01|同一 Project と ID Patch で GUI / CLI の意味が一致する|新規作成後、講義の図解と状態を通常 Patch で一括制作。両経路の hash が cee64c38… で一致。CLI 出力を GUI で編集し、再保存した分割版を CLI validate で検証。|
|E02|画面座標から選択・移動・変形できる|DPR 2、ポインター9段階の移動を Undo 1回で復元。回転、拡縮、パン、倍率、全体表示を実操作。|
|E03|ツリーと属性から同じ定義を操作する|Shift 追加、グループ化、親と子の選択、数値・文字・素材変更を確認。親変更はローカル値を維持し、描画順は兄弟内。|
|E04|合成可能な属性、キー、補間、時間方針を別々に編集できる|実画面で 250 ms キーを追加し ease-out、Multiply、Session、restart に変更。開始 Action の設定を確認。Add・Retarget の演算と復元は既存 Core 回帰を併用。|
|E05|World と Screen を区別し Camera と親変換を反映する|World、親倍率2、カメラ1.2の下で 48 論理 px の移動が子の20単位になる。focus 作成と start 後の観測、Screen 上の講義を確認。|
|E06|状態に next・分岐・イベント・Action を設定して到達する|独自変数の等値条件とイベント、entry 変更、別経路で同じ解答への合流を実行。状態選択では進行しない。|
|E07|原稿、素材、フォント、プリセットを通常定義に保持する|日本語の原稿、jp 参照、文字不足診断から対象へ移動、偽 PNG 拒否、正規 PNG 登録・配置、reveal と focus を確認。全フォントの字形保証はしない。|
|E08|ID・親子・参照を保って複製し、Undo 後の別編集で Redo を捨てる|グループの子を新 ID に付け替え、フォント ID を維持。文書 hash の復元と80操作上限を確認。コピーは同一文書内。|
|E09|保存失敗時に旧版と作業中の内容を保護する|単一・分割、日本語名、重複名、外部破損、別名退避、壊れた素材、再読込復旧、別タブ競合、認証なし拒否。プロセス終了からは最終保存版まで。|
|E10|経路と論理状態を再現し、表示演出と区別する|Next 2回、v3、T=1秒、Capture の hash・経路、Reverse 指定 Back 後の epoch=1。Log throughRoot と Snapshot で T=100 ms・C=0、論理 hash 一致。起点変更時は保存拒否。|
|E11|発表は開始版に固定し、原稿は本人用画面だけに投影する|GUI から Presenter・Audience・QR経由 TLS Remote を開いた。発表中に編集しても Back 後に元の原稿を確認。Audience の画素変化、DOM と観測フレームの原稿非混入を検査。既存の公開投影試験を併用。|
|E12|入力確定・履歴制限・OS 回帰を確認し負荷を測る|Chromium CDP の未確定入力中は hash 不変、日本語確定後に更新。Linux の結果は下記。Windows Server 2022 と Linux の CI は提出 SHA に対応する PR を参照。実機 IME は別途。|

## 講義サンプルと計測

[作成用の通常 Patch](../../tests/editor/lesson.mjs)を GUI で適用してから、見出しを変換入力し、原稿を書き、保存・再読込・部分修正・Undo / Redo・プレビュー・本番起動まで確認した。掲載画像は Playwright による実画面。動きの画像は保存後にキーと時間方針を変更した実験版。作例をそのまま開いたときの設定とは異なる。start / pop / answer の各 T=1秒に review.overlap が1件ある。対象は description と abbr の矩形で、掲載した開始・解答画面では実際の文字間に余白がある。文字の差し替え時は再確認する。

Linux x64、Node 24.24.0、固定 Chromium。GUI の入力変更から HTTP 往復・再描画処理終了までを DPR 2・20要素で24回測定。中央値18.3 ms、p95 34.1 ms。別試行の中央値は30.9 ms。ディスプレイ提示までの遅延は含まない。200要素・90操作の Node 単体は中央値6.73 ms、p95 12.73 ms。終了時 RSS 約255 MiB、JS heap 使用約76 MiB はテストプロセス全体の一点測定。上限や長時間安定性の保証には使わない。旧版の予算は直列化サイズで、JS ヒープ上のサイズとは異なる。

## 既存55条件

[第2回独立監査](https://github.com/oz-coden/Simpresentary/pull/4#pullrequestreview-6320554574)の判定と既存回帰を併用し、全55条件を維持と評価した。独立監査を再実施したものではない。Linux で npm run check（製品459件、型・境界・スキーマ・fixture・文書）、npm run example、npm run test:browser（33＋7件）、npm run test:session（61＋33件）を通過。計593件。規範5群104ケース・190項目、過去の独立試験、期待値は変更していない。

|条件|回帰根拠|
|---|---|
|[A01〜A11](phase-1-report.md)|Core の決定性、時間、履歴、参照検証、Snapshot / Log。Core 変更なし。|
|[B01〜B13](phase-2-report.md)|共通描画、カメラ、素材、評価と演出、固定ブラウザー試験。共通 renderer 変更なし。|
|[C01〜C16](phase-3-report.md)|session、投影、TLS、保存、Windows NTFS。CLI のチェックポイント処理だけを共有関数へ移し、正式発表経路も追加確認。|
|[D01〜D15](phase-4-report.md)|共通制作 API、IO、計画、Capture、一覧、発表、修正済みの UTF-8、ファイル名、経路衝突、画素上限の試験を維持。|

## 初回提出後の E09 追試

初回 HEAD 3830f2d9 では Linux は両ジョブ成功。Windows は push / PR とも GUI の先頭4件の後、E09 の区間で25分のジョブ上限に達した。初回ログから停止した命令は特定できない。ローカルで未完の HTTP 要求を残すと close が待機することを確認し、終了時の接続解放を明示した。テストではブラウザー、サーバー、一時ディレクトリの順に片付け、複数タブの前面を明示し、進捗と有限の待機時間を追加した。未完要求からの終了も回帰試験に含める。最終版の GUI は8件。初回と同じテスト群で Linux 合計594件となる。提出版の結果は PR 本文の CI 実行番号で確認する。
