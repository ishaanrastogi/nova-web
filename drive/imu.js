// IMU engine: accelerometer + gyroscope → vehicle-frame G-forces.
// 1. Gravity: low-pass of accelerationIncludingGravity (or the OS-separated value) gives the "down" direction.
// 2. Linear acceleration = raw − gravity (or the OS's own gravity-free `acceleration` when provided).
// 3. Coordinate transform: the phone can be mounted at any angle. Forward starts as "out of the back of the phone"
//    flattened onto the horizontal plane, then is learnt from GPS: when GPS says the car sped up, the horizontal
//    acceleration the sensor felt points forward. Lateral = down × forward.
// 4. Filtering: exponential low-pass (~2 Hz) removes engine and road vibration.
import { set, patch, state, store } from "./state.js?v=3.1.7-20261230143908";

const G = 9.80665;
const v = { add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]), norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; } };

let grav = null, down = null, fwd = null, lat = null;
let lp = [0, 0, 0], lastT = 0, samples = 0, rateT = performance.now(), rateN = 0;
let learn = store.get("drive-imu-fwd", null) ? { sum: store.get("drive-imu-fwd"), n: 50 } : { sum: [0, 0, 0], n: 0 };
const still = { buf: [], since: 0 };
const listeners = new Set();
export const onSample = fn => listeners.add(fn);

function axes() {
  down = v.norm(grav);
  // default forward: out of the back of the phone (device −z), flattened onto the road plane
  let f0 = v.sub([0, 0, -1], v.mul(down, v.dot([0, 0, -1], down)));
  if (v.len(f0) < 0.2) f0 = v.sub([0, 1, 0], v.mul(down, v.dot([0, 1, 0], down)));   // phone lying flat
  let f = f0;
  if (learn.n >= 25) {                                   // learnt forward, once GPS has confirmed enough speed changes
    const l = v.sub(learn.sum, v.mul(down, v.dot(learn.sum, down)));
    if (v.len(l) > 0.5) f = l;
  }
  fwd = v.norm(f); lat = v.norm(v.cross(down, fwd));
}

function onMotion(e) {
  const t = performance.now(), dt = lastT ? Math.min(0.2, (t - lastT) / 1000) : 1 / 60; lastT = t;
  const aig = e.accelerationIncludingGravity, a0 = e.acceleration, rr = e.rotationRate;
  if (!aig || aig.x == null) return;
  const raw = [aig.x, aig.y, aig.z];
  const osLin = a0 && a0.x != null ? [a0.x, a0.y, a0.z] : null;
  // Gravity compensation. Android's sensor fusion separates gravity for us (raw − linear); smooth it lightly.
  // Without that, a slow low-pass (τ 1.5 s) that pauses while the car is clearly accelerating (|a| ≠ 1 g).
  if (osLin) { const gnow = v.sub(raw, osLin), k = 1 - Math.exp(-dt / 0.4); grav = grav ? v.add(grav, v.mul(v.sub(gnow, grav), k)) : gnow; }
  else {
    const kg = Math.abs(v.len(raw) - G) > 0.6 ? 0 : 1 - Math.exp(-dt / 1.5);
    grav = grav ? v.add(grav, v.mul(v.sub(raw, grav), kg)) : raw.slice();
  }
  if (!fwd || samples % 30 === 0) axes();
  const lin = osLin || v.sub(raw, grav);
  // vibration filter (τ ≈ 0.08 s ≈ 2 Hz cut-off)
  const kl = 1 - Math.exp(-dt / 0.08); lp = v.add(lp, v.mul(v.sub(lin, lp), kl));
  const long = v.dot(lp, fwd) / G, side = v.dot(lp, lat) / G;
  // gyro: rotationRate alpha/beta/gamma are about device z/x/y (deg/s); yaw = rotation about "down"
  const yaw = rr && rr.alpha != null ? v.dot([rr.beta || 0, rr.gamma || 0, rr.alpha || 0], down) : 0;
  samples++; rateN++;
  if (t - rateT > 2000) { set("imu.hz", Math.round(rateN * 1000 / (t - rateT))); rateN = 0; rateT = t; }
  stillness(lin, t);
  patch("imu", { ok: true, error: null, long, lat: side, yaw, calibrated: learn.n >= 25 });
  listeners.forEach(fn => fn({ t, long, lat: side, yaw, dt }));
}

// Re-centre the gravity estimate quickly whenever the car is genuinely still (GPS ~0 and sensor quiet)
function stillness(lin, t) {
  still.buf.push(v.len(lin)); if (still.buf.length > 60) still.buf.shift();
  const mean = still.buf.reduce((a, b) => a + b, 0) / still.buf.length;
  const quiet = still.buf.length === 60 && mean < 0.25 && state.gps.speed < 0.5;
  if (quiet && !still.since) still.since = t;
  if (!quiet) still.since = 0;
  if (still.since && t - still.since > 1500) { lp = [0, 0, 0]; still.since = t; }
}

// Called by gps.js with GPS-measured longitudinal acceleration (m/s²) to learn which way is forward
export function teach(gpsAccel) {
  if (!down || Math.abs(gpsAccel) < 1.2) return;
  const horiz = v.sub(lp, v.mul(down, v.dot(lp, down)));
  if (v.len(horiz) < 0.8) return;
  learn.sum = v.add(learn.sum, v.mul(v.norm(horiz), Math.sign(gpsAccel)));
  learn.n++;
  if (learn.n % 10 === 0) { store.set("drive-imu-fwd", learn.sum); axes(); }
}
export function recalibrate() { learn = { sum: [0, 0, 0], n: 0 }; store.set("drive-imu-fwd", null); grav = null; lp = [0, 0, 0]; set("imu.calibrated", false); }

export async function start() {
  if (!("DeviceMotionEvent" in window)) { patch("imu", { ok: false, error: "This browser has no motion sensors" }); set("permissions.motion", "unsupported"); return false; }
  let answer = "granted";
  try { if (typeof DeviceMotionEvent.requestPermission === "function") answer = await DeviceMotionEvent.requestPermission(); } catch (_) {}
  // Listen regardless: some browsers expose requestPermission but still deliver readings. Real samples decide.
  window.removeEventListener("devicemotion", onMotion);
  window.addEventListener("devicemotion", onMotion);
  await new Promise(r => setTimeout(r, 1500));
  if (samples) { set("permissions.motion", "granted"); return true; }
  set("permissions.motion", answer === "granted" ? "unsupported" : "denied");
  patch("imu", { ok: false, error: answer === "granted" ? "No motion readings from this device" : "Motion access denied" });
  return false;
}
export function stop() { window.removeEventListener("devicemotion", onMotion); }
