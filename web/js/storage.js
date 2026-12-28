// Read pre-rename saves in place. Copying an IndexedDB database would duplicate
// private rides and large models and can exceed the browser's storage quota.
const legacy = "neve-ride", current = "neve-motion";
export function preference(storage, key) {
  return storage?.getItem(key) ?? storage?.getItem(legacy + key.slice(current.length));
}

let selected;
export function databaseName() {
  return selected ??= (async () => {
    if (!indexedDB.databases) return legacy;
    const databases = await indexedDB.databases();
    return databases.some(db => db.name === legacy) ? legacy : current;
  })().catch(() => legacy);
}
