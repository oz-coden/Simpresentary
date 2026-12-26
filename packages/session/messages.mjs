import { hash, parseJson } from "@simpresentary/core";

import {
  bool,
  digest,
  event,
  id,
  list,
  mode,
  optional,
  positive,
  previewFrame,
  projectId,
  record,
  shape,
  str,
  token,
  uint,
  visit,
} from "./fields.mjs";
import { version } from "./protocol.mjs";

const roles = ["presenter", "remote", "audience"];
function link(url, role, session, relay) {
  if (!str(url)) return false;
  const u = new URL(url);
  return (
    (u.href === url ||
      (role === "remote" &&
        !u.port &&
        url === `https://${u.hostname}:443${u.pathname}${u.hash}`)) &&
    !u.username &&
    !u.password &&
    !u.search &&
    u.pathname === `/${role}/${session}` &&
    token(u.hash.slice(1)) &&
    (role === "audience"
      ? u.protocol === "http:" && u.hostname === "127.0.0.1"
      : u.protocol === "https:" && u.origin === relay)
  );
}
const common = { t: uint, c: uint, epoch: uint, visit, running: bool, paused: bool, anchor: uint };
const screen = { view: record };
const noteText = (x) => str(x) && [...x].length <= 100000;
const controls = {
  held: bool,
  stateId: id,
  rootSeq: uint,
  commitSeq: uint,
  canBack: bool,
  note: optional((x) =>
    shape(x, { id, script: noteText, supplement: noteText, instructions: noteText }),
  ),
  branches: list(event),
  backlog: bool,
  stopped: bool,
  reason: optional(str),
  fault: optional(str),
};
const pc = {
  candidate: (x) => str(x) && x.length <= 600,
  projectId,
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
function projection(s, role, scene, display, allowReference) {
  const fields =
    allowReference && role !== "audience" && typeof s?.note === "string"
      ? { ...states[role], note: id }
      : states[role];
  if (!shape(s, fields)) return false;
  if (s.c > s.t || (role !== "remote" && !display.validCursor(s.view, scene))) return false;
  return role === "audience" || (s.running === !s.stopped && !s.backlog && s.branches.length === 0);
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
export function decodeFrame(
  raw,
  { role, session, connection, ready, synced, pending, op, relay, scene, noteRefs, clock },
  display,
) {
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
        ...(presenter
          ? {
              audience,
              relay: optional(
                (x) =>
                  str(x) && x.length <= 255 && x.startsWith("https://") && new URL(x).origin === x,
              ),
            }
          : {}),
        ...(role === "remote" ? {} : { scene: record, media: token }),
      }) &&
      (role === "remote" || (hash(m.scene) === m.identity && display.registerScene(m.scene)))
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
    case "clock":
      if (
        clock === true &&
        role !== "remote" &&
        ready &&
        synced &&
        match({ seq: positive, digest, anchor: uint })
      )
        return m;
      break;
    case "snapshot":
    case "update":
      // Replica compares canonical digest and sequence before applying a validated projection.
      if (
        ready &&
        (synced || m.type === "snapshot") &&
        match({
          seq: positive,
          digest,
          state: (s) =>
            projection(s, role, scene, display, noteRefs === true && m.type === "update"),
        })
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
    case "common-notes":
      if (synced && role !== "audience" && match({ text: noteText })) return m;
      break;
    case "preview-permission":
      if (synced && role === "remote" && match({ enabled: bool })) return m;
      break;
    case "preview-request":
      if (synced && presenter && relay && match({ id: positive, epoch: uint })) return m;
      break;
    case "preview-frame":
      if (synced && role === "remote" && match(previewFrame)) return m;
      break;
    case "relay":
      if (presenter && relay && match({ online: bool })) return m;
      break;
    case "invite":
      if (
        synced &&
        presenter &&
        relay &&
        match({ expiresAt: positive, url: (x) => link(x, "remote", session, relay) })
      )
        return { ...m, url: new URL(m.url).href };
      break;
    case "paired":
      if (presenter && relay && match({})) return m;
      break;
    case "notice":
      if (synced && presenter && match({ code: (x) => x === "saved" || x === "revoked" })) return m;
      break;
  }
  throw Error("message");
}
