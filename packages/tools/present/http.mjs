import { readFile } from "node:fs/promises";
import { createServer as http } from "node:http";

const second = 1000000;

// Serve only the public asset fields and the selected local display.
// The two roles have independent loopback origins.
export async function localDisplays({
  session,
  assets,
  packets,
  now,
  signal,
  allowMedia,
  upgrade,
}) {
  const servers = [],
    attempts = new Map();
  let closed = false;
  const publicIds = new Set(assets.map((a) => a.id));
  const media = JSON.stringify(
    packets
      .filter((p) => publicIds.has(p.id))
      .map(({ id, mime, base64, sha256, fontFamily }) => ({
        id,
        mime,
        base64,
        sha256,
        fontFamily,
      })),
  );
  const base = new URL("../../browser/", import.meta.url);
  const css = await readFile(new URL("present/style.css", base));
  async function listen(role) {
    const host = "127.0.0.1",
      port = 0;
    const [html, script] = await Promise.all(
      ["html", "js"].map((ext) => readFile(new URL("dist/" + role + "." + ext, base))),
    );
    signal?.throwIfAborted();
    const server = http();
    servers.push(server);
    server.maxConnections = 40;
    server.headersTimeout = 6000;
    server.requestTimeout = 10000;
    server.keepAliveTimeout = 3000;
    const assets = new Map([
      [`/${role}/${session}`, ["text/html; charset=utf-8", html]],
      ["/app.js", ["text/javascript", script]],
      ["/style.css", ["text/css", css]],
    ]);
    let authorityHost, origin;
    server.on("request", (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src blob: data:; font-src blob:; connect-src 'self' " +
          origin.replace(/^http/, "ws") +
          "; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      );
      if (
        req.headers.host !== authorityHost ||
        req.method !== "GET" ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        return res.writeHead(403).end();
      if (req.url === "/media") {
        if (!allowMedia(role, req.headers.authorization)) return res.writeHead(404).end();
        res.setHeader("Content-Type", "application/json");
        return res.end(media);
      }
      const resource = assets.get(req.url);
      if (!resource) return res.writeHead(404).end();
      res.setHeader("Content-Type", resource[0]);
      res.end(resource[1]);
    });
    server.on("upgrade", (req, socket, head) => {
      const source = `${role}/${req.socket.remoteAddress}`;
      const time = now();
      let counter = attempts.get(source);
      if (!counter || time - counter.time >= 60 * second) {
        counter = { time, n: 0 };
        attempts.set(source, counter);
      }
      if (
        closed ||
        req.url !== "/ws" ||
        req.method !== "GET" ||
        req.headers.host !== authorityHost ||
        req.headers.origin !== origin ||
        ++counter.n > 60
      )
        return socket.destroy();
      upgrade(role, req, socket, head, time);
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, resolve);
    });
    const endpoint = new URL(`http://${host}:${server.address().port}`);
    authorityHost = endpoint.host;
    origin = endpoint.origin;
    return origin;
  }

  return {
    listen,
    get count() {
      return servers.length;
    },
    sweep(time) {
      for (const [k, a] of attempts) if (time - a.time >= 60 * second) attempts.delete(k);
    },
    async close() {
      closed = true;
      attempts.clear();
      await Promise.all(
        servers.splice(0).map(
          (s) =>
            new Promise((resolve) => {
              s.close(() => resolve());
              s.closeAllConnections();
            }),
        ),
      );
    },
  };
}
