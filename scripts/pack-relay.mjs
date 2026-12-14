import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const out = "dist/relay";
await mkdir(out + "/public", { recursive: true });
for (const file of ["server.mjs", "start.mjs"]) await copyFile("relay/" + file, out + "/" + file);
for (const file of ["present/index.html", "present/style.css", "dist/present.js"])
  await copyFile("packages/browser/" + file, out + "/public/" + file.split("/")[1]);
const {
  dependencies: { ws },
} = JSON.parse(await readFile("package.json", "utf8"));
await writeFile(
  out + "/package.json",
  JSON.stringify(
    { private: true, type: "module", scripts: { start: "node start.mjs" }, dependencies: { ws } },
    null,
    2,
  ),
);
