import { unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { backingSize, type DrawOptions } from "@simpresentary/browser";
import { fail, identifier, integer, parseJson } from "@simpresentary/core";
import { directory, inputFile, jsonBytes, publish } from "./author.js";
import { bytesHash } from "./io.js";
import { decodeJsonText } from "./json.js";
import { LinuxReader } from "./linux-reader.js";
import { limits, type plan } from "./plan.js";
import { launchBrowser, openRenderer } from "./render.js";
import { component, localPath, capture as winCapture } from "./windows.js";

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
  if (process.platform === "win32") return winCapture(path, png, metadata);
  const file = localPath(path),
    root = await LinuxReader.create(dirname(file)),
    name = component(basename(file));
  try {
    await root.publish(name, png);
    try {
      await root.publish(name + ".json", jsonBytes(metadata));
    } catch (e) {
      await unlink(root.child(name));
      throw e;
    }
  } finally {
    await root.close();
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
interface Tile {
  id: string;
  file: string;
  sha256: string;
  stateId: string;
  visitUid: string;
  sessionUs: number;
  pathId: string;
}
export async function batch(
  bundle: Parameters<typeof openRenderer>[0],
  planned: ReturnType<typeof plan>,
  out?: string,
) {
  if (planned.items.length > limits.captures) fail("plan.budget", "Too many captures");
  const first = planned.items[0] ?? fail("plan.empty", "No captures");
  assertCaptureViewport(first.input.options);
  const renderer = await openRenderer(bundle, first.input.options);
  const results = [],
    diagnostics = [],
    outputs: string[] = [],
    tiles: Tile[] = [];
  try {
    for (const { id, pathId, steps, input } of planned.items) {
      try {
        const { png, metadata: m } = await renderer.capture(input);
        const file = id + ".png";
        const tile = {
          id,
          file,
          sha256: bytesHash(png),
          stateId: m.stateId,
          visitUid: m.visitUid,
          sessionUs: m.sessionUs,
          pathId,
        };
        const report = (
          m.diagnostics as { objectId?: string; code: string; severity?: string }[]
        ).map((d) => ({
          captureId: id,
          sessionUs: m.sessionUs,
          category:
            d.code === "text.overflow"
              ? "layout"
              : d.code.startsWith("restore.")
                ? "information"
                : "heuristic",
          path: d.objectId ? "/objects/" + d.objectId : "/",
          severity: "warning",
          ...d,
        }));
        if (out) {
          await saveCapture(join(out, file), png, {
            ...m,
            captureId: id,
            pathId,
            steps,
            sha256: tile.sha256,
            diagnostics: report,
          });
          outputs.push(file, file + ".json");
          tiles.push(tile);
        }
        diagnostics.push(...report);
        results.push({
          id,
          pathId,
          steps,
          valid: true,
          stateId: m.stateId,
          visitUid: m.visitUid,
          sessionUs: m.sessionUs,
          contentUs: m.contentUs,
          epoch: m.epoch,
          logicalHash: m.logicalHash,
          viewEffect: m.viewEffect,
          sha256: tile.sha256,
        });
      } catch (e) {
        const err = diagnostic(e);
        diagnostics.push(
          ...err.diagnostics.map((d) => ({ ...d, captureId: id, sessionUs: input.timeUs })),
        );
        results.push({ id, valid: false, code: err.code, message: err.message });
      }
    }
  } finally {
    await renderer.close();
  }
  const valid = results.every((r) => r.valid) && !planned.omitted.length;
  const report = {
    version: 1,
    valid,
    access: "private",
    projectHash: bundle.project.hash,
    limits,
    prepareMs: renderer.prepareMs,
    scope: "Independent samples, in plan order",
    results,
    tiles,
    diagnostics,
    omitted: planned.omitted,
    unusedPaths: planned.unusedPaths,
    uninspected: [
      "other routes, guards, automatic visits and times",
      "loop coverage",
      "alpha and exact curves",
      "meaning and text beyond first 256 overlap peers",
      "other devices",
    ],
    outputs,
  };
  if (out) {
    try {
      await publish(
        join(out, "batch.json"),
        jsonBytes({ ...report, outputs: [...outputs, "batch.json"] }),
      );
      outputs.push("batch.json");
    } catch (e) {
      return { ...report, valid: false, manifestError: diagnostic(e) };
    }
  }
  return report;
}
export async function contactSheet(
  manifest: string,
  out: string,
  columns = 2,
  width = 480,
  gap = 16,
  rows = 3,
) {
  if (
    integer(columns, 1) > 6 ||
    integer(rows, 1) > 8 ||
    integer(width, 240) > 1200 ||
    integer(gap, 0) > 96
  )
    fail("sheet.layout", "Columns 1..6, rows 1..8, tile 240..1200, gap 0..96");
  const doc = parseJson(
    decodeJsonText(await inputFile(manifest, 16 * 1024 * 1024)),
    16 * 1024 * 1024,
  ) as unknown as { version: number; tiles: Tile[]; access: string; projectHash: string };
  if (
    doc.version !== 1 ||
    doc.access !== "private" ||
    !Array.isArray(doc.tiles) ||
    !doc.tiles.length ||
    doc.tiles.length > limits.captures
  )
    fail("sheet.manifest", "Expected private batch with successful tiles");
  const height = Math.round((width * 9) / 16),
    w = columns * (width + gap) + gap,
    h = rows * (height + 62 + gap) + gap;
  if (w * h > maxPixels || w > 8192 || h > 8192) fail("sheet.budget", "Reduce rows or columns");
  const reader = await directory(dirname(localPath(manifest)));
  const outputs: string[] = [],
    pages = [];
  try {
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage();
      const per = columns * rows;
      for (let i = 0; i < doc.tiles.length; i += per) {
        const slice = doc.tiles.slice(i, i + per);
        await page.evaluate(
          ({ w, h }) => {
            const c = document.createElement("canvas");
            c.width = w;
            c.height = h;
            document.body.replaceChildren(c);
            const ctx = c.getContext("2d");
            if (ctx) {
              ctx.fillStyle = "#111d30";
              ctx.fillRect(0, 0, w, h);
            }
          },
          { w, h },
        );
        for (const [j, t] of slice.entries()) {
          if (
            t.file !== component(identifier(t.id)) + ".png" ||
            typeof t.visitUid !== "string" ||
            t.visitUid.length > 100
          )
            fail("sheet.tile", "Invalid tile");
          identifier(t.pathId);
          identifier(t.stateId);
          integer(t.sessionUs);
          const data = await reader.read(t.file, 64 * 1024 * 1024);
          if (
            bytesHash(data) !== t.sha256 ||
            data.length < 24 ||
            !data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
            data.readUInt32BE(16) * data.readUInt32BE(20) > maxPixels
          )
            fail("sheet.png", "Expected original PNG within 16 MP");
          await page.evaluate(
            async ({ src, x, y, width, height, a, b }) => {
              const img = new Image();
              img.src = "data:image/png;base64," + src;
              await img.decode();
              const ctx = document.querySelector("canvas")?.getContext("2d");
              if (!ctx) throw Error("sheet.canvas");
              const s = Math.min(width / img.width, height / img.height),
                dw = s * img.width,
                dh = s * img.height;
              ctx.imageSmoothingQuality = "high";
              ctx.drawImage(img, x + (width - dw) / 2, y + (height - dh) / 2, dw, dh);
              ctx.font = "bold 16px monospace";
              ctx.fillStyle = "#f5fbff";
              ctx.fillText(a, x, y + height + 22, width);
              ctx.font = "14px monospace";
              ctx.fillStyle = "#8cdcca";
              ctx.fillText(b, x, y + height + 45, width);
              img.src = "";
            },
            {
              src: data.toString("base64"),
              x: gap + (j % columns) * (width + gap),
              y: gap + Math.floor(j / columns) * (height + 62 + gap),
              width,
              height,
              a: t.id + " / " + t.pathId,
              b: t.stateId + " · " + t.visitUid + " · " + t.sessionUs + " us",
            },
          );
        }
        const image = await page.evaluate(
          () => document.querySelector("canvas")?.toDataURL("image/png").split(",")[1],
        );
        if (!image) fail("sheet.canvas", "No sheet");
        const file: string = "sheet-" + String(pages.length + 1).padStart(2, "0") + ".png";
        const meta = {
          access: "private",
          projectHash: doc.projectHash,
          file,
          width: w,
          height: h,
          columns,
          rows,
          gap,
          tiles: slice,
        };
        await saveCapture(join(out, file), Buffer.from(image, "base64"), meta);
        pages.push(meta);
        outputs.push(file, file + ".json");
      }
    } finally {
      await browser.close();
    }
  } catch (e) {
    throw Object.assign(e as Error, { outputs });
  } finally {
    await reader.close();
  }
  return {
    pages,
    outputs,
    scope: "successful tiles only",
    uninspected: ["original resolution and content meaning"],
  };
}
