import { readFileSync } from "node:fs";

export const reverseProject = () =>
  JSON.parse(readFileSync("examples/phase2/reverse/project.simpresentary.json", "utf8"));
export function mediaProject(kind = "image", placement = "definition", fill = "hold", phaseUs = 0) {
  const d = reverseProject();
  const first = kind === "image" ? "raster" : "mark",
    second = first === "raster" ? "mark" : "raster";
  d.assets = JSON.parse(
    readFileSync("examples/phase2/project.simpresentary.json", "utf8"),
  ).assets.filter((a) => a.mime.startsWith("image/"));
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

export function fadeProject(kind, parent, placement = "base") {
  const d = mediaProject(kind, placement);
  const box = d.objects[0];
  if (parent) {
    d.objects.push({ id: "root", kind: "group", base: { opacity: 0 } });
    box.parentId = "root";
    d.animations[0].targetId = "root";
  } else box.base.opacity = 0;
  d.animations[0].tracks = [
    {
      property: "opacity",
      keys: [0, 1, 0].map((value, i) => ({ offsetUs: i * 500000, value })),
    },
  ];
  d.states[1].entry = [{ op: "start", id: "move" }];
  return d;
}
