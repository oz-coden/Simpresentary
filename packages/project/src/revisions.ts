import {
  type CanonicalCache,
  type CompiledProject,
  canonical,
  fail,
  hash,
  type Project,
} from "@simpresentary/core";
import { Value } from "@sinclair/typebox/value";
import { compileProject, MAX_PROJECT_BYTES } from "./compiler.js";
import { revisionSchema, sceneSchema } from "./schema.js";
import { validateDefinition } from "./validation.js";

// Only immutable Studio revisions may serve as validation baselines. Never
// infer trust from a caller-provided version number, project hash or patch.
const revisions = new WeakMap<CompiledProject, string>();
const owned = new WeakSet<object>();
function seal(value: unknown) {
  if (value === null || typeof value !== "object" || owned.has(value)) return;
  for (const child of Object.values(value)) seal(child);
  Object.freeze(value);
  owned.add(value);
}

export function revisionText(project: CompiledProject) {
  return revisions.get(project);
}

// Retain canonical tokens for the large shared arrays, not a second copy of
// every ancestor string in the entire undo history.
const shared: CanonicalCache = new WeakMap();
function collections(d: Project) {
  const arrays: object[] = [d.assets, d.layers, d.styles];
  for (const s of d.scenes) arrays.push(s.objects, s.steps);
  return arrays;
}
function retain(project: CompiledProject, cache: CanonicalCache, text: string) {
  seal(project);
  for (const branch of collections(project.definition)) {
    const entry = cache.get(branch);
    if (entry) shared.set(branch, entry);
  }
  revisions.set(project, text);
  return project;
}

/** Takes ownership of the changed JSON branches returned by Studio's patch reader. */
export function compileRevision(input: unknown, base?: CompiledProject): CompiledProject {
  const cache: CanonicalCache = new WeakMap();
  const old = base && revisions.has(base) ? base.definition : undefined;
  if (old) {
    for (const branch of collections(old)) {
      const entry = shared.get(branch);
      if (entry) cache.set(branch, entry);
    }
    // This also checks byte/node/depth limits and JSON data descriptors
    // before any property is read. Only the frozen prior arrays are cached.
    const text = canonical(input, MAX_PROJECT_BYTES, cache);
    const next = input as Project;
    if (
      next &&
      next.assets === old.assets &&
      next.styles === old.styles &&
      next.layers === old.layers &&
      next.viewport === old.viewport &&
      Value.Check(revisionSchema, next)
    ) {
      for (const [i, s] of next.scenes.entries()) {
        const prior = old.scenes[i];
        if (prior && s === prior) continue;
        const fields =
          prior && s && s.objects === prior.objects && s.steps === prior.steps
            ? { ...s, objects: [], steps: [] }
            : s;
        if (!Value.Check(sceneSchema, fields)) {
          const error = Value.Errors(sceneSchema, fields).First();
          const path = "/scenes/" + i + (error?.path ?? "");
          return fail("schema.invalid", path + " " + (error?.message ?? "Invalid scene"), path);
        }
      }
      validateDefinition(next, old);
      return retain({ definition: next, hash: hash(next, cache) }, cache, text);
    }
  }
  const project = compileProject(input);
  return retain(project, cache, canonical(project.definition, MAX_PROJECT_BYTES, cache));
}
