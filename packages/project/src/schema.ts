import { maxNoteLength } from "@simpresentary/core";
import { Type as T, type TProperties } from "@sinclair/typebox";

const obj = <P extends TProperties>(p: P) => T.Object(p, { additionalProperties: false });
const opt = T.Optional;
const id = T.String({ pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$" });
const color = T.String({ pattern: "^#[a-fA-F0-9]{6}([a-fA-F0-9]{2})?$" });
const length = T.Number({ exclusiveMinimum: 0, maximum: 1e7 });
const fraction = T.Number({ minimum: 0, maximum: 1 });
const point = obj({ x: T.Number(), y: T.Number() });
const path = T.Array(point, { minItems: 2, maxItems: 1024 });
const camera = { x: opt(T.Number()), y: opt(T.Number()), scale: opt(length) };
const transform = { ...camera, rotation: opt(T.Number()), opacity: opt(fraction) };
const style = {
  fill: opt(color),
  stroke: opt(color),
  strokeWidth: opt(length),
  fontSize: opt(length),
  weight: opt(T.Integer({ minimum: 100, maximum: 900 })),
  fontId: opt(id),
  align: opt(T.Union([T.Literal("left"), T.Literal("center"), T.Literal("right")])),
};
const port = opt(
  T.Union([
    T.Literal("center"),
    T.Literal("left"),
    T.Literal("right"),
    T.Literal("top"),
    T.Literal("bottom"),
  ]),
);
const objects = T.Array(
  obj({
    id,
    kind: T.Union([
      T.Literal("rect"),
      T.Literal("ellipse"),
      T.Literal("line"),
      T.Literal("text"),
      T.Literal("image"),
      T.Literal("group"),
    ]),
    ...transform,
    ...style,
    parent: opt(id),
    space: opt(T.Union([T.Literal("world"), T.Literal("screen")])),
    style: opt(id),
    template: opt(T.Boolean()),
    width: opt(length),
    height: opt(length),
    radius: opt(T.Number({ minimum: 0 })),
    points: opt(path),
    connection: opt(
      obj({
        from: id,
        to: id,
        fromPort: port,
        toPort: port,
        route: T.Union([T.Literal("straight"), T.Literal("elbow"), T.Literal("curve")]),
        bend: opt(T.Number({ minimum: -1e7, maximum: 1e7 })),
      }),
    ),
    text: opt(T.String({ maxLength: 100000 })),
    asset: opt(id),
  }),
  { maxItems: 10000 },
);
const animation = obj({
  target: id,
  start: T.Union([T.Literal("click"), T.Literal("with"), T.Literal("after")]),
  delayMs: opt(T.Integer({ minimum: 0, maximum: 86400000 })),
  durationMs: T.Integer({ minimum: 0, maximum: 86400000 }),
  repeat: opt(T.Union([T.Literal("forever"), T.Integer({ minimum: 1, maximum: 1000000 })])),
  cloneEveryMs: opt(T.Integer({ minimum: 1, maximum: 86400000 })),
  easing: opt(
    T.Union([
      T.Literal("linear"),
      T.Literal("hold"),
      T.Literal("ease-in"),
      T.Literal("ease-out"),
      T.Literal("ease-in-out"),
      T.Tuple([fraction, fraction, fraction, fraction]),
    ]),
  ),
  to: opt(obj(transform)),
  keyframes: opt(
    T.Array(obj({ atMs: T.Integer({ minimum: 1, maximum: 86399999 }), to: obj(transform) }), {
      maxItems: 1024,
    }),
  ),
  path: opt(path),
});
export const sceneSchema = obj({
  id,
  camera: opt(obj(camera)),
  views: opt(
    T.Array(
      obj({
        name: T.String({ minLength: 1, maxLength: 80 }),
        x: T.Number(),
        y: T.Number(),
        scale: length,
      }),
      { maxItems: 128 },
    ),
  ),
  background: opt(color),
  objects,
  layers: opt(T.Array(obj({ id, visible: T.Boolean() }))),
  notes: opt(T.String({ maxLength: maxNoteLength })),
  steps: T.Array(
    obj({
      name: opt(T.String({ maxLength: 100 })),
      animations: T.Array(animation, { maxItems: 1024 }),
    }),
    { maxItems: 4096 },
  ),
});
const asset = obj({
  id,
  path: T.String({ pattern: "^assets/[a-f0-9]{64}\\.[a-z0-9]+$" }),
  sha256: T.String({ pattern: "^[a-f0-9]{64}$" }),
  bytes: T.Integer({ minimum: 1, maximum: 33554432 }),
  mime: T.String({ maxLength: 100 }),
  fontFamily: opt(T.String({ pattern: "^[A-Za-z0-9 _-]{1,80}$" })),
  license: opt(T.String({ maxLength: 500 })),
});
const dimension = T.Integer({ minimum: 1, maximum: 16384 });
const sceneLimits = { minItems: 1, maxItems: 4096 };
export const projectSchema = obj({
  projectId: id,
  commonNotes: opt(T.String({ maxLength: maxNoteLength })),
  viewport: opt(obj({ width: dimension, height: dimension })),
  assets: opt(T.Array(asset, { maxItems: 1024 })),
  styles: opt(T.Array(obj({ id, ...style }))),
  layers: opt(
    T.Array(
      obj({
        id,
        placement: T.Union([T.Literal("front"), T.Literal("back")]),
        visible: opt(T.Boolean()),
        objects,
      }),
    ),
  ),
  scenes: T.Array(sceneSchema, sceneLimits),
});

// Shared collections are already checked and identical by reference.
// Per-scene validation is done separately to preserve unchanged subtrees.
export const revisionSchema = obj({
  ...projectSchema.properties,
  assets: T.Unknown(),
  layers: T.Unknown(),
  styles: T.Unknown(),
  scenes: T.Array(T.Unknown(), sceneLimits),
});
