// Nova Drive mode: full-screen map, your position, live speed, screen kept on,
// and Nova riding along (she reacts to sudden acceleration or hard braking).
(() => {
"use strict";
const BASE = document.body.dataset.base || "/static/";
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const buzz = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (_) {} };

// A neon sports car, side view
const CAR = `<svg class="dcar" viewBox="0 0 400 140" aria-hidden="true">
  <defs>
    <linearGradient id="dcBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a0f3d"/><stop offset="1" stop-color="#0b0614"/></linearGradient>
    <linearGradient id="dcGlass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#4DA3FF" stop-opacity=".35"/><stop offset="1" stop-color="#FF6EB4" stop-opacity=".25"/></linearGradient>
    <radialGradient id="dcBeam" cx="0" cy=".5" r="1"><stop offset="0" stop-color="#fff6d8" stop-opacity=".8"/><stop offset="1" stop-color="#fff6d8" stop-opacity="0"/></radialGradient>
  </defs>
  <path class="beam" d="M378 84 L520 50 L520 130 Z" fill="url(#dcBeam)"/>
  <path class="body" d="M20 100 L30 80 Q60 70 110 62 L160 40 Q200 28 250 32 L300 58 Q350 64 375 76 L385 98 Q386 106 376 108 L338 108 A30 30 0 0 0 282 108 L138 108 A30 30 0 0 0 82 108 L30 108 Q18 106 20 100 Z" fill="url(#dcBody)"/>
  <path d="M165 46 Q200 36 245 38 L285 60 L150 62 Z" fill="url(#dcGlass)" stroke="#9fd0ff" stroke-width="1.5" stroke-opacity=".6"/>
  <path class="neon" d="M20 100 L30 80 Q60 70 110 62 L160 40 Q200 28 250 32 L300 58 Q350 64 375 76 L385 98"/>
  <path class="neon2" d="M40 92 L370 92"/>
  <rect class="head" x="366" y="78" width="14" height="6" rx="3"/>
  <rect class="tail" x="20" y="84" width="12" height="6" rx="3"/>
  <g class="wheel" transform="translate(110 108)"><circle r="24" fill="#05030a" stroke="#FF6EB4" stroke-width="3"/><circle r="12" fill="none" stroke="#C21FB2" stroke-width="2"/><path d="M0 -12 V12 M-12 0 H12 M-8 -8 L8 8 M8 -8 L-8 8" stroke="#C21FB2" stroke-width="2"/></g>
  <g class="wheel" transform="translate(310 108)"><circle r="24" fill="#05030a" stroke="#FF6EB4" stroke-width="3"/><circle r="12" fill="none" stroke="#C21FB2" stroke-width="2"/><path d="M0 -12 V12 M-12 0 H12 M-8 -8 L8 8 M8 -8 L-8 8" stroke="#C21FB2" stroke-width="2"/></g>
</svg>`;

// What Nova says on the road, by mood
const LINES = {
  wake:   { calm: "Yes, sir?", happy: "Hey you! What's up?", flirty: "Mm, yes, handsome?", seduced: "I'm all yours, sir.", angry: "What now?", sad: "Yes, sir?" },
  start:  { calm: "Buckle up, sir. I've got the map.", happy: "Road trip! Buckle up, sir, I've got the map!", flirty: "Buckle up, handsome. I'll keep an eye on the road for you.",
            seduced: "Buckle up, sir. I'm right here with you the whole way.", angry: "Fine, buckle up. And drive properly this time.", sad: "Buckle up, sir. Drive safe for me, okay?" },
  jolt:   { calm: "Whoa!", happy: "Whoa! Wheee!", flirty: "Whoa, someone's in a hurry!", seduced: "Whoa! Easy, sir.", angry: "Whoa! Are you trying to scare me?", sad: "Whoa! Please be careful." },
  brake:  { calm: "Easy, sir!", happy: "Oof, easy there!", flirty: "Easy, tiger!", seduced: "Gently, sir.", angry: "Brakes much? Easy!", sad: "Oh! Easy, please." },
  fast:   { calm: "You're over 100, sir. Let's ease off a little.", happy: "Over 100! Fun, but let's slow down a bit.", flirty: "Over 100? Slow down, I want you around.",
            seduced: "Over 100, sir. Slow down for me.", angry: "Over 100. Slow. Down.", sad: "You're going really fast, sir. Please slow down." },
  calmed: { calm: "Nice and steady.", happy: "Smooth driving, sir!", flirty: "Smooth. I like that.", seduced: "Mm, nice and smooth.", angry: "Better.", sad: "Thank you for slowing down." },
};
const mood = () => (window.NovaMood && NovaMood.current()) || "calm";
const line = k => LINES[k][mood()] || LINES[k].calm;

let root = null, map = null, me = null, watchId = null, lock = null, muted = false, follow = true;
let last = null, speedKmh = 0, lastJolt = 0, lastFast = 0, wasFast = false, motionHits = 0;

function show(text) {
  if (!root) return;
  const cap = root.querySelector(".dv-line"); cap.textContent = text; cap.classList.remove("pop"); void cap.offsetWidth; cap.classList.add("pop");
}
function say(text, big) {
  show(text);
  if (big) { const f = root.querySelector(".dv-flash"); f.classList.remove("go"); void f.offsetWidth; f.classList.add("go"); }
  if (!muted && window.NovaVoice) { try { talking = true; wakeOff(); NovaVoice.say(text, () => { talking = false; wakeOn(); }); } catch (_) { talking = false; } }
}

// ── Wake word: "hello" / "hi" / "hey Nova" ──────────────────────────────
// The browser listens continuously while Drive mode is open; it pauses while Nova talks so she doesn't hear herself.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const WAKE = /\b(hello|hi|hey|hiya|helo|hallo)\b[\s,!.]*(nova)?[\s,!.]*/i;
let rec = null, wakeArmed = false, awaiting = false, awaitTimer = null, talking = false, busy = false, recFails = 0;
function wakeBadge(t, on) { const w = root && root.querySelector(".dv-wake"); if (w) { w.textContent = t; w.classList.toggle("live", !!on); } }
function wakeOn() {
  if (!root || !SR || talking || busy || rec) return;
  wakeArmed = true;
  try {
    rec = new SR();
    rec.lang = window.NovaVoice ? NovaVoice.recLang() : "en-US";
    rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
    rec.onresult = onHeard;
    rec.onerror = e => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { wakeArmed = false; wakeBadge("🎤 Allow the mic so I can hear you", false); }
    };
    rec.onend = () => {
      rec = null;
      // Browsers stop listening every so often: start again unless we're done
      if (root && wakeArmed && !talking && !busy) { recFails++; setTimeout(wakeOn, recFails > 6 ? 2500 : 250); }
    };
    rec.start();
    wakeBadge(awaiting ? "🎙️ Listening…" : "🎙️ Say “hello” to talk", true);
  } catch (_) { rec = null; }
}
function wakeOff() { if (rec) { const r = rec; rec = null; try { r.onend = null; r.abort(); } catch (_) {} } }
function onHeard(e) {
  recFails = 0;
  let finalText = "", interim = "";
  for (let i = e.resultIndex; i < e.results.length; i++) {
    const r = e.results[i]; if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
  }
  if (awaiting) {
    if (interim) wakeBadge("🎙️ " + interim, true);
    if (finalText.trim()) command(finalText.trim());
    return;
  }
  const heard = (finalText || interim).trim(); const m = heard.match(WAKE);
  if (!m) return;
  const rest = heard.slice(m.index + m[0].length).trim();
  if (finalText && rest.split(/\s+/).length >= 2) { command(rest); return; }   // "hi Nova, what's the traffic like?"
  if (finalText || !rest) wake();
}
function wake() {
  if (awaiting) return;
  awaiting = true; buzz([15, 40, 15]);
  root.querySelector(".dv-nova").classList.add("hear");
  wakeBadge("🎙️ Listening…", true);
  say(line("wake"));                       // she answers, then listens for the question
  clearTimeout(awaitTimer); awaitTimer = setTimeout(sleepAgain, 12000);
}
function sleepAgain() {
  awaiting = false; clearTimeout(awaitTimer);
  if (root) { root.querySelector(".dv-nova").classList.remove("hear"); wakeBadge("🎙️ Say “hello” to talk", !!rec); }
}
function command(text) {
  sleepAgain();
  if (!window.novaAsk) return;
  busy = true; wakeOff();
  show("“" + text + "”");
  wakeBadge("💭 Thinking…", false);
  window.novaAsk(text, "drive");
}
// app.js hands Nova's answer back here; she speaks it, then the wake word comes back
function reply(text) { busy = true; show(text.length > 160 ? text.slice(0, 157) + "…" : text); }
function replied() { busy = false; talking = false; wakeOn(); }

// ── Screen stays on ──────────────────────────────────────────────────────
async function keepAwake() {
  try {
    if (!("wakeLock" in navigator)) throw new Error("unsupported");
    lock = await navigator.wakeLock.request("screen");
    lock.addEventListener("release", () => { lock = null; });
  } catch (_) { /* not supported: nothing to show */ }
}
const onVisible = () => { if (root && !document.hidden && !lock) keepAwake(); };

// ── Speed and position ──────────────────────────────────────────────────
function haversine(a, b) {
  const R = 6371000, r = x => x * Math.PI / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const r = x => x * Math.PI / 180, y = Math.sin(r(b.lon - a.lon)) * Math.cos(r(b.lat));
  const x = Math.cos(r(a.lat)) * Math.sin(r(b.lat)) - Math.sin(r(a.lat)) * Math.cos(r(b.lat)) * Math.cos(r(b.lon - a.lon));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
function onFix(p) {
  const c = p.coords, now = p.timestamp || Date.now();
  const here = { lat: c.latitude, lon: c.longitude };
  let v = c.speed != null && !isNaN(c.speed) ? c.speed * 3.6 : null;
  let head = c.heading != null && !isNaN(c.heading) ? c.heading : null;
  if (last) {
    const dt = (now - last.t) / 1000, d = haversine(last.p, here);
    if (v == null && dt > 0.4) v = d / dt * 3.6;
    if (head == null && d > 4) head = bearing(last.p, here);
    // Sudden change in GPS speed is a second way to feel a jolt
    if (dt > 0 && dt < 2.5 && v != null) {
      const dv = (v - speedKmh) / 3.6 / dt;      // m/s²
      if (dv > 3.5) jolt("jolt"); else if (dv < -4.5) jolt("brake");
    }
  }
  last = { p: here, t: now };
  if (v != null) speedKmh = speedKmh ? speedKmh * 0.35 + v * 0.65 : v;
  if (speedKmh < 1.5) speedKmh = 0;
  paintSpeed(head);
  if (map && me) {
    me.setLatLng([here.lat, here.lon]);
    const z = speedKmh > 80 ? 14 : speedKmh > 40 ? 15 : 16;
    if (follow) map.setView([here.lat, here.lon], z, { animate: true, duration: 0.8 });
  }
  const acc = root.querySelector(".dv-acc"); acc.textContent = "GPS ±" + Math.round(c.accuracy) + " m";
  // Gentle speed nudges
  if (speedKmh > 100 && Date.now() - lastFast > 120000) { lastFast = Date.now(); wasFast = true; say(line("fast")); }
  else if (wasFast && speedKmh < 85) { wasFast = false; say(line("calmed")); }
}
function paintSpeed(head) {
  const n = Math.round(speedKmh);
  root.querySelector(".dv-num").textContent = n;
  const arc = root.querySelector(".dv-arc");
  arc.style.strokeDashoffset = 212 - 212 * Math.min(1, speedKmh / 140);
  arc.style.stroke = speedKmh > 100 ? "#FF4D6D" : speedKmh > 60 ? "#FFB020" : "#38E1FF";
  root.querySelector(".dv-dash").dataset.zone = speedKmh > 100 ? "hot" : speedKmh > 60 ? "warm" : "cool";
  if (head != null && me && me.getElement()) me.getElement().style.setProperty("--hd", head + "deg");
}

// ── Jolts: phone motion sensor + GPS ────────────────────────────────────
function jolt(kind) {
  if (Date.now() - lastJolt < 15000) return;
  lastJolt = Date.now();
  buzz(kind === "brake" ? [80, 40, 80] : [140]);
  say(line(kind), true);
}
function onMotion(e) {
  const a = e.acceleration;
  if (!a || a.x == null) return;
  const m = Math.hypot(a.x, a.y, a.z);
  motionHits = m > 6.5 ? motionHits + 1 : 0;
  if (motionHits >= 3 && speedKmh > 8) { motionHits = 0; jolt("jolt"); }   // only while actually moving
}

// ── Screens ─────────────────────────────────────────────────────────────
function buildIntro() {
  const s = el("div", "dv-intro");
  s.innerHTML = `
    <div class="dv-power"></div>
    <div class="dv-sky"><img class="dv-bg" src="${BASE}listen.jpg" alt=""></div>
    <div class="dv-horizon"></div>
    <div class="dv-ground"><div class="dv-grid"></div></div>
    <div class="dv-carwrap">${CAR}</div>
    <div class="dv-hud">
      <i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i>
      <div class="dv-sweep"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="45" class="t"/><circle cx="50" cy="50" r="45" class="a"/></svg><b>READY</b></div>
    </div>
    <div class="dv-title"><small>NOVA · NAVIGATION</small><b>DRIVE MODE</b><span>Selected. Buckle up, sir.</span></div>
    <div class="dv-skip">Tap to skip</div>`;
  return s;
}
function buildUI() {
  const u = el("div", "dv-ui");
  u.innerHTML = `
    <div class="dv-map"></div>
    <div class="dv-flash"></div>
    <div class="dv-top">
      <div class="dv-nova"><img src="${BASE}speak.jpg" alt="Nova"><div><b>NOVA <em>· riding with you</em></b><span class="dv-line">Finding you…</span><small class="dv-wake">${SR ? "🎙️ Say “hello” to talk" : "Tap me to talk"}</small></div></div>
      <button class="dv-x" aria-label="Exit Drive mode">✕</button>
    </div>
    <div class="dv-vignette"></div>
    <div class="dv-dash" data-zone="cool">
      <button class="dv-center" aria-label="Follow me"><svg viewBox="0 0 24 24"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8.94 3A9 9 0 0 0 13 3.06V1h-2v2.06A9 9 0 0 0 3.06 11H1v2h2.06A9 9 0 0 0 11 20.94V23h2v-2.06A9 9 0 0 0 20.94 13H23v-2h-2.06zM12 19a7 7 0 1 1 0-14 7 7 0 0 1 0 14z"/></svg><span>Recenter</span></button>
      <div class="dv-speed">
        <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="45" class="dv-track"/><circle cx="50" cy="50" r="45" class="dv-arc"/></svg>
        <div><span class="dv-num">0</span><small>KM/H</small><em class="dv-acc">GPS…</em></div>
      </div>
      <button class="dv-mute" aria-label="Mute Nova"><svg viewBox="0 0 24 24"><path d="M3 10v4h4l5 4V6L7 10H3zm13.5 2A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z"/></svg><span>Voice on</span></button>
    </div>`;
  return u;
}

async function start() {
  if (root) return;
  // iPhone only allows the motion sensor after a tap, so ask right away
  try { if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === "function") DeviceMotionEvent.requestPermission().catch(() => {}); } catch (_) {}
  if (window.NovaVoice) { NovaVoice.unlock(); try { NovaVoice.say("Drive mode selected."); } catch (_) {} }
  buzz([20, 60, 40]);
  root = el("div", "drive");
  const ui = buildUI(), intro = buildIntro();
  root.append(ui, intro);
  document.body.appendChild(root);
  document.body.classList.add("driving");
  requestAnimationFrame(() => root.classList.add("in"));
  keepAwake();
  document.addEventListener("visibilitychange", onVisible);
  ui.querySelector(".dv-x").onclick = stop;
  ui.querySelector(".dv-center").onclick = () => { follow = true; buzz(8); if (last && map) map.setView([last.p.lat, last.p.lon], 16, { animate: true }); };
  ui.querySelector(".dv-mute").onclick = e => { muted = !muted; e.currentTarget.classList.toggle("off", muted); e.currentTarget.querySelector("span").textContent = muted ? "Muted" : "Voice on"; if (muted && window.NovaVoice) NovaVoice.stop(); buzz(8); };
  // Intro: ~3 s, tap to skip
  let introDone = false;
  const endIntro = () => { if (introDone) return; introDone = true; intro.classList.add("out"); setTimeout(() => intro.remove(), 700); say(line("start")); };
  ui.querySelector(".dv-nova").onclick = () => { buzz(10); if (window.NovaVoice) NovaVoice.stop(); talking = false; busy = false; if (!rec) wakeOn(); wake(); };
  setTimeout(endIntro, 3400);
  intro.addEventListener("click", endIntro);
  // Map
  try {
    const L = await window.NovaTrip.loadLeaflet();
    map = L.map(ui.querySelector(".dv-map"), { zoomControl: false, attributionControl: true }).setView([28.6, 77.2], 15);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap", className: "trip-tiles" }).addTo(map);
    me = L.marker([28.6, 77.2], { icon: L.divIcon({ className: "dv-me", html: "<i></i>", iconSize: [34, 34] }) }).addTo(map);
    map.on("dragstart", () => { follow = false; });
  } catch (_) { ui.querySelector(".dv-map").textContent = "Map couldn't load"; }
  // GPS
  if (navigator.geolocation) watchId = navigator.geolocation.watchPosition(onFix,
    () => { ui.querySelector(".dv-acc").textContent = "Allow location for Nova"; }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  window.addEventListener("devicemotion", onMotion);
}
function stop() {
  if (!root) return;
  buzz(8);
  if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null;
  window.removeEventListener("devicemotion", onMotion);
  wakeArmed = false; awaiting = false; busy = false; talking = false; clearTimeout(awaitTimer); wakeOff();
  document.removeEventListener("visibilitychange", onVisible);
  if (lock) lock.release().catch(() => {}); lock = null;
  if (window.NovaVoice) NovaVoice.stop();
  const r = root; root = null; map = null; me = null; last = null; speedKmh = 0; follow = true;
  r.classList.remove("in"); r.classList.add("out");
  document.body.classList.remove("driving");
  setTimeout(() => r.remove(), 500);
}
window.NovaDrive = { start, stop, reply, replied, active: () => !!root, isMuted: () => muted, _fix: onFix, _jolt: jolt, _heard: onHeard };
const b = document.getElementById("driveBtn");
if (b) b.addEventListener("click", start);
})();
