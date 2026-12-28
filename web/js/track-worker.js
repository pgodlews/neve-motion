import { router } from "./track-routing.js";

const route = router();
let active;
self.onmessage = async ({ data: { id, pins } }) => {
  active?.abort();
  if (!pins) return;
  active = new AbortController();
  const { signal } = active;
  const send = data => { if (!signal.aborted) self.postMessage({ id, ...data }); };
  try {
    send(await route(pins, signal, progress => send({ progress })));
  } catch (err) {
    send({ error: err.message });
    if (!signal.aborted) active.abort();
  }
};
