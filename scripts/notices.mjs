import { readFile } from "node:fs/promises";

const read = (path) => readFile(path, "utf8");

// Some npm tarballs omit the license file. Pin exceptions to the versions reviewed.
const overrides = {
  "fontkit@2.0.4": "licenses/fontkit.txt",
  "saxes@6.0.0": "licenses/saxes.txt",
  "qrcode@1.5.4": "node_modules/qrcode/license",
  "dijkstrajs@1.0.3": "node_modules/dijkstrajs/LICENSE.md",
  "@sinclair/typebox@0.34.52": "node_modules/@sinclair/typebox/license",
};

export async function notices(inputs) {
  const project = await read("LICENSE");
  const sections = [`Simpresentary\n${project}`];
  const roots = new Set();
  for (const [file, { bytesInOutput }] of Object.entries(inputs)) {
    if (!bytesInOutput) continue;
    const root = file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1];
    if (root) roots.add(root);
  }
  if (!roots.size) throw Error("No browser dependencies found");
  for (const root of [...roots].sort()) {
    const { name, version, license } = JSON.parse(await read(`${root}/package.json`));
    const id = `${name}@${version}`;
    let terms;
    if (id === "dfa@1.2.0" || id === "brotli@1.3.3") {
      if (license !== "MIT") throw Error(id);
      terms = project.replace("2026 oz-coden", "Devon Govett");
      if (name === "brotli") {
        terms += "\nDecoder: Copyright 2013 Google Inc. All Rights Reserved.\nApache License 2.0\n";
        terms += await read("node_modules/@swc/helpers/LICENSE");
      }
    } else {
      terms = await read(overrides[id] ?? `${root}/LICENSE`);
    }
    if (name === "qrcode")
      terms += "\nCopyright (c) 2009 Kazuhiko Arase\nCopyright (c) 2011 Ryan Day";
    if (!terms.trim()) throw Error(`Empty license for ${id}`);
    sections.push(`${id} (${license})\n${terms}`);
  }
  const text = sections.join("\n").replaceAll("\r\n", "\n");
  if (/\*\/|<\/script/i.test(text)) throw Error("Unsafe license comment");
  return `\n/*!\n${text}\n*/\n`;
}
