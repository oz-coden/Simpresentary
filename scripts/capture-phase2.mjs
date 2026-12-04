import { writeFile } from "node:fs/promises";
import { loadDirectory, renderCapture } from "../packages/tools/dist/index.js";

const dir = new URL("../docs/validation/phase2-captures/", import.meta.url),
  bundle = await loadDirectory(new URL("../examples/phase2", import.meta.url).pathname),
  event = (type, timeUs = 0, rootSeq = 1) => ({ event: { type, payload: {}, timeUs, rootSeq } });
const cases = [
  ["network", bundle, { timeUs: 750000, operations: [] }],
  ["camera", bundle, { timeUs: 1000000, operations: [event("next")] }],
  ["retarget", bundle, { timeUs: 1250000, operations: [event("retarget", 500000)] }],
  [
    "custom",
    await loadDirectory(new URL("../examples/phase2", import.meta.url).pathname, "reverse.json"),
    {
      timeUs: 1250000,
      operations: [
        event("next"),
        { ...event("back", 1000000, 2), visual: { mode: "Custom", templateId: "return" } },
      ],
    },
  ],
];
for (const [name, b, input] of cases) {
  const out = await renderCapture(b, {
    ...input,
    seed: 1,
    options: { width: 1280, height: 720, dpr: 1 },
  });
  await writeFile(new URL(name + ".png", dir), out.png);
  await writeFile(new URL(name + ".png.json", dir), JSON.stringify(out.metadata, null, 2) + "\n");
  console.log(name, out.png.length, out.metadata.logicalHash);
}
