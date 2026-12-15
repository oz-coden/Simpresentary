// All mutation helpers operate on a working copy. The server validates one revision per gesture.
export function fresh(list, prefix) {
  const taken = new Set(list.map((o) => o.id));
  let i = 1;
  while (taken.has(prefix + i)) i++;
  return prefix + i;
}
export function subtree(objects, ids) {
  const all = new Set(ids);
  for (let depth = 0; depth < 32; depth++) {
    const count = all.size;
    for (const o of objects) if (all.has(o.parent)) all.add(o.id);
    if (count === all.size) break;
  }
  return objects.filter((o) => all.has(o.id));
}
export function paste(objects, source) {
  const ids = new Map(),
    roots = [];
  const copies = structuredClone(source);
  for (const o of copies) {
    const id = fresh(objects, o.kind);
    // Pasting copies objects without the animation that instantiates a template.
    delete o.template;
    ids.set(o.id, id);
    o.id = id;
    objects.push(o);
  }
  for (const o of copies) {
    if (o.connection) {
      for (const end of ["from", "to"])
        o.connection[end] = ids.get(o.connection[end]) ?? o.connection[end];
      roots.push(o.id);
      continue;
    }
    if (o.parent) o.parent = ids.get(o.parent);
    else {
      roots.push(o.id);
      o.x = (o.x ?? 0) + 24;
      o.y = (o.y ?? 0) + 24;
    }
  }
  return roots;
}
export function remove(scene, ids) {
  const deleted = new Set(subtree(scene.objects, ids).map((o) => o.id));
  for (const o of scene.objects)
    if (o.connection && (deleted.has(o.connection.from) || deleted.has(o.connection.to)))
      deleted.add(o.id);
  scene.objects = scene.objects.filter((o) => !deleted.has(o.id));
  for (const step of scene.steps) {
    step.animations = step.animations.filter((a) => !deleted.has(a.target));
    if (step.animations.length) step.animations[0].start = "click";
  }
}
export function group(scene, items) {
  const space = items[0].space ?? "world";
  if (items.some((o) => o.template || (o.space ?? "world") !== space))
    throw Error("同じ座標系の通常オブジェクトを選択してください");
  const id = fresh(scene.objects, "group");
  const group = { id, kind: "group", space };
  scene.objects.splice(scene.objects.indexOf(items[0]), 0, group);
  for (const o of items) {
    delete o.space;
    o.parent = id;
  }
  return [id];
}
export function ungroup(scene, g) {
  const children = scene.objects.filter((o) => o.parent === g.id);
  if (
    scene.objects.some((o) => o.connection?.from === g.id || o.connection?.to === g.id) ||
    g.template ||
    scene.steps.some((s) =>
      s.animations.some((a) => a.target === g.id || children.some((o) => o.id === a.target)),
    )
  )
    throw Error("接続先や演出に使われているグループは解除できません");
  const angle = ((g.rotation ?? 0) * Math.PI) / 180,
    k = g.scale ?? 1;
  for (const o of children) {
    const x = o.x ?? 0,
      y = o.y ?? 0;
    o.x = (g.x ?? 0) + k * (Math.cos(angle) * x - Math.sin(angle) * y);
    o.y = (g.y ?? 0) + k * (Math.sin(angle) * x + Math.cos(angle) * y);
    o.rotation = (o.rotation ?? 0) + (g.rotation ?? 0);
    o.scale = (o.scale ?? 1) * k;
    o.opacity = (o.opacity ?? 1) * (g.opacity ?? 1);
    delete o.parent;
    if (g.space) o.space = g.space;
  }
  scene.objects = scene.objects.filter((o) => !children.includes(o));
  scene.objects.splice(scene.objects.indexOf(g), 1, ...children);
  return children.map((o) => o.id);
}
export function arrange(items, boxes, mode) {
  const axis = mode.endsWith("X") ? "x" : "y",
    size = axis === "x" ? "w" : "h";
  const nodes = items.map((o) => ({ o, b: boxes.get(o.id) }));
  if (nodes.some((n) => !n.b)) throw Error("表示中のオブジェクトを選択してください");
  nodes.sort((a, b) => a.b[axis] - b.b[axis]);
  const left = nodes[0].b[axis],
    right = Math.max(...nodes.map((n) => n.b[axis] + n.b[size]));
  const gap = (right - left - nodes.reduce((sum, n) => sum + n.b[size], 0)) / (nodes.length - 1);
  let start = left;
  for (const { o, b } of nodes) {
    const target = mode.startsWith("space")
      ? start
      : mode.startsWith("center")
        ? (left + right - b[size]) / 2
        : left;
    o[axis] = (o[axis] ?? 0) + (target - b[axis]) / b.unit;
    start += gap + b[size];
  }
}
