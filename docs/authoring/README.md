# AIと作るプレゼンテーション

分岐と再訪を伴う教材は[経路変更の作例](../../examples/phase6/README.md)を参照。生成コードを確認して手元で実行し、通常 Project に保存してから Studio や発表側で開く。

発表の最後に聴き手が答えられる問いを一つ決める。ここでは「A、B の順で並ぶキューに C を追加すると、次に取り出すのはどれか」。導入・操作・予想・答えを状態にし、同じ図を残して変化だけを見せる。

## まず動かす

[Windows 初期設定](../windows.md)または Linux で `npm ci --ignore-scripts` → `npm run build` を済ませる。以下はリポジトリ直下の PowerShell / bash 共通。作業場所には新しいディレクトリを使う。

```sh
mkdir work
node packages/tools/dist/cli.js init --out work/talk.json --title 日本語入門 --script はじめに --seed 7
node packages/tools/dist/cli.js validate --project work/talk.json --seed 7 --json
node packages/tools/dist/cli.js inspect --project work/talk.json --kind objects --id intro-title
node packages/tools/dist/cli.js render --project work/talk.json --seed 7 --out work/title.png
node packages/tools/dist/cli.js preview --project work/talk.json
```

Preview の URL は制作PCで開き、終了は Ctrl+C。単一の状態とタイトルだけでも発表できる。最小構造は `{"schemaVersion":1,"projectId":"talk","entryStateId":"a","states":[{"id":"a"}]}`。これは空画面なので、実制作には上の init か [動く例](../../examples/phase4/create.ts)を使う。seed は実行条件。各実行で同じ整数を渡す。

## 図と動作を設計する

- Object は絵の要素、State は操作を受け付ける状況。entry で操作しない既存 Object は残る。安定した英数字 ID を付ける。配列順はレイアウト順と限らない。描画順は order と ID で決まる。親 group の座標・clip・表示状態を子が引き継ぐ。
- カメラの中心・zoom・回転は World のみに作用する。固定する説明や見出しは Screen のルートに置く。背景を Screen の全面に置くと World を覆う。世界の背景は移動範囲を覆う大きさにする。
- Project v1 の正本は整数 μs。開始時からの Session T と一時停止や Back で変わる Content C を分ける。アニメーションは定義を置いた上で start する。繰り返す流れには Session、入場時に始める演出には State を使う。途中からつなぐときは `{op:"retarget",id:"pan"}`。Replace は Add/Multiply 前の値を捕捉する。詳細は [合成仕様](../specs/animation.md)。
- Next もイベント。transition は event、必要なら guard、target、actions を持つ。引数なし custom event は Remote の分岐候補になる。guard が未成立なら遷移しない。例の quiz は追加済みのときだけ選べる。
- 原稿は notes[].script に置き、state.notesRef で参照する。原稿や秘密を public の図・文字・素材名に書かない。object / asset / variable の access は public が既定。presenter 専用データは明示分類する。公開参照から private への依存は禁止。制作 PNG・診断・Preview はすべて私用。外部表示は正式 Audience に限定する。
- 素材は `assets/<sha256>.<拡張子>`。長さ、MIME、ハッシュ、文字収録範囲、利用条件を確認する。日本語サブセットに無い文字は `font.glyph`。init 時に `--font myfont.otf` で利用可能な単体フォントを指定するか、明示的に素材を追加する。

## TypeScript で組み立てる

Node 24 で外部ファイルを実行し、通常の JSON を一度生成する。実行する TS は自分が信頼するコードに限る。以下をリポジトリ直下の `make.ts` に置き、`node make.ts` で実行できる。

```ts
import {compileProject} from "@simpresentary/project"
import {minimal,initialize,saveProject} from "@simpresentary/tools"
const doc = minimal({id:"demo",title:"キューの仕組み",script:"まず図を見てください。"})
const {bundle} = await initialize(compileProject(doc),1)
await saveProject(bundle,"work/demo.json",true)
```

[Helper 一覧と型](../../packages/tools/src/helper.ts) は通常の定義を返す。node / rect / text / path / group / image / camera / screen は ObjectDefinition、key / track / animate はキー、Track、AnimationDefinition、state / transition / play / change は State、Transition、Action に対応する。note は原稿、project は検証した ProjectDocument を返す。us は非負安全整数、ms は非負整数を1000倍し再検査する。小数、負数、桁あふれは拒否する。ID は呼び出し側で決め、intro は接頭辞に -paper と -title を付ける。

`presets` で intro、arrow、reveal、focus、flow を確認できる。展開後に各 ID を直接編集できる。focus は camera という ID を参照する。reveal は開始前の opacity、flow は戻った先でも残す対象の生存を確認する。独自素材を使う生成器は親に素材を用意し、revision と saveProject を使う。完成した JSON は TS なしで動く。

## 制作と修正を追試する

```sh
mkdir work/before
mkdir work/after
node examples/phase4/create.ts work/draft.json --draft
node packages/tools/dist/cli.js inspect --project work/draft.json --kind paths --depth 5 --limit 12
node packages/tools/dist/cli.js batch --project work/draft.json --plan examples/phase4/plan.json --width 1280 --height 720 --out work/before
node packages/tools/dist/cli.js contact-sheet --manifest work/before/batch.json --rows 2 --out work/before
node packages/tools/dist/cli.js patch --project work/draft.json --patch examples/phase4/fix.json --dry-run
node packages/tools/dist/cli.js patch --project work/draft.json --patch examples/phase4/fix.json --out work/final.json
node packages/tools/dist/cli.js validate --project work/final.json
node packages/tools/dist/cli.js review --project work/final.json --plan examples/phase4/plan.json
node packages/tools/dist/cli.js batch --project work/final.json --plan examples/phase4/plan.json --width 1280 --height 720 --out work/after
node packages/tools/dist/cli.js contact-sheet --manifest work/after/batch.json --rows 2 --out work/after
npm run present -- --project work/final.json
```

[計画](../../examples/phase4/plan.json)の steps は指定経路の先頭から実行する操作数。add と pan は同じ入力で時刻だけが違う。answer と pop は異なる訪問。back は Custom の途中。Back は以前の状態を復元し、Session は原則 continue、他 scope は原則 restore。選択した restart 等の上書きと所有者の生存も効く。完全な保存地点への復旧と区別する。

一覧で読み順、焦点、余白、色、遷移の飛びを確認し、問題箇所は元 PNG で読む。例では caption の幅、カメラの移動量、Back 演出の対象、出入口の矢印を [7操作](../../examples/phase4/fix.json)で直す。自分の発表では inspect の projectHash を baseHash にし、対象の定義全体を set する。dry-run と適用後の afterHash が一致すること、未検査の分岐・途中時刻を残していないかを確認する。診断がゼロでも内容の正しさは保証されない。

[正式発表](../present.md)では「観客画面を開く」→「発表開始」。Next で C を追加し、任意で quiz を選ぶ。次へ進めてから戻り、原稿と図を確認する。Remote には[Relay の設定](../relay.md)が必要。Presenter URL、QR、checkpoint は共有しない。編集した版は新しい Session として起動する。

詳細は [CLI](../cli.md)、[Schema](../specs/project.schema.json)、[制作仕様](../specs/authoring.md) の順で必要な箇所だけを参照する。

## GUI での部分修正

[Studio](../editor.md) で生成した通常 Project または分割 manifest を開き、対象 ID の属性・原稿・動きを編集する。新しい版を保存後、CLI の inspect で hash を再取得し、同じ条件で validate と経路別の画像比較を行う。旧版の Patch を hash だけ差し替えて適用しない。
