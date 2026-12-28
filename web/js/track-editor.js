import * as L from "../vendor/leaflet/leaflet.js";

await Promise.all(["../vendor/leaflet/leaflet.css", "../track.css"].map(file => new Promise((resolve, reject) => {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = new URL(file, import.meta.url);
  link.onload = resolve;
  link.onerror = () => reject(Error("Could not load the map styles. Reload the page to retry."));
  document.head.append(link);
})));

const ll = ([x, y]) => [y, x];
const xy = ({ lng, lat }) => [+lng.toFixed(6), +lat.toFixed(6)];
const coords = ([x, y]) => `${y.toFixed(4)}, ${x.toFixed(4)}`;
const limits = [[49.8, -6.6], [55.9, 1.95]];
const label = (i, n) => !i ? "Start" : i === n-1 ? "Finish" : "Via " + i;
const badge = (i, n) => !i ? "A" : i === n-1 ? "B" : i;
function button(text, title, action) {
  const el = document.createElement("button");
  el.textContent = text;
  el.title = title;
  el.setAttribute("aria-label", title);
  el.onclick = action;
  return el;
}

export function editor(dialog, original, center, save) {
  dialog.innerHTML = `
    <section class="track-panel">
      <div class="track-top">
        <h2 id="track-title">${original ? "Edit track" : "Create track"}</h2>
        <button id="track-close" aria-label="Close track creator">×</button>
      </div>
      <div class="track-search">
        <label for="track-place"></label>
        <input type="search" id="track-place" placeholder="Town, village or lat, lon" autocomplete="off" autofocus>
        <div id="track-matches" hidden></div>
      </div>
      <div class="track-tools">
        <strong id="track-count"></strong>
        <button id="track-reverse">Reverse</button><button id="track-clear">Clear</button>
      </div>
      <ol id="track-pins"></ol>
      <div class="track-bottom">
        <p id="track-state" role="status"></p>
        <button id="track-retry" hidden>Retry</button>
        <input id="track-name" placeholder="Track name" maxlength="80" aria-label="Track name">
        <button class="go" id="track-save" disabled>Save &amp; select track</button>
        <p class="track-credit">England · 300 m to 200 km · Saved in this browser<br>
          <a href="https://github.com/pgodlews/neve-roads" target="_blank" rel="noopener">Névé Roads</a>
          · OSRM car profile · Virtual rides only</p>
      </div>
    </section>
    <section class="track-canvas">
      <div id="track-map" aria-label="Map of England. Click to add a pin."></div>
      <button id="track-fit">Fit track</button>
      <div id="track-map-error" hidden>Map tiles unavailable. Try place search or coordinates.</div>
    </section>`;
  const $ = selector => dialog.querySelector(selector);
  const pins = original?.pins.slice() ?? [], name = $("#track-name"), search = $("#track-place");
  const matches = $("#track-matches"), state = $("#track-state"), list = $("#track-pins");
  const submit = $("#track-save"), retry = $("#track-retry");
  name.value = original?.name ?? "";
  const worker = new Worker(new URL("./track-worker.js", import.meta.url), { type: "module" });
  const controller = new AbortController();
  let revision = 0, result, places, saving = false, replace = -1, fitResult = false;
  dialog.showModal();
  const map = L.map($("#track-map"), {
    minZoom: 6, maxZoom: 18, maxBounds: limits, zoomAnimation: false, fadeAnimation: false,
    markerZoomAnimation: false, doubleClickZoom: false, attributionControl: false,
  }).setView(ll(center ?? [-1.55, 53.8]), 12);
  L.control.attribution({ prefix: false }).addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18, bounds: limits, keepBuffer: 1,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · <a href="https://leafletjs.com/">Leaflet</a>',
  }).on("tileerror", () => $("#track-map-error").hidden = false)
    .on("tileload", () => $("#track-map-error").hidden = true).addTo(map);
  const observer = new ResizeObserver(() => map.invalidateSize({ animate: false }));
  observer.observe($("#track-map"));
  const markers = L.layerGroup().addTo(map), route = L.layerGroup().addTo(map);
  dialog.oncancel = e => { if (saving) e.preventDefault(); };
  dialog.onclose = () => {
    controller.abort();
    worker.terminate();
    observer.disconnect();
    map.remove();
    dialog.replaceChildren();
    dialog.onclose = dialog.oncancel = null;
  };
  $("#track-close").onclick = () => dialog.close();

  function fit() {
    const points = result?.line ?? pins.map(p => p.position);
    if (points.length) map.fitBounds(points.map(ll), { padding: [40, 45], maxZoom: 15, animate: false });
  }
  $("#track-fit").onclick = fit;

  function prompt() {
    const next = pins.length === 0 ? "start" : pins.length === 1 ? "finish" : "via pin";
    $("label").textContent = replace < 0 ? `Add a ${next} · search or tap the map` : `Move ${label(replace, pins.length)} · search or tap the map`;
  }

  function add(pin, fromSearch = false) {
    if (saving) return;
    if (replace >= 0) pins[replace] = pin;
    else pins.splice(pins.length < 2 ? pins.length : pins.length-1, 0, pin);
    render();
    if (fromSearch) {
      fitResult = true;
      if (pins.length === 1) map.setView(ll(pin.position), 14, { animate: false });
      else fit();
    }
  }
  map.on("click", e => add({ position: xy(e.latlng) }));

  function suggestions() {
    const value = search.value.trim().toLowerCase();
    matches.replaceChildren();
    matches.hidden = !value;
    if (!value) return;
    const pair = value.split(/\s*,\s*/).map(part => part ? Number(part) : NaN);
    const found = pair.length === 2 && pair.every(Number.isFinite) && L.latLngBounds(limits).contains(pair)
      ? [["Coordinates", ...pair.reverse()]]
      : places?.filter(([place]) => place.toLowerCase().includes(value))
        .sort(([a], [b]) => a.toLowerCase().indexOf(value) - b.toLowerCase().indexOf(value)).slice(0, 7);
    if (!found?.length) {
      matches.textContent = !places ? "Loading places…" : places.length ? "No English settlement found." : "Places unavailable. Enter lat, lon or use the map.";
      return;
    }
    for (const [place, x, y] of found) {
      const position = [x, y], title = place + " · " + coords(position);
      matches.append(button(title, title, () => add({ position, name: place === "Coordinates" ? "" : place }, true)));
    }
  }
  fetch("https://pgodlews.github.io/neve-roads/places.json", { signal: controller.signal })
    .then(r => r.ok ? r.json() : []).catch(() => []).then(data => {
      if (!controller.signal.aborted) { places = data; suggestions(); }
    });
  search.oninput = suggestions;
  search.onkeydown = e => {
    if (e.key === "Enter") matches.firstElementChild?.click();
    if (e.key === "ArrowDown") { e.preventDefault(); matches.firstElementChild?.focus(); }
  };
  // Keep focus on the input until the result receives its click, including in Safari.
  matches.onmousedown = e => e.preventDefault();
  $(".track-search").onfocusout = e => {
    if (!e.currentTarget.contains(e.relatedTarget)) matches.hidden = true;
  };
  search.onfocus = suggestions;

  function render() {
    fitResult = false;
    replace = -1;
    search.value = "";
    matches.hidden = true;
    prompt();
    const n = pins.length;
    $("#track-count").textContent = n === 1 ? "1 pin" : n + " pins";
    $("#track-clear").disabled = $("#track-fit").disabled = !n;
    $("#track-reverse").disabled = n < 2;
    name.placeholder = "Track name";
    list.replaceChildren();
    markers.clearLayers();
    pins.forEach((pin, i) => {
      const role = label(i, n), symbol = badge(i, n), title = pin.name || coords(pin.position);
      const kind = !i ? "start" : i === n-1 ? "finish" : "via";
      const icon = L.divIcon({ className: "track-dot " + kind, iconSize: [30, 30], html: String(symbol) });
      L.marker(ll(pin.position), { draggable: true, title: role + " · " + title, icon }).addTo(markers)
        .on("dragend", e => { pins[i] = { position: xy(e.target.getLatLng()) }; render(); });
      const row = document.createElement("li");
      const dot = document.createElement("b");
      dot.className = "track-dot " + kind;
      dot.textContent = symbol;
      const select = button(title, "Move " + role, () => {
        replace = replace === i ? -1 : i;
        for (const item of list.children) item.classList.toggle("moving", replace === i && item === row);
        prompt();
        if (replace >= 0) { map.setView(ll(pin.position), 15, { animate: false }); search.focus(); }
      });
      const caption = document.createElement("small");
      caption.textContent = role;
      select.prepend(caption);
      const up = button("↑", "Move " + role + " earlier", () => { [pins[i], pins[i-1]] = [pins[i-1], pins[i]]; render(); });
      const down = button("↓", "Move " + role + " later", () => { [pins[i], pins[i+1]] = [pins[i+1], pins[i]]; render(); });
      up.disabled = i === 0;
      down.disabled = i === n-1;
      row.append(dot, select, up, down, button("×", "Remove " + role, () => { pins.splice(i, 1); render(); }));
      list.append(row);
    });
    calculate();
  }
  function calculate() {
    route.clearLayers();
    result = null;
    submit.disabled = true;
    retry.hidden = true;
    const ready = pins.length >= 2;
    state.textContent = ready ? "Finding roads…" : pins.length ? "Choose your finish, then add stops in between." : "Pick a start and finish. Add as many stops as you like in between.";
    worker.postMessage({ id: ++revision, pins: ready ? pins : null });
  }
  $("#track-reverse").onclick = () => { pins.reverse(); render(); fit(); };
  $("#track-clear").onclick = () => { pins.length = 0; render(); };
  retry.onclick = calculate;
  worker.onerror = () => { state.textContent = "Routing unavailable. Close and reopen the track creator."; };
  worker.onmessage = ({ data }) => {
    if (data.id !== revision || !dialog.open) return;
    if (data.progress) { state.textContent = data.progress; return; }
    if (data.error) { state.textContent = data.error; retry.hidden = false; return; }
    result = data.doc;
    name.placeholder = result.name;
    submit.textContent = original && original.id !== result.id ? "Save as new track" : "Save & select track";
    if (fitResult) fit();
    const line = result.line.map(ll);
    for (const [weight, color] of [[8, "#142c3b"], [4, "#ffbd24"]])
      L.polyline(line, { weight, color, interactive: false }).addTo(route);
    data.snapped.forEach((p, i) => {
      L.polyline([ll(pins[i].position), ll(p)], { color: "#142c3b", weight: 2, dashArray: "3 4", interactive: false }).addTo(route);
    });
    state.textContent = [result.source.km.toFixed(2) + " km · Drag pins to adjust", ...result.warnings].join(" ");
    submit.disabled = false;
  };
  submit.onclick = async () => {
    if (!result || saving) return;
    saving = true;
    $(".track-panel").inert = $(".track-canvas").inert = true;
    try {
      await save({ ...result, name: name.value.replace(/[<>]/g, "").trim() || result.name });
      dialog.close();
    } catch (err) {
      saving = false;
      $(".track-panel").inert = $(".track-canvas").inert = false;
      state.textContent = err.message;
    }
  };
  render();
  if (original) { fitResult = true; fit(); }
}
