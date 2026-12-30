// GPS tracking: position, speed, heading, odometer (total km persisted, trip km), and GPS acceleration for IMU calibration.
import { set, patch, state, store } from "./state.js?v=3.3.2-20261230181514";
import { teach } from "./imu.js?v=3.3.2-20261230181514";

let watchId = null, last = null, prevSpeed = null;
const listeners = new Set();
export const onFix = fn => listeners.add(fn);

export function haversine(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLa = (b.lat - a.lat) * r, dLo = (b.lon - a.lon) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export function bearing(a, b) {
  const r = Math.PI / 180, y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}

function onPos(p) {
  const c = p.coords, now = p.timestamp || Date.now();
  const fix = { lat: c.latitude, lon: c.longitude, acc: c.accuracy, ts: now };
  let speed = c.speed != null && !isNaN(c.speed) ? c.speed : null;
  let heading = c.heading != null && !isNaN(c.heading) ? c.heading : null;
  if (last) {
    const dt = (now - last.ts) / 1000, d = haversine(last, fix);
    // no speed from the device: work it out only from two good fixes, so a Wi-Fi location jump never shows as speed
    if (speed == null) speed = dt >= 0.5 && c.accuracy <= 30 && (last.acc ?? 99) <= 30 && d > Math.max(3, c.accuracy) && d / dt < 70 ? d / dt : 0;
    if (heading == null && d > 4) heading = bearing(last, fix);
    // odometer: only count movement that is clearly real (good accuracy, plausible speed, beyond GPS jitter)
    if (dt > 0 && c.accuracy <= 30 && d > Math.max(3, c.accuracy * 0.3) && d / dt < 70) {
      const km = d / 1000;
      const o = { total: state.odo.total + km, trip: state.odo.trip + km };
      set("odo", o); store.set("drive-odo", o.total);
      last = fix;
    } else if (d > 200) last = fix;                // jumped (tunnel exit etc): restart from here without counting
    // GPS longitudinal acceleration teaches the IMU which way is forward
    if (prevSpeed != null && speed != null && dt > 0.5 && dt < 3) teach((speed - prevSpeed) / dt);
  } else last = fix;
  prevSpeed = speed;
  patch("gps", { ok: true, error: null, lat: fix.lat, lon: fix.lon, acc: fix.acc, speed: Math.max(0, speed || 0), heading, ts: now });
  set("permissions.gps", "granted");
  listeners.forEach(fn => fn(state.gps));
}
function onErr(e) {
  const msg = e.code === 1 ? "Location permission denied" : e.code === 2 ? "No GPS signal" : "GPS timed out";
  patch("gps", { ok: e.code !== 1 && state.gps.ok, error: msg });
  if (e.code === 1) set("permissions.gps", "denied");
}
export function start() {
  if (!navigator.geolocation) { patch("gps", { error: "No geolocation in this browser" }); set("permissions.gps", "unsupported"); return; }
  set("odo", { total: store.get("drive-odo", 0), trip: 0 });
  if (watchId == null) watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}
export function stop() { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; }
export const resetTrip = () => set("odo", { ...state.odo, trip: 0 });
