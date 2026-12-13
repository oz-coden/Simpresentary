import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { type FileHandle, link, mkdir, open, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { fail } from "@simpresentary/core";
import { safeRelativePath } from "@simpresentary/project";
import { component } from "./windows.js";
/** Linux/WSL directory-descriptor capability. Each child is opened without following links. */
export class LinuxReader {
  private constructor(
    private root: FileHandle,
    readonly path: string,
  ) {}
  static async create(path: string): Promise<LinuxReader> {
    if (process.platform !== "linux")
      fail("io.platform", "The descriptor-anchored local adapter currently requires Linux");
    const selected = resolve(path);
    let root = await open("/", constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      for (const part of selected.split("/").filter(Boolean)) {
        const next = await open(
          `/proc/self/fd/${root.fd}/${part}`,
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
        );
        await root.close();
        root = next;
      }
      return new LinuxReader(root, selected);
    } catch (error) {
      await root.close();
      throw error;
    }
  }
  async read(path: string, maxBytes = 32 * 1024 * 1024): Promise<Buffer> {
    return this.#readParts(safeRelativePath(path).split("/"), maxBytes);
  }
  async readName(name: string, maxBytes = 32 * 1024 * 1024): Promise<Buffer> {
    return this.#readParts([component(name)], maxBytes);
  }
  async #readParts(parts: string[], maxBytes: number): Promise<Buffer> {
    const handles: FileHandle[] = [];
    let parent = this.root;
    try {
      for (const part of parts.slice(0, -1)) {
        const dir = await open(
          `/proc/self/fd/${parent.fd}/${part}`,
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
        );
        handles.push(dir);
        parent = dir;
      }
      const file = await open(
        `/proc/self/fd/${parent.fd}/${parts.at(-1)}`,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      handles.push(file);
      const before = await file.stat({ bigint: true });
      if (!before.isFile() || before.nlink !== 1n)
        fail("path.link", "Only regular files without hard links are allowed");
      if (before.size > BigInt(maxBytes)) fail("io.budget", "File exceeds byte limit");
      const buffer = Buffer.alloc(Number(before.size) + 1);
      let read = 0;
      while (read < buffer.length) {
        const part = await file.read(buffer, read, buffer.length - read, null);
        if (!part.bytesRead) break;
        read += part.bytesRead;
      }
      const bytes = buffer.subarray(0, read);
      const after = await file.stat({ bigint: true });
      if (
        before.dev !== after.dev ||
        before.ino !== after.ino ||
        before.size !== after.size ||
        before.mtimeNs !== after.mtimeNs ||
        before.ctimeNs !== after.ctimeNs ||
        BigInt(bytes.length) !== before.size
      )
        fail("io.changed", "File changed while reading");
      return bytes;
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        ["ELOOP", "ENOTDIR"].includes(String(error.code))
      )
        fail("path.link", "Links and replaced path components are forbidden");
      throw error;
    } finally {
      for (const h of handles.reverse()) await h.close();
    }
  }
  child(name: string) {
    if (!name || name === "." || name === ".." || name.includes("/"))
      fail("path.invalid", "Expected one component");
    return `/proc/self/fd/${this.root.fd}/${name}`;
  }
  async assets() {
    try {
      await mkdir(this.child("assets"), { mode: 0o700 });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    const dir = await open(
      this.child("assets"),
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
    );
    return new LinuxReader(dir, resolve(this.path, "assets"));
  }
  async publish(name: string, data: Buffer) {
    const tmp = this.child(randomUUID() + ".tmp"),
      target = this.child(name);
    const file = await open(tmp, "wx", 0o600);
    try {
      await file.writeFile(data);
      await file.sync();
      await link(tmp, target);
    } finally {
      try {
        await file.close();
      } finally {
        await unlink(tmp);
      }
    }
  }
  async close() {
    await this.root.close();
  }
}
