import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Store, findWorkspace, managedPath } from "../src/store.ts";
import { fixture } from "./fixture.ts";

test("activation, nested resolution, concurrent revision check and explicit recovery", (t) => {
  const root = mkdtempSync(join(tmpdir(), "pi-journey-store-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const nested = join(root, "projects", "api");
  mkdirSync(nested, { recursive: true });
  assert.equal(findWorkspace(nested).status, "none");
  const store = new Store(root);
  store.initialize(fixture());
  assert.equal(findWorkspace(nested).status, "ready");
  const old = store.read();
  store.commit(old.revision, "Fixture commit", (state) => { state.goal.preferences = "Practice first"; });
  assert.throws(() => new Store(root).commit(old.revision, "Stale", () => {}), /changed/i);
  const statePath = join(root, ".journey", "state.json");
  writeFileSync(statePath, "broken snapshot");
  assert.equal(findWorkspace(nested).status, "blocked");
  assert.equal(readFileSync(statePath, "utf8"), "broken snapshot");
  const backupId = store.recoveryOptions().find((candidate) => candidate.kind === "backup");
  assert.ok(backupId);
  const restored = store.recover(backupId);
  assert.equal(restored.id, old.id);
  assert.ok(restored.revision > old.revision);
  assert.throws(() => managedPath(root, "../escape.txt"), /outside|relative/i);
});

test("a live writer blocks another process and an interrupted lock is recoverable", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "pi-journey-lock-"));
  const store = new Store(root);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  store.initialize(fixture());
  let child;
  try {
    child = fork(new URL("./lock-child.ts", import.meta.url), [root], { execArgv: ["--experimental-strip-types"], stdio: ["ignore", "ignore", "inherit", "ipc"] });
    await once(child, "message", { signal: AbortSignal.timeout(10_000) });
  } catch (error) {
    child?.kill();
    if (error instanceof Error && /EPERM/u.test(error.message)) { t.skip("This Windows sandbox prevents Node from launching a child process."); return; }
    throw error;
  }
  try {
    assert.throws(() => store.commit(1, "Contending writer", () => {}), /holds the lock/);
    assert.equal(store.deadLock(), undefined);
  } finally {
    const exit = once(child, "exit", { signal: AbortSignal.timeout(10_000) });
    child.kill();
    await exit;
  }
  const lock = store.deadLock();
  assert.ok(lock);
  store.releaseDeadLock(lock);
  assert.equal(store.commit(1, "Approved update after recovery", () => {}).revision, 2);
});
