import { createHash, randomBytes } from "node:crypto";
import { Ledger } from "../../session/protocol.mjs";

const second = 1_000_000;
export const token = () => randomBytes(32).toString("base64url");
export const inviteMs = 90_000;

// A ticket is consumed once. A lease survives a socket change with its
// command ledger, but the one-time media grant belongs to the socket.
export function createAccess(now) {
  const tickets = new Map(),
    leases = new Map(),
    sessions = new Map();
  function issue(role) {
    for (const [k, t] of tickets) if (t.role === role) tickets.delete(k);
    const k = token();
    tickets.set(k, { role, expires: now() + (role === "remote" ? inviteMs * 1000 : 600 * second) });

    return k;
  }
  function claim(p, key) {
    if (sessions.has(p)) return { error: 4003 };
    let lease = leases.get(key);
    const pairing = !lease && p.role === "remote";
    if (!lease) {
      const t = tickets.get(key);
      if (!t || t.role !== p.role || t.expires <= now()) return { error: 4003 };
      tickets.delete(key);
      if ([...leases.values()].filter((x) => x.role === p.role).length >= 8) return { error: 4008 };
      lease = {
        role: p.role,
        token: token(),
        id: token(),
        expires: now() + 8 * 3600 * second,
        ledger: new Ledger(),
      };
      leases.set(lease.token, lease);
    }
    if (lease.role !== p.role || lease.expires <= now()) return { error: 4003 };

    const replaced = lease.peer;
    if (replaced) sessions.delete(replaced);
    lease.peer = p;
    const media = p.role === "remote" ? undefined : token();
    sessions.set(p, { lease, media });
    return { replaced, pairing, media, token: lease.token, id: lease.id, last: lease.ledger.last };
  }
  function detach(p) {
    const entry = sessions.get(p);
    if (!entry) return;
    entry.lease.peer = null;
    sessions.delete(p);
  }
  function active(p) {
    const entry = sessions.get(p);
    return !!entry && entry.lease.expires > now();
  }
  function retire(test) {
    const removed = [];
    for (const map of [tickets, leases])
      for (const [id, item] of map)
        if (test(item)) {
          if (item.peer) {
            removed.push(item.peer);
            detach(item.peer);
          }
          map.delete(id);
        }
    return removed;
  }
  return {
    issue,
    claim,
    active,
    detach,
    has: (p) => sessions.has(p),
    execute: (p, command, fn) => sessions.get(p).lease.ledger.apply(command, fn),
    renewAudience: (time) =>
      [...tickets.values()].some((t) => t.role === "audience" && t.expires - time <= 60 * second),
    revoke: () => retire((item) => item.role === "remote"),
    expire: (time) => retire((item) => item.expires <= time),
    consumeMedia(p, authorization) {
      const entry = sessions.get(p);
      if (!entry?.media || !active(p) || authorization !== "Bearer " + entry.media) return false;
      entry.media = undefined;
      return true;
    },
    lookup(id) {
      for (const table of [tickets, leases]) {
        for (const [key, value] of table) {
          if (
            value.role === "remote" &&
            value.expires > now() &&
            createHash("sha256").update(key).digest().equals(id)
          )
            return key;
        }
      }
    },

    counts: () => ({ leases: leases.size, tickets: tickets.size }),
    clear() {
      tickets.clear();
      leases.clear();
      sessions.clear();
    },
  };
}
