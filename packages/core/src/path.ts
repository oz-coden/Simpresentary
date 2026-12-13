import { fail } from "./value.js";
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
  /** No drawable segment; distinct from a zero-length line or curve. */
  empty?: true;
}
interface Segment {
  command: string;
  values: number[];
}
const arity: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 };
/** A bounded SVG path subset shared by authoring, assets and bounds. */
export function parsePath(source: string): Segment[] {
  if (typeof source !== "string" || !source.length) fail("path.invalid", "Expected nonempty path");
  if (source.length > 262144) fail("path.budget", "Path source exceeds 262144 characters");
  const number = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
  const out: Segment[] = [];
  let cursor = 0,
    command = "",
    first = true;
  const reject = (): never => fail("path.invalid", "Invalid or non-finite SVG path data");
  const space = () => {
    while (cursor < source.length && /[ \t\r\n]/.test(source[cursor] as string)) cursor++;
  };
  space();
  if (cursor === source.length) reject();
  while (cursor < source.length) {
    if (out.length >= 10000) fail("path.budget", "Path segment budget exceeded");
    let explicit = false;
    const char = source[cursor] as string;
    if (/[A-Za-z]/.test(char)) {
      command = char;
      cursor++;
      explicit = true;
      const upper = command.toUpperCase();
      if (first && upper !== "M") reject();
      if (upper === "Z") {
        out.push({ command, values: [] });
        command = "";
        space();
        continue;
      }
      if (!arity[upper]) reject();
    } else if (!command) reject();
    const upper = command.toUpperCase(),
      values: number[] = [];
    for (let parameter = 0; parameter < (arity[upper] as number); parameter++) {
      space();
      if (source[cursor] === ",") {
        if (explicit && parameter === 0) reject();
        cursor++;
        space();
      }
      const flag = upper === "A" && (parameter === 3 || parameter === 4);
      let value: number;
      if (flag) {
        const token = source[cursor];
        if (token !== "0" && token !== "1") reject();
        value = Number(token);
        cursor++;
      } else {
        number.lastIndex = cursor;
        const match = number.exec(source) ?? reject();
        value = Number(match[0]);
        cursor = number.lastIndex;
      }
      if (!Number.isFinite(value) || Math.abs(value) > 1e9) reject();
      values.push(value);
    }
    if (upper === "A" && ((values[0] as number) < 0 || (values[1] as number) < 0)) reject();
    out.push({ command, values });
    first = false;
    if (upper === "M") command = command === "m" ? "l" : "L";
    space();
  }
  return out;
}
export function validatePath(source: string): void {
  pathBounds(source);
}
/** Lines are exact; curves use their control hull; arcs use the full corrected ellipse. */
export function pathBounds(source: string): Bounds {
  let x = 0,
    y = 0,
    startX = 0,
    startY = 0;
  let cx = 0,
    cy = 0,
    previous = "",
    subpathDrawn = false;
  let loX = Infinity,
    loY = Infinity,
    hiX = -Infinity,
    hiY = -Infinity;
  const coordinate = (a: number, b: number) => {
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 1e12 || Math.abs(b) > 1e12)
      fail("path.budget", "Path coordinate budget exceeded");
  };
  const include = (a: number, b: number) => {
    coordinate(a, b);
    loX = Math.min(loX, a);
    loY = Math.min(loY, b);
    hiX = Math.max(hiX, a);
    hiY = Math.max(hiY, b);
  };
  for (const segment of parsePath(source)) {
    const upper = segment.command.toUpperCase(),
      relative = upper !== segment.command;
    const v = segment.values,
      ox = relative ? x : 0,
      oy = relative ? y : 0;
    const px = (i: number) => (v[i] as number) + ox,
      py = (i: number) => (v[i] as number) + oy;
    if (upper === "M") {
      // A move changes the current point but contributes no geometry on its own.
      x = px(0);
      y = py(1);
      startX = x;
      startY = y;
      subpathDrawn = false;
      coordinate(x, y);
      previous = upper;
      continue;
    }
    if (upper === "Z" && !subpathDrawn) {
      x = startX;
      y = startY;
      previous = upper;
      continue;
    }
    if (upper === "A" && px(5) === x && py(6) === y) {
      // SVG omits an arc whose endpoints coincide; it is not a zero-length line.
      previous = upper;
      continue;
    }
    include(x, y);
    subpathDrawn = true;
    if (upper === "Z") {
      x = startX;
      y = startY;
    } else if (upper === "H") x = px(0);
    else if (upper === "V") y = py(0);
    else if (upper === "C" || upper === "Q") {
      include(px(0), py(1));
      if (upper === "C") include(px(2), py(3));
      cx = px(v.length - 4);
      cy = py(v.length - 3);
      x = px(v.length - 2);
      y = py(v.length - 1);
    } else if (upper === "S" || upper === "T") {
      const smooth = upper === "S" ? ["C", "S"].includes(previous) : ["Q", "T"].includes(previous);
      const reflectedX = smooth ? 2 * x - cx : x,
        reflectedY = smooth ? 2 * y - cy : y;
      include(reflectedX, reflectedY);
      if (upper === "S") {
        cx = px(0);
        cy = py(1);
        include(cx, cy);
      } else {
        cx = reflectedX;
        cy = reflectedY;
      }
      x = px(v.length - 2);
      y = py(v.length - 1);
    } else if (upper === "A") {
      const nx = px(5),
        ny = py(6);
      let rx = v[0] as number,
        ry = v[1] as number;
      if (rx > 0 && ry > 0 && (nx !== x || ny !== y)) {
        const phi = (((v[2] as number) % 360) * Math.PI) / 180,
          co = Math.cos(phi),
          si = Math.sin(phi);
        const dx = (x - nx) / 2,
          dy = (y - ny) / 2,
          xp = co * dx + si * dy,
          yp = -si * dx + co * dy;
        const lambda = (xp / rx) ** 2 + (yp / ry) ** 2;
        if (lambda > 1) {
          const scale = Math.sqrt(lambda);
          rx *= scale;
          ry *= scale;
        }
        const den = rx * rx * yp * yp + ry * ry * xp * xp;
        const factor =
          (v[3] === v[4] ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den));
        const ex = (factor * rx * yp) / ry,
          ey = (-factor * ry * xp) / rx;
        const centerX = co * ex - si * ey + (x + nx) / 2,
          centerY = si * ex + co * ey + (y + ny) / 2;
        const radiusX = Math.hypot(rx * co, ry * si),
          radiusY = Math.hypot(rx * si, ry * co);
        include(centerX - radiusX, centerY - radiusY);
        include(centerX + radiusX, centerY + radiusY);
      }
      x = nx;
      y = ny;
    } else {
      x = px(0);
      y = py(1);
    }
    include(x, y);
    previous = upper;
  }
  return loX === Infinity
    ? { x: 0, y: 0, width: 0, height: 0, empty: true }
    : { x: loX, y: loY, width: hiX - loX, height: hiY - loY };
}
