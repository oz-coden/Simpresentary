import { hash, parseJson } from "@simpresentary/core";
import { version } from "./protocol.mjs";

const str = (x) => typeof x === "string";
const bool = (x) => typeof x === "boolean";
const uint = (x) => Number.isSafeInteger(x) && x >= 0;
const positive = (x) => uint(x) && x > 0;
const safeName = (x) => str(x) && !["__proto__", "prototype", "constructor"].includes(x);
const id = (x) => safeName(x) && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(x);
const event = (x) => safeName(x) && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x);
const token = (x) => str(x) && /^[\w-]{43}$/.test(x);
const digest = (x) => str(x) && /^[a-f0-9]{64}$/.test(x);
const visit = (x) => str(x) && /^v[1-9]\d*$/.test(x) && positive(Number(x.slice(1)));
const record = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const optional = (f) => (x) => x === null || f(x);
const list = (f) => (xs) => Array.isArray(xs) && xs.every(f);
const mode = (x) => ["Custom", "Reverse"].includes(x);
const roles = ["presenter", "remote", "audience"];
function shape(m, required, extra = {}) {
  return (
    record(m) &&
    Object.keys(m).every((k) => Object.hasOwn(required, k) || Object.hasOwn(extra, k)) &&
    Object.entries(required).every(([k, f]) => Object.hasOwn(m, k) && f(m[k])) &&
    Object.entries(extra).every(([k, f]) => !Object.hasOwn(m, k) || f(m[k]))
  );
}
function link(url, role, session) {
  if (!str(url)) return false;
  const u = new URL(url);
  return (
    u.href === url &&
    !u.username &&
    !u.password &&
    !u.search &&
    u.pathname === "/" + role + "/" + session &&
    token(u.hash.slice(1)) &&
    (role === "audience"
      ? u.protocol === "http:" && u.hostname === "127.0.0.1"
      : u.protocol === "https:" &&
        /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname) &&
        /^\d+(\.\d+){3}$/.test(u.hostname))
  );
}
const scene = (x) =>
  shape(x, {
    objects: list((o) => record(o) && id(o.id) && str(o.kind)),
    animations: list((a) => record(a) && id(a.id) && uint(a.durationUs)),
    logicalViewport: (x) => shape(x, { width: positive, height: positive }),
    assets: list((a) =>
      shape(
        a,
        { id, sha256: digest, bytes: (n) => uint(n) && n <= 33554432, mime: str },
        { fontFamily: str },
      ),
    ),
  });
const view = (x) =>
  shape(x, {
    sessionUs: uint,
    contentUs: uint,
    visitUid: visit,
    objects: (os) =>
      record(os) &&
      Object.entries(os).every(([k, o]) =>
        shape(
          o,
          { id: (x) => id(x) && x === k, uid: str, kind: str, base: record },
          { parentId: optional(id) },
        ),
      ),
    animations: (as) =>
      record(as) &&
      Object.values(as).every((a) =>
        shape(
          a,
          {
            uid: str,
            targetId: id,
            definitionId: id,
            startOrdinal: uint,
            temporal: record,
            tracks: Array.isArray,
          },
          { released: list(uint) },
        ),
      ),
  });
const effect = (x) =>
  shape(
    x,
    {
      id: uint,
      startT: uint,
      durationUs: uint,
      mode,
      targets: list(id),
      easing: (x) =>
        ["linear", "hold", "ease-in", "ease-out", "ease-in-out"].includes(x) ||
        (list((n) => Number.isFinite(n) && n >= 0 && n <= 1)(x) && x.length === 4),
      source: (y) => shape(y, { camera: record, nodes: list(record) }),
    },
    { cursorUs: uint, trace: (y) => shape(y, { startT: uint, durationUs: uint, view }) },
  );
const common = { t: uint, c: uint, epoch: uint, visit, running: bool, paused: bool, anchor: uint };
const screen = { view, effect: optional(effect) };
const controls = {
  held: bool,
  stateId: id,
  rootSeq: uint,
  commitSeq: uint,
  canBack: bool,
  note: optional((x) => shape(x, { id, script: str, supplement: str, instructions: str })),
  branches: list(event),
  backlog: bool,
  stopped: bool,
  reason: optional(str),
  fault: optional(str),
};
const pc = {
  candidate: (x) => str(x) && x.length <= 600,
  projectId: id,
  target: uint,
  pending: bool,
  visuals: list(id),
  visual: optional((x) =>
    shape(x, {
      viewEffectId: uint,
      mode,
      sessionOffsetUs: uint,
      durationUs: uint,
      traceSampleUs: optional(uint),
    }),
  ),
  fallback: optional(str),
  devices: (xs) =>
    list((x) =>
      shape(x, { role: (r) => roles.includes(r), id: (s) => str(s) && /^[\w-]{6}$/.test(s) }),
    )(xs) && xs.length <= 24,
};
const states = {
  audience: { ...common, ...screen },
  remote: { ...common, ...controls },
  presenter: { ...common, ...controls, ...screen, ...pc },
};
function projection(s, role) {
  if (!shape(s, states[role])) return false;
  if (
    role !== "remote" &&
    (s.view.sessionUs !== s.t || s.view.contentUs !== s.c || s.view.visitUid !== s.visit)
  )
    return false;
  return role === "audience" || s.running === (!s.stopped && !s.backlog);
}
function receipt(m, op) {
  switch (m.status) {
    case "executed":
      return ["start", "stop", "recover"].includes(op)
        ? {}
        : {
            rootSeq: positive,
            commitSeq: positive,
            display: (x) => x === "Instant" || mode(x),
            t: uint,
            atCommitted: bool,
          };
    case "failed":
      return { code: event, ...(op === "recover" || op === "start" ? {} : { t: uint }) };
    case "unaccepted":
      return { code: (x) => x === "history.empty" };
    case "busy":
    case "denied":
    case "stale":
      return {};
    default:
      return null;
  }
}
// Authentication and media preparation precede the ready barrier. A renewed
// Audience ticket can arrive during preparation on an authenticated socket.
export function receiveFrame(raw, { role, session, connection, ready, synced, pending, op, lan }) {
  if (!str(raw) || !roles.includes(role) || !token(session)) throw Error("envelope");
  const m = parseJson(raw, 1048576, 524288, 128);
  if (
    !record(m) ||
    m.v !== version ||
    m.session !== session ||
    !token(m.connection) ||
    (connection && connection !== m.connection)
  )
    throw Error("envelope");
  const presenter = role === "presenter",
    audience = (url) => link(url, "audience", session);
  const match = (fields) =>
    shape(m, { v: uint, type: str, connection: token, session: token, ...fields });
  if (!connection) {
    if (
      m.type === "welcome" &&
      m.role === role &&
      match({
        role: str,
        token,
        client: token,
        last: uint,
        identity: digest,
        ...(presenter ? { audience, lan: bool } : {}),
        ...(role === "remote" ? {} : { scene, media: token }),
      }) &&
      (role === "remote" || hash(m.scene) === m.identity)
    )
      return m;
    throw Error("welcome");
  }
  switch (m.type) {
    case "pong":
      if (match({ sent: uint, received: uint, returned: uint }) && m.received <= m.returned)
        return m;
      break;
    case "error":
      if (
        match({
          code: (x) => x === "projection.failed" || (synced && presenter && x === "save.failed"),
        })
      )
        return m;
      break;
    case "audience":
      if (presenter && match({ url: audience })) return m;
      break;
    case "snapshot":
    case "update":
      // Replica compares canonical digest and sequence before applying a validated projection.
      if (
        ready &&
        (synced || m.type === "snapshot") &&
        match({ seq: positive, digest, state: (s) => projection(s, role) })
      )
        return m;
      break;
    case "result": {
      if (role === "audience" || !synced || !pending || pending !== m.id) break;
      const base = { id: positive, status: str };
      if (["conflict", "expired", "gap"].includes(m.status) && match(base)) return m;
      const fields = receipt(m, op);
      if (fields && match({ ...base, seq: positive, ...fields })) return m;
      break;
    }
    case "invite":
      if (synced && presenter && lan && match({ url: (x) => link(x, "remote", session) })) return m;
      break;
    case "paired":
      if (presenter && lan && match({})) return m;
      break;
    case "notice":
      if (synced && presenter && match({ code: (x) => x === "saved" || x === "revoked" })) return m;
      break;
  }
  throw Error("message");
}
