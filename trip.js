// Nova trip window: a floating, draggable map with the route, ETA and the best time to leave.
(() => {
"use strict";
let L = null, map = null, layers = [], win = null, cur = null;

function loadLeaflet() {
  if (L) return Promise.resolve(L);
  return new Promise((res, rej) => {
    const css = document.createElement("link"); css.rel = "stylesheet";
    css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"; document.head.appendChild(css);
    const js = document.createElement("script"); js.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    js.onload = () => res(L = window.L); js.onerror = rej; document.head.appendChild(js);
  });
}
const clock = t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const COLOR = { light: "#3DDC97", moderate: "#FFB020", heavy: "#FF4D6D" };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

function build() {
  win = el("div", "trip"); win.setAttribute("role", "dialog"); win.setAttribute("aria-label", "Route and traffic");
  win.innerHTML = `
    <div class="trip-head"><span class="trip-grip"></span>
      <div class="trip-title"><b></b><small></small></div>
      <button class="trip-min" aria-label="Minimise">–</button><button class="trip-x" aria-label="Close">✕</button></div>
    <div class="trip-body">
      <div class="trip-map"></div>
      <div class="trip-eta"><div class="trip-big"></div><div class="trip-sub"></div></div>
      <div class="trip-bars"></div>
      <div class="trip-foot"><span class="trip-badge"></span><a class="trip-go" target="_blank" rel="noopener">Start in Google Maps ↗</a></div>
    </div>`;
  document.body.appendChild(win);
  win.querySelector(".trip-x").onclick = close;
  win.querySelector(".trip-min").onclick = () => { win.classList.toggle("mini"); setTimeout(() => map && map.invalidateSize(), 320); };
  // Drag by the header (touch and mouse)
  const head = win.querySelector(".trip-head");
  let sx, sy, ox, oy, dragging = false;
  head.addEventListener("pointerdown", e => {
    if (e.target.closest("button")) return;
    dragging = true; head.setPointerCapture(e.pointerId);
    const r = win.getBoundingClientRect(); sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
    win.classList.add("drag");
  });
  head.addEventListener("pointermove", e => {
    if (!dragging) return;
    const x = Math.min(innerWidth - 60, Math.max(-win.offsetWidth + 60, ox + e.clientX - sx));
    const y = Math.min(innerHeight - 50, Math.max(0, oy + e.clientY - sy));
    win.style.left = x + "px"; win.style.top = y + "px"; win.style.right = "auto"; win.style.bottom = "auto";
  });
  const stop = () => { dragging = false; win.classList.remove("drag"); };
  head.addEventListener("pointerup", stop); head.addEventListener("pointercancel", stop);
}

function pick(i) {
  const t = cur, o = t.options[i];
  win.querySelector(".trip-big").innerHTML = "";
  const big = win.querySelector(".trip-big");
  big.append(el("span", "", o.mins + " min"), el("em", "", " · arrive " + clock(o.arrive)));
  win.querySelector(".trip-sub").textContent =
    (i === 0 ? "Leave now" : "Leave at " + clock(o.depart)) + " · " + o.level + " traffic" + (i === t.best && i !== 0 ? " · best time ✨" : i === t.best ? " · best to go now ✨" : "");
  win.querySelector(".trip-sub").style.color = COLOR[o.level];
  win.querySelectorAll(".trip-bars button").forEach((b, j) => b.classList.toggle("on", j === i));
  if (layers.route) layers.route.setStyle({ color: COLOR[o.level] });
}

async function open(trip) {
  if (!win) build();
  cur = trip;
  win.classList.remove("mini", "gone");
  requestAnimationFrame(() => win.classList.add("show"));
  win.querySelector(".trip-title b").textContent = "🚗 " + trip.name;
  win.querySelector(".trip-title small").textContent = trip.km + " km by road · " +
    (trip.from.acc ? "from your GPS (±" + trip.from.acc + " m)" : "from your home city");
  win.querySelector(".trip-go").href = trip.gmaps;
  win.querySelector(".trip-badge").textContent = trip.live ? "● Live traffic" : "≈ Usual traffic for this time";
  win.querySelector(".trip-badge").classList.toggle("live", !!trip.live);
  // Departure strip: one bar per departure time, taller = longer trip
  const bars = win.querySelector(".trip-bars"); bars.innerHTML = "";
  const hasRoute = trip.options && trip.options.length;
  win.querySelector(".trip-eta").hidden = bars.hidden = !hasRoute;
  win.querySelector(".trip-go").textContent = hasRoute ? "Start in Google Maps ↗" : "Open in Google Maps ↗";
  if (!hasRoute) win.querySelector(".trip-badge").textContent = "📍 " + trip.km + " km from you";
  const max = Math.max(...trip.options.map(o => o.mins)), min = Math.min(...trip.options.map(o => o.mins));
  trip.options.forEach((o, i) => {
    const b = el("button"); b.type = "button";
    const bar = el("i"); bar.style.height = (30 + 70 * (max === min ? 0.5 : (o.mins - min) / (max - min))) + "%";
    bar.style.background = COLOR[o.level]; bar.style.animationDelay = (i * 60) + "ms";
    b.append(el("span", "m", o.mins + "′"), bar, el("span", "t", i ? clock(o.depart) : "Now"));
    if (i === trip.best) b.classList.add("best");
    b.onclick = () => { try { navigator.vibrate && navigator.vibrate(8); } catch (_) {} pick(i); };
    bars.appendChild(b);
  });
  if (hasRoute) pick(trip.best);
  // Map
  try {
    await loadLeaflet();
    const box = win.querySelector(".trip-map");
    if (!map) {
      map = L.map(box, { zoomControl: false, attributionControl: true });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        { maxZoom: 19, attribution: "© OpenStreetMap", className: "trip-tiles" }).addTo(map);
    }
    Object.values(layers).forEach(l => l.remove()); layers = {};
    const line = trip.line && trip.line.length ? trip.line : [[trip.from.lat, trip.from.lon], [trip.to.lat, trip.to.lon]];
    layers.glow = L.polyline(line, { color: "#FF6EB4", weight: 10, opacity: .25 }).addTo(map);
    layers.route = L.polyline(line, { color: hasRoute ? COLOR[trip.options[trip.best].level] : "#FF6EB4", weight: 4, opacity: .95, className: "trip-line" }).addTo(map);
    layers.me = L.marker([trip.from.lat, trip.from.lon], { icon: L.divIcon({ className: "trip-me", html: "<i></i>", iconSize: [18, 18] }) }).addTo(map);
    layers.dest = L.marker([trip.to.lat, trip.to.lon], { icon: L.divIcon({ className: "trip-pin", html: "📍", iconSize: [28, 28], iconAnchor: [14, 26] }) }).addTo(map);
    setTimeout(() => { map.invalidateSize(); map.fitBounds(layers.glow.getBounds(), { padding: [24, 24] }); }, 60);
  } catch (_) {
    win.querySelector(".trip-map").textContent = "Map couldn't load. Use the Google Maps button below.";
  }
}
function close() {
  if (!win) return;
  win.classList.remove("show"); win.classList.add("gone");
}
window.NovaTrip = { open, close, loadLeaflet };
})();
