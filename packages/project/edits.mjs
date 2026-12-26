// Local Studio edits use a tree of changed fields. Leaves replace a value [x],
// delete a field [], or splice a string or array range [start, count, items].
// Apply only to the exact revision named by the caller; validate before commit.
const record = (x) => x !== null && typeof x === "object";
const equal = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function difference(base, next) {
  if (base === next) return;
  if (next === undefined) return [];
  // A long script can change by a single character. Keep both ends of
  // each surrogate pair on the same side of the splice.
  if (typeof base === "string" && typeof next === "string" && base.length > 32) {
    const limit = Math.min(base.length, next.length);
    let start = 0,
      suffix = 0;
    while (start < limit && base[start] === next[start]) start++;
    while (suffix < limit - start && base.at(-suffix - 1) === next.at(-suffix - 1)) suffix++;
    if (start && /[\uD800-\uDBFF]/.test(base[start - 1])) start--;
    if (suffix && /[\uDC00-\uDFFF]/.test(base.at(-suffix))) suffix--;
    if (start + suffix > 16)
      return [start, base.length - start - suffix, next.slice(start, next.length - suffix)];
  }
  if (!record(base) || !record(next) || Array.isArray(base) !== Array.isArray(next)) return [next];
  if (Array.isArray(base) && base.length !== next.length) {
    const limit = Math.min(base.length, next.length);
    let start = 0,
      suffix = 0;
    while (start < limit && equal(base[start], next[start])) start++;
    while (suffix < limit - start && equal(base.at(-suffix - 1), next.at(-suffix - 1))) suffix++;
    return [start, base.length - start - suffix, next.slice(start, next.length - suffix)];
  }
  let changes;
  for (const key of new Set([...Object.keys(base), ...Object.keys(next)])) {
    const change = difference(base[key], next[key]);
    if (change !== undefined) {
      changes ??= Object.create(null);
      changes[key] = change;
    }
  }
  return changes;
}

function invalid() {
  throw Error("editor.change");
}
export function applyChange(base, changes) {
  if (!record(changes)) invalid();
  if (Array.isArray(changes)) {
    if (changes.length === 1) return changes[0];
    const [start, count, items] = changes;
    if (
      changes.length !== 3 ||
      !(
        (Array.isArray(base) && Array.isArray(items)) ||
        (typeof base === "string" && typeof items === "string")
      ) ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(count) ||
      start < 0 ||
      count < 0 ||
      start + count > base.length
    )
      invalid();
    return base.slice(0, start).concat(items, base.slice(start + count));
  }
  if (!record(base)) invalid();
  const list = Array.isArray(base);
  let out;
  for (const [key, change] of Object.entries(changes)) {
    if (["__proto__", "prototype", "constructor"].includes(key)) invalid();
    if (list && (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= base.length)) invalid();
    if (!list && !/^[A-Za-z][A-Za-z0-9]*$/.test(key)) invalid();
    out ??= list ? base.slice() : { ...base };
    if (Array.isArray(change) && !change.length) {
      if (list || !Object.hasOwn(base, key)) invalid();
      delete out[key];
    } else {
      out[key] = applyChange(Object.hasOwn(base, key) ? base[key] : undefined, change);
    }
  }
  return out ?? base;
}
