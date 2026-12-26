// Project IDs are labels. Collection keys additionally exclude reserved names.
export const str = (x) => typeof x === "string";
export const bool = (x) => typeof x === "boolean";
export const uint = (x) => Number.isSafeInteger(x) && x >= 0;
export const positive = (x) => uint(x) && x > 0;
export const safeName = (x) => str(x) && !["__proto__", "prototype", "constructor"].includes(x);
export const projectId = (x) => str(x) && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(x);
export const id = (x) => projectId(x) && safeName(x);
export const event = (x) => safeName(x) && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x);
export const token = (x) => str(x) && /^[\w-]{43}$/.test(x);
// A complete Base64 JPEG must fit the existing 64 KiB Presenter envelope.
export const maxPreviewLength = 56 * 1024;
export const previewFrame = {
  id: positive,
  epoch: uint,
  moving: bool,
  jpeg: (x) =>
    str(x) &&
    x.length <= maxPreviewLength &&
    x.length % 4 === 0 &&
    x.startsWith("/9j/") &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(x),
};
export const digest = (x) => str(x) && /^[a-f0-9]{64}$/.test(x);
export const visit = (x) => str(x) && /^v[1-9]\d*$/.test(x) && positive(Number(x.slice(1)));
export const record = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
export const optional = (f) => (x) => x === null || f(x);
export const list = (f) => (xs) => Array.isArray(xs) && xs.every(f);
export const mode = (x) => ["Custom", "Reverse"].includes(x);

export function shape(m, required, extra = {}) {
  return (
    record(m) &&
    Object.keys(m).every((k) => Object.hasOwn(required, k) || Object.hasOwn(extra, k)) &&
    Object.entries(required).every(([k, f]) => Object.hasOwn(m, k) && f(m[k])) &&
    Object.entries(extra).every(([k, f]) => !Object.hasOwn(m, k) || f(m[k]))
  );
}
