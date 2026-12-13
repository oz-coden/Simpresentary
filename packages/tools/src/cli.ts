import { localPath, WindowsReader, capture as winCapture } from "./windows.js";

async function inputFile(path: string) {
  if (process.platform !== "win32") return readFile(path, "utf8");
  const file = localPath(path),
    dir = new WindowsReader(dirname(file));
  try {
    return (await dir.read(basename(file), 128 * 1024 * 1024)).toString("utf8");
  } finally {
    await dir.close();
  }
}

import { open, readFile, unlink } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  createRuntime,
  fail,
  integer,
  type Log,
  parseJson,
  type RootEvent,
  type SegmentedLog,
  type Snapshot,
  type VisualSpec,
} from "@simpresentary/core";
import { loadDirectory } from "./io.js";
import { previewServer, renderCapture } from "./render.js";
export async function cli(args = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      project: { type: "string" },
      out: { type: "string" },
      "time-us": { type: "string" },
      seed: { type: "string" },
      width: { type: "string" },
      height: { type: "string" },
      dpr: { type: "string" },
      fit: { type: "string" },
      path: { type: "string" },
      snapshot: { type: "string" },
      log: { type: "string" },
      port: { type: "string" },
    },
  });
  const command = positionals[0];
  if (!["validate", "inspect", "render", "preview"].includes(command ?? ""))
    fail("cli.command", "Use validate, inspect, render, or preview");
  const manifest = localPath(values.project ?? "project.json"),
    bundle = await loadDirectory(dirname(manifest), basename(manifest)),
    { project } = bundle;
  if (command === "preview") {
    const server = await previewServer(bundle, Number(values.port ?? 4173));
    console.log(server.url);
    return server;
  }
  const timeUs = integer(Number(values["time-us"] ?? 0)),
    seed = integer(Number(values.seed ?? 1)),
    options = {
      width: integer(Number(values.width ?? 960), 1),
      height: integer(Number(values.height ?? 540), 1),
      dpr: Number(values.dpr ?? 1),
      fit: (values.fit ?? "fit") as "fit" | "fill",
    };
  if (command === "inspect") {
    const runtime = createRuntime(project, { seed });
    console.log(
      JSON.stringify(
        {
          projectHash: project.hash,
          logicalHash: runtime.stateHash(),
          viewport: project.definition.logicalViewport,
          states: project.definition.states.map((s) => s.id),
          objects: project.definition.objects,
          animations: project.definition.animations,
          camera: project.definition.objects.filter((o) => o.kind === "camera"),
          assets: project.definition.assets,
          diagnostics: [],
          scope: "Project structure and initial state; rendering is validated by validate/render",
        },
        null,
        2,
      ),
    );
    return;
  }
  if (values.snapshot && values.log) fail("capture.ambiguous", "Choose Snapshot or Log, not both");
  const input = {
    timeUs,
    seed,
    options,
    ...(values.path
      ? {
          operations: parseJson(await inputFile(values.path)) as unknown as {
            event: RootEvent;
            visual?: VisualSpec;
          }[],
        }
      : {}),
    ...(values.snapshot
      ? {
          snapshot: parseJson(
            await inputFile(values.snapshot),
            64 * 1024 * 1024,
            2000000,
            128,
          ) as unknown as Snapshot,
        }
      : {}),
    ...(values.log
      ? values.log.endsWith(".jsonl")
        ? { logLines: (await inputFile(values.log)).replace(/\n$/, "").split("\n") }
        : {
            log: parseJson(
              await inputFile(values.log),
              128 * 1024 * 1024,
              4000000,
              128,
            ) as unknown as Log | SegmentedLog,
          }
      : {}),
  };
  const capture = await renderCapture(bundle, input);
  if (command === "render") {
    if (!values.out) fail("cli.output", "render requires --out");
    await saveCapture(values.out, capture.png, capture.metadata);
  }
  console.log(
    JSON.stringify(
      { valid: true, ...(values.out ? { output: values.out } : {}), ...capture.metadata },
      null,
      2,
    ),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  void cli().catch((error) => {
    console.error(
      JSON.stringify({
        valid: false,
        code: error && typeof error === "object" && "code" in error ? error.code : "cli.failed",
        message: error instanceof Error ? error.message : String(error),
        diagnostics:
          error && typeof error === "object" && "diagnostics" in error
            ? error.diagnostics
            : undefined,
      }),
    );
    process.exitCode = 1;
  });

async function saveCapture(path: string, png: Uint8Array, metadata: unknown) {
  if (process.platform === "win32") return winCapture(path, png, metadata);
  const first = await open(path, "wx");
  let second: Awaited<ReturnType<typeof open>> | undefined;
  try {
    second = await open(path + ".json", "wx");
    await first.writeFile(png);
    await second.writeFile(JSON.stringify(metadata, null, 2) + "\n");
  } catch (error) {
    await unlink(path);
    if (second) await unlink(path + ".json");
    throw error;
  } finally {
    await first.close();
    await second?.close();
  }
}
