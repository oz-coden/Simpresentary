# 発表原稿

## データと選択（推奨）

notesは独立entityでid、script、supplement、instructions、language、任意の非公開tagsを持つ。Markdownは安全なsubsetのみ、HTML/外部fetchを許容しない。表示formatや大きさは端末設定であり、原稿本文に埋め込まない。

stateのnotesRefがentry actionより前に適用する既定selectorになる。notesRef省略はkeep、明示nullは原稿なし。`set-notes` actionで独立に差替え、`keep`指定で遷移後も維持できる。有限animationのcompleteや任意の非遷移eventからも選択を変更できる。notesのみ変えるstate/視覚だけ変えてnotes維持のどちらも可能。原稿に絶対再生時刻やpage番号を必須にしない。

選択状態はnoteId、段落anchor?、明示的な読み位置?、revision、epoch/visitを持つ。自動scroll速度や個人font sizeはlocal preference。全端末でscroll pixelまで同期しない。読み位置共有を有効にする場合は段落ID/文字anchorをtyped commandで更新する。

「次の原稿」は到達先を一つに断定しない。現在variablesでguard確定可能なedgeならその候補を表示し、interaction/未確定条件なら候補listか未確定表示にする。preview計算はcloneで行い、実runtimeのentry/乱数/外部effectを実行しない。

## 表示と権限

Audienceは公開contentのみ。Presenterはcontent+notes+次候補+Session経過時間、Teleprompterはnotes中心、Controllerは操作中心、Monitorはstatus中心。modeはdevice種類に固定せず、phoneのPresenter/Teleprompterにcontroller操作を組み合わせられる。

modeをPresenterに変えたことを権限昇格とみなさない。readNotes capabilityがなければnotes API/snapshot/log/assetへのアクセスを拒否。Audience向けprojectからnotes本文・ref・private metadataをcompile時に除き、WSにも送らない。詳しくは [session](session.md) と [security](security.md)。

Presenterのmirror/画面共有は人間の運用であり、ブラウザが物理ディスプレイを誤接続しないことまでは保証しない。Audience専用URLは起動時からnotesデータを持たず、private roleの画面には明確なmode表示を付ける。

## 受け入れ条件

同じstateでeventにより原稿変更、notes-only state、visual-only update、branchの次候補、複数notes端末のrevision同期を検証。Audienceのnetwork/HTML/JS/ZIP/snapshot/cacheに原稿canaryが存在しない。role降格時はprivate購読とcacheを破棄する。DOM表示にはtext/safe Markdownを使用し注入を検査する。
