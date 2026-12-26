// Offer the oldest shared format first so a relay without extension
// negotiation can still connect a compatible pair.
export const toolsProtocol = "simpresentary.tools.v1";
export const notesProtocol = "simpresentary.notes.v1";
export const hostProtocols = [toolsProtocol, notesProtocol];
export const phoneProtocols = ["simpresentary.v1", ...hostProtocols];

export function phoneFeatures(protocol) {
  if (protocol === notesProtocol) return { tools: true, noteRefs: true };
  return protocol === toolsProtocol ? { tools: true } : {};
}
