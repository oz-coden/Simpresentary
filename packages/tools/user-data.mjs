import { homedir } from "node:os";
import { join, win32 } from "node:path";

export function dataParent(platform = process.platform, env = process.env, home = homedir()) {
  if (platform !== "win32") return home;
  const local = env.LOCALAPPDATA;
  return local && win32.isAbsolute(local) ? local : win32.join(home, "AppData", "Local");
}

export function studioRoot(parent = dataParent(), platform = process.platform) {
  return join(parent, platform === "win32" ? "Simpresentary" : ".simpresentary-studio");
}
