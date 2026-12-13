import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchBrowser } from "../../packages/tools/dist/index.js";

// Trust only the ephemeral test CA in an isolated HOME. No certificate bypass flags.
export async function tls() {
  const dir = mkdtempSync(join(tmpdir(), "simpresentary-ca-"));
  const run = (bin, ...args) =>
    execFileSync(bin, args, { cwd: dir, stdio: "pipe", timeout: 20000 });
  const ssl = (...args) => run("openssl", ...args);
  const req = ["req", "-new", "-nodes", "-newkey", "rsa:2048"];
  ssl(
    ...req,
    "-x509",
    "-days",
    "1",
    "-subj",
    "/CN=Session Temporary Test Root",
    "-addext",
    "basicConstraints=critical,CA:TRUE",
    "-keyout",
    "ca.key",
    "-out",
    "ca.pem",
  );
  ssl(
    ...req,
    "-subj",
    "/CN=127.0.0.2",
    "-addext",
    "subjectAltName=IP:127.0.0.2",
    "-addext",
    "extendedKeyUsage=serverAuth",
    "-keyout",
    "key.pem",
    "-out",
    "req.csr",
  );
  ssl(
    "x509",
    "-req",
    "-in",
    "req.csr",
    "-CA",
    "ca.pem",
    "-CAkey",
    "ca.key",
    "-CAcreateserial",
    "-days",
    "1",
    "-copy_extensions",
    "copy",
    "-out",
    "cert.pem",
  );
  const lan = "127.0.0.2";
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, lan, resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  let thumbprint;
  const read = (file) => readFileSync(join(dir, file));
  return {
    dir,
    ca: read("ca.pem"),
    options: { lan, port, cert: read("cert.pem"), key: read("key.pem") },
    async browser() {
      if (process.platform === "win32") {
        if (process.env.RUNNER_ENVIRONMENT !== "github-hosted")
          throw Error("Test CA installation requires disposable hosted Windows CI");
        thumbprint = new X509Certificate(read("ca.pem")).fingerprint.replaceAll(":", "");
        // CurrentUser root enrollment can require an interactive Windows dialog.
        // Limit LocalMachine trust to this disposable hosted VM and this test.
        run("certutil.exe", "-addstore", "Root", "ca.pem");
        return launchBrowser();
      }
      for (const name of [".pki/nssdb", ".local/share/pki/nssdb"]) {
        const path = join(dir, name);
        mkdirSync(path, { recursive: true });
        const db = "sql:" + path;
        run("certutil", "-N", "-d", db, "--empty-password");
        run("certutil", "-A", "-d", db, "-n", "temporary test", "-t", "C,,", "-i", "ca.pem");
      }
      const home = process.env.HOME;
      process.env.HOME = dir;
      try {
        return await launchBrowser();
      } finally {
        process.env.HOME = home;
      }
    },
    dispose() {
      if (thumbprint) run("certutil.exe", "-delstore", "Root", thumbprint);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
