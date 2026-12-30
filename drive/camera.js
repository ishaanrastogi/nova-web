// Two independent camera panels. Each opens and closes on its own.
// Whether a phone can stream front AND rear at once depends on the hardware and Chrome; we genuinely try and report the result.
import { set, state, store } from "./state.js?v=3.3.1-20261230174448";

const streams = { front: null, rear: null };
const FACING = { front: "user", rear: "environment" };
// Recording quality: road camera 1080p, front camera 720p ("ideal": the phone gives the closest it can)
const SIZE = { rear: { width: { ideal: 1920 }, height: { ideal: 1080 } }, front: { width: { ideal: 1280 }, height: { ideal: 720 } } };
export function resolution(which) {
  const s = streams[which]; if (!s) return "";
  const st = s.getVideoTracks()[0].getSettings(), h = Math.min(st.width || 0, st.height || 0);
  return h ? h + "p" : "";
}

export async function open(which, video) {
  if (streams[which]) return true;
  set("cams." + which, "opening");
  const other = which === "front" ? "rear" : "front";
  const constraints = { audio: false, video: { facingMode: { exact: FACING[which] }, ...SIZE[which], frameRate: { ideal: 30, max: 30 } } };
  if (which === "rear") {
    // road camera quality and lens from Settings (no recording here, so all of it goes to what NOVA sees)
    if (store.get("rear-res", "1080") === "4k") Object.assign(constraints.video, { width: { ideal: 3840 }, height: { ideal: 2160 } });
    const lens = store.get("rear-lens", "");
    if (lens) { delete constraints.video.facingMode; constraints.video.deviceId = { exact: lens }; }
  }
  try {
    let s;
    try { s = await navigator.mediaDevices.getUserMedia(constraints); }
    catch (e) {
      if (constraints.video.deviceId) {                                // chosen lens gone (new phone, browser update): back to default
        store.set("rear-lens", ""); delete constraints.video.deviceId; constraints.video.facingMode = { exact: FACING[which] };
        s = await navigator.mediaDevices.getUserMedia(constraints).catch(() => null);
      }
      if (s) { /* ok */ } else {
      if (e.name !== "OverconstrainedError") throw e;
      constraints.video.facingMode = FACING[which];                    // some phones reject "exact": try as a preference
      s = await navigator.mediaDevices.getUserMedia(constraints);
      const got = s.getVideoTracks()[0].getSettings().facingMode;
      if (got && got !== FACING[which]) { s.getTracks().forEach(t => t.stop()); throw Object.assign(new Error("This phone gave the wrong camera"), { name: "WrongCamera" }); }
      }
    }
    streams[which] = s; video.srcObject = s; await video.play().catch(() => {});
    s.getVideoTracks()[0].addEventListener("ended", () => close(which, video));
    set("permissions.camera", "granted");
    set("cams." + which, "open");
    if (streams[other] && streams[other].getVideoTracks()[0].readyState === "live") {
      // both claim to be open: confirm the first one is still delivering frames
      set("cams.concurrent", await stillLive(other) ? "yes" : "no");
    }
    return true;
  } catch (e) {
    const busy = e.name === "NotReadableError" || e.name === "AbortError" || e.name === "TrackStartError";
    if (busy && streams[other]) set("cams.concurrent", "no");
    if (e.name === "NotAllowedError") set("permissions.camera", "denied");
    set("cams." + which, busy && streams[other] ? "busy" : e.name === "NotAllowedError" ? "denied" : "error");
    console.warn("[camera]", which, e.name, e.message);
    return false;
  }
}
async function stillLive(which) {
  const v = document.querySelector(`video[data-cam=${which}]`); if (!v) return true;
  const t0 = v.currentTime; await new Promise(r => setTimeout(r, 800));
  const tr = streams[which] && streams[which].getVideoTracks()[0];
  return v.currentTime > t0 && tr && tr.readyState === "live" && !tr.muted;
}
export function close(which, video) {
  if (streams[which]) streams[which].getTracks().forEach(t => t.stop());
  if (streams[which]) closeListeners.forEach(fn => fn(which));
  streams[which] = null; if (video) video.srcObject = null;
  set("cams." + which, "closed");
}
export const isOpen = which => !!streams[which];
export const stream = which => streams[which];
const closeListeners = new Set(); export const onClose = fn => closeListeners.add(fn);
export function pauseAll() { Object.values(streams).forEach(s => s && s.getVideoTracks().forEach(t => t.enabled = false)); }
export function resumeAll() { Object.values(streams).forEach(s => s && s.getVideoTracks().forEach(t => t.enabled = true)); }

// Camera check: every back camera the browser offers, with its biggest resolution and zoom range.
// Each is opened for a moment, one at a time (the road camera is closed first if it's open).
export async function backCameras() {
  const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
  const out = [];
  for (const d of list) {
    let s = null;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: { exact: d.deviceId } } });
      const t = s.getVideoTracks()[0], c = t.getCapabilities ? t.getCapabilities() : {}, st = t.getSettings();
      const facing = st.facingMode || (c.facingMode || [])[0] || (/front|user|selfie/i.test(d.label) ? "user" : /back|rear|environment/i.test(d.label) ? "environment" : "");
      out.push({ id: d.deviceId, label: d.label || "Camera " + (out.length + 1), facing,
        maxW: c.width ? c.width.max : st.width, maxH: c.height ? c.height.max : st.height, zoom: c.zoom ? [c.zoom.min, c.zoom.max] : null, fps: c.frameRate ? Math.round(c.frameRate.max) : null });
    } catch (e) { out.push({ id: d.deviceId, label: d.label || "Camera", error: e.name }); }
    finally { if (s) s.getTracks().forEach(t => t.stop()); }
  }
  return out.filter(c => c.facing !== "user");
}

// Change the road camera's resolution while it runs (no reopening). Returns the height it actually gives.
export async function setRearSize(k) {
  const s = streams.rear; if (!s) return null;
  const t = s.getVideoTracks()[0];
  const want = k === "4k" ? { width: { ideal: 3840 }, height: { ideal: 2160 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } };
  try { await t.applyConstraints({ ...want, frameRate: { ideal: 30, max: 30 } }); } catch (_) {}
  const st = t.getSettings(); return Math.min(st.width || 0, st.height || 0);
}
