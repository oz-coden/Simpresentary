import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const out = "dist/relay";
await mkdir(out + "/public", { recursive: true });
await copyFile("LICENSE", out + "/LICENSE");
for (const file of ["server.mjs", "start.mjs", "protocols.mjs"])
  await copyFile("relay/" + file, out + "/" + file);
await copyFile("packages/browser/dist/remote.html", out + "/public/index.html");
await copyFile("packages/browser/dist/remote.js", out + "/public/present.js");
await copyFile("packages/browser/present/style.css", out + "/public/style.css");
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
