import { type Element, fail, identifier, type Project, schedule } from "@simpresentary/core";

export function safeRelativePath(path: string): string {
  if (
    !/^[A-Za-z0-9_./-]+$/.test(path) ||
    path.includes("\\") ||
    path.startsWith("/") ||
    path.split("/").some((x) => x === "" || x === "." || x === "..")
  )
    fail("path.invalid", "Only normalized root-relative paths allowed");
  return path;
}
function index<T extends { id: string }>(items: T[]) {
  const map = new Map(items.map((x) => [identifier(x.id), x]));
  if (map.size !== items.length) fail("id.duplicate", "IDs must be unique in each collection");
  return map;
}
// The revision compiler supplies a baseline only when all shared inputs match.
export function validateDefinition(d: Project, previous?: Project) {
  identifier(d.projectId);
  if (
    !previous ||
    previous.scenes.length !== d.scenes.length ||
    d.scenes.some((scene, i) => scene.id !== previous.scenes[i]?.id)
  )
    index(d.scenes);
  const changedScenes = previous
    ? d.scenes.filter((s, i) => {
        const old = previous.scenes[i];
        return (
          !old ||
          (s !== old &&
            (s.layers !== old.layers ||
              s.objects !== old.objects ||
              s.steps !== old.steps ||
              s.views !== old.views ||
              s.camera !== old.camera))
        );
      })
    : d.scenes;
  if (previous && !changedScenes.length) return;
  const assets = index(d.assets),
    styles = index(d.styles),
    layers = index(d.layers);
  if (!previous)
    for (const a of d.assets) {
      if (!safeRelativePath(a.path).startsWith(`assets/${a.sha256}.`))
        fail("asset.hash", "Asset filename must match SHA-256");
    }
  function font(id?: string) {
    if (id && !assets.get(id)?.mime.startsWith("font/")) fail("asset.font", `Unknown font ${id}`);
  }
  if (!previous) for (const s of d.styles) font(s.fontId);
  function check(objects: Element[], shared: boolean) {
    const all = index(objects);
    for (const o of objects) {
      if (
        o.id === "camera" ||
        (o.space && (o.parent || shared)) ||
        (o.template && (shared || o.parent))
      )
        fail("object.scope", `Invalid scope for ${o.id}`);
      if (o.style && !styles.has(o.style)) fail("style.missing", `Unknown style ${o.style}`);
      font(o.fontId);
      if (
        (o.kind === "text") !== (o.text !== undefined) ||
        (o.kind === "line") !== !!(o.points || o.connection) ||
        (o.kind === "image") !== !!o.asset
      )
        fail("object.kind", `Missing or incompatible content for ${o.id}`);
      if (o.asset && !assets.get(o.asset)?.mime.startsWith("image/"))
        fail("asset.image", `Unknown image ${o.asset}`);
      if (["image", "rect", "ellipse"].includes(o.kind) && !(o.width && o.height))
        fail("object.size", `Size required for ${o.id}`);
      let p = o.parent,
        depth = 0;
      while (p) {
        const parent = all.get(p);
        if (parent?.kind !== "group" || ++depth > 32)
          fail("object.parent", `Missing group, cycle or excessive depth for ${o.id}`);
        p = parent.parent;
      }
    }
    for (const o of objects) {
      const c = o.connection;
      if (!c) continue;
      if (
        o.points ||
        o.parent ||
        o.template ||
        c.from === c.to ||
        o.x ||
        o.y ||
        o.rotation ||
        (o.scale ?? 1) !== 1
      )
        fail("connection.shape", "Connect two distinct objects with a top-level line");
      for (const id of [c.from, c.to]) {
        let target = all.get(id);
        if (!target || target.kind === "line") fail("connection.target", "Invalid endpoint");
        while (target.parent) {
          const parent = all.get(target.parent);
          if (!parent) fail("object.parent", "Missing parent");
          target = parent;
        }
        if (target.template || (target.space ?? "world") !== (o.space ?? "world"))
          fail("connection.space", "Endpoints must share the connector space and have no clones");
      }
    }
    return all;
  }
  if (!previous) for (const l of d.layers) check(l.objects, true);
  for (const scene of changedScenes) {
    for (const id of index(scene.layers ?? []).keys())
      if (!layers.has(id)) fail("layer.missing", `Unknown layer ${id}`);
    const objects = check(scene.objects, false);
    for (const step of scene.steps)
      for (const a of step.animations) {
        if (
          objects.get(a.target)?.connection &&
          (a.path || Object.keys(a.to ?? {}).some((k) => k !== "opacity"))
        )
          fail("connection.animation", "Animate the endpoints or the line opacity");
        if (!!objects.get(a.target)?.template !== !!a.cloneEveryMs)
          fail("clone.template", "Clone animations require a template root");
      }
    schedule(scene, d.viewport);
  }
}
