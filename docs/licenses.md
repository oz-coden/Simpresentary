# 配布物とライセンス

Simpresentary 本体は [MIT License](../LICENSE) で提供する。ソースや配布物を再配布するときは、該当する著作権表示と許諾文を残す。

## HTML Handout と Remote Relay

HTML Handout の再生用スクリプトと Relay の `public/present.js` には、本体と同梱ライブラリの表示がコメントとして入る。HTML のソースまたは JavaScript ファイル内で `Simpresentary` に続く `MIT License` を検索すると確認できる。

配布時はコメントを削除せず、生成されたファイルを使う。

Relay のサーバー側で別途インストールする ws のライセンスは、インストール先の `node_modules/ws/LICENSE` にある。

## 資料に含める素材

資料の文章・画像・フォントは各素材の利用条件を確認する。HTML には使用素材のデータが入る。クレジット表示が必要な素材は、閲覧者が読める位置に出典や許諾情報を記載する。発表者原稿は配布ファイルに含まれない。

## 依存関係の更新

[ビルド処理](../scripts/build-browser.mjs) は esbuild の出力ごとに寄与したパッケージを調べ、[表示生成処理](../scripts/notices.mjs) で名前・バージョン・ライセンス文を付ける。通常はインストール済みパッケージの LICENSE を読み込む。

更新時には追加の著作権表示、NOTICE、組み込まれた別の著作物の有無も確認する。

- fontkit と saxes は上流の [fontkit](https://github.com/foliojs/fontkit/blob/master/LICENSE) と [saxes](https://github.com/lddubeau/saxes/blob/master/LICENSE) の文面を [fontkit.txt](../licenses/fontkit.txt) と [saxes.txt](../licenses/saxes.txt) に収録している。
- dfa と brotli は npm 配布物の package.json と README にある MIT の指定と作者情報から許諾文を補う。brotli のデコーダーには Google の著作権表示と Apache License 2.0 も付ける。
- qrcode にはソースに記載された原作者の表示も含める。

`npm run build` の後、`npm run cli -- handout --project examples/network --out network.html` で配布用 HTML を作成し、`dist/relay/public/present.js` とあわせて表示内容を確認する。出力先は未使用のファイル名を指定する。
