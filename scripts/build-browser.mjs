import { appendFile } from "node:fs/promises";
import { build as bundle } from "esbuild";
import { notices } from "./notices.mjs";

async function build(options) {
  const { metafile } = await bundle({ ...options, metafile: true });
  const { inputs } = metafile.outputs[options.outfile];
  await appendFile(options.outfile, await notices(inputs));
}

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
