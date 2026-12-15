import { lstat, open, unlink } from "node:fs/promises";
import { basename, dirname, join, parse, resolve, sep } from "node:path";
import { fail } from "@simpresentary/core";
import { safeRelativePath } from "@simpresentary/project";

export function component(name: string) {
  if (typeof name !== "string") fail("path.invalid", "Expected a name");
  const stem = name.split(".")[0]?.trimEnd();
  if (
    !name ||
    name.length > 255 ||
    /[\\/:*?"<>|. ]$/.test(name) ||
    /[\\/:*?"<>|]/.test(name) ||
    Array.from(name).some(
      (c) =>
        c.charCodeAt(0) < 32 ||
        (c.length === 1 && c.charCodeAt(0) >= 0xd800 && c.charCodeAt(0) <= 0xdfff),
    ) ||
    /^(con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³])$/i.test(stem ?? "")
  )
    fail("path.invalid", "Invalid local file or folder name");
  return name;
}
export function localPath(path: string) {
  if (process.platform === "win32") {
    if (!path || /^[\\/]|^[a-z]:(?![\\/])/i.test(path))
      fail("path.invalid", "Use a local drive path");
    for (const x of path.replace(/^[a-z]:[\\/]/i, "").split(/[\\/]/)) {
      if (x && x !== "." && x !== "..") component(x);
    }
  }
  return resolve(path);
}

// Check every existing ancestor, including a Studio-selected child or junction.
// The local user and other processes are trusted not to race filesystem checks.
export async function directory(path: string) {
  const full = localPath(path);
  let dir = parse(full).root;
  for (const part of full.slice(dir.length).split(sep).filter(Boolean)) {
    dir = join(dir, part);
    const info = await lstat(dir);
    if (info.isSymbolicLink()) fail("path.link", "Directory links are not allowed: " + dir);
    if (!info.isDirectory()) fail("path.directory", "Expected a directory: " + dir);
  }
  return full;
}

export async function inputFile(path: string, max = 128 * 1024 * 1024) {
  const file = localPath(path);
  component(basename(file));
  await directory(dirname(file));
  const before = await lstat(file);
  if (!before.isFile() || before.nlink !== 1)
    fail("path.link", "Expected a regular file without links: " + file);
  if (before.size > max) fail("io.budget", "File exceeds byte limit: " + file);
  const handle = await open(file, "r");
  try {
    const buffer = Buffer.alloc(before.size + 1);
    let count = 0;
    while (count < buffer.length) {
      const { bytesRead } = await handle.read(buffer, count, buffer.length - count);
      if (!bytesRead) break;
      count += bytesRead;
    }
    const after = await handle.stat();
    if (
      before.ino !== after.ino ||
      before.dev !== after.dev ||
      after.nlink !== 1 ||
      count !== before.size ||
      count !== after.size ||
      before.mtimeMs !== after.mtimeMs
    )
      fail("io.changed", "File changed during read: " + file);
    return buffer.subarray(0, count);
  } finally {
    await handle.close();
  }
}

export function rootReader(root: string) {
  return {
    async read(path: string, max = 32 * 1024 * 1024) {
      const parts = safeRelativePath(path).split("/").map(component);
      return inputFile(join(root, ...parts), max);
    },
  };
}

// Exclusive creation also works on volumes without hard-link support.
export async function publish(path: string, data: Buffer) {
  const file = localPath(path);
  component(basename(file));
  await directory(dirname(file));
  const handle = await open(file, "wx", 0o600);
  try {
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (error) {
    await unlink(file).catch((e) => console.error("cleanup.failed", e.code, e.message));
    throw error;
  }
}
