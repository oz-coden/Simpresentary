import {
  type CompiledProject,
  canonical,
  fail,
  hash,
  type Project,
  parseJson,
} from "@simpresentary/core";
import { Value } from "@sinclair/typebox/value";
import { projectSchema } from "./schema.js";
import { validateDefinition } from "./validation.js";

export const MAX_PROJECT_BYTES = 16 * 1024 * 1024;

export function compileProject(input: unknown): CompiledProject {
  const raw: unknown = JSON.parse(canonical(input, MAX_PROJECT_BYTES));
  if (!Value.Check(projectSchema, raw)) {
    const e = Value.Errors(projectSchema, raw).First();
    return fail("schema.invalid", `${e?.path ?? "/"} ${e?.message ?? "Invalid project"}`, e?.path);
  }
  const d: Project = {
    projectId: raw.projectId,
    ...(raw.commonNotes !== undefined ? { commonNotes: raw.commonNotes } : {}),
    viewport: raw.viewport ?? { height: 900, width: 1600 },
    assets: raw.assets ?? [],
    styles: raw.styles ?? [],
    layers: raw.layers ?? [],
    scenes: raw.scenes,
  };
  validateDefinition(d);
  return { definition: d, hash: hash(d) };
}
export function parseProject(text: string) {
  return compileProject(parseJson(text, MAX_PROJECT_BYTES, 2000000, 128));
}
