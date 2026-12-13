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
