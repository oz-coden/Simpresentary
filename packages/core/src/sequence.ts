// Step zero is the initial view. The caller settles effects before moving;
// the sequence only resolves the destination. null signals the end.
export interface Position {
  readonly scene: number;
  readonly step: number;
}

export function sequence(scenes: readonly { readonly steps: readonly unknown[] }[]) {
  if (!scenes.length) throw new RangeError("Empty presentation");
  const last = scenes.map((scene) => scene.steps.length);
  function move({ scene, step }: Position, action: "next" | "back"): Position | null {
    const end = last[scene];
    if (
      !Number.isSafeInteger(scene) ||
      end === undefined ||
      !Number.isSafeInteger(step) ||
      step < 0 ||
      step > end
    )
      throw new RangeError("Invalid presentation position");
    if (action === "back") {
      if (step > 0) return { scene, step: step - 1 };
      const previous = last[scene - 1];
      return previous === undefined ? { scene, step } : { scene: scene - 1, step: previous };
    }
    if (step < end) return { scene, step: step + 1 };
    return scene + 1 < last.length ? { scene: scene + 1, step: 0 } : null;
  }
  return { move };
}

// Visible instances satisfy 0 <= elapsedUs - index * intervalUs < lifetimeUs.
// Compute the range directly so seeking never iterates over expired instances.
export function cloneSamples(
  elapsedUs: number,
  lifetimeUs: number,
  intervalUs: number,
  maxVisible: number,
  count?: number,
) {
  for (const n of [lifetimeUs, intervalUs, maxVisible, ...(count === undefined ? [] : [count])])
    if (!Number.isSafeInteger(n) || n <= 0) throw new RangeError("Expected positive integer");
  if (!Number.isSafeInteger(elapsedUs)) throw new RangeError("Invalid time");
  if (elapsedUs < 0) return [];
  const first = Math.max(0, Math.floor((elapsedUs - lifetimeUs) / intervalUs) + 1);
  const last = Math.min(
    Math.floor(elapsedUs / intervalUs),
    count === undefined ? Infinity : count - 1,
  );
  if (last - first + 1 > maxVisible) throw new RangeError("Too many visible clones");
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, offset) => {
    const index = first + offset;
    return { index, localUs: elapsedUs - index * intervalUs };
  });
}
