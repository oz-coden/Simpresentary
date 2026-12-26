import { appendFile, readFile, writeFile } from "node:fs/promises";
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

const [page, stage, controls] = await Promise.all(
  ["index", "stage", "controls"].map((name) =>
    readFile("packages/browser/present/" + name + ".html", "utf8"),
  ),
);
for (const role of ["audience", "presenter", "remote"]) {
  const content =
    role === "audience"
      ? stage
      : controls
          .replace(/<!--(presenter|remote)-->([\s\S]*?)<!--\/\1-->/g, (_, target, fragment) =>
            role === target ? fragment : "",
          )
          .replace("<!--stage-->", stage);
  const out = "packages/browser/dist/" + role;
  await writeFile(out + ".html", page.replace("<!--content-->", content));
  await build({
    entryPoints: ["packages/browser/present/" + role + ".mjs"],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    minify: role === "remote",
    outfile: out + ".js",
  });
}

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
