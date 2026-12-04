import { fail } from "@simpresentary/core";
/** Validate SVG path grammar before handing a string to Canvas Path2D (which may silently ignore errors). */
export function validatePath(source: string): void {
  const arity: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 };
  const number = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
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
    let explicit = false;
    const char = source[cursor] as string;
    if (/[A-Za-z]/.test(char)) {
      command = char;
      cursor++;
      explicit = true;
      const upper = command.toUpperCase();
      if (first && upper !== "M") reject();
      if (upper === "Z") {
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
      if (!Number.isFinite(value)) reject();
      values.push(value);
    }
    if (upper === "A" && ((values[0] as number) < 0 || (values[1] as number) < 0)) reject();
    first = false;
    if (upper === "M") command = command === "m" ? "l" : "L";
    space();
  }
}
