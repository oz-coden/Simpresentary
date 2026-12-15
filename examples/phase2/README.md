# Phase 2 サンプル

通常のProject定義と製品APIだけで描画する。`project.simpresentary.json`は日本語のネットワーク図、rich text、結合文字/emoji、PNG/SVG、World図解とScreen HUD、Session無期限loop、Replace/Add/Multiply、cameraと条件分岐を含む。

```bash
npm run build
npm run preview
npm run setup:browser
npm run cli -- render --project examples/phase2 --time-us 750000 --out /tmp/network.png
npm run cli -- preview --project examples/phase2/reverse --port 4174
npm run cli -- preview --project examples/phase2/lifecycle --port 4175
```

統合サンプルはPlayで継続packetを確認し、Nextでcamera移動/強調、Retargetで途中の開始値capture、Branchで条件選択、Backで論理復元する。Reverseの前提を満たさない統合演出はInstantへfallbackし理由を出す。

`reverse`: Next→Playで1秒進めてStop clock→mode Reverse→Backで対応forward traceを逆sampleする。Custom選択時は有限template `return`を使う。Content pause中も表示overlayはSession Tで進む。Instantと論理hashは同じ。

`lifecycle`: Nextで生成・削除、Backで元のobject UIDを含む履歴復元。同じ定義IDを再利用しない生存管理を示す。State animation restore/restart、Session continueは製品テストの履歴fixtureでも比較する。

描画は通常bundleの`drawFrame`のみ。サンプル専用Runtime/Canvas処理はない。[生成PNG](../../docs/validation/phase2-captures/)と[検証報告](../../docs/validation/phase-2-report.md)を参照する。

fontはNoto Sans CJK JP/Color Emojiの**サンプル文字だけのsubset**。完全な日本語fontではなく、未収録文字は明示エラー。別文面ではproject assetに適切なfull/subset fontを追加する。出典hash・再生成条件は[provenance](font-provenance.json)、OFLは[license](FONT-LICENSE.txt)。`python3 scripts/create-phase2-sample.py`はFontTools 4.61.1、brotli 1.2.1、Pillowと対応OS source fontを必要とする開発用再生成で、通常checkoutはcommit済みbytesを使う。
