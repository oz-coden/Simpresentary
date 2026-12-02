# ADR-005: Canvas 2D と意味的 DOM

Status: Proposed / 要レビュー

候補はCanvas 2D、DOM/CSS、SVG、PixiJS/WebGL、hybrid。詳細比較は [renderer](../specs/renderer.md)。

CanvasはScenistryの文字layout・SVG/image・group/camera・静止画・review経路を活用できる。DOMは複雑layoutとnative interactionに強いが図の直接時刻評価/画像出力と二重化する。SVGはvectorに強く、大量DOM nodeやfont組版の検証が必要。Pixiは多数spriteに有力だが既存Hostはgame Sceneに結合する。

推奨はCanvasを基本表示、DOMをUI・公開semantic/keyboard補助に使用。数式/コードは事前compile、表/グラフはprimitiveへ展開する。renderer交換は能力profile/ResolvedFrame契約で行い、unsupportedは診断。交換先で全pixel一致を求めない。

日本語font、rich text、禁則、静止画とlive一致、読み上げ、低性能phoneを実装検証する。大量path/objectsで性能不足を測定した場合はPixi/WebGLを再検討する。再利用性だけでCanvas性能を保証しない。
