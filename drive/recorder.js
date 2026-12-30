// NOVA HyperDrive recordings: ONE video with both cameras composited, plus a live overlay.
//   Track Recording: road camera full frame + front camera inset, G-force meter animation, speed, trip/total km.
//                    Sound = the cabin, from the phone's microphone.
//   Calm Mode:       road camera full frame + front camera inset, speed. Sound = NOVA's voice only (not the microphone).
// With one camera on (every iPhone), that camera fills the frame.
// Web apps can't write into the gallery directly: iPhone → share sheet "Save Video"; Android → download (Gallery's Download album).
import * as cams from "./camera.js?v=3.1.6-20261230143517";
import { set, state } from "./state.js?v=3.1.6-20261230143517";
import * as audio from "./audio.js?v=3.1.6-20261230143517";

const W = 1920, H = 1080, FPS = 30;
export const MODES = { track: "Track Recording", calm: "Calm Mode" };

function pickType(withAudio) {
  if (!window.MediaRecorder) return null;
  const list = withAudio
    ? ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
    : ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  return list.find(t => MediaRecorder.isTypeSupported(t)) || "";
}
export const supported = () => !!window.MediaRecorder && !!HTMLCanvasElement.prototype.captureStream;

let mic = null, rec = null, mode = null, chunks = [], startedAt = 0, timer = null, pending = [];
const listeners = new Set();
export const onChange = fn => listeners.add(fn);
const emit = extra => listeners.forEach(fn => fn({ recording: !!rec, startedAt, mode, ...extra }));
export const isRecording = () => !!rec;
export const currentMode = () => mode;
export const pendingFiles = () => pending;

// Hidden <video> per camera stream, so drawing doesn't depend on the panels being open or collapsed
const vids = {};
function videoFor(which) {
  const s = cams.stream(which);
  if (!s) { if (vids[which]) { vids[which].srcObject = null; delete vids[which]; } return null; }
  let v = vids[which];
  if (!v || v.srcObject !== s) { v = vids[which] = document.createElement("video"); v.muted = true; v.playsInline = true; v.srcObject = s; v.play().catch(() => {}); }
  return v.readyState >= 2 ? v : null;
}

// ── Drawing ──
const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
const g = canvas.getContext("2d");
const trail = [];
function cover(v, x, y, w, h, mirror) {           // draw a video filling the box (cropped, not stretched)
  const vr = v.videoWidth / v.videoHeight, br = w / h;
  let sw = v.videoWidth, sh = v.videoHeight, sx = 0, sy = 0;
  if (vr > br) { sw = sh * br; sx = (v.videoWidth - sw) / 2; } else { sh = sw / br; sy = (v.videoHeight - sh) / 2; }
  g.save();
  if (mirror) { g.translate(x + w, y); g.scale(-1, 1); g.drawImage(v, sx, sy, sw, sh, 0, 0, w, h); }
  else g.drawImage(v, sx, sy, sw, sh, x, y, w, h);
  g.restore();
}
function rr(x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }
function glass(x, y, w, h, r = 28) { rr(x, y, w, h, r); g.fillStyle = "rgba(8,12,20,.58)"; g.fill(); g.strokeStyle = "rgba(255,255,255,.18)"; g.lineWidth = 2; g.stroke(); }
function text(t, x, y, size, color = "#fff", weight = 700, align = "left") { g.font = `${weight} ${size}px -apple-system, "SF Pro Display", Roboto, "Segoe UI", sans-serif`; g.fillStyle = color; g.textAlign = align; g.fillText(t, x, y); }
const pad = n => String(n).padStart(2, "0");

function draw() {
  const road = videoFor("rear"), front = videoFor("front");
  g.fillStyle = "#05080d"; g.fillRect(0, 0, W, H);
  if (road) cover(road, 0, 0, W, H, false);
  if (front) {
    if (road) {                                   // inset, top-right
      const w = 520, h = 293, x = W - w - 40, y = 40;
      g.save(); rr(x, y, w, h, 26); g.clip(); cover(front, x, y, w, h, false); g.restore();   // true orientation, like a dash cam
      rr(x, y, w, h, 26); g.strokeStyle = "rgba(255,255,255,.55)"; g.lineWidth = 4; g.stroke();
    } else cover(front, 0, 0, W, H, false);
  }
  if (!road && !front) text("Camera off", W / 2, H / 2, 54, "rgba(255,255,255,.6)", 600, "center");

  // Top-left: brand, mode and clock
  const d = new Date(), sec = Math.floor((Date.now() - startedAt) / 1000);
  glass(40, 40, 520, 104, 26);
  g.beginPath(); g.arc(88, 92, 12, 0, 7); g.fillStyle = sec % 2 ? "#ff5a6e" : "rgba(255,90,110,.45)"; g.fill();
  text("NOVA HyperDrive", 116, 86, 34, "#fff", 800);
  text(`${MODES[mode]} · ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`, 116, 122, 22, "rgba(255,255,255,.75)", 500);

  // Bottom: speed (+ G meter and distance on Track)
  const kmh = state.gps && state.gps.speed != null ? Math.max(0, Math.round(state.gps.speed * 3.6)) : null;
  if (mode === "track") {
    const x = 40, y = H - 230, w = 900, h = 190; glass(x, y, w, h, 34);
    text(kmh == null ? "--" : String(kmh), x + 120, y + 118, 104, "#fff", 800, "center");
    text("KM/H", x + 120, y + 160, 24, "rgba(255,255,255,.7)", 600, "center");
    // G-force meter: forward/back = up/down, left/right = sideways, with a fading trail
    const cx = x + 345, cy = y + h / 2, R = 76, imu = state.imu || {};
    const gl = imu.ok ? (imu.lat || 0) : 0, gf = imu.ok ? (imu.long || 0) : 0, sc = R / 0.8;
    const px = cx + Math.max(-R, Math.min(R, gl * sc)), py = cy - Math.max(-R, Math.min(R, gf * sc));
    trail.push([px, py]); if (trail.length > 24) trail.shift();
    g.strokeStyle = "rgba(255,255,255,.22)"; g.lineWidth = 2;
    [R, R * 0.5].forEach(r => { g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke(); });
    g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
    trail.forEach(([tx, ty], i) => { g.beginPath(); g.arc(tx, ty, 4 + i / 6, 0, 7); g.fillStyle = `rgba(91,216,255,${i / trail.length * 0.45})`; g.fill(); });
    g.beginPath(); g.arc(px, py, 14, 0, 7); g.fillStyle = "#5BD8FF"; g.shadowColor = "#5BD8FF"; g.shadowBlur = 18; g.fill(); g.shadowBlur = 0;
    const gt = Math.hypot(gl, gf);
    text(imu.ok ? gt.toFixed(2) + " g" : "-- g", x + 500, y + 92, 52, "#fff", 800);
    text("G-force", x + 500, y + 130, 22, "rgba(255,255,255,.7)", 500);
    const odo = state.odo || { trip: 0, total: 0 };
    text(odo.trip.toFixed(1), x + 700, y + 92, 52, "#fff", 800);
    text("km trip", x + 700, y + 130, 22, "rgba(255,255,255,.7)", 500);
    text((odo.total < 100 ? odo.total.toFixed(1) : Math.round(odo.total)) + " km total", x + 700, y + 164, 20, "rgba(255,255,255,.55)", 500);
  } else {
    const x = 40, y = H - 200, w = 300, h = 160; glass(x, y, w, h, 34);
    text(kmh == null ? "--" : String(kmh), x + w / 2, y + 100, 96, "#fff", 800, "center");
    text("KM/H", x + w / 2, y + 140, 24, "rgba(255,255,255,.7)", 600, "center");
    const cap = document.getElementById("caption"), line = state.voice && state.voice.speaking && cap ? cap.textContent : "";
    if (line) { g.font = `600 30px -apple-system, Roboto, sans-serif`; const tw = Math.min(W - 460, g.measureText(line).width + 60); glass(380, H - 130, tw, 70, 24); g.save(); rr(380, H - 130, tw, 70, 24); g.clip(); text(line, 410, H - 84, 30, "#ffd6ea", 600); g.restore(); }
  }
}

// ── Start / stop ──
export async function start(m) {
  if (rec || !supported() || !MODES[m]) return { ok: false };
  if (!cams.isOpen("front") && !cams.isOpen("rear")) return { ok: false };
  let micNote = "";
  if (m === "track") {       // cabin sound: echo cancellation off so NOVA's voice from the speaker is kept too
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { mic = null; micNote = e.name === "NotAllowedError" ? "mic blocked" : "mic unavailable"; }
  }
  mode = m; chunks = []; trail.length = 0; startedAt = Date.now();
  videoFor("rear"); videoFor("front");
  draw();
  const stream = canvas.captureStream(FPS);
  if (m === "calm") audio.voiceStream().getAudioTracks().forEach(t => stream.addTrack(t));
  if (m === "track" && mic) mic.getAudioTracks().forEach(t => stream.addTrack(t));
  const withAudio = stream.getAudioTracks().length > 0, type = pickType(withAudio);
  rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 8000000, ...(withAudio ? { audioBitsPerSecond: 128000 } : {}) });
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const started = new Date(startedAt);
  rec.onstop = () => {
    clearInterval(timer); timer = null;
    stream.getVideoTracks().forEach(t => t.stop());
    if (mic) { mic.getTracks().forEach(t => t.stop()); mic = null; }
    const t = rec.mimeType || type || "video/webm", ext = /mp4/.test(t) ? "mp4" : "webm";
    const name = `NOVA-HyperDrive_${m === "track" ? "Track" : "Calm"}_${started.getFullYear()}-${pad(started.getMonth() + 1)}-${pad(started.getDate())}_${pad(started.getHours())}-${pad(started.getMinutes())}-${pad(started.getSeconds())}.${ext}`;
    pending = chunks.length ? [new File(chunks, name, { type: t.split(";")[0] })] : [];
    rec = null; set("recording", false);
    emit({ finished: pending });
  };
  timer = setInterval(draw, 1000 / FPS);
  rec.start(1000);
  set("recording", true); emit();
  return { ok: true, sound: m === "calm" ? "voice" : mic ? "mic" : "none", micNote };
}
export function stop() { if (rec && rec.state !== "inactive") rec.stop(); }
export const cameraOpened = () => {};     // drawing picks up cameras as they open or close

export async function save(files = pending) {
  if (!files.length) { pending = []; return "none"; }
  if (!/Android/i.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, title: "NOVA HyperDrive recording" }); pending = []; return "shared"; }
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

