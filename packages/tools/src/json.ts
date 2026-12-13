import { fail } from "@simpresentary/core";

// Preserve a leading BOM so the JSON parser still applies its own syntax rules.
export function decodeJsonText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    fail("json.unicode", "Expected valid UTF-8 JSON");
  }
}
