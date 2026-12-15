import { unlink } from "node:fs/promises";
import { backingSize, type DrawOptions } from "@simpresentary/browser";
import { fail } from "@simpresentary/core";
import { jsonBytes } from "./author.js";
import { localPath, publish } from "./files.js";

const maxPixels = 16_000_000;
export function assertCaptureViewport(options: DrawOptions) {
  const { width, height, dpr, fit } = options;
  const pixels = backingSize(options);
  if (
    !Number.isInteger(width) ||
    width < 1 ||
    !Number.isInteger(height) ||
    height < 1 ||
    width > 16384 ||
    height > 16384 ||
    !(dpr >= 0.1 && dpr <= 8) ||
    !["fit", "fill"].includes(fit ?? "fit") ||
    pixels.width < 1 ||
    pixels.height < 1 ||
    pixels.width * pixels.height > maxPixels
  )
    fail("viewport.budget", "Use fit/fill and at most 16 MP");
}

export async function saveCapture(path: string, png: Buffer, metadata: unknown) {
  const file = localPath(path);
  await publish(file, png);
  try {
    await publish(`${file}.json`, jsonBytes(metadata));
  } catch (e) {
    await unlink(file).catch((error) => console.error("cleanup.failed", error.code, error.message));
    throw e;
  }
}
export function diagnostic(error: unknown) {
  const e = error as {
    code?: string;
    message?: string;
    diagnostics?: Record<string, unknown>[];
    outputs?: string[];
    targets?: unknown[];
  };
  const code = e?.code ?? "cli.failed",
    message = e?.message ?? "Request failed";
  return {
    valid: false,
    code,
    message,
    outputs: e?.outputs ?? [],
    targets: e?.targets ?? [],
    diagnostics: (e?.diagnostics?.length ? e.diagnostics : [{ code, message }]).map((d) => ({
      severity: "error",
      path: "/",
      hint: "Check the selected IDs, references, units and input files",
      ...d,
    })),
    uninspected: ["remaining work after failure"],
  };
}
