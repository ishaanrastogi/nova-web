// On-device computer vision with MediaPipe Tasks (WebAssembly/GPU). No camera footage leaves the phone.
// Rear: EfficientDet-Lite0 (COCO classes) for vehicles, people, animals, traffic lights and stop signs.
//   Limitation: COCO has no general road-sign classes, so only stop signs and traffic lights are recognised as signs.
// Front: Face Landmarker with blendshapes for expressions (smile, surprise, eyes closing, yawning).
import { set } from "./state.js?v=3.2.0-20261230160525";

const VER = "0.10.35";
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
let lib = null, detector = null, face = null;
const listeners = new Set();
export const onVision = fn => listeners.add(fn);
const emit = (type, data) => listeners.forEach(fn => fn({ type, ...data }));

async function load() {
  if (lib) return lib;
  const mod = await import(`${BASE}/vision_bundle.mjs`);
  lib = { ...mod, fileset: await mod.FilesetResolver.forVisionTasks(`${BASE}/wasm`) };
  return lib;
}
const delegate = () => "GPU";
// Detector: EfficientDet-Lite2 (sees about 40% more people and 60% more vehicles than Lite0 on Delhi footage), stepping
// down to Lite0 by itself if the phone takes too long per frame. Plus a "zoom" pass: the far road at full camera
// resolution, which finds smaller, further things (measured: +25–30% people and vehicles found).
const MODEL = { lite0: "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite",
                lite2: "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite" };
let model = null, perf = { ms: [], zoomOn: true, lastStep: 0 };
export const perfInfo = () => ({ model, avgMs: perf.ms.length ? Math.round(perf.ms.reduce((a, b) => a + b, 0) / perf.ms.length) : null, zoom: perf.zoomOn });
export async function initRear(want) {
  want = want || (/iPhone|iPad/.test(navigator.userAgent) ? "lite0" : "lite2");     // iPhone keeps the light model
  if (detector && model === want) return detector;
  const L = await load();
  const opts = d => ({ baseOptions: { modelAssetPath: MODEL[want], delegate: d },
    runningMode: "VIDEO", scoreThreshold: 0.3, maxResults: 15,
    categoryAllowlist: ["person", "bicycle", "car", "motorcycle", "bus", "truck", "traffic light", "stop sign", "dog", "cat", "horse", "cow", "sheep"] });
  let d;
  try { d = await L.ObjectDetector.createFromOptions(L.fileset, opts(delegate())); }
  catch (_) { d = await L.ObjectDetector.createFromOptions(L.fileset, opts("CPU")); }
  const old = detector; detector = d; model = want; perf.ms = []; tsLast = 0;
  if (old) try { old.close(); } catch (_) {}
  return detector;
}
// too slow for ~3 checks a second: first drop the zoom pass, then the bigger model
function adapt(ms, now) {
  perf.ms.push(ms); if (perf.ms.length > 12) perf.ms.shift();
  if (perf.ms.length < 12 || now - perf.lastStep < 8000) return;
  const avg = perf.ms.reduce((a, b) => a + b, 0) / perf.ms.length;
  if (avg > 220) {
    perf.lastStep = now;
    if (perf.zoomOn) { perf.zoomOn = false; perf.ms = []; }
    else if (model === "lite2") initRear("lite0").catch(() => {});
  } else if (avg < 90 && !perf.zoomOn) { perf.zoomOn = true; perf.lastStep = now; perf.ms = []; }
}
let tsLast = 0;
const ts = now => (tsLast = Math.max(now, tsLast + 1));
const zc = document.createElement("canvas"), zg = zc.getContext("2d");
// the far road: middle half of the width, from just above the horizon down (where distant people, cars and lights are)
const ZOOM = { x: 0.25, y: 0.18, w: 0.5, h: 0.42 };
function iou(a, b) {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]), x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1); return i / (a[2] * a[3] + b[2] * b[3] - i || 1);
}
export async function initFront() {
  if (face) return face;
  const L = await load();
  const opts = d => ({ baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task", delegate: d },
    runningMode: "VIDEO", numFaces: 1, outputFaceBlendshapes: true });
  try { face = await L.FaceLandmarker.createFromOptions(L.fileset, opts(delegate())); }
  catch (_) { face = await L.FaceLandmarker.createFromOptions(L.fileset, opts("CPU")); }
  return face;
}

// ── Traffic light colour: the detector finds the light, then we look at which lamp is lit ──
const tl = document.createElement("canvas"), tg = tl.getContext("2d", { willReadFrequently: true });
function lightColour(video, box) {
  const W = video.videoWidth, H = video.videoHeight, [x, y, w, h] = box;
  if (w * W < 6 || h * H < 12) return null;
  tl.width = 12; tl.height = 30;
  tg.drawImage(video, x * W, y * H, w * W, h * H, 0, 0, 12, 30);
  const d = tg.getImageData(0, 0, 12, 30).data;
  let red = 0, amber = 0, green = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx < 150 || mx - mn < 60) continue;                 // only bright, saturated pixels (a lit lamp)
    if (r > 180 && g < 110) red++;
    else if (r > 180 && g >= 110 && b < 110) amber++;
    else if (g > 150 && g >= r) green++;
  }
  const best = Math.max(red, amber, green);
  if (best < 4) return null;
  return best === green ? "green" : best === red ? "red" : "amber";
}

// ── Rear analysis ──
const VEH = new Set(["car", "truck", "bus", "motorcycle", "bicycle"]), ANIMAL = new Set(["dog", "cat", "horse", "cow", "sheep"]);
let prevLead = null, lightHist = [], stoppedLead = null, turnedAt = -1e9, prevPeople = [];
// speedKmh comes from GPS (null when there's no fix)
export function analyseRear(video, now, speedKmh) {
  if (!detector || video.readyState < 2) return null;
  const t0 = performance.now();
  const res = detector.detectForVideo(video, ts(now));
  const W = video.videoWidth, H = video.videoHeight;
  // zoom pass on the far road, at the camera's full resolution (every frame when the phone keeps up)
  let zoomed = [];
  if (perf.zoomOn && W >= 960) {
    const sw = ZOOM.w * W, sh = ZOOM.h * H;
    zc.width = Math.round(Math.min(sw, 960)); zc.height = Math.round(zc.width * sh / sw);
    zg.drawImage(video, ZOOM.x * W, ZOOM.y * H, sw, sh, 0, 0, zc.width, zc.height);
    zoomed = detector.detectForVideo(zc, ts(now + 1)).detections.map(d => {
      const b = d.boundingBox, k = sw / zc.width;
      return { ...d, boundingBox: { originX: ZOOM.x * W + b.originX * k, originY: ZOOM.y * H + b.originY * k, width: b.width * k, height: b.height * k }, zoom: true };
    });
  }
  adapt(performance.now() - t0, now);
  // Per-class confidence: vehicles from 0.3 (Indian autos and e-rickshaws aren't a class of their own and score low,
  // usually as "truck" or "car"); people, animals and signs need more, so warnings stay rare and real.
  const MIN = { car: 0.3, truck: 0.3, bus: 0.3, motorcycle: 0.3, bicycle: 0.35, "traffic light": 0.35 };
  const nb = d => { const b = d.boundingBox; return [b.originX / W, b.originY / H, b.width / W, b.height / H]; };
  const full = res.detections.map(d => ({ d, b: nb(d) }));
  zoomed.forEach(z => { const b = nb(z); if (!full.some(f => f.d.categories[0].categoryName === z.categories[0].categoryName && iou(f.b, b) > 0.3)) full.push({ d: z, b }); });
  const objs = full.map(f => f.d).filter(d => d.categories[0].score >= (MIN[d.categories[0].categoryName] ?? 0.45)).map(d => {
    const b = d.boundingBox, c = d.categories[0];
    const cx = (b.originX + b.width / 2) / W, area = (b.width * b.height) / (W * H);
    return { label: c.categoryName, score: c.score, box: [b.originX / W, b.originY / H, b.width / W, b.height / H], cx, area, ahead: cx > 0.3 && cx < 0.7, zoom: !!d.zoom };
  });
  const counts = {}; objs.forEach(o => counts[o.label] = (counts[o.label] || 0) + 1);
  const hazards = [];
  // a person in our path: the faster we go, the further away (smaller) they can be and still matter.
  // Roughly: warn when they're within ~3 s of travel, using the person's apparent height for distance.
  const v = Math.max(0, speedKmh || 0) / 3.6, warnM = Math.max(12, v * 3), urgentM = Math.max(6, v * 1.6);
  const f = (H / 2) / Math.tan(52 * Math.PI / 360);          // vertical focal length for a typical ~52° vertical view
  objs.forEach(o => { if (o.label === "person") o.dist = o.box[3] * H > 6 ? 1.7 * f / (o.box[3] * H) : Infinity; });
  // People crossing further ahead (up to ~6 s of travel, at least 30 m): on the road part of the picture and moving sideways
  // between frames, or two or more people standing in the road. Earlier and softer than the in-our-path warning.
  const crossM = Math.max(30, v * 6), people = objs.filter(o => o.label === "person" && o.cx > 0.1 && o.cx < 0.9 && o.box[1] + o.box[3] > 0.45 && o.dist < crossM);
  let crossing = 0;
  people.forEach(o => {
    const p = prevPeople.filter(q => Math.abs(q.cx - o.cx) < 0.08 && Math.abs(q.h - o.box[3]) < o.box[3] * 0.35).sort((a, b) => Math.abs(a.cx - o.cx) - Math.abs(b.cx - o.cx))[0];
    // moving toward the middle of the road (driving forward makes roadside people drift outward, never inward)
    if (p && now - p.t < 1500 && (0.5 - p.cx) * (o.cx - p.cx) > 0 && Math.abs(o.cx - p.cx) / Math.max(0.1, (now - p.t) / 1000) > 0.025) crossing++;
  });
  if (crossing || people.filter(o => o.cx > 0.3 && o.cx < 0.7).length >= 2) hazards.push({ kind: "crossing", level: 1, n: Math.max(crossing, people.length) });
  prevPeople = people.map(o => ({ cx: o.cx, h: o.box[3], t: now }));
  objs.forEach(o => {
    if (o.label === "person" && o.cx > 0.22 && o.cx < 0.78) {
      const dist = o.dist;
      if (dist < warnM) hazards.push({ kind: "pedestrian", level: dist < urgentM ? 2 : 1, dist });
    }
    if (ANIMAL.has(o.label) && o.ahead && o.area > 0.02) hazards.push({ kind: "animal", label: o.label, level: 2 });
    if (o.label === "stop sign" && o.area > 0.004) hazards.push({ kind: "stop sign", level: 1 });
  });
  // closing in on the vehicle ahead: its box grows fast while we're moving
  const lead = objs.filter(o => VEH.has(o.label) && o.ahead).sort((a, b) => b.area - a.area)[0];
  if (lead && prevLead && speedKmh > 15) {
    const growth = (lead.area - prevLead.area) / Math.max(0.001, (now - prevLead.t) / 1000);
    if (lead.area > 0.12 && growth > 0.04) hazards.push({ kind: "closing", level: 2 });
  }
  prevLead = lead ? { area: lead.area, t: now } : null;

  // While we're stopped: notice the light turning green, and the car ahead moving off. Information only, never "go".
  const events = [];
  const stopped = speedKmh != null && speedKmh < 4;
  const light = objs.filter(o => o.label === "traffic light" && o.box[3] * H > 12).sort((a, b) => b.area - a.area)[0];
  const col = light ? lightColour(video, light.box) : null;
  lightHist.push({ col, t: now }); lightHist = lightHist.filter(h => now - h.t < 6000);
  if (col) {
    const recent = lightHist.slice(-4).map(h => h.col), before = lightHist.slice(0, -4).map(h => h.col);
    if (recent.filter(c => c === "green").length >= 3 && before.filter(c => c === "red" || c === "amber").length >= 2 && stopped) {
      events.push({ kind: "green" }); lightHist = [];
    }
    // Many Indian signals go red → amber → green: amber right after a long red, while we're stopped, means green is close
    else if (stopped && recent.slice(-2).every(c => c === "amber") && before.filter(c => c === "red").length >= 3 && now - turnedAt > 20000) {
      events.push({ kind: "turning" }); turnedAt = now;
    }
  }
  if (stopped && lead && lead.area > 0.03) {
    if (!stoppedLead) stoppedLead = { area: lead.area, cx: lead.cx, t: now };
    else if (Math.abs(lead.cx - stoppedLead.cx) < 0.12 && lead.area < stoppedLead.area * 0.7 && now - stoppedLead.t > 1500) {
      events.push({ kind: "lead-moved" }); stoppedLead = null;
    }
  } else stoppedLead = null;
  events.forEach(e => emit(e.kind, e));
  const out = { objs, counts, hazards, light: col, lightObj: light || null, stopped, t: now };
  set("vision.rear", out); emit("rear", out);
  return out;
}

// ── Front analysis ──
let eyesClosedSince = 0, lastFace = null;
export function analyseFront(video, now) {
  if (!face || video.readyState < 2) return null;
  const res = face.detectForVideo(video, now);
  if (!res.faceBlendshapes || !res.faceBlendshapes.length) { set("vision.front", { present: false }); return null; }
  const b = {}; res.faceBlendshapes[0].categories.forEach(c => b[c.categoryName] = c.score);
  const smile = ((b.mouthSmileLeft || 0) + (b.mouthSmileRight || 0)) / 2;
  const blink = ((b.eyeBlinkLeft || 0) + (b.eyeBlinkRight || 0)) / 2;
  const surprise = ((b.browInnerUp || 0) + (b.eyeWideLeft || 0) + (b.eyeWideRight || 0)) / 3;
  const jaw = b.jawOpen || 0, frown = ((b.browDownLeft || 0) + (b.browDownRight || 0)) / 2;
  if (blink > 0.55) eyesClosedSince = eyesClosedSince || now; else eyesClosedSince = 0;
  const expr = jaw > 0.6 && blink > 0.3 ? "yawning" : smile > 0.55 ? "smiling" : surprise > 0.45 && jaw > 0.25 ? "surprised" : frown > 0.45 ? "frowning" : "neutral";
  const out = { present: true, expr, smile: +smile.toFixed(2), eyesClosedMs: eyesClosedSince ? now - eyesClosedSince : 0, t: now };
  set("vision.front", out);
  if (!lastFace || lastFace.expr !== expr) emit("expression", out);
  if (out.eyesClosedMs > 1500) emit("drowsy", out);
  lastFace = out;
  return out;
}
