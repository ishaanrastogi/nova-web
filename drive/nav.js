// Leaflet navigation: base map, smooth position marker, route line, TomTom traffic overlay, routing and re-routing.
import { state, set, subscribe } from "./state.js?v=3.3.0-20261230171807";
import { tomtom, trafficTileUrl, hasTomTom, findTrafficStyle, trafficStyle, count } from "./api.js?v=3.3.0-20261230171807";
import { haversine } from "./gps.js?v=3.3.0-20261230171807";

let map, me, routeLine, routeCasing, traffic, follow = true, vec = null;
let shown = null, target = null, anim = 0;
const listeners = new Set();
export const onNav = fn => listeners.add(fn);
const emit = (type, data) => listeners.forEach(fn => fn({ type, ...data }));

export function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  return new Promise((res, rej) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = new URL("./vendor/leaflet/leaflet.css", import.meta.url).href; document.head.appendChild(css);
    const s = document.createElement("script"); s.src = new URL("./vendor/leaflet/leaflet.js", import.meta.url).href; s.onload = () => res(window.L); s.onerror = rej; document.head.appendChild(s);
  });
}

export async function init(el) {
  const L = await loadLeaflet();
  map = L.map(el, { zoomControl: false, attributionControl: true, inertia: true, zoomSnap: 0.25 }).setView([28.61, 77.21], 15);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap", className: "base-tiles" }).addTo(map);
  refreshTraffic();
  setInterval(() => traffic && traffic.redraw(), 180000);       // TomTom recommends refreshing flow every few minutes
  vec = L.svg({ padding: 0.5 }); map.addLayer(vec);   // route renderer made up front, never mid-animation (Leaflet "reading 'x'" crash)
  me = L.marker([28.61, 77.21], { icon: L.divIcon({ className: "me", html: "<i></i>", iconSize: [40, 40] }), zIndexOffset: 1000 }).addTo(map);
  map.on("dragstart", () => { follow = false; emit("follow", { follow }); });
  subscribe(path => { if (path === "gps") moveTo(state.gps); });
  return map;
}
export function refreshTraffic() {
  const url = trafficTileUrl();
  if (traffic) { map.removeLayer(traffic); traffic = null; }
  if (url) {
    traffic = window.L.tileLayer(url, { maxZoom: 19, maxNativeZoom: 18, opacity: 0.9, zIndex: 5, attribution: "Traffic © TomTom", className: "traffic-tiles" }).addTo(map);
    traffic.on("tileloadstart", () => count("tiles"));
    let told = false;   // a refused tile is an <img> error with no reason: fetch one to read TomTom's message, once
    traffic.on("tileerror", async ev => {
      if (told) return; told = true;
      const before = trafficStyle(), f = await findTrafficStyle();      // another style may be accepted: switch to it
      if (f.ok) { if (f.style !== before) refreshTraffic(); return; }
      fetch(ev.tile.src).then(async r => {
        let m = "HTTP " + r.status; try { const raw = await r.text(); let t = ""; try { const d = JSON.parse(raw); t = (d.detailedError && d.detailedError.message) || d.errorText || (d.error && d.error.description) || ""; } catch (_) { const x = raw.match(/<(?:message|errorText|description)>([^<]+)</i); t = x ? x[1] : raw.replace(/<[^>]+>/g, " ").trim().slice(0, 160); } if (t) m = t + " (HTTP " + r.status + ")"; } catch (_) {}
        emit("traffic-error", { message: m });
      }).catch(e => emit("traffic-error", { message: e.message }));
    });
    traffic.on("tileload", () => { if (state.trafficOk !== true) set("trafficOk", true); });
  }
}
export function recenter() { follow = true; if (shown && !map._animatingZoom) map.setView([shown.lat, shown.lon], zoomFor(state.gps.speed), { animate: false }); emit("follow", { follow }); }
const zoomFor = mps => { const k = mps * 3.6; return k > 90 ? 14.5 : k > 50 ? 15.5 : 16.5; };

// Smooth movement: glide the marker and map between GPS fixes instead of jumping
function moveTo(g) {
  if (!map || g.lat == null) return;
  target = { lat: g.lat, lon: g.lon, t: performance.now() };
  if (!shown) { shown = { lat: g.lat, lon: g.lon }; map.setView([g.lat, g.lon], zoomFor(g.speed)); }
  if (g.heading != null && me.getElement()) me.getElement().style.setProperty("--hd", g.heading + "deg");
  cancelAnimationFrame(anim);
  const from = { ...shown }, dur = 900;
  const step = now => {
    const k = Math.min(1, (now - target.t) / dur), e = 1 - Math.pow(1 - k, 3);
    shown = { lat: from.lat + (target.lat - from.lat) * e, lon: from.lon + (target.lon - from.lon) * e };
    me.setLatLng([shown.lat, shown.lon]);
    if (follow && !map._animatingZoom) map.setView([shown.lat, shown.lon], map.getZoom(), { animate: false });
    if (k < 1) anim = requestAnimationFrame(step);
  };
  anim = requestAnimationFrame(step);
  if (follow && !map._animatingZoom && Math.abs(map.getZoom() - zoomFor(g.speed)) >= 1) map.setZoom(zoomFor(g.speed), { animate: false });
  progress(g);
}

// ── Routing (TomTom) ──
export async function search(q) {
  if (!hasTomTom()) throw new Error("Add a TomTom key or the NOVA Drive backend in Settings");
  const g = state.gps, params = { limit: 5, typeahead: "false", maxFuzzyLevel: 3 };     // fuzzy level 3 tolerates misheard spellings
  if (g.lat != null) { params.lat = g.lat; params.lon = g.lon; params.radius = 80000; }
  let d = await tomtom("/search/2/search/" + encodeURIComponent(q) + ".json", params);
  // speech often splits or joins names ("world mark" / "worldmark", "cyberhub" / "cyber hub"): try the other spelling too
  if (!(d.results || []).length) {
    const alt = /\s/.test(q.trim()) ? q.replace(/\s+/g, "") : q.replace(/([a-z])(hub|mark|city|mall|park|tower|point|plaza)\b/i, "$1 $2");
    if (alt !== q) d = await tomtom("/search/2/search/" + encodeURIComponent(alt) + ".json", params);
  }
  return (d.results || []).map(r => ({ name: (r.poi && r.poi.name) || r.address.freeformAddress, address: r.address.freeformAddress,
                                        lat: r.position.lat, lon: r.position.lon, km: r.dist ? r.dist / 1000 : null }));
}
export async function routeTo(dest) {
  const g = state.gps; if (g.lat == null) throw new Error("Waiting for GPS");
  const d = await tomtom(`/routing/1/calculateRoute/${g.lat},${g.lon}:${dest.lat},${dest.lon}/json`,
    { traffic: "true", travelMode: "car", routeType: "fastest", instructionsType: "text", language: "en-GB", computeTravelTimeFor: "all", sectionType: ["traffic", "speedLimit"] });
  const r = d.routes[0], s = r.summary;
  const points = r.legs.flatMap(l => l.points.map(p => [p.latitude, p.longitude]));
  const steps = (r.guidance && r.guidance.instructions || []).map(i => ({ text: i.message, at: i.routeOffsetInMeters, lat: i.point.latitude, lon: i.point.longitude }));
  const route = { name: dest.name, dest, points, km: s.lengthInMeters / 1000, mins: Math.round(s.travelTimeInSeconds / 60),
                  delayMins: Math.round((s.trafficDelayInSeconds || 0) / 60), arrive: new Date(s.arrivalTime), steps, nextIdx: 0, remainingKm: s.lengthInMeters / 1000 };
  route.jams = jams(r, points, steps, s);
  // posted speed limits along the route (TomTom's map data; not every road has one)
  route.limits = (r.sections || []).filter(x => x.sectionType === "SPEED_LIMIT" && x.maxSpeedLimitInKmh).map(x => ({ s: x.startPointIndex, e: x.endPointIndex, kmh: x.maxSpeedLimitInKmh }));
  route.freeMins = Math.round((s.noTrafficTravelTimeInSeconds || (s.travelTimeInSeconds - (s.trafficDelayInSeconds || 0))) / 60);
  draw(route); set("route", route); emit("route", { route });
  overview(route, !!dest.preview);
  return route;
}
// Slow traffic along the route: where it starts, how long until we reach it, how much it adds, and which road
function jams(r, points, steps, s) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + haversine({ lat: points[i - 1][0], lon: points[i - 1][1] }, { lat: points[i][0], lon: points[i][1] }));
  const scale = s.lengthInMeters / Math.max(1, cum[cum.length - 1]);
  const freeSec = s.noTrafficTravelTimeInSeconds || (s.travelTimeInSeconds - (s.trafficDelayInSeconds || 0));
  let before = 0;
  return (r.sections || []).filter(x => x.sectionType === "TRAFFIC" && (x.delayInSeconds || 0) >= 45)
    .sort((a, b) => a.startPointIndex - b.startPointIndex)
    .map(x => {
      const at = (cum[x.startPointIndex] || 0) * scale, end = (cum[x.endPointIndex] || 0) * scale;
      const minsTo = Math.round((freeSec * at / s.lengthInMeters + before) / 60);
      before += x.delayInSeconds;
      // the road it's on: the last instruction before the slowdown that names one
      const named = steps.filter(t => t.at <= at + 50).reverse().map(t => (t.text.match(/\b(?:onto|on|along|towards)\s+(.+?)(?:\s+towards\b|,|$)/i) || [])[1]).find(Boolean);
      return { at, km: (end - at) / 1000, minsTo, delayMins: Math.max(1, Math.round(x.delayInSeconds / 60)), kind: (x.simpleCategory || "JAM").toLowerCase(),
               speed: x.effectiveSpeedInKmh, road: named || null };
    });
}

// Show the whole route first (about 8 s, or until he starts when it's a preview), then follow the car again
let overviewT = null;
function overview(route, hold) {
  if (!map || !routeLine) return;
  clearTimeout(overviewT);
  const show = () => { if (map._animatingZoom) { map.once("zoomend", show); return; }
    follow = false; emit("follow", { follow, overview: true });
    // a preview keeps the route clear of the briefing card on the left
    const pad = hold ? { paddingTopLeft: [Math.min(innerWidth * 0.42, 430), Math.max(96, (document.getElementById("nova") || {}).offsetHeight || 0) + 30], paddingBottomRight: [110, 110] } : { paddingTopLeft: [40, 90], paddingBottomRight: [40, 120] };
    try { map.fitBounds(routeLine.getBounds().extend([state.gps.lat, state.gps.lon]), { ...pad, animate: false }); } catch (_) {} };
  show();
  if (!hold) overviewT = setTimeout(() => { if (state.route === route) recenter(); }, 8000);
}
export function showOverview(hold) { if (state.route) overview(state.route, hold); }
export function startGuidance() { clearTimeout(overviewT); if (state.route) { state.route.previewing = false; set("route", state.route); } recenter(); }
export function clearRoute() { if (routeLine) { map.removeLayer(routeLine); map.removeLayer(routeCasing); } routeLine = null; set("route", null); }
function draw(route, tries = 0) {
  const L = window.L;
  if (map._animatingZoom) { map.once("zoomend", () => draw(route, tries)); return; }   // never add layers mid-zoom
  try {
    if (routeLine) { map.removeLayer(routeLine); map.removeLayer(routeCasing); routeLine = routeCasing = null; }
    const pts = route.points.filter(p => isFinite(p[0]) && isFinite(p[1]));
    if (pts.length < 2) return;
    routeCasing = L.polyline(pts, { renderer: vec, color: "#0b1a2a", weight: 11, opacity: 0.8 }).addTo(map);
    routeLine = L.polyline(pts, { renderer: vec, color: "#5BD8FF", weight: 6, opacity: 0.95, className: "route-line" }).addTo(map);
    if (!follow) map.fitBounds(routeLine.getBounds(), { padding: [40, 40], animate: false });
  } catch (e) {
    console.warn("[nav] route draw retry:", e.message);       // drawing is cosmetic: never fail the route over it
    if (tries < 3) setTimeout(() => draw(route, tries + 1), 400);
  }
}

// Navigation updates: next instruction, remaining distance, off-route detection → re-route
let offSince = 0, rerouting = false;
function progress(g) {
  const r = state.route; if (!r) return;
  // nearest route point
  let best = Infinity, idx = 0;
  for (let i = 0; i < r.points.length; i += 2) { const d = haversine(g, { lat: r.points[i][0], lon: r.points[i][1] }); if (d < best) { best = d; idx = i; } }
  let rem = 0; for (let i = idx; i < r.points.length - 1; i++) rem += haversine({ lat: r.points[i][0], lon: r.points[i][1] }, { lat: r.points[i + 1][0], lon: r.points[i + 1][1] });
  r.remainingKm = rem / 1000;
  const lim = (r.limits || []).find(l => idx >= l.s && idx <= l.e); r.limit = best < 60 && lim ? lim.kmh : null;
  // distance done along the drawn line (TomTom's step offsets use the same line), not total minus a differently-measured length
  if (r.polyLen == null) { let L = 0; for (let i = 0; i < r.points.length - 1; i++) L += haversine({ lat: r.points[i][0], lon: r.points[i][1] }, { lat: r.points[i + 1][0], lon: r.points[i + 1][1] }); r.polyLen = L; }
  const done = Math.max(0, Math.min(r.km * 1000, (r.polyLen - rem) * (r.km * 1000 / Math.max(1, r.polyLen))));
  r.remainingKm = Math.max(0, r.km - done / 1000);
  // arrival from now: the time still to drive, plus the traffic delays still ahead of us
  const ahead = (r.jams || []).filter(j => j.at > done).reduce((a, j) => a + j.delayMins, 0);
  r.minsLeft = Math.max(1, Math.round((r.freeMins || r.mins) * (r.remainingKm / Math.max(0.01, r.km)) + ahead));
  r.arrive = new Date(Date.now() + r.minsLeft * 60000);
  let next = r.steps.findIndex(s => s.at > done + 15); if (next < 0) next = r.steps.length - 1;
  const distToNext = next >= 0 ? Math.max(0, r.steps[next].at - done) : 0;
  if (next !== r.nextIdx) { r.nextIdx = next; emit("step", { step: r.steps[next], meters: distToNext }); }
  r.nextMeters = distToNext;
  // early heads-up on faster roads, then the usual one at 120–250 m
  if (distToNext < 650 && distToNext > 400 && (g.speed || 0) * 3.6 > 45 && !r.steps[next].early) { r.steps[next].early = true; emit("approach", { step: r.steps[next], meters: Math.round(distToNext / 50) * 50 }); }
  if (distToNext < 250 && distToNext > 120 && !r.steps[next].warned) { r.steps[next].warned = true; emit("approach", { step: r.steps[next], meters: distToNext }); }
  if (rem < 40) { emit("arrived", { route: r }); clearRoute(); return; }
  set("route", r);
  // off route for 10 s by more than 70 m (and GPS is good enough to tell) → ask TomTom for a new route
  if (best > Math.max(70, g.acc * 1.5)) { offSince = offSince || Date.now(); if (Date.now() - offSince > 10000 && !rerouting) reroute(r); }
  else offSince = 0;
}
async function reroute(r) {
  rerouting = true; emit("rerouting", {});
  try { await routeTo(r.dest); } catch (_) {}
  rerouting = false; offSince = 0;
}
export const invalidate = () => map && map.invalidateSize();
