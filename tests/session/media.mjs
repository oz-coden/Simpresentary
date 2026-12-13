import { readFileSync } from "node:fs";

export const reverseProject = () =>
  JSON.parse(readFileSync("examples/phase2/reverse.json", "utf8"));
export function mediaProject(kind = "image", placement = "definition", fill = "hold", phaseUs = 0) {
  const d = reverseProject();
  const first = kind === "image" ? "raster" : "mark",
    second = first === "raster" ? "mark" : "raster";
  d.assets = JSON.parse(readFileSync("examples/phase2/project.json", "utf8")).assets.filter((a) =>
    a.mime.startsWith("image/"),
  );
  const box = d.objects[0];
  box.kind = kind;
  if (placement !== "base") box.assetId = placement === "both" ? second : first;
  if (placement !== "definition") box.base.assetId = first;
  Object.assign(d.animations[0], {
    fill,
    phaseUs,
    tracks: [
      {
        property: "assetId",
        keys: [
          { offsetUs: 0, value: first },
          { offsetUs: 500000, value: second },
          { offsetUs: 1000000, value: first },
        ],
      },
    ],
  });
  d.states[1].entry = [{ op: "retarget", id: "move" }];
  return d;
}
