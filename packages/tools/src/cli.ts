import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { fail, integer, parseJson } from "@simpresentary/core";
import { compileProject } from "@simpresentary/project";
import { initialize, inputFile, inspect, openProject, revision, saveProject } from "./author.js";
import { batch, contactSheet, diagnostic, saveCapture } from "./batch.js";
import { minimal, presets } from "./helper.js";
import { candidates, operations, origin, plan } from "./plan.js";
import { previewServer, renderCapture } from "./render.js";
import { localPath } from "./windows.js";

const source = "project seed snapshot log width height fit dpr";
const capture = source + " time-us path state visit epoch content-us through-root logical";
const usage: Record<string, string> = {
  init: "out id title width height seed entry background script split font",
  presets: "",
  validate: capture + " out",
  inspect: capture + " kind id depth limit out",
  patch: "project patch dry-run out split seed",
  convert: "project out split seed",
  render: capture + " out",
  batch: source + " plan out limit",
  review: source + " plan limit",
  "contact-sheet": "manifest out columns rows tile-width gap",
  preview: "project port",
  present: "project seed lan cert key restore port",
};
const descriptions: Record<string, string> = {
  init: "Create a new .json revision with the bundled Japanese subset. --seed applies to verification.",
  presets: "TypeScript generators available in helper.ts",
  validate: "Compile, verify assets and draw the selected sample.",
  inspect:
    "--kind summary|objects|states|animations|assets|notes|graph|camera|variables|visuals|events [--id ID], paths or runtime",
  patch: "--patch FILE and either --dry-run or --out NEW.json",
  convert: "--out NEW.json [--split]. Existing assets are checked by digest.",
  render: "--out NEW.png. --time-us is absolute T. State and visit assert an explicit route.",
  batch: "--plan FILE --out EXISTING_DIRECTORY. At most 64 independent samples.",
  review: "--plan FILE. Report selected samples without writing images.",
  "contact-sheet": "--manifest DIR/batch.json --out EXISTING_DIRECTORY",
  preview: "Private loopback preview. Prints URL and stays running.",
  present: "Use npm run present -- --project FILE. See docs/present.md for secure LAN options.",
};
const flags = new Set(["dry-run", "split", "json", "help", "logical"]);
const required = (v: string | undefined, key: string) =>
  v || fail("cli.required", "Missing --" + key);
const num = (v: string | undefined, d: number) =>
  v === undefined
    ? d
    : /^\d+$/.test(v)
      ? integer(Number(v))
      : fail("cli.number", "Expected unsigned decimal integer");
const read = async (path: string) => parseJson((await inputFile(path, 4 * 1024 * 1024)).toString());
export async function cli(args = process.argv.slice(2)) {
  const command = args.find((a) => !a.startsWith("-")) ?? "";
  if (command && !Object.hasOwn(usage, command)) fail("cli.command", "Unknown command. Use --help");
  const keys = (usage[command] ?? "").split(" ").filter(Boolean);
  const { values, positionals, tokens } = parseArgs({
    args,
    allowPositionals: true,
    tokens: true,
    options: Object.fromEntries(
      [...keys, "json", "help"].map((k) => [k, { type: flags.has(k) ? "boolean" : "string" }]),
    ),
  });
  const options = tokens.filter((t) => t.kind === "option").map((t) => t.name);
  if (new Set(options).size !== options.length || positionals.length > 1)
    fail("cli.ambiguous", "Use one command and specify each option once");
  const v = values as Record<string, string | undefined>;
  const emit = (x: object) => {
    const result = {
      valid: true,
      diagnosticVersion: 1,
      command,
      diagnostics: [],
      outputs: [],
      ...x,
    };
    console.log(JSON.stringify(result, null, v.json ? 0 : 2));
    if (!result.valid) process.exitCode = 1;
  };
  if (!command || v.help) {
    const help = Object.fromEntries(
      (command ? [command] : Object.keys(usage)).map((k) => [
        k,
        {
          description: descriptions[k],
          options: usage[k]
            ?.split(" ")
            .filter(Boolean)
            .map((x) => "--" + x),
        },
      ]),
    );
    return v.json
      ? emit({ help })
      : console.log(
          "npm run cli -- COMMAND [--json] [--help]\n" +
            Object.entries(help)
              .map(([k, h]) => k + "  " + h.description + "\n  " + h.options?.join(" "))
              .join("\n"),
        );
  }
  if (command === "present") fail("cli.entry", descriptions.present ?? "npm run present");
  if (command === "presets") return emit({ presets });
  const seed = num(v.seed, 1);
  if (command === "contact-sheet")
    return emit(
      await contactSheet(
        required(v.manifest, "manifest"),
        localPath(required(v.out, "out")),
        num(v.columns, 2),
        num(v["tile-width"], 480),
        num(v.gap, 16),
        num(v.rows, 3),
      ),
    );
  if (command === "init") {
    const path = required(v.out, "out");
    const doc = minimal({
      id: v.id ?? "talk",
      title: v.title ?? "発表タイトル",
      width: num(v.width, 1280),
      height: num(v.height, 720),
      entry: v.entry ?? "start",
      background: v.background ?? "#f6f4ed",
      script: v.script ?? "はじめに",
    });
    const { bundle, report } = await initialize(compileProject(doc), seed, v.font);
    return emit({
      ...report,
      projectHash: bundle.project.hash,
      seed,
      outputs: await saveProject(bundle, path, !!v.split),
    });
  }
  const manifest = localPath(v.project ?? "project.json"),
    bundle = await openProject(manifest),
    { project } = bundle;
  if (command === "preview") {
    const server = await previewServer(bundle, num(v.port, 4173));
    if (v.json) emit({ url: server.url });
    else console.log(server.url);
    return server;
  }
  if (command === "patch" || command === "convert") {
    const dry = !!v["dry-run"];
    if (dry === !!v.out || (dry && v.split))
      fail("cli.output", "Use either --dry-run or --out new.json");
    const patch =
      command === "patch"
        ? ((await read(required(v.patch, "patch"))) as unknown as Parameters<typeof revision>[1])
        : undefined;
    const result = await revision(project, patch, dirname(manifest), dry, seed);
    if (!dry && (await openProject(manifest)).project.hash !== project.hash)
      fail("patch.conflict", "Input revision changed");
    return emit({
      ...result.report,
      outputs: dry ? [] : await saveProject(result.bundle, required(v.out, "out"), !!v.split),
    });
  }
  if (command === "inspect" && v.kind !== "runtime") {
    if (
      options.some(
        (k) =>
          ![
            "project",
            "out",
            "json",
            "kind",
            "id",
            "seed",
            ...(v.kind === "paths" ? ["depth", "limit"] : []),
          ].includes(k),
      )
    )
      fail("inspect.scope", "Use --kind runtime for execution");
    if (v.kind === "paths")
      return emit({
        projectHash: project.hash,
        ...candidates(project, num(v.depth, 6), num(v.limit, 64)),
      });
    return emit(inspect(project, seed, v.kind, v.id));
  }
  if (
    command === "inspect" &&
    (v.id !== undefined || v.depth !== undefined || v.limit !== undefined)
  )
    fail("inspect.scope", "Runtime selection uses route assertions");
  const optionsView = {
    width: num(v.width, 960),
    height: num(v.height, 540),
    dpr: Number(v.dpr ?? 1),
    fit: (v.fit ?? "fit") as "fit" | "fill",
  };
  const { width, height, dpr, fit } = optionsView;
  if (
    !width ||
    !height ||
    width > 16384 ||
    height > 16384 ||
    !(dpr >= 0.1 && dpr <= 8) ||
    !["fit", "fill"].includes(fit) ||
    width * height * dpr * dpr > 16000000
  )
    fail("viewport.budget", "Use fit/fill and at most 16 MP");
  const base = { ...(await origin(v)), timeUs: num(v["time-us"], 0), options: optionsView };
  if (command === "batch" || command === "review") {
    const selected = plan(project, await read(required(v.plan, "plan")), base, num(v.limit, 64));
    return emit(
      await batch(
        bundle,
        selected,
        command === "batch" ? localPath(required(v.out, "out")) : undefined,
      ),
    );
  }
  if ((v.state || v.visit) && !v.path && !v.snapshot && !v.log)
    fail("capture.ambiguous", "Provide a path, Snapshot or complete Log with state or visit");
  const input = {
    ...base,
    ...(v.path !== undefined ? { operations: operations(await read(v.path)) } : {}),
    logicalOnly: !!v.logical,
    ...(v["through-root"] !== undefined ? { throughRoot: num(v["through-root"], 0) } : {}),
    expect: {
      ...(v.state !== undefined ? { stateId: v.state } : {}),
      ...(v.visit !== undefined ? { visitUid: v.visit } : {}),
      ...(v.epoch !== undefined ? { epoch: num(v.epoch, 0) } : {}),
      ...(v["content-us"] !== undefined ? { contentUs: num(v["content-us"], 0) } : {}),
    },
  };
  const result = await renderCapture(bundle, input);
  if (command === "render") {
    const out = required(v.out, "out");
    await saveCapture(out, result.png, result.metadata);
    return emit({ output: out, outputs: [out, out + ".json"], ...result.metadata });
  }
  return emit(result.metadata);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  void cli().catch((e) => {
    const json = process.argv.includes("--json");
    const body = JSON.stringify({ diagnosticVersion: 1, ...diagnostic(e) });
    if (json) console.log(body);
    else console.error(body);
    process.exitCode = 1;
  });
