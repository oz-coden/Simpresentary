import type { Action, Composition, Scope, TimePolicy } from "@simpresentary/core";
import type { ActionInput, ProjectDocument } from "@simpresentary/project";

const schemaToCore = (value: ActionInput): Action => value;
// @ts-expect-error scope enum must remain closed
const scope: Scope = "Global";
// @ts-expect-error unsupported time policy
const policy: TimePolicy = "rewind-all";
// @ts-expect-error unsupported composition
const composition: Composition = "Screen";
const bad: Action = {
  op: "schedule",
  id: "x",
  // @ts-expect-error schedule time cannot be a string
  delayUs: "1",
  domain: "content",
  scope: "Session",
  event: { type: "next", payload: {} },
};
// @ts-expect-error schema version is a literal
const version: ProjectDocument["schemaVersion"] = 2;
void [schemaToCore, scope, policy, composition, bad, version];
