import { download } from "./export.js";

const filename = name => `${name} ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}`;

// Call synchronously after the final WebGL pass, before the browser clears the buffer.
export function photo(canvas, name, notify) {
  const fail = () => notify("Couldn’t save the photo. Try again.");
  try {
    const file = filename(name) + ".png";
    canvas.toBlob(blob => {
      if (!blob) return fail();
      download(file, blob, "image/png");
      notify("Photo saved as PNG");
    }, "image/png");
  } catch { fail(); }
}

// Record only the rendered scene. The browser chooses its native video container.
// Limit in-memory clips and release the canvas track on every exit path.
export function video(canvas, name, onEnd, notify) {
  const stream = canvas.captureStream(30);
  const release = () => stream.getTracks().forEach(track => track.stop());
  try {
    const recorder = new MediaRecorder(stream, { videoBitsPerSecond: 5000000 });
    const chunks = [], file = filename(name);
    let failed = false;
    const stop = () => { if (recorder.state !== "inactive") recorder.stop(); };
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onerror = () => { failed = true; };
    recorder.onstop = () => {
      clearTimeout(limit);
      release();
      onEnd();
      if (failed || !chunks.length) return notify("Couldn’t save video in this browser.");
      const type = chunks[0].type || recorder.mimeType;
      const ext = type.includes("mp4") ? "mp4" : "webm";
      download(file + "." + ext, new Blob(chunks, { type }), type);
      notify("Video saved as " + ext.toUpperCase());
    };
    recorder.start(1000);
    const limit = setTimeout(stop, 5 * 60 * 1000);
    return stop;
  } catch (e) {
    release();
    throw e;
  }
}
