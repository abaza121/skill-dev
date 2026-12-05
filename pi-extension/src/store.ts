import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { validateState } from "./domain.ts";
import type { State } from "./schema.ts";

const stateLimit = 32 * 1024 * 1024;
const stateFile = ".journey/state.json";
const manifestFile = ".journey/manifest.json";
const backupFile = ".journey/recovery/previous.json";
const pendingFile = ".journey/recovery/initial.json";
const lockFile = ".journey/lock";
type Manifest = { schema: 1; id: string; createdAt: string };
export type Recovery = { kind: "backup" | "initial"; id: string; revision: number; fingerprint: string };
export type Workspace = { status: "none"; root: string } | { status: "ready"; root: string; state: State } | { status: "blocked"; root: string; error: string };

export const message = (error: unknown): string => error instanceof Error ? error.message : String(error);
export const hash = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");
const hasCode = (error: unknown, code: string): boolean => typeof error === "object" && error !== null && "code" in error && error.code === code;

function statIfPresent(path: string): fs.Stats | undefined {
  try { return fs.lstatSync(path); } catch (error) {
    if (!hasCode(error, "ENOENT")) throw error;
  }
}

export function managedPath(root: string, name: string): string {
  const segments = name.split(/[\\/]/u);
  if (isAbsolute(name) || segments.some((part) => !part || part === "." || part === ".." || /[:\x00-\x1f]/u.test(part) || /[ .]$/u.test(part))) {
    throw new Error("Choose a normalized path relative to the journey root.");
  }
  const base = fs.realpathSync.native(root);
  const target = resolve(base, ...segments);
  const fromBase = relative(base, target);
  if (!fromBase || fromBase === ".." || fromBase.startsWith(`..${sep}`) || isAbsolute(fromBase)) throw new Error("Path is outside the journey root.");
  let current = base;
  for (const [index, part] of segments.entries()) {
    current = join(current, part);
    const info = statIfPresent(current);
    if (info?.isSymbolicLink()) throw new Error("Symbolic links and junctions cannot be used for managed paths.");
    if (info && index < segments.length - 1 && !info.isDirectory()) throw new Error("A parent of the managed path is not a directory.");
  }
  return target;
}

export function exists(root: string, name: string): boolean { return !!statIfPresent(managedPath(root, name)); }

export function readBounded(root: string, name: string, limit: number): Buffer {
  const file = managedPath(root, name);
  const info = statIfPresent(file);
  if (!info?.isFile()) throw new Error("The selected file is missing or is not a regular file.");
  if (info.size > limit) throw new Error(`The selected file exceeds ${limit} bytes.`);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const data = Buffer.alloc(info.size + 1);
    const length = fs.readSync(fd, data, 0, data.length, 0);
    if (length !== info.size || length !== fs.fstatSync(fd).size) throw new Error("The file changed while it was read.");
    return data.subarray(0, length);
  } finally { fs.closeSync(fd); }
}

function flushDirectory(path: string): void {
  if (process.platform === "win32") return;
  const fd = fs.openSync(path, "r");
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function ensureDirectory(root: string, path: string): void {
  if (path === ".") return;
  fs.mkdirSync(managedPath(root, path), { recursive: true, mode: 0o700 });
  managedPath(root, path);
}

export function writeAtomic(root: string, name: string, content: string, expected?: string | null): void {
  ensureDirectory(root, dirname(name));
  const suffix = `${name}.tmp-${randomUUID()}`;
  const path = managedPath(root, suffix);
  const fd = fs.openSync(path, "wx", 0o600);
  try {
    try { fs.writeFileSync(fd, content, "utf8"); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    const destination = managedPath(root, name);
    if (expected === null) {
      fs.linkSync(path, destination);
    } else {
      if (expected !== undefined && hash(readBounded(root, name, stateLimit)) !== expected) throw new Error("The destination changed since review.");
      fs.renameSync(path, destination);
    }
    flushDirectory(dirname(destination));
  } finally {
    try { fs.unlinkSync(path); } catch (error) { if (!hasCode(error, "ENOENT")) throw error; }
  }
}

function readSnapshot(root: string, file: string): State { return validateState(JSON.parse(readBounded(root, file, stateLimit).toString("utf8"))); }
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
function snapshotText(state: State): string {
  const output = json(state);
  if (Buffer.byteLength(output) > stateLimit) throw new Error("The snapshot exceeds the supported storage limit.");
  return output;
}

function readManifest(root: string): Manifest {
  const value: unknown = JSON.parse(readBounded(root, manifestFile, 2048).toString("utf8"));
  if (typeof value !== "object" || !value || !("schema" in value)) throw new Error("The journey manifest is missing its schema.");
  if (value.schema !== 1) throw new Error(`Unsupported journey schema ${String(value.schema)}. Keep a backup and use a compatible Journey version.`);
  if (!("id" in value) || typeof value.id !== "string" || !("createdAt" in value) || typeof value.createdAt !== "string") throw new Error("Invalid journey manifest identity.");
  return { schema: 1, id: value.id, createdAt: value.createdAt };
}

export function findWorkspace(cwd: string): Workspace {
  const start = fs.realpathSync.native(cwd);
  let current = start;
  for (;;) {
    try {
      if (exists(current, manifestFile)) return { status: "ready", root: current, state: new Store(current).read() };
      if (exists(current, pendingFile) || exists(current, stateFile) || exists(current, lockFile)) {
        return { status: "blocked", root: current, error: "Journey initialization is in progress or needs recovery. Run /journey doctor." };
      }
    } catch (error) { return { status: "blocked", root: current, error: message(error) }; }
    if (dirname(current) === current) return { status: "none", root: start };
    current = dirname(current);
  }
}

export class Store {
  readonly root: string;
  constructor(root: string) { this.root = fs.realpathSync.native(root); }

  read(): State {
    const manifest = readManifest(this.root);
    const current = readSnapshot(this.root, stateFile);
    if (current.id !== manifest.id || current.createdAt !== manifest.createdAt) throw new Error("Snapshot does not match the journey manifest.");
    return current;
  }

  locked<T>(work: () => T): T {
    ensureDirectory(this.root, ".journey");
    const lock = managedPath(this.root, lockFile);
    const guard = ".journey/lock-recovery";
    if (exists(this.root, guard)) throw new Error("A lock recovery is in progress.");
    const token = randomUUID();
    let fd: number;
    try { fd = fs.openSync(lock, "wx", 0o600); } catch (error) {
      if (hasCode(error, "EEXIST")) throw new Error("Another Journey process holds the lock. Retry or run /journey doctor.");
      throw error;
    }
    try {
      fs.writeFileSync(fd, json({ pid: process.pid, token }));
      fs.fsyncSync(fd);
      return work();
    } finally {
      fs.closeSync(fd);
      if (exists(this.root, lockFile) && readBounded(this.root, lockFile, 2048).toString("utf8") === json({ pid: process.pid, token }))
        fs.unlinkSync(managedPath(this.root, lockFile));
    }
  }

  deadLock(): string | undefined {
    if (!exists(this.root, lockFile)) return;
    const data = readBounded(this.root, lockFile, 2048);
    try {
      const owner = JSON.parse(data.toString("utf8")) as { pid?: number; token?: string };
      if (typeof owner.pid !== "number" || !Number.isSafeInteger(owner.pid) || owner.pid < 1 || typeof owner.token !== "string") return;
      try { process.kill(owner.pid, 0); } catch (error) { if (hasCode(error, "ESRCH")) return hash(data); }
    } catch { return; }
  }

  releaseDeadLock(expected: string): void {
    const guard = ".journey/lock-recovery";
    writeAtomic(this.root, guard, "Lock recovery in progress\n", null);
    try {
      if (this.deadLock() !== expected) throw new Error("The lock changed or its owner still exists.");
      fs.unlinkSync(managedPath(this.root, lockFile));
    } finally { fs.unlinkSync(managedPath(this.root, guard)); }
  }

  initialize(state: State): State {
    const draft = validateState(state);
    return this.locked(() => {
      if ([manifestFile, stateFile, pendingFile].some((file) => exists(this.root, file))) throw new Error("This folder already holds journey data. Run /journey doctor.");
      writeAtomic(this.root, pendingFile, snapshotText(draft), null);
      return this.publishInitial(draft);
    });
  }

  private publishInitial(draft: State): State {
    if (!exists(this.root, stateFile)) writeAtomic(this.root, stateFile, snapshotText(draft), null);
    if (JSON.stringify(readSnapshot(this.root, stateFile)) !== JSON.stringify(draft)) throw new Error("Interrupted initialization differs from the approved draft.");
    writeAtomic(this.root, manifestFile, json({ schema: 1, id: draft.id, createdAt: draft.createdAt }), null);
    const result = this.read();
    try { fs.unlinkSync(managedPath(this.root, pendingFile)); } catch { /* The active workspace is already valid. */ }
    return result;
  }

  commit(expected: number, reason: string, change: (draft: State) => void): State {
    return this.locked(() => {
      const current = this.read();
      if (current.revision !== expected) throw new Error("Journey changed in another operation. Review a fresh draft.");
      const draft = structuredClone(current);
      change(draft);
      draft.updatedAt = new Date().toISOString();
      draft.revision++;
      draft.history.push({ reason, revision: draft.revision, at: draft.updatedAt });
      validateState(draft);
      const output = snapshotText(draft);
      const previous = readBounded(this.root, stateFile, stateLimit);
      writeAtomic(this.root, backupFile, snapshotText(current));
      writeAtomic(this.root, stateFile, output, hash(previous));
      const result = this.read();
      if (JSON.stringify(result) !== JSON.stringify(draft)) throw new Error("The committed state could not be verified. Run /journey doctor.");
      return result;
    });
  }

  recoveryOptions(): Recovery[] {
    if (exists(this.root, manifestFile)) {
      const manifest = readManifest(this.root);
      if (!exists(this.root, backupFile)) return [];
      const backup = readSnapshot(this.root, backupFile);
      if (backup.id !== manifest.id || backup.createdAt !== manifest.createdAt) return [];
      return [{ kind: "backup", id: backup.id, revision: backup.revision, fingerprint: hash(json(backup)) }];
    }
    if (!exists(this.root, pendingFile)) return [];
    const draft = readSnapshot(this.root, pendingFile);
    return [{ kind: "initial", id: draft.id, revision: draft.revision, fingerprint: hash(json(draft)) }];
  }

  recover(reviewed: Recovery): State {
    return this.locked(() => {
      const fresh = this.recoveryOptions().find((item) => item.kind === reviewed.kind && item.fingerprint === reviewed.fingerprint);
      if (!fresh) throw new Error("The recovery candidate changed. Run doctor again.");
      if (fresh.kind === "initial") return this.publishInitial(readSnapshot(this.root, pendingFile));
      const restored = readSnapshot(this.root, backupFile);
      const raw = exists(this.root, stateFile) ? readBounded(this.root, stateFile, stateLimit) : undefined;
      try { this.read(); } catch {
        if (raw) writeAtomic(this.root, `.journey/recovery/unreadable-${randomUUID()}.json`, raw.toString("utf8"), null);
        // Recovered revisions must invalidate already-open proposals, including a proposal from the lost revision.
        restored.revision += 2;
        restored.updatedAt = new Date().toISOString();
        restored.history.push({ revision: restored.revision, reason: "Restored approved backup", at: restored.updatedAt });
        validateState(restored);
        writeAtomic(this.root, stateFile, snapshotText(restored), raw ? hash(raw) : null);
        return this.read();
      }
      throw new Error("The live snapshot is valid. Recovery did not replace it.");
    });
  }

  discardInitial(reviewed: Recovery): void {
    this.locked(() => {
      const found = this.recoveryOptions().find((item) => item.kind === "initial" && item.fingerprint === reviewed.fingerprint);
      if (!found) throw new Error("The draft changed. Review it again through doctor.");
      if (exists(this.root, stateFile)) {
        if (hash(json(readSnapshot(this.root, stateFile))) !== found.fingerprint) throw new Error("The draft and staged snapshot differ.");
        fs.unlinkSync(managedPath(this.root, stateFile));
      }
      fs.unlinkSync(managedPath(this.root, pendingFile));
    });
  }
}
