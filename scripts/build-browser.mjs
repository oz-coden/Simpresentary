import { build } from "esbuild";

await build({
  entryPoints: ["packages/browser/src/page.ts"],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  outfile: "packages/browser/dist/page.bundle.js",
  sourcemap: true,
});

await build({
  entryPoints: ["packages/browser/present/app.mjs"],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  outfile: "packages/browser/dist/present.js",
});

await build({
  entryPoints: ["packages/browser/editor/app.mjs"],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  outfile: "packages/browser/dist/editor.js",
});

await build({
  entryPoints: ["packages/browser/handout/player.mjs"],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  outfile: "packages/browser/dist/handout.js",
});
