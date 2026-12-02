# Phase 0 調査・設計報告

## 到達点

Simpresentaryの理念、推奨アーキテクチャ、16領域の仕様、8件のADR、開発ロードマップ、18統合検証シナリオを策定した。すべて設計レビュー対象であり、製品コードや完成sampleの実装、後続実装の自動承認を含まない。要求対応は [一覧](requirements-matrix.md)。

## 調査対象

|repo|default branch|固定SHA|取得textファイル|
|---|---|---|---|
|Simpresentary|main|aa1364546e4644b55bfa58fc9757adfa6cdcaaf1|1（既存README）|
|Simpludify|main|805bfd1e653d375c257d85421366d36045a77cce|136|
|Scenistry|main|59c3d3c237dc1ecc824952595b5203fee2d87294|85|

GitHubのrepo/default branch metadataと再帰treeを取得（truncated=false）、固定SHAでfileを読み、222件すべてでGit blob SHAが一致した。対象/URL/blob SHAは [source manifest](../research/source-manifest.json)。調査元remoteに書込操作は行っていない。実験は一時copyのみで実行し、実験後もoriginalの再hash一致を確認した。

既存SimpresentaryにはREADMEと初期commitが存在し、初期化commitを追加する必要はなかった。READMEの初期リンクは未作成docsを参照していたため、今回の索引へ更新した。作業反映先は更新された方針に基づきmainとする。

## 主な知見

SimpludifyはCore/Host、固定境界、Action入力、名前付きPRNG、lifetime、RendererPort、SDK配布/consumerテストを持つ。ただしReplayは新品Engine/単一Scene、snapshotは一部状態の診断であり完全復元APIではない。固定runnerは超過時刻を捨てる。

ScenistryはTypeBox/Static/Ajv、直接frame評価、Bézier、loop/phase/reverse/alternate/gap、親子行列、center camera、World/Screen、Canvas rich text、ID Patch、React編集、履歴、外部hash assets、静止画/有限サンプルreviewを持つ。動画の有限Scene・frame境界を連続発表へ無改修で使えない。cameraのx/y規約はSimpludifyと異なる。

各関数・型・test・依存の対応は [Simpludify](../research/simpludify.md) と [Scenistry](../research/scenistry.md)。公開APIの有無はpackage exports/indexも確認した。sourceを読んだ範囲と全機能の動作保証を混同しない。

## 再利用と新規設計

小単位で行列、補間、文字layout/paint、SVG allowlist、安全IO、hash bundle、ID編集、視覚検査を移植/改修候補とする。固定stepとPRNGは意味の変更とrestoreを追加する。ECS/game Host/有限動画pipeline全体への直接依存は推奨しない。共通lib抽出は必須にしない。

state/visit/history、Content時計、完全snapshot/replay/seek、notes selector、role投影、session/protocol、capture/export planは新規設計。所有者作成コードの利用・移植許可は明示されており、Scenistryのlicenseファイル不存在はblockerではない。第三者依存・フォント・素材の条件は別。SimpresentaryのMIT採用は正式決定待ち。

## 推奨アーキテクチャと判断

ホスト非依存Core、project検証/compile、browser描画、session、Node tools、studioの六単位を段階導入する。animation/protocol/notesは論理責務として分け、最初から独立npm packageへしない。flat state graph + declarative reducer、整数μsのSession/Content mapping、直接animation評価+必要時固定tickを推奨。

backは前visitの離脱直前snapshotを復元し、Session時刻/seqを保つ。経路差は許容しcaptureで特定する。遷移は論理即commit、視覚retarget、明示gateはbusy拒否。priority/startOrdinalとbase/captured値分離を推奨。これらの操作感は要レビュー。

Canvas 2D + semantic DOM、TypeScript/ESM/npm workspace、React/Vite、TypeBox/Ajv、Node test/Playwright/Biomeを推奨する。Node 24系候補、依存の実際の版はPhase 1で互換性とlicenseを確認してlockする。単一authority、LANはWS、BCは同PC公開投影限定。notes/秘密はroleごとに送信データを分ける。HTML単独とserver依存phone同期、PDF capture listを区別する。

## 実施した検証

- 固定SHAから取得した222text blobの整合性照合（うち221は調査元）。
- [source-probes](../../experiments/phase-0/source-probes.mjs) をNode v24.22.3で実行。25 assertions、9 check groups通過（うち2件はsource integrity）。結果は [results.json](../../experiments/phase-0/results.json)。
- Simpludify: 30/60/144Hzで各600tick/x=600、超過0.85秒の破棄、stream独立、単一Scene Replay制限、snapshot復元境界、イベント登録順。
- Scenistry: finite loop/gap/reverse/alternate/phase、逆順の直接sample、Bézier端点/中点、camera World/Screen、行列roundtrip。
- 実験でSimpludifyの拡張子なしimportだけを一時copyで.tsへ調整し、Nodeのexperimental TS transformで実行。既存repoや製品runtimeを書き換えた検証ではない。
- [check_docs.py](../../tools/check_docs.py) で必須文書・local link・JSON・code fence・source metadata/resultを確認。最終件数は [document-check-results.json](document-check-results.json) を正本とする。
- 文書を横断レビューし、clock単位、back位相、event順、rootSeq/CommitSeq、公開/private、依存方向、ADRと受け入れ条件の整合を確認した。

## 未実施・限界

上流の全unit/型/CI/browser suite、npm install/build/pack/レジストリ公開確認、実Canvas描画、font layout・SVG decoder・視覚golden、Android/iOS接続、LAN/TLS/clock精度、性能/長時間memory、ZIP攻撃fixture、提案Core/protocolの実装は未実施。依存packageの全license審査も未実施。限定source probesをこれらの代替とはしない。

schema生成コードは確認したが、Scenistryの生成schema全量の再生成checkは実行していない。source-probesは既存挙動の根拠であり、提案した連続時間、history、role同期が実装可能と実証済みという意味ではない。

## 技術リスクと次条件

1. 完全snapshotとhistory mappingに漏れがあるとreplay/back/reconnectが破綻する。Phase 1でqueue/PRNG/instanceを含むfixtureを固定する。
2. finite loop+phase、速度符号、priority/retargetは境界規約と操作感の選好。ADR-004と期待値tableをレビューする。
3. Canvas文字/font/Intl/OS差でpixel一致を一般保証できない。固定環境goldenと意味/幾何検査を併用する。
4. phone private接続はTLS信頼とbrowser/local NW制限がUX上のリスク。Phase 3で実機接続とfallbackを確認する。
5. notes削除だけでは秘密branch/metadata/assetが漏れる。公開型からのprojection生成とcanary検査を行う。
6. 公開license、初期browser/Node範囲、性能予算と同期閾値を確定する。任意code、WebRTC、共同編集等は初期非採用のまま別レビューにする。

Phase 1へ進む条件は、重大ADRの採否記録、初期scope/受け入れfixture合意、公開license方針の整理、後続実装の明示承認である。license正式採用は公開・配布前に必須、内部Core実装の着手を技術的に妨げる条件とは分ける。

## GitHub反映

対象: [oz-coden/Simpresentary main](https://github.com/oz-coden/Simpresentary/tree/main)。初回成果物コミット [1b87fbca997b8d946c51c3b1ee303fdbe24d5c06](https://github.com/oz-coden/Simpresentary/commit/1b87fbca997b8d946c51c3b1ee303fdbe24d5c06) をmainへ反映し、43ファイルのblob SHAとローカルtree SHAの一致を確認した。結果は [publishing.json](publishing.json)。この記録を追加する後続コミットは自己参照を避けて別にし、最終HEADも反映後に照合する。main更新はforce=false、expected SHA付きで行う。
