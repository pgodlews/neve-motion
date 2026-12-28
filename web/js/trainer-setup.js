import { HOLD, levels, readings, trainerKey } from "./sensors/calibration.js";

const $ = id => document.getElementById("cal-" + id);
const pct = x => Number((x * 100).toFixed(2)) + "%";
const label = gear => gear ? gear + " teeth" : "Quick";
const source = { felt: "felt", power: "from power", spacing: "level spacing", level: "first level change" };
const metric = x => x == null ? "–" : Math.round(x);

export function trainerSetup(hub) {
  const dialog = $("dialog");
  let device, test, timer, pro = false;
  const updateSetup = () => {
    const trainers = hub.trainers;
    $("open").disabled = !trainers.length;
    $("summary").textContent = trainers.length ? trainers.map(d => {
      const p = hub.profiles(d).active;
      return p ? "In use · " + d.view.name + " · " + label(p.gear) + " · " + pct(p.step) : "";
    }).filter(Boolean).join(" · ") : "Connect a controllable trainer or try the pretend trainer below.";
    if (!dialog.open || test) return;
    device = trainers.includes(device) ? device : trainers[0];
    $("trainer").replaceChildren(...trainers.map((d, i) => new Option(d.view.name, i, false, d === device)));
    $("trainer").disabled = trainers.length < 2;
    if (!device) {
      $("info").textContent = "Waiting for trainer control…";
      $("saved").hidden = true;
      $("start").disabled = true;
      return;
    }
    const { active, entries } = hub.profiles(device);
    $("saved").hidden = !entries.length;
    $("profile").replaceChildren(new Option("Automatic · device or fallback", "auto", false, !active),
      ...entries.map(p => new Option(label(p.gear) + " · " + pct(p.step) + " " + source[p.method] + (p.gear && Number.isFinite(p.rollout) ? " · " + p.rollout.toFixed(2) + " m/rev" : ""), p.gear, false, p === active)));
    const steps = levels(device, pro), increment = device.limits.gradeStep;
    $("start").disabled = steps.length < 2;
    $("info").textContent = steps.length < 2 ? "No supported test level between flat and 1.5%." :
      (increment ? "Reported increment " + pct(increment) : "No increment reported") +
      " · " + steps.length + " levels · ~" + steps.length * HOLD / 1000 + "s";
    $("instructions").textContent = pro ?
      "Enter your gear and hold a steady cadence through the full ramp to check for repeated steps. Repeat for other gears and select a profile before riding." :
      "Use your usual gear. Pedal steadily from flat through a few gentle increases. Tap when you first feel extra resistance, or let the test estimate it from trainer readings.";
    $("limit").textContent = steps.length ? pct(steps.at(-1)) : "–";
  };

  function setup(value) {
    pro = value;
    test = null; clearInterval(timer);
    $("setup").hidden = false; $("running").hidden = $("result").hidden = true;
    $("gear").hidden = !pro; $("error").textContent = "";
    $("quick").setAttribute("aria-pressed", !pro);
    $("pro").setAttribute("aria-pressed", pro);
    updateSetup();
  }

  function refresh() {
    if (!test) return;
    if (test.done) {
      clearInterval(timer);
      $("running").hidden = true; $("result").hidden = false;
      const found = test.result;
      $("outcome").textContent = found ? pct(found.step) + " " + source[found.method] :
        test.error ? "Test stopped" : "No clear step";
      $("detail").textContent = test.error || (found ?
        label(test.gear) + " · " + (found.method === "spacing" ? "This is the estimated slope between repeated trainer level changes." :
          found.method === "felt" ? "You marked the first change you felt from flat." :
          found.method === "level" ? "The trainer first reported higher resistance at this slope." :
          "This is the first sustained rise in power at steady cadence.") + " Save to tune the slope filter." :
        "The trainer readings didn’t show a clear step at steady cadence. Keep your existing settings or repeat and tap when you feel a change.");
      $("save").hidden = !found;
      $("results").hidden = !test.rows.length;
      $("samples").replaceChildren();
      const levelsShown = test.rows.some(row => row.level != null);
      $("level-col").hidden = !levelsShown;
      for (const row of test.rows) {
        const tr = $("samples").insertRow();
        for (const v of [pct(row.grade), metric(row.watts), metric(row.rpm), row.rollout?.toFixed(2) ?? "–", ...(levelsShown ? [row.level ?? "–"] : [])]) tr.insertCell().textContent = v;
      }
      $("back").focus();
      return;
    }
    const x = readings(device, hub.env.now());
    $("stage").textContent = "Level " + (test.rows.length + 1) + " of " + test.levels.length + " · " + label(test.gear);
    $("grade").textContent = pct(test.grade);
    $("watts").textContent = metric(x.watts); $("rpm").textContent = metric(x.rpm);
    $("progress").value = (test.rows.length + (test.elapsed || 0) / HOLD) / test.levels.length;
    $("mark").disabled = !test.canMark;
    $("remaining").textContent = test.since == null ? "Waiting for pedalling and trainer response…" :
      "Hold this cadence for " + Math.ceil((HOLD - test.elapsed) / 1000) + " s";
  }

  $("open").onclick = () => { dialog.showModal(); setup(false); };
  $("quick").onclick = () => setup(false);
  $("pro").onclick = () => setup(true);
  $("trainer").onchange = () => { device = hub.trainers[+$("trainer").value]; updateSetup(); };
  $("profile").onchange = () => { hub.selectProfile(device, $("profile").value); updateSetup(); };
  $("reset").onclick = () => {
    if (confirm("Remove all saved calibration profiles for this trainer?")) { hub.selectProfile(device, null); updateSetup(); }
  };
  $("start").onclick = () => {
    if (pro && (!$("front").reportValidity() || !$("rear").reportValidity())) return;
    const gear = pro ? +$("front").value + " × " + +$("rear").value : "";
    try { test = hub.startTest(device, gear); }
    catch (e) { $("error").textContent = e.message; return; }
    $("setup").hidden = true; $("running").hidden = false;
    $("stop").focus(); refresh(); timer = setInterval(refresh, 200);
  };
  $("mark").onclick = () => { test.mark(); hub.pump(); refresh(); };
  $("stop").onclick = () => { hub.stopTest(); refresh(); };
  $("back").onclick = () => setup(pro);
  $("save").onclick = () => {
    if (!test?.result || !hub.trainers.includes(device) || trainerKey(device) !== test.key || device.epoch !== test.epoch) {
      $("detail").textContent = "The trainer connection changed. Run the test again."; return;
    }
    const base = test.rows[0];
    hub.selectProfile(device, test.gear, { ...test.result, rollout: base?.rollout ?? null });
    updateSetup(); dialog.close();
  };
  $("close").onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    clearInterval(timer); hub.stopTest(); test = null; updateSetup();
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) hub.stopTest("Test stopped while the tab was hidden."); });
  hub.on("change", updateSetup);
  updateSetup();
}
