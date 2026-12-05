import { Store } from "../src/store.ts";

const store = new Store(process.argv[2]);
// Keep the lock held until the parent terminates this process.
store.locked(() => {
  process.send?.("locked");
  const shared = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(shared, 0, 0, 25_000);
});
