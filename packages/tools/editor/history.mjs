import { compileRevision, revisionText } from "@simpresentary/project";

const MB = 1024 * 1024;
const size = (x) => Buffer.byteLength(JSON.stringify(x));
function revision(bundle) {
  const project = revisionText(bundle.project)
    ? bundle.project
    : compileRevision(bundle.project.definition);
  return { ...bundle, project, size: size(project) };
}
function trim(current, past, future) {
  let sum = 0;
  const seen = new Set(current.packets);
  const stack = past.length ? past : future;
  for (const item of [...past, ...future]) {
    sum += item.size;
    for (const p of item.packets)
      if (!seen.has(p)) {
        seen.add(p);
        sum += size(p);
      }
  }
  if (past.length + future.length > 80 || sum > 64 * MB) {
    stack.shift();
    trim(current, past, future);
  }
}

export function createHistory() {
  const past = [],
    future = [];
  return {
    get undo() {
      return past.length;
    },
    get redo() {
      return future.length;
    },
    reset(bundle) {
      const current = revision(bundle);
      past.length = future.length = 0;
      return current;
    },
    commit(current, next) {
      if (next === current) return current;
      const candidate = revision(next);
      future.length = 0;
      past.push(current);
      trim(candidate, past, future);
      return candidate;
    },
    move(current, op) {
      const [source, dest] = op === "undo" ? [past, future] : [future, past];
      if (!source.length) throw Error("履歴がありません");
      const result = source.pop();
      dest.push(current);
      trim(result, past, future);
      return result;
    },
  };
}
