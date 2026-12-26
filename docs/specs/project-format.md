# 資料の定義ファイルと時間規則

資料フォルダー直下の `project.simpresentary.json` が唯一の制作定義。UTF-8、重複キー不可、16 MiB まで。未知のフィールドはエラー。構造は [JSON Schema](project.schema.json)、具体例は [network](../../examples/network/project.simpresentary.json) を参照。

## 文字を右へ動かす例

最初に文字を表示し、「次へ」を押すと 500 ms かけて X 座標を 100 から 800 へ変える。

```json
{
  "projectId": "example",
  "commonNotes": "想定質問と回答",
  "scenes": [{
    "id": "first",
    "objects": [{"id":"label","kind":"text","x":100,"y":450,"text":"Hello"}],
    "steps": [{"animations":[
      {"target":"label","start":"click","durationMs":500,"to":{"x":800}}
    ]}],
    "notes": "右へ移動します。"
  }]
}
```

ルートの `commonNotes` は資料全体の共通ノート、各シーンの `notes` はシーンの原稿。どちらも任意の文字列で、各 100,000 文字まで。[Markdown の原文](../editor.md#文字と原稿の書き方)を保存する。

ID は英数字で始まる 80 字以内の英数字・ハイフン・アンダースコア。各コレクション内で一意にする。オブジェクト ID は Scene または共有レイヤーごとに独立する。camera は予約済み。

## 座標と描画順

- viewport は論理幅・高さ。省略時は 1600 × 900。画面に収まるように等比拡縮し、余白は投影範囲外。World にキャンバス端はなく、負座標も使用できる。camera の x、y は画面中央に置く World 座標。既定は論理画面中央、scale は 1。space が screen のルートは左上原点でカメラの影響を受けない。
- objects は配列順に描く。parent には同じ配列の group の ID を指定し、子は親の座標系に従う。深さは 32 まで。各ローカル原点を中心に正の scale、時計回りの rotation（度）、x、y の平行移動を適用する。opacity は 0〜1 で祖先の値と掛け合わせる。
- rect、ellipse、image は左上と width、height で指定する。rect の radius は角丸。image は asset で参照し、枠内に等比で収める。通常の line は points に 2 点以上の {x,y} を並べる。text は最初の行の縦中央を y に合わせ、改行ごとに 1.3 倍の行間隔を取る。align は left、center、right。fontId 省略時はシステムフォントを使うため環境差がある。明示したフォントが必要な文字を含まない場合は素材準備時にエラーとする。

### スタイルと共有レイヤー

- styles は ID 付きの塗り fill、線 stroke、strokeWidth、fontSize、fontId、weight、align の集合。オブジェクトの style で参照し、個別設定を優先する。色は #RRGGBB または #RRGGBBAA。
- layers は id、placement（back / front）、objects、任意の visible を持つ画面固定の共有レイヤー。Scene の layers 配列で {id,visible} を上書きできる。既定では表示する。

### 外部素材

- assets は id、path、mime、bytes、sha256 を持つ。素材本体は assets/ 以下に SHA-256 小文字 64 桁と拡張子で保存する。png、jpg、webp、静的 SVG、ttf、otf、woff2 に対応し、フォントは fontFamily も指定する。最大 1024 件、1 件 32 MiB、合計 256 MiB。利用許諾と必要な表示・同梱物は制作者が確認する。

## 時間規則

1. Scene の初期表示は Step 0。各 Step は任意の name と animations 配列を持つ。空の Step も 1 操作を消費する。notes は Scene ごとのプレーンテキスト。
2. 先頭の start は click、続きは with（直前の実開始時刻基準）または after（反復を含む直前の終了基準）。各基準に delayMs を加える。無限反復の直後の after はエラー。時刻は整数 ms で記述し内部で整数 μs に換算する。
3. target に対して durationMs で to の各属性へ補間する。Camera は x、y、scale に限定する。path で折れ線上の距離に従って x、y を制御できる。easing は linear、hold、ease-in、ease-out、ease-in-out または 0〜1 の制御点 4 数による cubic Bézier。同じ属性の期間重複を禁止する。長さ 0 の単発変更は即時確定する。
4. repeat は最初を含む回数（既定 1）または forever。通常は毎回始点から再生する。cloneEveryMs を指定すると template が true のルートまたはグループを期間中だけ描く。各個体の寿命は開始を含み終了を含まない。Step 内で各列の最大同時数を合計して 256 以下にする。network のパケットは寿命 2000 ms、間隔 400 ms。生成開始の 2000 ms 後には番号 1〜5 の 5 個が生存する。

### 前後に移動したときの表示

「次へ」は先行 Step の有限終値をすべて適用し、新しい位置を時刻 0 で始める。クローンと無限反復は Step を離れると消える。別 Scene に値を持ち越さない。

「戻る」は直前位置の有限演出の最終終了時刻（なければ 0）へ移り、同じ時刻の反復を再開する。先頭での「戻る」は無操作。

最後の「次へ」は有限演出を完了して終了表示のまま静止し、それ以降の「次へ」は無操作。「戻る」で直前位置に戻れる。

### 中間キーと視点

Animation の任意の `keyframes` は最大 1,024 個の `{atMs, to}`。各時刻は一周期の開始・終了を除く整数ミリ秒で、厳密な昇順に並べる。各キーには終点の `to` と同じプロパティをすべて指定する。区間ごとに同じ easing を適用し、経路の位置は一周期全体で補間する。反復と各クローンは同じキー列を使用する。

Scene の任意の `views` は `{name, x, y, scale}` の配列。名前はシーン内で一意。Studio でカメラ終点を再利用するための記録で、発表時の進行や描画に影響しない。

## 接続線

line には points または connection の一方を指定する。例えば次の定義では同じシーン内の routerA と routerB を曲線で結ぶ。

```json
{"id":"link1","kind":"line","connection":{"from":"routerA","to":"routerB","route":"curve","bend":60}}
```

- route は straight、elbow、curve。bend は折れ線の中央区間の水平移動量、曲線では始点から終点への法線方向の中央の変位。曲線は二次曲線を 32 分割して描く。
- fromPort、toPort は center、left、right、top、bottom。省略時は相手の中心方向の境界を使う。座標はグループとカメラの変換を反映してフレームごとに算出し、算出結果は保存しない。
- 接続線は最上位に置き、平行移動・回転・倍率を既定値にする。両端には同じオブジェクト一覧・同じ座標系にある異なる図を指定する。線とクローンおよびその子は指定できない。
