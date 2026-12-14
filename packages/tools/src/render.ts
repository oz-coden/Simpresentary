import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { fileURLToPath } from "node:url";
import type { AssetPacket } from "@simpresentary/browser";
import { type CompiledProject, fail } from "@simpresentary/core";
import packedChromium from "@sparticuz/chromium";
import { type Browser, chromium } from "playwright";
import type { CaptureInput } from "../../browser/src/page.js";

const html = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Simpresentary Preview</title><style>body{margin:20px;background:#e9e8e2;color:#202830;font:16px system-ui}nav{display:flex;gap:8px;margin:12px 0;flex-wrap:wrap}button,select{font:inherit;padding:6px 12px}canvas{display:block;max-width:100%;height:auto!important;box-shadow:0 8px 32px #0002}pre{white-space:pre-wrap;font-size:12px}</style><h1>Simpresentary Preview</h1><nav><button data-command="next">Next</button><button data-command="back">Back</button><button data-command="retarget">Retarget</button><button data-command="branch">Branch</button><button data-command="play">Play</button><button data-command="stop">Stop clock</button><button data-command="pause">Pause content</button><button data-command="resume">Resume content</button><button data-command="emergency-stop">Emergency stop</button><select id="mode"><option>Instant</option><option>Reverse</option><option>Custom</option></select><label>Width <input id="viewport-width" type="number" value="960" min="1" max="4096" size="5"></label><label>Height <input id="viewport-height" type="number" value="540" min="1" max="4096" size="5"></label><label>DPR <input id="viewport-dpr" type="number" value="1" min="0.25" max="4" step="0.25" size="3"></label><select id="viewport-fit"><option>fit</option><option>fill</option></select></nav><canvas id="frame"></canvas><pre id="status">Loading resources…</pre><script src="/bundle.js"></script></html>`;
export async function previewServer(
  bundle: { project: CompiledProject; packets: AssetPacket[] },
  port = 0,
): Promise<{ server: Server; url: string; close: () => Promise<void> }> {
  const script = await readFile(
    fileURLToPath(new URL("../../browser/dist/page.bundle.js", import.meta.url)),
  );
  const data = JSON.stringify(bundle);
  const server = createServer((req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src blob:; font-src blob:; connect-src 'self'",
    );
    if (req.headers.host !== `127.0.0.1:${(server.address() as { port: number }).port}`) {
      res.writeHead(403).end();
      return;
    }
    const path = req.url?.split("?")[0];
    if (req.method !== "GET") {
      res.writeHead(405).end();
      return;
    }
    if (path === "/") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(html);
    } else if (path === "/bundle.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(script);
    } else if (path === "/project") {
      res.setHeader("Content-Type", "application/json");
      res.end(data);
    } else res.writeHead(404).end();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw Error("server.address");
  return {
    server,
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}
export async function launchBrowser(handleSignals = true): Promise<Browser> {
  const signals = { handleSIGINT: handleSignals, handleSIGTERM: handleSignals };
  const custom = process.env.SIMPRESENTARY_CHROMIUM;
  if (custom) return chromium.launch({ ...signals, executablePath: custom, headless: true });
  if (process.platform === "win32")
    return chromium.launch({ ...signals, channel: "chromium", headless: true });
  // The npm-pinned Linux build is used in CI and capture; no implicit browser download.
  return chromium.launch({
    ...signals,
    executablePath: await packedChromium.executablePath(),
    args: packedChromium.args.filter(
      (a) =>
        ![
          "--single-process",
          "--disable-web-security",
          "--allow-running-insecure-content",
          "--disable-site-isolation-trials",
        ].includes(a),
    ),
    headless: true,
  });
}
export async function openRenderer(
  bundle: { project: CompiledProject; packets: AssetPacket[] },
  options: CaptureInput["options"],
  handleSignals = true,
) {
  const server = await previewServer(bundle);
  let browser: Browser | undefined;
  try {
    browser = await launchBrowser(handleSignals);
    const version = browser.version();
    const page = await browser.newPage({
      // The offscreen canvas receives the exact capture options. A matching
      // oversized browser window can fail in the compositor before page load.
      viewport: { width: Math.min(options.width, 1280), height: Math.min(options.height, 720) },
      deviceScaleFactor: options.dpr,
    });
    await page.route("**/*", (route) => {
      const url = route.request().url();
      return url.startsWith(server.url + "/") ? route.continue() : route.abort();
    });
    await page.goto(server.url + "/?capture=1");
    await page.waitForFunction(() => Boolean(window.simpresentary));
    const prepared = await page.evaluate(async (bundle) => {
      const t = performance.now();
      try {
        await window.simpresentary.prepare(bundle.project, bundle.packets);
        return { ok: true as const, ms: performance.now() - t };
      } catch (e) {
        return {
          ok: false as const,
          code: e && typeof e === "object" && "code" in e ? String(e.code) : "asset.prepare",
          message: e instanceof Error ? e.message : String(e),
        };
      }
    }, bundle);
    if (!prepared.ok) fail(prepared.code, prepared.message);
    return {
      prepareMs: prepared.ms,
      close,
      async capture(input: CaptureInput) {
        if (JSON.stringify(input.options) !== JSON.stringify(options))
          fail("capture.viewport", "Open a renderer per viewport");
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            void page.close().catch(() => {});
            reject(Object.assign(Error("Capture deadline"), { code: "capture.timeout" }));
          }, 30000);
        });
        const result = await Promise.race([
          timeout,
          page.evaluate(async (input) => {
            try {
              return { ok: true as const, out: window.simpresentary.capture(input) };
            } catch (error) {
              return {
                ok: false as const,
                error: {
                  code:
                    error && typeof error === "object" && "code" in error
                      ? String(error.code)
                      : "capture.failed",
                  message: error instanceof Error ? error.message : String(error),
                  diagnostics:
                    error && typeof error === "object" && "diagnostics" in error
                      ? error.diagnostics
                      : null,
                },
              };
            }
          }, input),
        ]).finally(() => clearTimeout(timer));
        if (!result.ok) throw Object.assign(new Error(result.error.message), result.error);
        const out = result.out;
        if (!out.png) fail("capture.failed", "No PNG generated");
        return {
          png: Buffer.from(out.png, "base64"),
          metadata: {
            ...out.metadata,
            browserVersion: version,
            browserPackage: process.env.SIMPRESENTARY_CHROMIUM
              ? "explicit SIMPRESENTARY_CHROMIUM override"
              : process.platform === "win32"
                ? "playwright@1.57.0 chromium"
                : "@sparticuz/chromium@143.0.4",
            platform: process.platform,
          },
        };
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
  async function close() {
    try {
      await browser?.close();
    } finally {
      await server.close();
    }
  }
}

export async function renderCapture(
  bundle: Parameters<typeof openRenderer>[0],
  input: CaptureInput,
  { handleSignals = true } = {},
) {
  const renderer = await openRenderer(bundle, input.options, handleSignals);
  try {
    return await renderer.capture(input);
  } finally {
    await renderer.close();
  }
}
