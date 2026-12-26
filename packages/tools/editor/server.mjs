import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { parseJson } from "@simpresentary/core";
import { diagnostic } from "../dist/index.js";
import { decodeJsonText } from "../dist/json.js";
import { workspace } from "./workspace.mjs";

const limit = 48 * 1024 * 1024;
export async function editor(options) {
  const session = await workspace(options);
  const token = randomBytes(32).toString("hex");
  const files = new Map(
    await Promise.all(
      [
        ["/", "text/html", "editor/index.html"],
        ["/editor.js", "text/javascript", "dist/editor.js"],
        ["/editor.css", "text/css", "editor/editor.css"],
      ].map(async ([path, type, file]) => [
        path,
        { type, data: await readFile(new URL("../../browser/" + file, import.meta.url)) },
      ]),
    ),
  );
  let origin,
    closing,
    busy = false;
  const server = createServer({ requestTimeout: 30000 }, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; connect-src 'self'; script-src 'self'; img-src blob: data:; font-src blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    const reject = (code) => res.writeHead(code).end();
    if (closing) return reject(503);
    if (!origin || "http://" + req.headers.host !== origin) return reject(403);
    // A status read never locks the workspace or advances the edit version.
    if (req.method === "GET" && req.url === "/presentation") {
      if (req.headers.authorization !== "Bearer " + token) return reject(403);
      return res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify({ presenting: session.presenting }));
    }
    const file = files.get(req.url);
    if (file && req.method === "GET")
      return res.writeHead(200, { "Content-Type": file.type + "; charset=utf-8" }).end(file.data);
    if (
      req.method !== "POST" ||
      req.url !== "/command" ||
      req.headers.origin !== origin ||
      req.headers.authorization !== "Bearer " + token ||
      req.headers["content-type"] !== "application/json"
    )
      return reject(403);
    if (busy) return reject(409);
    busy = true;
    try {
      const chunks = [];
      let length = 0;
      for await (const data of req) {
        length += data.length;
        if (length > limit) return reject(413);
        chunks.push(data);
      }
      if (closing) return reject(503);
      const command = parseJson(decodeJsonText(Buffer.concat(chunks)), limit, 2000000, 140);
      const response = await session.command(command);
      if (command.op === "handout")
        return res
          .writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Disposition": "attachment; filename=handout.html",
          })
          .end(response);
      const json = JSON.stringify(response);
      res.writeHead(200, { "Content-Type": "application/json" }).end(json);
    } catch (e) {
      res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify(diagnostic(e)));
    } finally {
      busy = false;
    }
  });
  server.maxConnections = 16;
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  origin = "http://127.0.0.1:" + server.address().port;
  return {
    url: origin + "/#" + token,
    close() {
      if (!closing) {
        const closed = new Promise((resolve) => {
          server.close(resolve);
          // Includes sockets that have not yet supplied a complete request.
          server.closeAllConnections();
        });
        // Stop admission synchronously. HTTP close alone does not drain async handlers.
        closing = Promise.all([closed, session.close()]).then(() => {});
      }
      return closing;
    },
  };
}
