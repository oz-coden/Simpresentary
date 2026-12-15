import { parseArgs } from "node:util";
import { fail, frameAt, integer } from "@simpresentary/core";
import { publish } from "./files.js";
import { handout } from "./handout.js";
import {
  assertCaptureViewport,
  diagnostic,
  openProject,
  previewServer,
  renderCapture,
  saveCapture,
  saveProject,
} from "./index.js";

async function main() {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      project: { type: "string" },
      scene: { type: "string" },
      step: { type: "string" },
      ms: { type: "string" },
      out: { type: "string" },
      port: { type: "string" },
    },
  });
  if (positionals.length !== 1 || !v.project)
    throw Error("validate | preview | capture | handout | copy --project DIR");
  const bundle = await openProject(v.project);
  const { definition: d, hash } = bundle.project;
  switch (positionals[0]) {
    case "validate":
      return {
        valid: true,
        hash,
        scenes: d.scenes.map((s) => ({ id: s.id, steps: s.steps.length })),
      };
    case "preview": {
      const server = await previewServer(bundle, integer(Number(v.port ?? 0)));
      return server.url;
    }
    case "handout": {
      if (!v.out?.endsWith(".html")) throw Error("Specify --out FILE.html");
      const html = await handout(bundle);
      await publish(v.out, html);
      return { out: v.out, bytes: html.length };
    }
    case "copy":
      return saveProject(bundle, v.out ?? fail("output.required", "Specify --out DIR"));
    case "capture": {
      if (!v.out?.endsWith(".png")) throw Error("Specify --out FILE.png");
      const input = {
        scene: integer(Number(v.scene ?? 1), 1) - 1,
        step: integer(Number(v.step ?? 0)),
        elapsedUs: integer(Number(v.ms ?? 0) * 1000),
        options: { ...d.viewport, dpr: 1 },
      };
      frameAt(d, input, input.elapsedUs);
      assertCaptureViewport(input.options);
      const result = await renderCapture(bundle, input);
      await saveCapture(v.out, result.png, result.metadata);
      return result.metadata;
    }
    default:
      throw Error("Unknown command");
  }
}
main()
  .then((x) => console.log(typeof x === "string" ? x : JSON.stringify(x)))
  .catch((e) => {
    console.error(JSON.stringify(diagnostic(e)));
    process.exitCode = 1;
  });
