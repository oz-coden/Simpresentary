# Phase 0 ソース検証

このdirectoryは既存挙動を調べる研究用probeであり、Simpresentary製品の実装・性能benchmark・上流の全test suiteではない。

## 再実行

Node 24.22.3で実行した。`--experimental-transform-types` が必要。依存packageのinstallは不要。

1. [source manifest](../../docs/research/source-manifest.json) の固定commitからSimpludify/Scenistryのdownloaded一覧を取得する。一般には固定SHAへcheckoutした完全cloneでもよい。
2. 親directoryに `Simpludify/` と `Scenistry/` を配置する。sourceを編集しない。
3. Simpresentary rootで次を実行する。

```bash
node --experimental-transform-types experiments/phase-0/source-probes.mjs /path/to/research-source
python3 tools/check_docs.py
```

probeは取得対象221blobのGit SHAを照合し、Simpludify Coreだけを一時directoryへcopy、拡張子なしrelative importを.tsへ適応してNodeで読む。copyはfinallyで削除する。Scenistryのtimeline/layer-treeはtype-only importを除去できるため元fileを直接importする。挙動・計算式は変更しない。

結果は [results.json](results.json)。25 assertionsと9 check groups（うち2groupはhash検査）を通過した。source integrityは各fileごとのassertを別集計し、25には含めない。再実行結果は同じだった。

## 限界

Vitest/Ajv/TypeBox/React等をinstallして上流suiteを動かした結果ではない。ブラウザ描画、文字品質、実LAN同期、Android/iOS、packaging、提案した連続時間/履歴/通信の新契約は検証していない。これらは [検証報告](../../docs/validation/phase-0-report.md) と [roadmap](../../docs/roadmap.md) の後続条件に従う。
