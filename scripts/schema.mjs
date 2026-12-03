import { readFileSync, writeFileSync } from "node:fs";
import { projectSchema } from "../packages/project/dist/index.js";

const path = new URL("../docs/specs/project.schema.json", import.meta.url);
const content = `${JSON.stringify(projectSchema, null, 2)}\n`;
if (process.argv.includes("--check")) {
  if (readFileSync(path, "utf8") !== content)
    throw new Error("Schema differs: run node scripts/schema.mjs");
  console.log("TypeBox/schema: byte一致");
} else writeFileSync(path, content);
