// Driving event detection from measured G-forces only (no timers, no simulation).
// Each event has an enter threshold, a lower exit threshold (hysteresis), a minimum duration and a cooldown.
import { onSample } from "./imu.js?v=3.3.3-20270102001053";
import { state, store } from "./state.js?v=3.3.3-20270102001053";

export const DEFAULTS = {
  accel:     { enter: 0.30, exit: 0.15, minMs: 350, cooldown: 15000 },
  brake:     { enter: 0.40, exit: 0.20, minMs: 300, cooldown: 12000 },
  corner:    { enter: 0.35, exit: 0.18, minMs: 500, cooldown: 15000, minYaw: 6 },
  sustained: { enter: 0.18, exit: 0.10, minMs: 3500, cooldown: 60000 },
  minSpeedKmh: 8,
};
export const thresholds = () => ({ ...DEFAULTS, ...store.get("drive-thresholds", {}) });

const st = {}; const lastFire = {}; const listeners = new Set();
export const onEvent = fn => listeners.add(fn);
const fire = (type, data) => { lastFire[type] = Date.now(); listeners.forEach(fn => fn({ type, ...data })); };

function track(type, value, cfg, t, extra = true) {
  const s = st[type] || (st[type] = { on: false, since: 0, peak: 0, fired: false });
  if (!s.on && value >= cfg.enter && extra) { s.on = true; s.since = t; s.peak = value; s.fired = false; }
  else if (s.on) {
    s.peak = Math.max(s.peak, value);
    if (value < cfg.exit) { s.on = false; return; }
    if (!s.fired && t - s.since >= cfg.minMs && Date.now() - (lastFire[type] || 0) > cfg.cooldown) {
      s.fired = true; fire(type, { peak: +s.peak.toFixed(2), ms: Math.round(t - s.since) });
    }
  }
}

let peakLong = 0, peakLat = 0;
export const peaks = () => ({ long: peakLong, lat: peakLat });
onSample(({ t, long, lat, yaw }) => {
  const c = thresholds(), kmh = state.gps.speed * 3.6;
  const moving = kmh >= c.minSpeedKmh || !state.gps.ok;   // without GPS, trust the sensor alone
  if (Math.abs(long) > Math.abs(peakLong)) peakLong = long;
  if (Math.abs(lat) > Math.abs(peakLat)) peakLat = lat;
  track("accel", long, c.accel, t);
  track("sustained", long, c.sustained, t);
  track("brake", -long, c.brake, t, moving);
  track("corner", Math.abs(lat), c.corner, t, moving && Math.abs(yaw) >= c.corner.minYaw);
  if (st.corner && st.corner.on) st.corner.dir = lat > 0 ? "right" : "left";
});
