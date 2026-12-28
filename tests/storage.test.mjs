import test from "node:test";
import assert from "node:assert/strict";
import { preference } from "../web/js/storage.js";

test("old privacy opt-outs apply until a new preference is saved", () => {
  const saved = new Map([["neve-ride.share-power", "false"]]);
  const storage = { getItem: key => saved.get(key) ?? null };
  assert.equal(preference(storage, "neve-motion.share-power"), "false");
  saved.set("neve-motion.share-power", "true");
  assert.equal(preference(storage, "neve-motion.share-power"), "true");
  assert.equal(preference(storage, "neve-motion.share-cadence"), null);
});

test("new installs get the Motion database and existing riders keep their saves in place", async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "indexedDB", original);
    else delete globalThis.indexedDB;
  });
  for (const [id, databases, expected] of [
    ["fresh", async () => [], "neve-motion"],
    ["old", async () => [{ name: "neve-ride" }], "neve-ride"],
    ["unsupported", undefined, "neve-ride"],
    ["blocked", async () => { throw Error("blocked"); }, "neve-ride"],
  ]) {
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: { databases } });
    const { databaseName } = await import("../web/js/storage.js?" + id);
    assert.equal(await databaseName(), expected);
  }
});
