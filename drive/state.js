// Application state: one small store every module reads from and writes to.
const listeners = new Set();
export const state = {
  phase: "setup",            // setup → driving
  gps: { ok: false, lat: null, lon: null, acc: null, speed: 0, heading: null, ts: 0, error: null },
  imu: { ok: false, calibrated: false, long: 0, lat: 0, yaw: 0, error: null, hz: 0 },
  odo: { total: 0, trip: 0 },
  route: null,               // { name, points, km, mins, delayMins, arrive, steps, nextIdx }
  voice: { status: "unknown", detail: "", speaking: false },
  wake: { status: "off" },
  cams: { front: "closed", rear: "closed", concurrent: null },
  vision: { front: null, rear: null },
  permissions: { gps: "unknown", motion: "unknown", camera: "unknown", mic: "unknown" },
};
export function set(path, value) {
  const keys = path.split("."); let o = state;
  while (keys.length > 1) o = o[keys.shift()];
  o[keys[0]] = value;
  listeners.forEach(fn => { try { fn(path, value); } catch (e) { console.error(e); } });
}
export const patch = (path, obj) => { const keys = path.split("."); let o = state; keys.forEach(k => o = o[k]); Object.assign(o, obj); listeners.forEach(fn => fn(path, o)); };
export const subscribe = fn => (listeners.add(fn), () => listeners.delete(fn));

// Persistent settings (same localStorage namespace as the rest of Nova)
export const store = {
  get: (k, d) => { try { const v = localStorage.getItem("nova-" + k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
  set: (k, v) => localStorage.setItem("nova-" + k, JSON.stringify(v)),
};
