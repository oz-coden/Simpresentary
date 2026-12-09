export type Scalar = number | string | boolean | null;
export type Json = Scalar | Json[] | { [key: string]: Json };
export interface Diagnostic {
  code: string;
  path: string;
  message: string;
}
export class CoreError extends Error {
  readonly diagnostics: Diagnostic[];
  constructor(
    readonly code: string,
    message: string,
    path = "/",
  ) {
    super(message);
    this.name = "CoreError";
    this.diagnostics = [{ code, path, message }];
  }
}
/** Only thrown before a boundary transaction begins; the committed prefix is valid. */
export class BoundaryYield extends CoreError {
  constructor() {
    super("runtime.budget", "Advance boundary budget reached");
  }
}
export function fail(code: string, message: string, path = "/"): never {
  throw new CoreError(code, message, path);
}
export function integer(value: number, min = 0, label = "integer"): number {
  if (!Number.isSafeInteger(value) || value < min) fail("number.integer", `Invalid ${label}`);
  return value;
}
export function add(a: number, b: number): number {
  return integer(a + b, 0, "sum");
}
export function signed(value: number): number {
  return integer(value, -Number.MAX_SAFE_INTEGER);
}
export function finite(value: number): number {
  if (!Number.isFinite(value)) fail("number.nonfinite", "Expected finite number");
  return Object.is(value, -0) ? 0 : value;
}
export function identifier(id: string): string {
  if (
    typeof id !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id) ||
    ["__proto__", "prototype", "constructor"].includes(id)
  )
    fail("identifier.invalid", `Invalid ID: ${id}`);
  return id;
}
export function unicode(text: string): void {
  for (let i = 0; i < text.length; i++) {
    const x = text.charCodeAt(i);
    if (x >= 0xd800 && x <= 0xdbff) {
      const y = text.charCodeAt(++i);
      if (!(y >= 0xdc00 && y <= 0xdfff)) fail("json.unicode", "Unpaired surrogate");
    } else if (x >= 0xdc00 && x <= 0xdfff) fail("json.unicode", "Unpaired surrogate");
  }
}
export function utf8(text: string): Uint8Array {
  unicode(text);
  const bytes = new Uint8Array(utf8Length(text));
  let i = 0;
  for (let k = 0; k < text.length; k++) {
    let x = text.charCodeAt(k);
    if (x < 128) bytes[i++] = x;
    else if (x < 2048) {
      bytes[i++] = 192 | (x >> 6);
      bytes[i++] = 128 | (x & 63);
    } else if (x >= 0xd800 && x <= 0xdbff) {
      x = ((x - 0xd800) << 10) + (text.charCodeAt(++k) - 0xdc00) + 0x10000;
      bytes[i++] = 240 | (x >> 18);
      bytes[i++] = 128 | ((x >> 12) & 63);
      bytes[i++] = 128 | ((x >> 6) & 63);
      bytes[i++] = 128 | (x & 63);
    } else {
      bytes[i++] = 224 | (x >> 12);
      bytes[i++] = 128 | ((x >> 6) & 63);
      bytes[i++] = 128 | (x & 63);
    }
  }
  return bytes;
}
export function utf8Length(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const x = text.charCodeAt(i);
    if (x < 128) n++;
    else if (x < 2048) n += 2;
    else if (x >= 0xd800 && x <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}
/** JCS-compatible finite JSON primitives, UTF-16 key order; rejects non-JSON input. */
export interface CanonicalEntry {
  text: string;
  nodes: number;
  depth: number;
}
/** Caller-private cache for immutable, already validated values only. External boundaries omit it. */
export type CanonicalCache = WeakMap<object, CanonicalEntry>;
export function canonical(
  input: unknown,
  maxBytes = 64 * 1024 * 1024,
  cache?: CanonicalCache,
): string {
  const seen = new Set<object>();
  let nodes = 0;
  const depths: number[] = [];
  function visit(v: unknown, depth: number): string {
    if (++nodes > 2_000_000 || depth > 128) fail("json.budget", "JSON structure budget exceeded");
    if (depths.length)
      depths[depths.length - 1] = Math.max(depths[depths.length - 1] ?? depth, depth);
    const saved = v && typeof v === "object" ? cache?.get(v) : undefined;
    if (saved) {
      if (depths.length)
        depths[depths.length - 1] = Math.max(
          depths[depths.length - 1] ?? depth,
          depth + saved.depth,
        );
      nodes += saved.nodes - 1;
      if (nodes > 2_000_000 || depth + saved.depth > 128)
        fail("json.budget", "JSON structure budget exceeded");
      return saved.text;
    }
    const firstNode = nodes;

    if (v === null || typeof v === "boolean") return String(v);
    if (typeof v === "number") return JSON.stringify(finite(v));
    if (typeof v === "string") {
      unicode(v);
      return JSON.stringify(v);
    }
    if (typeof v !== "object" || seen.has(v)) fail("json.value", "Non-JSON value or cycle");
    if (Object.getOwnPropertySymbols(v).length) fail("json.value", "Symbols are not JSON");
    seen.add(v);
    depths.push(depth);
    let result: string;
    if (Array.isArray(v)) {
      if (Object.keys(v).length !== v.length || Object.keys(v).some((key, i) => key !== String(i)))
        fail("json.value", "Sparse or decorated array");
      const parts: string[] = [];
      for (let i = 0; i < v.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(v, String(i));
        if (!descriptor || !("value" in descriptor))
          fail("json.value", "Array accessors are not JSON");
        parts.push(visit(descriptor.value, depth + 1));
      }
      result = `[${parts.join(",")}]`;
    } else {
      if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null)
        fail("json.value", "Expected plain JSON object");
      result = `{${Object.keys(v)
        .sort()
        .map((k) => {
          unicode(k);
          if (["__proto__", "prototype", "constructor"].includes(k))
            fail("json.key", "Unsafe object key");
          const descriptor = Object.getOwnPropertyDescriptor(v, k);
          if (!descriptor || !("value" in descriptor)) fail("json.value", "Accessors are not JSON");
          return `${JSON.stringify(k)}:${visit(descriptor.value, depth + 1)}`;
        })
        .join(",")}}`;
    }
    seen.delete(v);
    const deepest = depths.pop() ?? depth;
    if (depths.length)
      depths[depths.length - 1] = Math.max(depths[depths.length - 1] ?? depth, deepest);
    cache?.set(v, { text: result, nodes: nodes - firstNode + 1, depth: deepest - depth });
    return result;
  }
  const result = visit(input, 0);
  if (utf8Length(result) > maxBytes) fail("json.budget", "JSON byte budget exceeded");
  return result;
}
export function copy<T>(value: T): T {
  return JSON.parse(canonical(value)) as T;
}
/** Strict JSON parser: duplicate keys are detected before JSON.parse can erase them. */
export function parseJson(
  text: string,
  maxBytes = 4 * 1024 * 1024,
  maxNodes = 500_000,
  maxDepth = 64,
): Json {
  if (text.length > maxBytes || utf8(text).length > maxBytes) fail("json.budget", "JSON too large");
  let i = 0;
  let nodes = 0;
  const ws = () => {
    while (/^[\x20\t\r\n]$/.test(text[i] ?? "")) i++;
  };
  function string(): string {
    const start = i++;
    let escaped = false;
    while (i < text.length) {
      const c = text[i++];
      if (c === '"' && !escaped) {
        let value: unknown;
        try {
          value = JSON.parse(text.slice(start, i));
        } catch {
          return fail("json.syntax", "Invalid string");
        }
        unicode(value as string);
        return value as string;
      }
      if (c === "\\" && !escaped) escaped = true;
      else escaped = false;
    }
    return fail("json.syntax", "Unterminated string");
  }
  function value(depth: number): Json {
    ws();
    if (++nodes > maxNodes || depth > maxDepth) fail("json.budget", "JSON nesting budget");
    if (text[i] === '"') return string();
    if (text[i] === "{") {
      i++;
      ws();
      const out: Record<string, Json> = Object.create(null);
      const keys = new Set<string>();
      if (text[i] === "}") {
        i++;
        return out;
      }
      for (;;) {
        ws();
        if (text[i] !== '"') return fail("json.syntax", "Expected key");
        const k = string();
        if (keys.has(k)) fail("json.duplicate", "Duplicate JSON key");
        if (["__proto__", "prototype", "constructor"].includes(k))
          fail("json.key", "Unsafe JSON key");
        keys.add(k);
        ws();
        if (text[i++] !== ":") return fail("json.syntax", "Expected colon");
        out[k] = value(depth + 1);
        ws();
        const next = text[i++];
        if (next === "}") return out;
        if (next !== ",") return fail("json.syntax", "Expected comma");
      }
    }
    if (text[i] === "[") {
      i++;
      ws();
      const out: Json[] = [];
      if (text[i] === "]") {
        i++;
        return out;
      }
      for (;;) {
        out.push(value(depth + 1));
        ws();
        const next = text[i++];
        if (next === "]") return out;
        if (next !== ",") return fail("json.syntax", "Expected comma");
      }
    }
    const match = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(
      text.slice(i),
    );
    if (!match) return fail("json.syntax", "Invalid value");
    i += match[0].length;
    const out = JSON.parse(match[0]) as Scalar;
    if (typeof out === "number") finite(out);
    return out;
  }
  const result = value(0);
  ws();
  if (i !== text.length) fail("json.syntax", "Trailing input");
  return result;
}
const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
/** SHA-256 over UTF-8 with ES-only integer operations. FIPS 180-4 constants. */
export function hash(value: unknown, cache?: CanonicalCache): string {
  const bytes = utf8(canonical(value, 64 * 1024 * 1024, cache));
  const length = Math.ceil((bytes.length + 9) / 64) * 64;
  const data = new Uint8Array(length);
  data.set(bytes);
  data[bytes.length] = 128;
  const view = new DataView(data.buffer);
  const bits = bytes.length * 8;
  view.setUint32(length - 8, Math.floor(bits / 4294967296));
  view.setUint32(length - 4, bits >>> 0);
  const h = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const rr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  const w = new Int32Array(64);
  for (let offset = 0; offset < length; offset += 64) {
    for (let j = 0; j < 16; j++) w[j] = view.getInt32(offset + j * 4);
    for (let j = 16; j < 64; j++) {
      const a = w[j - 15] as number,
        b = w[j - 2] as number;
      w[j] =
        ((w[j - 16] as number) +
          (rr(a, 7) ^ rr(a, 18) ^ (a >>> 3)) +
          (w[j - 7] as number) +
          (rr(b, 17) ^ rr(b, 19) ^ (b >>> 10))) |
        0;
    }
    let [a, b, c, d, e, f, g, z] = h as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    for (let j = 0; j < 64; j++) {
      const t1 =
        (z +
          (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) +
          ((e & f) ^ (~e & g)) +
          (K[j] as number) +
          (w[j] as number)) |
        0;
      const t2 = ((rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      z = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    for (const [j, v] of [a, b, c, d, e, f, g, z].entries()) h[j] = ((h[j] as number) + v) | 0;
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}
export type Rational = [number, number];
function gcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  while (b) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a || 1n;
}
export function rational(n: bigint | number, d: bigint | number = 1): Rational {
  if (typeof n === "number") signed(n);
  if (typeof d === "number") integer(d, 1);
  let a = BigInt(n),
    b = BigInt(d);
  if (b <= 0n) fail("time.rate", "Denominator must be positive");
  const g = gcd(a, b);
  a /= g;
  b /= g;
  const x = Number(a),
    y = Number(b);
  signed(x);
  integer(y, 1);
  return [x, y];
}
export function ratAdd(a: Rational, b: Rational): Rational {
  return rational(
    BigInt(a[0]) * BigInt(b[1]) + BigInt(b[0]) * BigInt(a[1]),
    BigInt(a[1]) * BigInt(b[1]),
  );
}
export function ratMultiply(a: Rational, b: Rational): Rational {
  return rational(BigInt(a[0]) * BigInt(b[0]), BigInt(a[1]) * BigInt(b[1]));
}
export function ratCompare(a: Rational, b: Rational): number {
  const x = BigInt(a[0]) * BigInt(b[1]) - BigInt(b[0]) * BigInt(a[1]);
  return x < 0n ? -1 : x > 0n ? 1 : 0;
}
export function completionDelay(
  remaining: Rational,
  rate: Rational,
  paused = false,
): number | null {
  if (paused || rate[0] === 0 || remaining[0] <= 0) return null;
  const n = BigInt(remaining[0]) * BigInt(rate[1]),
    d = BigInt(remaining[1]) * BigInt(Math.abs(rate[0]));
  return integer(Number((n + d - 1n) / d));
}

/** Exact nonnegative integer expression, converted only after final range validation. */
export function exactInteger(value: bigint, min = 0): number {
  return integer(Number(value), min);
}
export function finiteSpan(durationUs: number, gapUs: number, count: number): number {
  integer(durationUs, 1);
  integer(gapUs);
  integer(count, 1);
  return exactInteger(BigInt(count) * (BigInt(durationUs) + BigInt(gapUs)) - BigInt(gapUs), 1);
}
export function eventIdentifier(id: string): string {
  if (
    typeof id !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(id) ||
    ["__proto__", "prototype", "constructor"].includes(id)
  )
    fail("identifier.invalid", "Invalid event ID");
  return id;
}
export const ROOT_ONLY_EVENTS = [
  "back",
  "pause-content",
  "resume-content",
  "emergency-stop",
  "hold-progression",
] as const;
export const BUILTIN_EVENT_IDS: readonly string[] = [
  "next",
  ...ROOT_ONLY_EVENTS,
  "animation.complete",
];
export function internalEvent(type: string): void {
  if ((ROOT_ONLY_EVENTS as readonly string[]).includes(type) || type === "animation.complete")
    fail(
      "event.internal",
      "Root-only controls and runtime completion cannot be raised or scheduled",
    );
}

/** Deferred work is an already delivered automatic event, not a root control. */
export function deferredEventClass(type: string): "event" | "animation" {
  if ((ROOT_ONLY_EVENTS as readonly string[]).includes(type))
    fail("event.deferred", "Root-only control cannot be deferred");
  return type === "animation.complete" ? "animation" : "event";
}
