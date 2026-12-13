import { type Static, Type } from "@sinclair/typebox";

const strict = { additionalProperties: false };
export const id = Type.String({ pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$", maxLength: 80 });
export const scalar = Type.Union([
  Type.Number(),
  Type.String({ maxLength: 100000 }),
  Type.Boolean(),
  Type.Null(),
]);
const scalarType = Type.Union([
  Type.Literal("number"),
  Type.Literal("string"),
  Type.Literal("boolean"),
]);
const us = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const signed = Type.Integer({
  minimum: -Number.MAX_SAFE_INTEGER,
  maximum: Number.MAX_SAFE_INTEGER,
});
export const rate = Type.Tuple([
  signed,
  Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
]);
export const easing = Type.Union([
  ...(["linear", "hold", "ease-in", "ease-out", "ease-in-out"] as const).map((x) =>
    Type.Literal(x),
  ),
  Type.Tuple(
    Array.from({ length: 4 }, () => Type.Number({ minimum: 0, maximum: 1 })) as [
      ReturnType<typeof Type.Number>,
      ReturnType<typeof Type.Number>,
      ReturnType<typeof Type.Number>,
      ReturnType<typeof Type.Number>,
    ],
  ),
]);
export const scope = Type.Union(
  (["Session", "State", "Object", "Manual"] as const).map((x) => Type.Literal(x)),
);
const policy = Type.Union(
  (["continue", "restore", "restart"] as const).map((x) => Type.Literal(x)),
);
export const expr = Type.Union([
  Type.Object({ literal: scalar }, strict),
  Type.Object({ variable: id }, strict),
  Type.Object({ payload: id }, strict),
  Type.Object(
    { clock: Type.Union((["session", "content", "state"] as const).map((x) => Type.Literal(x))) },
    strict,
  ),
]);
const guardDefinition = Type.Recursive(
  (Self) =>
    Type.Union([
      Type.Object({ op: Type.Literal("true") }, strict),
      Type.Object(
        {
          op: Type.Union((["eq", "lt", "gt"] as const).map((x) => Type.Literal(x))),
          left: expr,
          right: expr,
        },
        strict,
      ),
      Type.Object(
        {
          op: Type.Union((["and", "or"] as const).map((x) => Type.Literal(x))),
          args: Type.Array(Self, { maxItems: 100 }),
        },
        strict,
      ),
      Type.Object({ op: Type.Literal("not"), arg: Self }, strict),
    ]),
  { $id: "simpresentary-guard" },
);
export const guard = Type.Ref(guardDefinition);
export const event = Type.Object(
  { type: Type.String({ minLength: 1, maxLength: 80 }), payload: Type.Record(id, scalar) },
  strict,
);
export const action = Type.Union([
  Type.Object({ op: Type.Literal("set"), variable: id, value: expr }, strict),
  Type.Object({ op: Type.Literal("increment"), variable: id, by: Type.Number() }, strict),
  Type.Object({ op: Type.Literal("random"), variable: id, stream: id }, strict),
  Type.Object({ op: Type.Literal("assert"), guard }, strict),
  Type.Object({ op: Type.Literal("raise"), event }, strict),
  Type.Object(
    {
      op: Type.Literal("schedule"),
      id,
      event,
      delayUs: us,
      domain: Type.Union([Type.Literal("session"), Type.Literal("content")]),
      scope,
      objectId: Type.Optional(id),
    },
    strict,
  ),
  Type.Object({ op: Type.Literal("cancel"), id }, strict),
  Type.Object({ op: Type.Literal("create"), id, templateId: id }, strict),
  Type.Object({ op: Type.Literal("remove"), id }, strict),
  Type.Object({ op: Type.Literal("set-object"), id, property: id, value: expr }, strict),
  Type.Object({ op: Type.Literal("notes"), id: Type.Union([id, Type.Null()]) }, strict),
  Type.Object({ op: Type.Literal("start"), id }, strict),
  Type.Object(
    {
      op: Type.Literal("retarget"),
      id,
      sourceUid: Type.Optional(id),
      properties: Type.Optional(Type.Array(id, { minItems: 1, maxItems: 100, uniqueItems: true })),
      paused: Type.Optional(Type.Boolean()),
    },
    strict,
  ),
  Type.Object({ op: Type.Literal("release-slot"), uid: id, property: id }, strict),
  Type.Object(
    {
      op: Type.Literal("control"),
      uid: id,
      paused: Type.Optional(Type.Boolean()),
      rate: Type.Optional(rate),
      direction: Type.Optional(Type.Union([Type.Literal("normal"), Type.Literal("reverse")])),
    },
    strict,
  ),
  Type.Object({ op: Type.Literal("stop"), uid: id }, strict),
  Type.Object(
    {
      op: Type.Literal("gate"),
      events: Type.Array(Type.String({ minLength: 1, maxLength: 80 }), {
        maxItems: 100,
        uniqueItems: true,
      }),
      durationUs: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
    },
    strict,
  ),
]);
const actions = Type.Array(action, { maxItems: 10000 });
export const state = Type.Object(
  {
    id,
    notesRef: Type.Optional(Type.Union([id, Type.Null()])),
    entry: Type.Optional(actions),
    exit: Type.Optional(actions),
    on: Type.Optional(
      Type.Array(
        Type.Object({ event: Type.String({ minLength: 1, maxLength: 80 }), actions }, strict),
        { maxItems: 1000 },
      ),
    ),
    transitions: Type.Optional(
      Type.Array(
        Type.Object(
          {
            id,
            event: Type.String({ minLength: 1, maxLength: 80 }),
            guard: Type.Optional(guard),
            priority: Type.Optional(Type.Integer({ minimum: -100000, maximum: 100000 })),
            target: Type.Optional(id),
            reenter: Type.Optional(Type.Boolean()),
            actions: Type.Optional(actions),
          },
          strict,
        ),
        { maxItems: 10000 },
      ),
    ),
  },
  strict,
);
const access = Type.Optional(Type.Union([Type.Literal("public"), Type.Literal("presenter")]));
export const object = Type.Object(
  {
    id,
    access,
    kind: Type.Union(
      (["group", "shape", "text", "path", "image", "svg", "camera"] as const).map((x) =>
        Type.Literal(x),
      ),
    ),
    base: Type.Optional(Type.Record(id, scalar)),
    initial: Type.Optional(Type.Boolean()),
    parentId: Type.Optional(id),
    space: Type.Optional(Type.Union([Type.Literal("world"), Type.Literal("screen")])),
    assetId: Type.Optional(id),
    order: Type.Optional(Type.Integer({ minimum: 0, maximum: 100000 })),
    anchor: Type.Optional(
      Type.Object(
        { x: Type.Number({ minimum: 0, maximum: 1 }), y: Type.Number({ minimum: 0, maximum: 1 }) },
        strict,
      ),
    ),
    referenceSize: Type.Optional(
      Type.Object(
        {
          width: Type.Number({ exclusiveMinimum: 0, maximum: 100000 }),
          height: Type.Number({ exclusiveMinimum: 0, maximum: 100000 }),
        },
        strict,
      ),
    ),
    semantic: Type.Optional(
      Type.Object(
        {
          role: Type.String({ maxLength: 80 }),
          label: Type.String({ maxLength: 10000 }),
          order: Type.Integer({ minimum: 0, maximum: 100000 }),
        },
        strict,
      ),
    ),
    paint: Type.Optional(
      Type.Object(
        {
          shape: Type.Optional(
            Type.Union((["rect", "ellipse", "line", "arrow"] as const).map((x) => Type.Literal(x))),
          ),
          fill: Type.Optional(Type.String({ maxLength: 9 })),
          stroke: Type.Optional(Type.String({ maxLength: 9 })),
          path: Type.Optional(Type.String({ maxLength: 100000 })),
          points: Type.Optional(
            Type.Array(Type.Object({ x: Type.Number(), y: Type.Number() }, strict), {
              minItems: 2,
              maxItems: 10000,
            }),
          ),
          fit: Type.Optional(
            Type.Union((["contain", "cover", "stretch"] as const).map((x) => Type.Literal(x))),
          ),
          clip: Type.Optional(Type.Boolean()),
          fontId: Type.Optional(id),
          fontWeight: Type.Optional(Type.Integer({ minimum: 100, maximum: 900 })),
          align: Type.Optional(
            Type.Union((["left", "center", "right"] as const).map((x) => Type.Literal(x))),
          ),
          spans: Type.Optional(
            Type.Array(
              Type.Object(
                {
                  start: us,
                  end: us,
                  color: Type.Optional(Type.String({ maxLength: 9 })),
                  weight: Type.Optional(Type.Integer({ minimum: 100, maximum: 900 })),
                  size: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 10000 })),
                },
                strict,
              ),
              { maxItems: 1000 },
            ),
          ),
        },
        strict,
      ),
    ),
    pathBinding: Type.Optional(Type.Object({ pathId: id, rotate: Type.Boolean() }, strict)),
  },
  strict,
);
export const animation = Type.Object(
  {
    id,
    targetId: id,
    durationUs: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
    gapUs: Type.Optional(us),
    count: Type.Optional(Type.Union([Type.Integer({ minimum: 1, maximum: 1000000 }), Type.Null()])),
    phaseUs: Type.Optional(signed),
    rate: Type.Optional(rate),
    direction: Type.Optional(Type.Union([Type.Literal("normal"), Type.Literal("reverse")])),
    alternate: Type.Optional(Type.Boolean()),
    fill: Type.Optional(Type.Union([Type.Literal("hold"), Type.Literal("restore")])),
    scope: Type.Optional(scope),
    historyTimePolicy: Type.Optional(policy),
    tracks: Type.Array(
      Type.Object(
        {
          property: id,
          composition: Type.Optional(
            Type.Union((["Replace", "Add", "Multiply"] as const).map((x) => Type.Literal(x))),
          ),
          priority: Type.Optional(Type.Integer({ minimum: -100000, maximum: 100000 })),
          keys: Type.Array(
            Type.Object(
              {
                offsetUs: us,
                value: scalar,
                easing: Type.Optional(easing),
              },
              strict,
            ),
            { minItems: 2, maxItems: 10000 },
          ),
        },
        strict,
      ),
      { minItems: 1, maxItems: 100 },
    ),
  },
  strict,
);
export const note = Type.Object(
  {
    id,
    script: Type.String({ maxLength: 100000 }),
    supplement: Type.Optional(Type.String({ maxLength: 100000 })),
    instructions: Type.Optional(Type.String({ maxLength: 100000 })),
  },
  strict,
);
export const asset = Type.Object(
  {
    id,
    path: Type.String({ pattern: "^assets/[a-f0-9]{64}\\.[a-z0-9]+$" }),
    sha256: Type.String({ pattern: "^[a-f0-9]{64}$" }),
    bytes: Type.Integer({ minimum: 1, maximum: 32 * 1024 * 1024 }),
    access,
    mime: Type.String({ maxLength: 100 }),
    fontFamily: Type.Optional(
      Type.String({ minLength: 1, maxLength: 80, pattern: "^[A-Za-z0-9 _-]+$" }),
    ),
    license: Type.Optional(Type.String({ maxLength: 500 })),
  },
  strict,
);
export const visual = Type.Object(
  {
    id,
    durationUs: Type.Integer({ minimum: 1, maximum: 60000000 }),
    targets: Type.Array(id, { maxItems: 10000, uniqueItems: true }),
    easing: Type.Optional(easing),
  },
  strict,
);
export const variable = Type.Object({ id, access, type: scalarType, initial: scalar }, strict);
export const eventDefinition = Type.Object(
  {
    id: Type.String({ pattern: "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$", minLength: 1, maxLength: 80 }),
    fields: Type.Record(id, scalarType),
  },
  strict,
);
function collection<T extends import("@sinclair/typebox").TSchema>(schema: T, maxItems = 10000) {
  return Type.Union([
    Type.Array(schema, { maxItems }),
    Type.Object(
      {
        files: Type.Array(Type.String({ minLength: 1, maxLength: 300 }), {
          maxItems: 10000,
          uniqueItems: true,
        }),
      },
      strict,
    ),
  ]);
}
export const projectSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    projectId: id,
    entryStateId: id,
    logicalViewport: Type.Optional(
      Type.Object(
        {
          width: Type.Integer({ minimum: 1, maximum: 16384 }),
          height: Type.Integer({ minimum: 1, maximum: 16384 }),
        },
        strict,
      ),
    ),
    variables: Type.Optional(collection(variable)),
    events: Type.Optional(collection(eventDefinition)),
    objects: Type.Optional(collection(object)),
    states: collection(state, 2000),
    animations: Type.Optional(collection(animation)),
    notes: Type.Optional(collection(note)),
    assets: Type.Optional(collection(asset)),
    visuals: Type.Optional(collection(visual)),
    sequence: Type.Optional(Type.Array(id, { maxItems: 2000, uniqueItems: true })),
    simulation: Type.Optional(
      Type.Object({ stepUs: Type.Integer({ minimum: 1, maximum: 1000000000 }), actions }, strict),
    ),
    budget: Type.Optional(
      Type.Object(
        Object.fromEntries(
          [
            "events",
            "actions",
            "timers",
            "objects",
            "animations",
            "history",
            "historyBytes",
            "boundaries",
          ].map((k) => [
            k,
            Type.Optional(
              Type.Integer({
                minimum: 1,
                maximum: k === "historyBytes" ? 64 * 1024 * 1024 : k === "history" ? 100 : 100000,
              }),
            ),
          ]),
        ),
        strict,
      ),
    ),
  },
  {
    $defs: { guard: guardDefinition },
    $id: "simpresentary-project-v1",
    $schema: "http://json-schema.org/draft-07/schema#",
    ...strict,
  },
);
export type ProjectDocument = Static<typeof projectSchema>;
export type ActionInput = Static<typeof action>;
