// Dash-cam recording: one video file per open camera, started and stopped together.
// Web apps can't write into the gallery directly, so finished videos are handed over the closest supported way:
//   iPhone (and Android when supported): the share sheet, where "Save Video" puts them in Photos;
//   otherwise a download, which Android's Gallery/Photos shows in its Download album.
import * as cams from "./camera.js";
import { set, state } from "./state.js";

// Best format the phone can record: MP4 (plays everywhere, Safari and newer Chrome), else WebM (older Chrome)
const TYPES = ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
export const mime = () => window.MediaRecorder ? (TYPES.find(t => MediaRecorder.isTypeSupported(t)) || "") : null;
export const supported = () => !!window.MediaRecorder && mime() !== null;

const active = {};          // which → { rec, chunks, started }
let recording = false, startedAt = 0, done = [];
const listeners = new Set();
export const onChange = fn => listeners.add(fn);
const emit = () => listeners.forEach(fn => fn({ recording, startedAt, files: done, cams: Object.keys(active) }));
export const isRecording = () => recording;

function stamp(d) { const p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`; }
function begin(which) {
  const s = cams.stream(which); if (!s || active[which]) return;
  const type = mime();
  const rec = new MediaRecorder(s, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: which === "rear" ? 6000000 : 2500000 });
  const entry = { rec, chunks: [], started: new Date() };
  rec.ondataavailable = e => { if (e.data && e.data.size) entry.chunks.push(e.data); };
  rec.onstop = () => {
    const t = rec.mimeType || type || "video/webm", ext = /mp4/.test(t) ? "mp4" : "webm";
    if (entry.chunks.length) done.push(new File(entry.chunks, `NOVA-${which === "front" ? "front" : "road"}_${stamp(entry.started)}.${ext}`, { type: t.split(";")[0] }));
    delete active[which];
    if (!recording && !Object.keys(active).length) finish();
    else emit();
  };
  rec.start(1000);            // a chunk every second, so a crash or closed camera still keeps what was recorded
  active[which] = entry;
}
export function start() {
  if (recording || !supported()) return false;
  if (!cams.isOpen("front") && !cams.isOpen("rear")) return false;
  done = []; recording = true; startedAt = Date.now();
  ["front", "rear"].forEach(w => { if (cams.isOpen(w)) begin(w); });
  set("recording", true); emit();
  return true;
}
export function stop() {
  if (!recording) return;
  recording = false; set("recording", false);
  const list = Object.values(active);
  if (!list.length) finish();
  list.forEach(e => { try { e.rec.stop(); } catch (_) {} });
}
// A camera opened while recording joins in; a camera closed mid-recording keeps what it recorded
cams.onClose(which => { if (active[which]) try { active[which].rec.stop(); } catch (_) {} });
export const cameraOpened = which => { if (recording) { begin(which); emit(); } };

let pending = [];
function finish() { pending = done.slice(); emit(); listeners.forEach(fn => fn({ recording: false, finished: pending })); }
export const pendingFiles = () => pending;

// Save: share sheet when the phone can share video files, else downloads
export async function save(files = pending) {
  if (!files.length) return "none";
  // iPhone: share sheet ("Save Video" → Photos). Android: a download lands straight in the gallery's Download album.
  if (!/Android/i.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, title: "NOVA Drive recording" }); pending = []; return "shared"; }
    catch (e) { if (e.name === "AbortError") return "cancelled"; }
  }
  files.forEach((f, i) => setTimeout(() => {
    const a = document.createElement("a"), url = URL.createObjectURL(f);
    a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }, i * 800));
  pending = [];
  return "downloaded";
}
