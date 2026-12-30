// Map heads-ups: traffic signals, pedestrian crossings and stop signs mapped in OpenStreetMap, said a few seconds
// before we reach them. Works without the camera; the camera then confirms people or the light colour.
// Coverage is volunteer-mapped: in central Gurgaon about 80 signals and 290 crossings (Dec 2026), so some are missing.
import { state } from "./state.js?v=3.3.2-20261230181514";
import { haversine, bearing, onFix } from "./gps.js?v=3.3.2-20261230181514";

const SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
let feats = [], area = null, loading = false, lastSaid = 0;
const said = new Map();                                   // id → time
const listeners = new Set();
export const onAlert = fn => listeners.add(fn);

async function query(s, w, n, e) {
  const bb = `(${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)})`;
  const q = `[out:json][timeout:20];(node[highway=traffic_signals]${bb};node[highway=crossing]${bb};node[highway=stop]${bb};node[railway=level_crossing]${bb};);out;`;
  for (const url of SERVERS) {
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
      const r = await fetch(url, { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: ctl.signal });
      clearTimeout(t);
      if (!r.ok) continue;
      return (await r.json()).elements.map(e => ({ id: e.id, lat: e.lat, lon: e.lon,
        kind: e.tags.railway ? "rail" : e.tags.highway === "traffic_signals" ? "signal" : e.tags.highway === "stop" ? "stop" : e.tags.crossing === "traffic_signals" ? "signal" : "crossing" }));
    } catch (_) {}
  }
  return null;
}

// Around where we are (~1.5 km), refreshed as we move away from the loaded area
async function refresh() {
  const g = state.gps; if (!g.ok || loading) return;
  if (area && haversine(area, g) < 800) return;
  loading = true;
  const dLat = 0.0135, dLon = 0.0135 / Math.cos(g.lat * Math.PI / 180);
  const got = await query(g.lat - dLat, g.lon - dLon, g.lat + dLat, g.lon + dLon);
  loading = false;
  if (got) { feats = got; area = { lat: g.lat, lon: g.lon }; }
}

const LINES = { signal: "Traffic signal ahead.", crossing: "Pedestrian crossing ahead, watch for people.", stop: "Stop sign ahead.", rail: "Railway crossing ahead, slow down." };
export const LINE_LIST = Object.values(LINES);

function check(fix) {
  refresh();
  const kmh = (fix.speed || 0) * 3.6, h = fix.heading;
  if (kmh < 15 || h == null || !feats.length) return;
  const far = Math.max(120, kmh / 3.6 * 9), near = Math.max(40, kmh / 3.6 * 3);     // ~9 s to ~3 s ahead
  const ahead = feats.map(f => ({ ...f, d: haversine(fix, f) })).filter(f => f.d > near && f.d < far && !(Date.now() - (said.get(f.id) || 0) < 600000))
    .filter(f => { const db = Math.abs(((bearing(fix, f) - h) + 540) % 360 - 180); return db < 25; })
    .sort((a, b) => a.d - b.d);
  if (!ahead.length || Date.now() - lastSaid < 15000) return;
  // a junction is often several nodes: say the most important thing there once and mark the rest
  const first = ahead[0], spot = ahead.filter(f => haversine(f, first) < 70);
  const kind = ["rail", "signal", "stop", "crossing"].find(k => spot.some(f => f.kind === k));
  spot.forEach(f => said.set(f.id, Date.now()));
  lastSaid = Date.now();
  listeners.forEach(fn => fn({ kind, text: LINES[kind], meters: Math.round(first.d) }));
}
onFix(check);

// nearest mapped feature of a kind within m metres (for the camera to combine with)
export function near(kind, m) {
  const g = state.gps; if (!g.ok) return null;
  return feats.find(f => f.kind === kind && haversine(g, f) < m) || null;
}
export const _debug = { check, refresh, feats: () => feats };
