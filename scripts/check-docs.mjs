import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const pages = ["README.md", "AGENTS.md"];
for (const dir of ["docs", "docs/specs", "docs/decisions"])
  for (const name of readdirSync(dir)) if (name.endsWith(".md")) pages.push(join(dir, name));
for (const page of pages) {
  const markdown = readFileSync(page, "utf8");
  for (const [, path] of markdown.matchAll(/\]\(([^) #]+)(?:#[^)]*)?\)/g)) {
    if (!path.startsWith("https://") && !existsSync(join(dirname(page), path)))
      throw Error(page + " → " + path);
  }
}
console.log("Checked documentation links in " + pages.length + " files");
