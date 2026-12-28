import { clock } from "./game.js";
import { video } from "./capture.js";
import { homeLane } from "./peloton.js";

const $ = id => document.getElementById(id);
const seek = $("seek"), play = $("play"), record = $("video"), rate = $("rate");

export function player(replay, route, start, rider, canvas, notify, resetCamera) {
  const lane = homeLane(route);
  let time = 0, paused = false, stopVideo, closed = false;
  $("replay-road").textContent = route.name;
  seek.max = replay.duration;
  rate.value = "1";
  record.textContent = "Record video";
  record.setAttribute("aria-pressed", "false");
  record.hidden = !canvas.captureStream || !window.MediaRecorder;
  play.disabled = record.disabled = seek.disabled = true;

  function position(t) {
    time = Math.min(replay.duration, Math.max(0, t));
    const { dist, ...pose } = replay.at(time, lane);
    Object.assign(rider, pose, { s: Math.min(route.length, start + dist) });
    seek.value = time;
    const label = clock(time) + " / " + clock(replay.duration);
    seek.setAttribute("aria-valuetext", label);
    $("replay-time").textContent = label;
    $("replay-distance").textContent = dist < 1000 ? Math.round(dist) + " m" : (dist / 1000).toFixed(2) + " km";
    if (time === replay.duration) pause();
    else if (paused) play.textContent = "Play";
  }
  function pause() {
    paused = true;
    play.textContent = time === replay.duration ? "Restart" : "Play";
    stopVideo?.();
  }
  function resume() {
    if (time === replay.duration) { resetCamera(); position(0); }
    paused = false;
    play.textContent = "Pause";
  }
  seek.oninput = () => { resetCamera(); position(+seek.value); };
  position(0);
  play.textContent = "Loading";
  return {
    get time() { return time; },
    ready() {
      if (!play.disabled) return;
      play.disabled = record.disabled = seek.disabled = false;
      play.textContent = paused ? "Play" : "Pause";
    },
    tick(dt) { if (!paused && !play.disabled) position(time + dt * +rate.value); },
    toggle() { if (!play.disabled) paused ? resume() : pause(); },
    pause,
    close() { closed = true; stopVideo?.(); seek.oninput = null; },
    video() {
      if (stopVideo) return stopVideo();
      try {
        stopVideo = video(canvas, route.name, () => {
          if (closed) return;
          stopVideo = null;
          record.textContent = "Record video";
          record.setAttribute("aria-pressed", "false");
          seek.disabled = false;
        }, notify);
        record.textContent = "Save video";
        record.setAttribute("aria-pressed", "true");
        seek.disabled = true;
        resume();
        notify("Recording silent video · up to 5 minutes");
      } catch { notify("Video recording is unavailable in this browser."); }
    },
  };
}
