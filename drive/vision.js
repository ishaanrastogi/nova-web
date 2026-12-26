// On-device computer vision with MediaPipe Tasks (WebAssembly/GPU). No camera footage leaves the phone.
// Rear: EfficientDet-Lite0 (COCO classes) for vehicles, people, animals, traffic lights and stop signs.
//   Limitation: COCO has no general road-sign classes, so only stop signs and traffic lights are recognised as signs.
// Front: Face Landmarker with blendshapes for expressions (smile, surprise, eyes closing, yawning).
import { set } from "./state.js?v=3.0.3-20261226232547";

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
export async function initRear() {
  if (detector) return detector;
  const L = await load();
  const opts = d => ({ baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite", delegate: d },
    runningMode: "VIDEO", scoreThreshold: 0.45, maxResults: 12,
    categoryAllowlist: ["person", "bicycle", "car", "motorcycle", "bus", "truck", "traffic light", "stop sign", "dog", "cat", "horse", "cow", "sheep"] });
  try { detector = await L.ObjectDetector.createFromOptions(L.fileset, opts(delegate())); }
  catch (_) { detector = await L.ObjectDetector.createFromOptions(L.fileset, opts("CPU")); }
  return detector;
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

// ── Rear analysis ──
const VEH = new Set(["car", "truck", "bus", "motorcycle", "bicycle"]), ANIMAL = new Set(["dog", "cat", "horse", "cow", "sheep"]);
let prevLead = null;
export function analyseRear(video, now, speedKmh) {
  if (!detector || video.readyState < 2) return null;
  const res = detector.detectForVideo(video, now);
  const W = video.videoWidth, H = video.videoHeight;
  const objs = res.detections.map(d => {
    const b = d.boundingBox, c = d.categories[0];
    const cx = (b.originX + b.width / 2) / W, area = (b.width * b.height) / (W * H);
    return { label: c.categoryName, score: c.score, box: [b.originX / W, b.originY / H, b.width / W, b.height / H], cx, area, ahead: cx > 0.3 && cx < 0.7 };
  });
  const counts = {}; objs.forEach(o => counts[o.label] = (counts[o.label] || 0) + 1);
  const hazards = [];
  objs.forEach(o => {
    if (o.label === "person" && o.ahead && o.area > 0.025) hazards.push({ kind: "pedestrian", level: o.area > 0.06 ? 2 : 1 });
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
  const out = { objs, counts, hazards, t: now };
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
