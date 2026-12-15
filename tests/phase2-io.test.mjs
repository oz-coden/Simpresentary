import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { validateSvg } from "../packages/browser/dist/index.js";
import { compileProject } from "../packages/project/dist/index.js";
import { bytesHash, loadAssets, loadDirectory, rootReader } from "../packages/tools/dist/index.js";

async function temp(fn) {
  const path = await mkdtemp(join(tmpdir(), "simpresentary-io-"));
  try {
    return await fn(path);
  } finally {
    await rm(path, { recursive: true, force: true });
  }
}
test("B07 rootReader rejects traversal, symlink components and hard links", () =>
  temp(async (root) => {
    await mkdir(join(root, "assets"));
    await writeFile(join(root, "assets", "file"), "safe");
    await symlink("file", join(root, "assets", "symbolic"));
    await link(join(root, "assets", "file"), join(root, "assets", "hard"));
    const reader = rootReader(root);
    for (const path of [
      "../etc/passwd",
      "/etc/passwd",
      "assets//file",
      "assets/./file",
      "assets\\file",
      "https://example.com/x",
      "assets/symbolic",
      "assets/hard",
    ])
      await assert.rejects(reader.read(path));
    await assert.rejects(reader.read("assets/file"));
  }));
test("B07 child rejects symlink to outside root and byte overflow", () =>
  temp(async (parent) => {
    const root = join(parent, "root");
    await mkdir(root);
    await mkdir(join(parent, "outside"));
    await writeFile(join(parent, "outside", "secret"), "secret");
    await symlink(join(parent, "outside"), join(root, "assets"), "junction");
    const reader = rootReader(root);
    await assert.rejects(reader.read("assets/secret"));
    await writeFile(join(root, "large"), "12345");
    await assert.rejects(reader.read("large", 4), (e) => e.code === "io.budget");
  }));
const unsafeSvg = [
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>',
  '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg"/>',
  '<?unsafe x?><svg xmlns="http://www.w3.org/2000/svg"/>',
  '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.com/x"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg"><path fill="url(https://example.com/x)"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg"><path fill="u&#114;l(https://example.com/x)"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg"><path style="fill:red"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg"><path fill="url(\\65vil)"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg"><g></svg>',
];
for (const [i, svg] of unsafeSvg.entries())
  test("B07 unsafe SVG " + i, () => assert.throws(() => validateSvg(svg)));
test("B07 safe SVG gradients and local clips are allowed", () =>
  assert.doesNotThrow(() =>
    validateSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><defs><linearGradient id="a"><stop offset="0" stop-color="#ffffff"/></linearGradient><clipPath id="b"><rect width="20" height="20"/></clipPath></defs><rect width="20" height="20" fill="url(#a)" clip-path="url(#b)"/></svg>',
    ),
  ));
for (const mutation of ["bytes", "hash", "mime", "corrupt-font"])
  test("B07 actual asset verification " + mutation, () =>
    temp(async (root) => {
      const bytes =
          mutation === "corrupt-font"
            ? Buffer.from([0, 1, 0, 0, 1, 2, 3, 4])
            : Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>'),
        hash = bytesHash(bytes);
      const suffix = mutation === "corrupt-font" ? ".ttf" : mutation === "mime" ? ".png" : ".svg";
      await mkdir(join(root, "assets"));
      await writeFile(join(root, "assets", hash + suffix), bytes);
      const a = {
        id: "asset",
        path: "assets/" + hash + suffix,
        sha256: hash,
        bytes: bytes.length,
        mime: mutation === "corrupt-font" ? "font/ttf" : "image/svg+xml",
        fontFamily: "Sample",
      };
      if (mutation === "bytes") a.bytes++;
      if (mutation === "hash") {
        a.sha256 = "0".repeat(64);
        a.path = "assets/" + a.sha256 + suffix;
        await writeFile(join(root, a.path), bytes);
      }
      if (mutation === "mime") a.mime = "image/png";
      const project = compileProject({
        schemaVersion: 1,
        projectId: "bad",
        entryStateId: "a",
        states: [{ id: "a" }],
        assets: [a],
      });
      const reader = rootReader(root);
      await assert.rejects(loadAssets(project, reader));
    }),
  );
test("B07 a single project accepts 16 MiB including whitespace and rejects one extra byte", () =>
  temp(async (root) => {
    const doc = { schemaVersion: 1, projectId: "large", entryStateId: "a", states: [{ id: "a" }] };
    const file = join(root, "project.simpresentary.json");
    const body = JSON.stringify(doc).padEnd(16 * 1024 * 1024);
    await writeFile(file, body);
    assert.equal((await loadDirectory(root)).project.hash, compileProject(doc).hash);
    await writeFile(file, body + " ");
    await assert.rejects(loadDirectory(root), { code: "io.budget" });
  }));
test("B07 missing resources are diagnosed before capture", () =>
  temp(async (root) => {
    await writeFile(
      join(root, "project.simpresentary.json"),
      JSON.stringify({
        schemaVersion: 1,
        projectId: "missing",
        entryStateId: "a",
        states: [{ id: "a" }],
        assets: [
          {
            id: "a",
            path: "assets/" + "0".repeat(64) + ".png",
            sha256: "0".repeat(64),
            bytes: 1,
            mime: "image/png",
          },
        ],
      }),
    );
    await assert.rejects(loadDirectory(root));
  }));
test("B07 sample fonts and assets pass byte/cmap verification", async () => {
  const bundle = await loadDirectory(
    fileURLToPath(new URL("../examples/phase2/", import.meta.url)),
  );
  assert.equal(bundle.packets.length, 4);
  assert.ok(bundle.packets.find((p) => p.id === "jp").glyphs.includes("日".codePointAt(0)));
  assert.ok(bundle.packets.find((p) => p.id === "emoji").glyphs.includes(0x1f600));
});
