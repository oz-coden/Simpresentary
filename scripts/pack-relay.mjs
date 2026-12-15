import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const out = "dist/relay";
await mkdir(out + "/public", { recursive: true });
await copyFile("LICENSE", out + "/LICENSE");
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
// Preserve the repo's exact tarball integrity without deploying other workspaces.
const { packages } = JSON.parse(await readFile("package-lock.json", "utf8"));
const entry = packages["node_modules/ws"];
if (entry.version !== ws || entry.dependencies || !entry.integrity) throw Error("relay.lock");
await writeFile(
  out + "/package-lock.json",
  JSON.stringify(
    {
      lockfileVersion: 3,
      requires: true,
      packages: { "": { dependencies: { ws } }, "node_modules/ws": entry },
    },
    null,
    2,
  ),
);
