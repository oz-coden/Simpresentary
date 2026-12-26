import * as display from "./display-validation.mjs";
import { decodeFrame } from "./messages.mjs";

// Only screen clients load the full project validator and playback model.
export function receiveFrame(raw, context) {
  return decodeFrame(raw, context, display);
}
