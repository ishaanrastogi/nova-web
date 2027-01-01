// NOVA Drive: integration of all modules + UI.
import { state, set, subscribe, store } from "./state.js?v=3.3.3-20270102001053";
import * as api from "./api.js?v=3.3.3-20270102001053";
import * as audio from "./audio.js?v=3.3.3-20270102001053";
import * as voice from "./voice.js?v=3.3.3-20270102001053";
import * as imu from "./imu.js?v=3.3.3-20270102001053";
import * as events from "./events.js?v=3.3.3-20270102001053";
import * as gps from "./gps.js?v=3.3.3-20270102001053";
import * as nav from "./nav.js?v=3.3.3-20270102001053";
import * as cams from "./camera.js?v=3.3.3-20270102001053";
import * as vision from "./vision.js?v=3.3.3-20270102001053";
import * as guide from "./guide.js?v=3.3.3-20270102001053";
import * as nova from "./personality.js?v=3.3.3-20270102001053";
import * as wake from "./wake.js?v=3.3.3-20270102001053";
import * as weather from "./weather.js?v=3.3.3-20270102001053";
import * as scene from "./scene.js?v=3.3.3-20270102001053";
import * as countdown from "./countdown.js?v=3.3.3-20270102001053";
import * as mapalerts from "./mapalerts.js?v=3.3.3-20270102001053";

const $ = id => document.getElementById(id);
const IOS = !/Android/i.test(navigator.userAgent) && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
const STANDALONE = matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || navigator.standalone === true;
document.documentElement.classList.toggle("ios", IOS);
// iPhone: let NOVA be heard even with the silent switch on (Safari 16.4+ Audio Session API)
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (_) {}
if (IOS) {
  $("setupNote").textContent = STANDALONE
    ? "iPhone: turn off Portrait Orientation Lock in Control Center so NOVA Drive can go landscape."
    : "iPhone: for full screen, tap Share → Add to Home Screen and open NOVA Drive from there. Turn off Portrait Orientation Lock in Control Center.";
}
// NOVA speaks: subtitles show the text; while you're asking her something only safety alerts talk over you.
// Your name is spoken the way you spelled it in settings ("Say it like"), so Autumn pronounces it right.
const say = (text, o = {}) => {
  if (wake.listening() && (o.prio || 1) < 4) return false;
  caption(text);
  const nm = store.get("name", ""), how = store.get("name-say", "");
  const spoken = nm && how ? text.replace(new RegExp("\\b" + nm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "gi"), how) : text;
  wake.saying(spoken);
  return voice.speak(spoken, o);
};
// Subtitles: the NOVA card widens and the search tucks into a round button while she talks, then everything slides back
let subsTimer = null;
function caption(t) {
  const el = $("caption"); el.textContent = t;
  if (!t || !document.body.classList.contains("driving")) return;
  el.classList.remove("in"); void el.offsetWidth; el.classList.add("in");
  document.body.classList.add("subs");
  clearTimeout(subsTimer);
  const hold = () => { subsTimer = setTimeout(() => document.body.classList.contains("speaking") ? hold() : document.body.classList.remove("subs"), 2500 + Math.min(6000, t.length * 55)); };
  hold();
}
document.addEventListener("click", e => {   // tap the tucked search to bring it back
  if (document.body.classList.contains("subs") && e.target.closest(".where")) { document.body.classList.remove("subs"); clearTimeout(subsTimer); setTimeout(() => $("whereIn") && $("whereIn").focus(), 280); }
}, true);

// ── Setup screen: independent permissions ──────────────────────────────────
const permBtn = k => document.querySelector(`.perm[data-perm=${k}]`);
function markPerm(k, ok, label) { const b = permBtn(k); if (!b) return; b.classList.toggle("ok", ok === true); b.classList.toggle("bad", ok === false); b.querySelector("em").textContent = label; }
permBtn("gps").onclick = () => { gps.start(); markPerm("gps", null, "Asking…"); };
permBtn("motion").onclick = async () => { const ok = await imu.start(); markPerm("motion", ok, ok ? "On" : "Unavailable"); };
permBtn("mic").onclick = async () => {
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); set("permissions.mic", "granted"); markPerm("mic", wake.supported, wake.supported ? "On" : "No speech recognition"); }
  catch (_) { set("permissions.mic", "denied"); markPerm("mic", false, "Denied"); }
};
permBtn("voice").onclick = async () => {
  audio.unlock(); markPerm("voice", null, "Testing…");
  try { const buf = await voice.test(); const c = audio.context(), s = c.createBufferSource(); s.buffer = buf; s.connect(c.destination); s.start(); markPerm("voice", true, "Working"); }
  catch (e) { markPerm("voice", false, "Unavailable"); voiceHelp($("setupNote")); }
};
subscribe(path => {
  if (path === "permissions.gps" || path === "gps") { const p = state.permissions.gps; markPerm("gps", p === "granted" ? true : p === "denied" ? false : null, p === "granted" ? "On" : p === "denied" ? "Denied" : "Allow"); }
});

$("goBtn").onclick = async () => {
  // Everything that needs the tap itself (iPhone is strict) happens before the first await
  audio.unlock();
  const motion = state.permissions.motion !== "granted" ? imu.start() : null;
  gps.start();
  keepAwake();
  // Full screen + landscape lock: Android Chrome only (iPhone Safari has neither; the home-screen app is full screen)
  if (document.documentElement.requestFullscreen && !IOS) {
    try { await document.documentElement.requestFullscreen({ navigationUI: "hide" }); await screen.orientation.lock("landscape"); } catch (_) {}
  }
  if (motion) motion.then(ok => { if (!ok) caption(IOS ? "Motion sensors are off. Allow Motion & Orientation for this site to get G-force." : "No motion readings on this device."); });
  $("setup").hidden = true; $("hud").hidden = false; document.body.classList.add("driving");
  set("phase", "driving");
  await nav.init($("map")).catch(e => caption("Map couldn't load: " + e.message));
  if (!api.hasTomTom()) caption("Add a TomTom key or the backend in ⚙️ for traffic and routes.");
  voice.prewarm([...nova.PREWARM, ...ALERT_LINES, ...NAV_PREWARM.map(t => ["\u0000[warm] " + t])]);
  say("Drive mode selected.", { prio: 3, cat: "status", emotion: "cheerful" });
  wake.onCaption(caption);
  if (state.permissions.mic !== "denied" && wake.supported) wake.start({ wake: onWake, command: onCommand });
  else if (!wake.supported) caption("This browser can't listen for “hello NOVA”. Use Chrome on Android or Safari on iPhone.");
  loop();
};
$("exitBtn").onclick = () => { teardown(); location.reload(); };   // back to the start screen

// ── Wake lock: keep the screen on (re-acquired after the page comes back) ──
let lock = null;
async function keepAwake() { try { lock = await navigator.wakeLock.request("screen"); } catch (_) { lock = null; } }
document.addEventListener("visibilitychange", () => {
  if (state.phase !== "driving") return;
  if (document.hidden) cams.pauseAll();                       // suspension: stop camera + vision work
  else { keepAwake(); cams.resumeAll(); wake.resume(); nav.invalidate(); }
});
function teardown() { guide.stop(); gps.stop(); imu.stop(); wake.stop(); voice.stop(); ["front", "rear"].forEach(w => cams.close(w, document.querySelector(`video[data-cam=${w}]`))); if (lock) lock.release().catch(() => {}); }

// ── Dashboard rendering (throttled: ~10 fps for G, on change for the rest) ──
subscribe(path => {
  if (path === "gps") $("spd").textContent = Math.round(state.gps.speed * 3.6);
  if (path === "odo") { $("tripKm").textContent = state.odo.trip.toFixed(1); $("totalKm").textContent = state.odo.total < 100 ? state.odo.total.toFixed(1) : Math.round(state.odo.total); }
  if (path === "route") paintRoute();
  if (path.startsWith("cams.")) $("camOn").hidden = !(cams.isOpen("rear") || cams.isOpen("front"));
  if (path === "voice.speaking") document.body.classList.toggle("speaking", state.voice.speaking);
  if (path === "wake.status") document.body.classList.toggle("listening", state.wake.status === "listening");
  if (path === "wake.status") { const s = state.wake.status; document.body.dataset.mic = s; paintListen(); }
  if (path === "wake.status" && state.wake.status === "mic-busy") caption("Another app is using the microphone, so I can't hear you. Close it and I'll listen again.");
  if (path === "wake.status" && state.wake.status === "offline") caption("Listening needs the internet on this phone. I'll keep trying.");
  if (path === "wake.status" && state.wake.status === "denied") caption("I'm not allowed to use the microphone. Allow it for this site in your browser settings so I can hear you.");
});
let gT = 0;
imu.onSample(({ t, long, lat }) => {
  if (t - gT < 100) return; gT = t;
  const k = 46 / 1.0, x = Math.max(-1, Math.min(1, -lat)), y = Math.max(-1, Math.min(1, -long));   // 1 g at the outer ring; braking pushes the dot forward
  const d = $("gdot"); d.setAttribute("cx", 50 + x * k); d.setAttribute("cy", 50 + y * k);
  const g = Math.hypot(long, lat); $("gval").textContent = g.toFixed(2);
  d.style.fill = g > 0.5 ? "var(--bad)" : g > 0.3 ? "var(--warn)" : "var(--acc)";
});

// ── Driving events → NOVA reactions ──
events.onEvent(ev => {
  const r = nova.reaction(ev); if (!r) return;
  say(r.text, { prio: r.prio || 2, cat: r.cat || "reaction", emotion: r.emotion });
  if (ev.type === "brake" && ev.peak > 0.6) flash();
});
function flash() { let f = document.querySelector(".flash"); if (!f) { f = document.createElement("div"); f.className = "flash"; document.body.appendChild(f); } f.classList.add("go"); setTimeout(() => f.classList.remove("go"), 120); }

// ── Navigation UI + spoken guidance ──
const fmtDist = m => m >= 1000 ? (m / 1000).toFixed(1) + " km" : Math.round(m / 10) * 10 + " m";
// speed limit on the route: a sign next to the speed, and one spoken reminder if we stay well over it
let overSince = 0, limitSaid = 0;
function paintLimit() {
  const r = state.route, L = r && !r.previewing ? r.limit : null, el = $("limit");
  el.hidden = !L; if (!L) { overSince = 0; return; }
  el.textContent = L; const kmh = state.gps.speed * 3.6;
  el.classList.toggle("over", kmh > L + 5);
  if (kmh > L + 8) { overSince = overSince || Date.now(); if (Date.now() - overSince > 5000 && Date.now() - limitSaid > 90000) { limitSaid = Date.now(); say(`Speed limit here is ${L}.`, { prio: 3, cat: "hazard", emotion: "calm" }); } }
  else overSince = 0;
}
setInterval(paintLimit, 1000);
function paintRoute() {
  const r = state.route; $("guide").hidden = !r; if (!r) { $("gNav").hidden = true; return; }
  const s = r.steps[r.nextIdx];
  $("nextText").textContent = s ? s.text : "Continue"; $("nextDist").textContent = r.nextMeters != null ? fmtDist(r.nextMeters) : "";
  $("routeName").textContent = r.name; $("remKm").textContent = r.remainingKm.toFixed(1);
  $("eta").textContent = r.arrive.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  $("delay").textContent = r.delayMins ? "+" + r.delayMins + " min traffic" : "";
  // the two directions after the next one, with how far away each is from here
  const up = $("upNext"), base = s ? s.at : 0, near = r.nextMeters != null ? r.nextMeters : 0;
  up.innerHTML = "";
  // the lane guide covers the map: keep the next turn on screen there too (a card, apart from the overtaking arrow on the road)
  $("gNav").hidden = !!r.previewing; $("gNavDist").textContent = $("nextDist").textContent; $("gNavText").textContent = $("nextText").textContent;
  const t1 = r.steps[r.nextIdx + 1]; $("gNavThen").textContent = t1 ? "Then " + lower(t1.text) : "";
  r.steps.slice(r.nextIdx + 1, r.nextIdx + 3).forEach(t => { const li = document.createElement("li"); li.innerHTML = "<b></b><span></span>"; li.querySelector("b").textContent = fmtDist(near + t.at - base); li.querySelector("span").textContent = t.text; up.appendChild(li); });
}
// directions sit on the left under NOVA's subtitles: keep them just below her bubble however many lines she's saying
new ResizeObserver(() => document.documentElement.style.setProperty("--novah", $("nova").offsetHeight + "px")).observe($("nova"));
nav.onNav(e => {
  if (state.route && state.route.previewing && (e.type === "approach" || e.type === "step")) return;   // no turn-by-turn until he sets off
  if (e.type === "approach") { const p = navParts(e.step.text, e.meters); say(p.join(" "), { prio: 3, cat: "nav", emotion: "warm", parts: p }); }
  if (e.type === "step" && e.meters < 60) { const p = navParts(e.step.text); say(p.join(" "), { prio: 3, cat: "nav", emotion: "warm", parts: p }); }
  if (e.type === "rerouting") say("Finding you a new route.", { prio: 3, cat: "nav" });
  if (e.type === "arrived") say("We're here! You made it, haha.", { prio: 3, cat: "nav", emotion: "excited" });
  if (e.type === "traffic-error") { const x = api.explainTomTom(e.message); caption("Live traffic isn't loading: " + (x || e.message)); }
  if (e.type === "route") { const r = e.route; caption(`${r.km.toFixed(1)} km to ${r.name}, about ${r.mins} min.`); }
});
const lower = t => t.charAt(0).toLowerCase() + t.slice(1);
// Directions as reusable voice clips: "In 200 metres," + "turn left" + "onto Golf Course Road." Distances are rounded to a
// small fixed set and the turn words repeat, so after the first drives almost every direction plays from the phone
// without using Groq. Road names are new clips, so they're left out when today's voice is running low (still on screen).
const NAV_DIST = [100, 150, 200, 250, 300, 400, 500, 600, 700, 800, 1000, 1500, 2000];
function navParts(text, meters) {
  const m = text.replace(/\.$/, "").match(/^(.*?)(?:\s+((?:onto|on|towards|into)\s+.*))?$/i);
  const turn = m[1], road = m[2];
  const parts = [];
  if (meters != null) {
    const d = NAV_DIST.reduce((a, b) => Math.abs(b - meters) < Math.abs(a - meters) ? b : a);
    parts.push("In " + (d >= 1000 ? (d / 1000) + (d === 1000 ? " kilometre," : " kilometres,") : d + " metres,"));
    parts.push(lower(turn) + (road && api.usage().voice < api.voiceLimit() - 40 ? "" : "."));
  } else parts.push(turn + (road && api.usage().voice < api.voiceLimit() - 40 ? "" : "."));
  if (road && api.usage().voice < api.voiceLimit() - 40) parts.push(road + ".");
  return parts;
}
// the clips every trip needs, fetched once (slowly, outside the driving reserve)
const NAV_PREWARM = [...NAV_DIST.slice(0, 10).map(d => "In " + d + " metres,"), "In 1 kilometre,", ...["turn left", "turn right", "keep left", "keep right", "make a U-turn", "take the exit"].flatMap(t => [t, t + ".", t.charAt(0).toUpperCase() + t.slice(1) + "."])];
$("whereForm").onsubmit = async e => { e.preventDefault(); const q = $("whereIn").value.trim(); if (q) await findPlace(q); };
async function findPlace(q, autoGo) {
  try {
    let list = await nav.search(q); const box = $("results"); box.innerHTML = "";
    // nothing found: the name was probably misheard; ask her brain for the real place name and try that
    if (!list.length && api.hasGroq()) {
      try { const fixed = await nova.fixPlace(q); if (fixed && fixed.toLowerCase() !== q.toLowerCase()) { caption("Trying " + fixed + "…"); list = await nav.search(fixed); q = fixed; } } catch (_) {}
    }
    if (!list.length) { caption("I couldn't find " + q + "."); return null; }
    if (autoGo) {                       // spoken: pick the closest result whose name matches what was said
      const norm = x => (x || "").toLowerCase().replace(/[^a-z0-9]/g, ""), w = norm(q);
      const named = list.filter(p => norm(p.name + p.address).includes(w) || w.includes(norm(p.name)));
      const pool = named.length ? named : list.slice(0, 3);
      const best = pool.slice().sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9))[0];
      await go(best); return best;
    }
    list.forEach(p => { const b = document.createElement("button"); b.innerHTML = `<b></b><small></small>`; b.querySelector("b").textContent = p.name; b.querySelector("small").textContent = p.address + (p.km ? " · " + p.km.toFixed(1) + " km" : ""); b.onclick = () => go(p); box.appendChild(b); });
    box.hidden = false;
  } catch (err) { const x = api.explainTomTom(err.message); caption("Search failed: " + (x || err.message)); }
}
const fmtMins = m => m < 60 ? m + " minutes" : Math.floor(m / 60) + (Math.floor(m / 60) === 1 ? " hour" : " hours") + (m % 60 ? " " + (m % 60) + " minutes" : "");
// ── Trip preview + briefing ──
// A new destination becomes the route straight away, shown whole with a briefing card. Turn-by-turn starts when he
// taps Start, says "start" / "let's go", or simply drives off.
const clock = d => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const shortMins = m => m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min";
let trip = null;                          // { route, wx } for the briefing
async function go(p) {
  $("results").hidden = true; $("whereIn").value = ""; $("whereIn").blur();
  try {
    const r = await nav.routeTo({ ...p, preview: true });
    r.dest = p; r.previewing = true; r.minsLeft = r.mins;
    trip = { route: r, wx: null };
    openPreview();
    const g = state.gps;
    const wx = await Promise.race([weather.compare({ lat: g.lat, lon: g.lon }, p).catch(() => null), new Promise(res => setTimeout(() => res(null), 3500))]);
    if (trip && trip.route === r) { trip.wx = wx; paintPreview(); }
    say(briefing(false), { prio: 3, cat: "nav", emotion: "excited" });
  }
  catch (err) { const x = api.explainTomTom(err.message); caption("Route failed: " + (x || err.message)); }
}
// Pieces of the briefing, each with whether it's worth saying out loud
function tripFacts() {
  const r = trip.route, wx = trip.wx || {}, f = [];
  const mins = r.minsLeft || r.mins;
  f.push({ key: "time", say: true, text: `${fmtMins(mins)}, you'll be there by ${clock(r.arrive)}` });
  // only slowdowns still ahead of us, with the time to reach them counted from where we are now
  const done = Math.max(0, (r.km - r.remainingKm) * 1000), gone = (r.freeMins || r.mins) * done / Math.max(1, r.km * 1000);
  const ahead = (r.jams || []).filter(x => x.at + x.km * 1000 > done).map(x => ({ ...x, minsTo: Math.max(0, Math.round(x.minsTo - gone)) }));
  const j = ahead[0], extra = ahead.reduce((a, x) => a + x.delayMins, 0);
  if (!j) f.push({ key: "traffic", say: true, text: r.delayMins > 3 ? `about ${r.delayMins} minutes of traffic on the way` : "the roads look clear all the way", card: r.delayMins > 3 ? `+${r.delayMins} min traffic` : "Clear all the way" });
  else {
    const where = j.road ? ` on ${j.road}` : "", more = (ahead.length > 1 && extra > j.delayMins) ? ` minutes, ${extra} in all` : " minutes";
    const text = j.minsTo < 3 ? `slow traffic right away${where}, adding about ${j.delayMins}${more}`
                              : `clear for the first ${j.minsTo} minutes, then slow traffic${where} adds about ${j.delayMins}${more}`;
    f.push({ key: "traffic", say: true, text, card: j.minsTo < 3 ? `Slow now${where} · +${extra} min` : `Slow in ${j.minsTo} min${where} · +${extra} min` });
  }
  const h = wx.here, t = wx.there;
  if (t) {
    const d = h ? Math.round(t.feels - h.feels) : 0;
    const feel = Math.abs(d) >= 2 ? `it'll feel ${Math.abs(d)} degrees ${d > 0 ? "warmer" : "cooler"} there, about ${Math.round(t.feels)}` : `it feels about ${Math.round(t.feels)} degrees there, same as here`;
    f.push({ key: "feel", say: Math.abs(d) >= 3 || t.feels >= 38 || t.feels <= 8, text: feel, card: `Feels ${Math.round(t.feels)}°${h && Math.abs(d) >= 1 ? ` (${d > 0 ? "+" : ""}${d}° vs here)` : ""}` });
    const wet = t.code >= 51 || t.rain > 0.2, fog = t.code === 45 || t.code === 48;
    f.push({ key: "sky", say: wet || fog || t.code >= 95, text: wet || fog ? `${t.sky} there, so take it easy` : `${t.sky} skies there`, card: t.sky ? t.sky[0].toUpperCase() + t.sky.slice(1) : "" });
    const w = Math.round(t.wind), gust = Math.round(t.gust || 0);
    f.push({ key: "wind", say: w >= 25 || gust >= 40, text: w >= 25 || gust >= 40 ? `it's windy, about ${w} kilometres an hour from the ${t.windFrom}${gust > w + 10 ? `, gusting ${gust}` : ""}` : `light wind, about ${w} kilometres an hour`,
             card: `Wind ${w}${gust > w + 10 ? `–${gust}` : ""} km/h` });
  }
  const a = wx.airThere;
  if (a) f.push({ key: "air", say: a.aqi > 200, text: a.aqi > 200 ? `the air is ${a.label} there, AQI ${a.aqi}, so keep the windows up` : `the air is ${a.label}, AQI ${a.aqi}`, card: `AQI ${a.aqi} · ${a.label}` });
  return f;
}
const cap1 = t => t.charAt(0).toUpperCase() + t.slice(1);
function briefing(full) {
  if (!trip) return "There's no trip set right now.";
  const f = tripFacts(), r = trip.route;
  // out loud, only what matters, most important first: rain or fog, bad air, strong wind, a big temperature change
  const rank = { sky: 0, air: 1, wind: 2, feel: 3 };
  const extras = f.filter(x => x.key !== "time" && x.key !== "traffic" && (full || x.say)).sort((a, b) => full ? 0 : rank[a.key] - rank[b.key]).slice(0, full ? 9 : 2);
  const lines = [`${r.name}: ${f[0].text}.`, cap1(f[1].text) + "."].concat(extras.map(x => cap1(x.text) + "."));
  if (!full && r.previewing) lines.push("Tap start, or just drive.");
  return lines.join(" ");
}
function openPreview() { $("preview").hidden = false; paintPreview(); nav.showOverview(true); }
function closePreview() { $("preview").hidden = true; }
function paintPreview() {
  if (!trip || !state.route) return closePreview();
  const r = state.route, f = tripFacts();
  $("pvName").textContent = r.name;
  $("pvMins").textContent = shortMins(r.minsLeft || r.mins);
  $("pvArrive").textContent = clock(r.arrive);
  $("pvSub").textContent = `${r.remainingKm.toFixed(1)} km · now ${clock(new Date())}`;
  const list = $("pvList"); list.innerHTML = "";
  f.filter(x => x.card).forEach(x => { const d = document.createElement("span"); d.className = "pv-" + x.key; d.textContent = x.card; list.appendChild(d); });
  if (!trip.wx) { const d = document.createElement("span"); d.className = "pv-wait"; d.textContent = "Weather & air: loading…"; list.appendChild(d); }
  else if (!trip.wx.there && !trip.wx.airThere) { const d = document.createElement("span"); d.textContent = "Weather & air unavailable"; list.appendChild(d); }
  $("pvStart").textContent = r.previewing ? "Start" : "Back to driving";
}
function startTrip() {
  const r = state.route; if (!r) return;
  const wasPreview = r.previewing;
  closePreview(); nav.startGuidance();
  if (!wasPreview) return;
  const s0 = r.steps[0], s1 = r.steps[1];
  if (s1) say(`${s0 && !/arrive/i.test(s0.text) ? s0.text + ". " : ""}Then in ${fmtDist(Math.max(0, s1.at - (s0 ? s0.at : 0))).replace(" m", " metres").replace(" km", " kilometres")}, ${lower(s1.text)}.`, { prio: 3, cat: "nav", emotion: "calm" });
  else say("Let's go!", { prio: 3, cat: "nav", emotion: "excited" });
}
$("pvStart").onclick = startTrip;
$("pvCancel").onclick = () => { closePreview(); nav.clearRoute(); trip = null; caption("Route cancelled."); };
// driving off counts as Start; the card's times stay live while it's open
let movingSince = 0;
setInterval(() => {
  const r = state.route;
  if (!r) { if (!$("preview").hidden) closePreview(); return; }
  if (r.previewing) {
    if ((state.gps.speed || 0) * 3.6 > 12) { movingSince = movingSince || Date.now(); if (Date.now() - movingSince > 3000) startTrip(); } else movingSince = 0;
    if (!r.minsLeft || r.nextMeters == null) r.arrive = new Date(Date.now() + (r.minsLeft || r.mins) * 60000);   // still parked: arrival moves with the clock
  }
  if (!$("preview").hidden) paintPreview();
}, 1000);
$("routeName").onclick = () => { if (trip) openPreview(); else nav.showOverview(); };          // tap the destination: whole route + briefing again
$("endRoute").onclick = () => { nav.clearRoute(); trip = null; caption("Navigation ended."); };
$("centerBtn").onclick = () => nav.recenter();

// ── Conversation ──
// called: she stops talking, a soft chime plays and the subtitles say she's listening (no spoken "Yes?" to talk over you)
function onWake() { caption("Listening…"); }
// after anything you say, she picks up what she was saying when you cut in (her reply to you comes first)
async function onCommand(text) { try { await handleCommand(text); } finally { wake.resumeCut(); } }
wake.onResumeCut(c => say((c.cat === "chat" ? "Anyway, as I was saying, " : "") + c.text, { prio: c.cat === "nav" ? 3 : 1, cat: c.cat, emotion: "warm" }));
function setListen(m, line) { wake.setMode(m); paintListen(); audio.dropCut(); say(line, { prio: 2, cat: "status", emotion: "warm" }); }
// mapped signals / crossings / stop signs a few seconds ahead (OpenStreetMap), unless switched off by voice
mapalerts.onAlert(a => {
  if (!store.get("map-alerts", true) || (state.route && state.route.previewing)) return;
  // the camera sees a red light already: the map adds nothing
  if (a.kind === "signal" && state.vision.rear && state.vision.rear.light && cams.isOpen("rear")) return;
  say(a.text, { prio: 3, cat: "hazard", emotion: "calm" });
});
let laneInfo = null;                    // last lane reading from the lane guide (only while it's open)
guide.onGuide(e => { if (e.type === "frame") laneInfo = e.lanes; });
const SEE = /\b(what (do|can) you see|what are you seeing|what'?s (ahead|in front|on the road|out there)|what is (ahead|in front|on the road)|anything (ahead|in front)|describe (the road|what you see)|look ahead|how'?s the road( ahead)?|tell me what you see)\b/i;
async function handleCommand(text) {
  if (/\b(stop|no|turn off|mute)\b.*\b(map|signal|crossing) (alerts?|warnings?)\b/i.test(text)) { store.set("map-alerts", false); say("Okay, no more map alerts for signals and crossings. The camera warnings stay on.", { prio: 2, cat: "status" }); return; }
  if (/\b(turn on|start|enable)\b.*\b(map|signal|crossing) (alerts?|warnings?)\b/i.test(text)) { store.set("map-alerts", true); say("Map alerts are on. I'll tell you about signals and crossings ahead.", { prio: 2, cat: "status" }); return; }
  const res = text.match(/\b(?:switch|change|go|set)\b.*\b(4 ?k|1080 ?p?|full hd|auto(?:matic)?)\b/i);
  if (res) { const r = /4/.test(res[1]) ? "4k" : /auto/i.test(res[1]) ? "auto" : "1080"; await setRes(r, true);
    say(r === "auto" ? "Okay, I'll pick 1080p or 4K myself." : `Okay, road camera at ${r === "4k" ? "4K" : "1080p"}` + (cams.isOpen("rear") ? "." : " next time it opens."), { prio: 2, cat: "status" }); return; }
  if (/\b(privacy mode|turn (everything|it all) off|stop (the )?camera and (the )?(mic|microphone))\b/i.test(text)) { privacyStop(); return; }
  if (SEE.test(text)) { say(scene.describe({ lanes: guide.active() ? laneInfo : null }), { prio: 1, cat: "chat", emotion: "calm" }); return; }
  caption("“" + text + "”");
  if (/\b(stop|don'?t|no more|turn off|switch off|pause)\b.*\blisten/i.test(text) || /\bmute (the )?mic/i.test(text)) {
    setListen("off", "Okay, I've stopped listening. I'll still guide you. Tap my bubble when you need me."); return; }
  if (/\b(listening|conversation|chat|talk) mode\b|\blisten to (everything|me all the time|whatever i say)\b|\bno wake word\b/i.test(text)) {
    setListen("listen", "Listening mode on. Just talk to me, no need to say my name."); return; }
  if (/\b(normal|wake ?word|quiet) mode\b|\bonly (listen|respond) when i (say|call)/i.test(text)) {
    setListen("wake", "Normal mode. Say hello NOVA when you need me."); return; }
  if (/\b(start|keep|always|turn on|switch on|resume)\b.*\blisten/i.test(text)) {
    setListen("wake", "I'm listening again. Just say hello NOVA, or ask for listening mode."); return; }
  const navMatch = text.match(/\b(?:navigate|take me|drive|directions|route|go|get|head|way|show me the way|how (?:do|can) i get)\s+(?:me\s+)?(?:back\s+)?(?:to|towards|till)\s+(?:the\s+)?(.+)/i);
  if (navMatch) { const p = await findPlace(navMatch[1].replace(/[.?!]+$/, ""), true); if (!p) say("Hmm, I couldn't find that place.", { prio: 1, cat: "chat", emotion: "warm" }); return; }
  if (state.route && /\b(show|see|view|preview)\b.*\b(route|whole way|full way|map|trip)\b/i.test(text)) { if (trip) { openPreview(); say(briefing(false), { prio: 1, cat: "nav", emotion: "calm" }); } else nav.showOverview(); return; }
  if (state.route && state.route.previewing && /^\s*(ok(ay)?\s*,?\s*)?(start|let'?s go|go|begin|start (the )?(navigation|route|trip)|let'?s (do it|start))\b/i.test(text)) { startTrip(); return; }
  if (trip && state.route && /\b(tell me more|more details|full (details|briefing|report)|what('?s| is) the (weather|wind|air|pollution|aqi|temperature)|how('?s| is) the (weather|wind|air|traffic)|when will i (reach|get there|arrive)|eta)\b/i.test(text)) {
    if (!trip.wx) { const g = state.gps; trip.wx = await weather.compare({ lat: g.lat, lon: g.lon }, trip.route.dest).catch(() => null); }
    say(briefing(true), { prio: 1, cat: "nav", emotion: "calm" }); return;
  }
  if (/\b(stop|end|cancel)\b.*\b(navigation|route)\b/i.test(text)) { nav.clearRoute(); say("Navigation off.", { prio: 1, cat: "chat" }); return; }
  try {
    const r = await nova.talk(text);
    if (r.nav) { caption("Finding " + r.nav + "…"); const p = await findPlace(r.nav, true); if (!p) say("Hmm, I couldn't find " + r.nav + ".", { prio: 1, cat: "chat", emotion: "warm" }); return; }
    say(r.text, { prio: 1, cat: "chat", emotion: r.emotion });
  }
  catch (e) { caption(api.explainGroq(e) || "I couldn't think just now: " + e.message); }
}
$("nova").onclick = () => { audio.unlock(); if (state.voice.speaking) { audio.dropCut(); audio.fadeStop(450); return; } if (wake.supported) wake.begin({ tap: true }); };

// ── Cameras + vision ──
document.querySelectorAll(".cam").forEach(sec => {
  const which = sec.dataset.cam, video = sec.querySelector("video"), msg = sec.querySelector(".msg"), st = sec.querySelector(".st");
  sec.querySelector("[data-act=open]").onclick = async () => {
    sec.classList.add("open"); msg.textContent = "Starting camera…";
    const ok = await cams.open(which, video);
    if (!ok) {
      const s = state.cams[which];
      msg.textContent = s === "busy" ? "Your phone won't run both cameras at once. Close the other camera to use this one."
        : s === "denied" ? "Camera permission was denied. Allow it in Chrome's site settings."
        : "This camera couldn't start on this phone.";
      return;
    }
    const res = cams.resolution(which); sec.querySelector(".ph b").textContent = (which === "rear" ? "Road camera" : "Front camera") + (res ? " · " + res : "");
    msg.textContent = "Loading on-device recognition…";
    try { which === "rear" ? await vision.initRear() : await vision.initFront(); msg.textContent = ""; }
    catch (e) { msg.textContent = ""; st.textContent = "recognition unavailable"; console.warn(e); }
  };
  sec.querySelector("[data-act=close]").onclick = () => { cams.close(which, video); sec.classList.remove("open"); msg.textContent = ""; st.textContent = ""; clearCanvas(sec); };
});
let lastOpened = null;
document.querySelectorAll(".cam [data-act=open]").forEach(b => b.addEventListener("click", () => lastOpened = b.closest(".cam").dataset.cam, true));
subscribe(path => {
  if (path === "cams.concurrent" && state.cams.concurrent === "no") {
    // e.g. iPhone Safari: opening the second camera silently freezes the first. Close the frozen one honestly.
    const other = lastOpened === "front" ? "rear" : "front", sec = other === "front" ? $("camFront") : $("camRear");
    if (cams.isOpen(other)) { cams.close(other, sec.querySelector("video")); sec.classList.remove("open"); clearCanvas(sec); }
    caption("Your phone can only run one camera at a time, so I switched to the " + (lastOpened === "front" ? "front" : "road") + " camera.");
  }
  if (path === "cams.concurrent" && state.cams.concurrent === "yes") caption("Both cameras are running.");
});
function clearCanvas(sec) { const c = sec.querySelector("canvas"); c.getContext("2d").clearRect(0, 0, c.width, c.height); }
function drawBoxes(sec, res) {
  const c = sec.querySelector("canvas"), v = sec.querySelector("video");
  c.width = c.clientWidth * devicePixelRatio; c.height = c.clientHeight * devicePixelRatio;
  const g = c.getContext("2d"); g.clearRect(0, 0, c.width, c.height);
  // object-fit: cover mapping
  const s = Math.max(c.width / v.videoWidth, c.height / v.videoHeight), ox = (c.width - v.videoWidth * s) / 2, oy = (c.height - v.videoHeight * s) / 2;
  g.lineWidth = 2 * devicePixelRatio; g.font = `${11 * devicePixelRatio}px system-ui`;
  res.objs.forEach(o => {
    const [x, y, w, h] = o.box, X = ox + x * v.videoWidth * s, Y = oy + y * v.videoHeight * s, W = w * v.videoWidth * s, H = h * v.videoHeight * s;
    const hot = res.hazards.length && o.ahead && (o.label === "person" || o.area > 0.12);
    g.strokeStyle = hot ? "#FF5A6E" : "#5BD8FF"; g.strokeRect(X, Y, W, H);
    g.fillStyle = g.strokeStyle; g.fillText(o.label + " " + Math.round(o.score * 100) + "%", X + 3, Y > 14 ? Y - 4 : Y + 12);
  });
}
const HAZARD_LINES = {
  pedestrian: ["Careful, there's someone on the road ahead!", "urgent"], animal: ["Watch out, animal on the road!", "urgent"],
  closing: ["Easy, we're closing in on the car ahead!", "urgent"], crossing: ["People crossing ahead, be ready to stop.", "calm"], "stop sign": ["Careful, there's a stop sign ahead.", "calm"],
};
// While stopped: what NOVA sees, worded as information (never "go")
const SEEN_LINES = { green: ["The light has turned green, please move ahead.", "cheerful"], "lead-moved": ["The car ahead is moving.", "calm"],
  turning: ["Amber light, it's about to turn green. Get ready.", "calm"] };
const STILL_GREEN = ["The light's still green, please move ahead.", "calm"];
// what's right in front of us (close, in our lane): then she says what's there instead of "move ahead"
function blockedAhead() {
  const r = state.vision.rear; if (!r) return null;
  const o = r.objs.filter(o => o.cx > 0.3 && o.cx < 0.7 && o.box[1] + o.box[3] > 0.55 && (o.label === "person" ? o.box[3] > 0.18 : o.area > 0.06))
    .sort((a, b) => b.area - a.area)[0];
  return o ? (o.label === "person" ? "someone" : o.label === "motorcycle" ? "a bike" : o.label === "truck" ? "a truck or auto" : "a " + o.label) : null;
}
export const ALERT_LINES = [...Object.values(HAZARD_LINES), ...Object.values(SEEN_LINES), STILL_GREEN, ["Drive mode selected.", "cheerful"],
  ["Solid line here. No overtaking.", "urgent"], ["Vehicle coming in the passing lane. Wait.", "urgent"], ["There's a vehicle in the passing lane.", "calm"],
  ["Drop back a little first, we're too close to pass.", "urgent"], ["I can't see the lane markings, so I can't check this one.", "calm"],
  ["We're in a bend. Wait for a straight.", "calm"], ["Our turn is coming up.", "calm"], ["We're already over a hundred. Let's not.", "calm"],
  ["Nothing flagged from the camera. Mirrors and blind spot are on you.", "calm"], ["My road recognition isn't running yet.", "calm"]];
const hazardLast = {};
let lastRear = 0, lastFront = 0, lastRemark = 0, countdownSaid = false;
const hazHist = [];
function loop() {
  // battery: tick fast only while a camera is open; otherwise just idle-check twice a second
  setTimeout(loop, cams.isOpen("rear") || cams.isOpen("front") ? 100 : 500);
  if (document.hidden) return;
  const now = performance.now(), kmh = state.gps.speed * 3.6;
  if (cams.isOpen("rear") && now - lastRear > 330) {          // ~3 fps keeps the phone cool
    lastRear = now;
    const sec = $("camRear"), res = vision.analyseRear(sec.querySelector("video"), now, kmh);
    if (res) {
      drawBoxes(sec, res);
      const n = Object.entries(res.counts).map(([k, c]) => c + " " + k).join(", ");
      sec.querySelector(".st").textContent = n || "clear";
      // signal countdown: read it while we're waiting at a red, and give a heads-up a few seconds before green
      if (res.light === "red" && (kmh < 4 || !state.gps.ok)) {
        const c = countdown.track(countdown.read(sec.querySelector("video"), res.lightObj, "red"), now);
        state.countdown = c;
        if (c && c.secs >= 2 && c.secs <= 5 && !countdownSaid && !guide.overtaking()) {
          countdownSaid = true; say(`Green in about ${c.secs} seconds. Get ready.`, { prio: 3, cat: "hazard", emotion: "calm" });
        }
      } else if (res.light === "green" || kmh > 8) { countdown.reset(); countdownSaid = false; state.countdown = null; }
      // like a car's perception stack: only warn about something seen in 2 of the last 3 frames (~1 s), not a one-frame flicker
      hazHist.push(new Set(res.hazards.map(h => h.kind))); if (hazHist.length > 3) hazHist.shift();
      res.hazards.forEach(h => {
        if (hazHist.filter(s => s.has(h.kind)).length < 2) return;
        if (h.kind === "crossing" && res.hazards.some(x => x.kind === "pedestrian")) return;   // the closer warning says it
        const L = HAZARD_LINES[h.kind]; if (!L || Date.now() - (hazardLast[h.kind] || 0) < 20000) return;
        if (h.kind !== "stop sign" && kmh < 10 && state.gps.ok) return;   // only warn while moving
        hazardLast[h.kind] = Date.now();
        // during guided overtaking, people and animals ahead cut in over the pass guidance
        const urgent = h.level >= 2 || (guide.overtaking() && h.kind !== "stop sign");
        say(L[0], { prio: urgent ? 4 : 3, cat: "hazard", emotion: urgent ? "urgent" : L[1] });
        if (h.level >= 2) flash();
      });
    }
  }
  if (cams.isOpen("front") && now - lastFront > 1000) {       // 1 fps is plenty for expressions
    lastFront = now;
    const sec = $("camFront"), f = vision.analyseFront(sec.querySelector("video"), now);
    sec.querySelector(".st").textContent = f ? f.expr : "no face";
  }
}
vision.onVision(async e => {
  if (SEEN_LINES[e.type] && !guide.overtaking() && Date.now() - (hazardLast[e.type] || 0) > 8000) {
    hazardLast[e.type] = Date.now(); let [t, em] = SEEN_LINES[e.type];
    if (e.type === "turning" && countdownSaid) return;
    const b = e.type === "green" && blockedAhead();
    if (b) { t = `The light has turned green, but there's ${b} right in front.`; em = "calm"; }
    say(t, { prio: 3, cat: "hazard", emotion: em });
    // green and we still haven't moved 6 s later: one gentle reminder (information, never an order to go)
    if (e.type === "green") setTimeout(() => {
      const r = state.vision.rear;
      if (cams.isOpen("rear") && state.gps.ok && state.gps.speed * 3.6 < 4 && r && r.light === "green" && !blockedAhead() && !guide.overtaking()) say(STILL_GREEN[0], { prio: 3, cat: "hazard", emotion: STILL_GREEN[1] });
    }, 6000);
  }
  if (e.type === "drowsy" && Date.now() - (hazardLast.drowsy || 0) > 30000) {
    hazardLast.drowsy = Date.now(); say("Hey! Eyes open for me. Do you want to pull over for a break?", { prio: 4, cat: "hazard", emotion: "urgent" }); flash();
  }
  // occasional natural remark about his expression (rare, and never while guidance or events are speaking)
  if (e.type === "expression" && ["smiling", "yawning", "surprised"].includes(e.expr) && Date.now() - lastRemark > 90000 && !audio.busy() && api.hasGroq()) {
    lastRemark = Date.now();
    try { const r = await nova.remark(`they are ${e.expr}`); say(r.text, { prio: 0, cat: "remark", emotion: r.emotion }); } catch (_) {}
  }
});

// ── Settings ──
const ths = () => events.thresholds();
function openSettings() {
  $("sBackend").value = store.get("drive-backend", ""); $("sToken").value = store.get("drive-token", "");
  $("sGroq").value = store.get("groq-key", ""); $("sTomTom").value = store.get("tomtom-key", ""); $("sPlan").value = store.get("groq-plan", "free");
  [["thAccel", "accel"], ["thBrake", "brake"], ["thCorner", "corner"]].forEach(([id, k]) => { const i = $(id); i.value = ths()[k].enter; i.nextElementSibling.textContent = (+i.value).toFixed(2) + " g"; });
  $("sName").value = store.get("name", "Ishan"); $("sNameSay").value = store.get("name-say", ""); paintListen(); paintCam(); paintPhone();
  paintVoice(); checkServices(); diag(); $("sheet").hidden = false;
}
// ── You + listening ──
const MODE_LABEL = { listen: "· listening", wake: "· say “hello NOVA”", off: "· mic off" };
function paintListen() {
  const m = wake.getMode();
  $("novaMode").textContent = wake.supported && state.wake.status !== "denied" ? MODE_LABEL[m] : "· mic off";
  document.querySelectorAll("#listenSeg button").forEach(b => b.classList.toggle("on", b.dataset.m === m));
  const s = state.wake.status;
  $("listenNote").textContent = !wake.supported ? "This browser can't do speech recognition. Use Chrome on Android or Safari on iPhone."
    : s === "denied" ? "Microphone blocked. Allow it for this site in your browser settings."
    : m === "off" ? "NOVA isn't listening. She still guides you. Tap her bubble to ask one question."
    : m === "listen" ? "Just talk: anything you say goes to NOVA, no wake word needed (“hello NOVA” still works). She'll also hear passengers, so switch to Normal when others are talking."
      + (wake.IOS ? " On iPhone she can't hear you while she's talking: tap her bubble to stop her." : " Talk over her and she lowers her voice, then picks up where she left off.")
    : wake.IOS ? "Say “hello NOVA”, “hi NOVA” or “yo NOVA”. On iPhone she can't hear you while she's talking: tap her bubble to stop her."
    : "Say “hello NOVA”, “hi NOVA” or “yo NOVA”, even while she's talking: she goes quiet and listens.";
}
// ── Road camera quality, lens and camera check ──
function paintCam() {
  const r = store.get("rear-res", "1080");
  document.querySelectorAll("#resSeg button").forEach(b => b.classList.toggle("on", b.dataset.r === r));
  $("resNote").textContent = r === "auto" ? `Auto: 4K while the phone keeps up, 1080p when it slows. Now: ${cams.isOpen("rear") ? cams.resolution("rear") || "starting" : "camera closed"}.`
    : r === "4k" ? "4K: sharpest for far signs and lights; the phone gets warmer." : "1080p: cooler and lighter; the default.";
  const sel = $("lensSel"), lens = store.get("rear-lens", ""), saved = store.get("rear-lenses", []);
  sel.innerHTML = '<option value="">Phone\'s default back camera</option>' + saved.map(c => `<option value="${c.id}">${c.label.replace(/[<>&"]/g, "")}</option>`).join("");
  sel.value = saved.some(c => c.id === lens) ? lens : "";
}
document.querySelectorAll("#resSeg button").forEach(b => b.onclick = () => setRes(b.dataset.r));
// 1080p / 4K / Auto, switched live. Auto: 4K only while detection keeps up (under ~120 ms a check for a minute),
// back to 1080p when it slows (over ~200 ms); at most one switch every 2 minutes, never during an overtake or a warning.
let autoRes = "1080", resSwitched = 0;
async function setRes(r, quiet) {
  store.set("rear-res", r); paintCam();
  if (cams.isOpen("rear") && r !== "auto") { const h = await cams.setRearSize(r); if (!quiet) caption(`Road camera at ${h ? h + "p" : r}.`); }
  if (r === "auto") autoRes = "1080";
}
setInterval(async () => {
  if (store.get("rear-res", "1080") !== "auto" || !cams.isOpen("rear") || guide.overtaking() || audio.busy() || Date.now() - resSwitched < 120000) return;
  const p = vision.perfInfo(); if (!p.avgMs) return;
  const next = autoRes === "1080" && p.avgMs < 120 && p.zoom ? "4k" : autoRes === "4k" && p.avgMs > 200 ? "1080" : null;
  if (!next) return;
  resSwitched = Date.now(); autoRes = next; const h = await cams.setRearSize(next);
  if (next === "4k" && h && h < 2000) autoRes = "max";          // phone doesn't do 4K: stop trying
  paintCam();
}, 15000);
$("lensSel").onchange = e => store.set("rear-lens", e.target.value);
// ── Install as an app (home screen / desktop) ──
let installEvt = null;
const standalone = () => matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || navigator.standalone === true;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function paintInstall() {
  const b = $("installBtn"), n = $("installNote");
  if (standalone()) { b.hidden = true; $("installStart").hidden = true; n.textContent = "Installed: you're using NOVA HyperDrive as an app."; return; }
  b.hidden = false; $("installStart").hidden = !installEvt && !isIOS;
  if (installEvt) n.textContent = "Put NOVA HyperDrive on your home screen so it opens full screen like a normal app.";
  else if (isIOS) n.textContent = "On iPhone: tap the Share button in Safari, then \"Add to Home Screen\", then Add.";
  else n.textContent = "If nothing happens, open your browser's menu (⋮) and choose \"Install app\" or \"Add to Home screen\".";
}
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; paintInstall(); });
addEventListener("appinstalled", () => { installEvt = null; paintInstall(); say("NOVA HyperDrive is installed. You'll find me on your home screen.", { prio: 1, cat: "status" }); });
$("installBtn").onclick = async () => {
  if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice; installEvt = null; if (r.outcome !== "accepted") paintInstall(); return; }
  paintInstall(); $("installNote").classList.add("flash"); setTimeout(() => $("installNote").classList.remove("flash"), 1200);
};
$("installStart").onclick = () => { if (installEvt) return $("installBtn").onclick(); caption("Tap Share in Safari, then \"Add to Home Screen\"."); };
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
paintInstall();
// ── Privacy: one switch for camera, mic and GPS, and wiping what this phone keeps ──
function privacyStop() {
  if (cams.isOpen("rear")) $("camRear").querySelector("[data-act=close]").click();
  if (cams.isOpen("front")) $("camFront").querySelector("[data-act=close]").click();
  if (guide.active()) closeGuide();
  wake.setMode("off"); paintListen(); gps.stop(); audio.dropCut();
  privOff = true; $("privStop").textContent = "Turn mic and GPS back on";
  say("Camera, microphone and location are off. Tap the same button in Settings to turn them back on.", { prio: 2, cat: "status" });
}
let privOff = false;
$("privStop").onclick = () => {
  if (!privOff) return privacyStop();
  privOff = false; $("privStop").textContent = "Turn off camera, mic and GPS";
  gps.start(); wake.setMode("wake"); paintListen();
  say("Location and listening are back on. Open the road cam when you want it.", { prio: 2, cat: "status" });
};
$("wipe").onclick = async () => {
  if (!confirm("Delete everything NOVA HyperDrive keeps on this phone: keys, passphrase, name, settings, trip data and her saved voice clips? This can't be undone.")) return;
  privacyStop();
  try { localStorage.clear(); sessionStorage.clear(); for (const k of await caches.keys()) await caches.delete(k); } catch (_) {}
  location.reload();
};
// ── "This phone": what HyperDrive can do here, tested live (not a list per model) ──
let camList = store.get("cam-check", null);
async function phoneName() {
  try { if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) { const h = await navigator.userAgentData.getHighEntropyValues(["model", "platform", "platformVersion"]); if (h.model) return `${h.model} · ${h.platform} ${h.platformVersion.split(".")[0]}`; } } catch (_) {}
  const ua = navigator.userAgent;
  return /iPhone/.test(ua) ? "iPhone · iOS " + ((ua.match(/OS (\d+)/) || [])[1] || "") : /Android/.test(ua) ? "Android phone · Android " + ((ua.match(/Android (\d+)/) || [])[1] || "") : "This device";
}
function features() {
  const F = [], add = (name, lvl, why) => F.push({ name, lvl, why });
  const p = vision.perfInfo(), rear = camList ? camList.filter(c => !c.error) : null, best = rear && rear.length ? rear.reduce((a, c) => (c.maxW * c.maxH > a.maxW * a.maxH ? c : a)) : null;
  add("Map, speed and navigation", "geolocation" in navigator ? (state.gps.ok ? "yes" : "part") : "no", state.gps.ok ? "GPS fix" : state.gps.error || "waiting for GPS");
  add("Live traffic, arrival, weather", api.hasTomTom && !api.hasTomTom() ? "no" : "yes", api.hasTomTom && !api.hasTomTom() ? "TomTom key missing" : "TomTom + Open-Meteo");
  add("NOVA's brain and Autumn voice", api.hasGroq() ? "yes" : "no", api.hasGroq() ? "Groq key set" : "Groq key missing (Settings → Keys)");
  add("Wake word and listening mode", wake.supported ? "yes" : "no", wake.supported ? "speech recognition available" : "this browser has no speech recognition");
  add("Talk over NOVA (she fades, then resumes)", !wake.supported ? "no" : wake.IOS ? "no" : "yes", wake.IOS ? "Safari can't listen while she speaks; tap her bubble" : "listens while speaking");
  add("Driving reactions (G-force)", state.imu.ok ? "yes" : "DeviceMotionEvent" in window ? "part" : "no", state.imu.ok ? "motion sensors on" : state.imu.error || "allow motion sensors");
  add("Screen stays on", "wakeLock" in navigator ? "yes" : "no", "wakeLock" in navigator ? "" : "not supported");
  add("Landscape lock", screen.orientation && screen.orientation.lock ? (wake.IOS ? "no" : "yes") : "no", wake.IOS ? "iPhone: rotate by hand" : "");
  add("Haptics", "vibrate" in navigator ? "yes" : "no", "vibrate" in navigator ? "" : "iPhone browsers don't allow vibration");
  add("Road camera", rear == null ? "part" : rear.length ? "yes" : "no", rear == null ? "run the camera check" : rear.length ? `${rear.length} back camera${rear.length > 1 ? "s" : ""} offered` : "no back camera offered");
  if (rear) {
    add("4K road camera", best && best.maxW >= 3840 ? "yes" : "no", best ? `best ${best.maxW}×${best.maxH}` : "");
    add("Choose a lens (wide / 3x)", rear.length > 1 ? "yes" : "no", rear.length > 1 ? rear.map(c => c.label).join(", ") : "browser offers one back camera");
  }
  add("Road detection (people, vehicles, lights)", p.model ? (p.model === "lite2" && p.zoom ? "yes" : "part") : "part",
    p.model ? `${p.model === "lite2" ? "full" : "light"} model, ${p.avgMs ?? "?"} ms a check, zoom pass ${p.zoom ? "on" : "off"}` : "open the road cam to measure");
  add("Countdown timers, crossings, map alerts", "yes", "with the road cam on; map alerts need only GPS");
  add("Front and road camera together", state.cams.concurrent === "yes" ? "yes" : state.cams.concurrent === "no" ? "no" : "part", state.cams.concurrent ? "" : "not tried yet");
  return F;
}
async function paintUsage() {
  const u = api.usage(), L = api.LIMITS, n = await voice.storedCount();
  const bar = (name, used, max, note) => `<div><b>${name}</b><span>${used} of ${max}${note ? " · " + note : ""}</span><i style="--p:${Math.min(100, Math.round(used / max * 100))}%"></i></div>`;
  $("usageInfo").innerHTML = "<small>Used today on this phone</small>"
    + bar("NOVA's voice (new clips)", u.voice, Math.min(api.voiceLimit(), 99999), `${n} clips saved on the phone play free; the last 25 are kept for warnings and directions`)
    + bar("NOVA's brain (answers)", u.brain, L.brain, "")
    + bar("TomTom (search, routes)", u.tomtom, L.tomtom, "")
    + bar("Traffic map tiles", u.tiles, L.tiles, "");
}
async function paintPhone() {
  paintUsage();
  $("phoneName").textContent = await phoneName();
  const mark = { yes: "✓", part: "◐", no: "✕" };
  $("featList").innerHTML = features().map(f => `<li class="${f.lvl}"><i>${mark[f.lvl]}</i><b>${f.name}</b>${f.why ? `<small>${f.why.replace(/[<>&]/g, "")}</small>` : ""}</li>`).join("");
}
$("camCheck").onclick = async () => {
  const info = $("camInfo"); info.textContent = "Checking each camera…";
  const wasOpen = cams.isOpen("rear"); if (wasOpen) $("camRear").querySelector("[data-act=close]").click();
  try {
    camList = await cams.backCameras(); store.set("cam-check", camList);
    store.set("rear-lenses", camList.filter(c => !c.error).map(c => ({ id: c.id, label: c.label })));
    info.textContent = camList.length ? camList.map(c => c.error ? `${c.label}: couldn't open (${c.error})` :
      `${c.label}: up to ${c.maxW}×${c.maxH}` + (c.fps ? ` at ${c.fps} fps` : "") + (c.zoom ? `, zoom ${c.zoom[0]}–${c.zoom[1]}×` : "")).join(" · ") : "No back cameras offered by this browser.";
    paintCam(); paintPhone();
  } catch (e) { info.textContent = "Camera check failed: " + e.message; }
};
$("shareFeats").onclick = async () => {
  const text = "NOVA HyperDrive " + (window.HD_VERSION || "") + " on " + (await phoneName()) + "\n" + features().map(f => `${{ yes: "✓", part: "◐", no: "✕" }[f.lvl]} ${f.name}${f.why ? " (" + f.why + ")" : ""}`).join("\n") + "\n" + $("camInfo").textContent;
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); caption("Copied. Paste it to Claude."); } } catch (_) {}
};
document.querySelectorAll("#listenSeg button").forEach(b => b.onclick = () => { wake.setMode(b.dataset.m); paintListen(); });
document.querySelectorAll("#namePicks button").forEach(b => b.onclick = () => { $("sName").value = b.textContent; $("sNameSay").value = ""; saveName(); });
function saveName() {
  const n = $("sName").value.trim().replace(/[^\p{L}\p{M} .'-]/gu, "").slice(0, 30);
  store.set("name", n || "Ishan"); store.set("name-say", $("sNameSay").value.trim().slice(0, 40));
}
$("sName").onchange = saveName; $("sNameSay").onchange = saveName;
$("sayName").onclick = () => { saveName(); say(`Hi ${store.get("name", "Ishan")}! Did I say your name right?`, { prio: 2, cat: "status", emotion: "cheerful" }); };
$("setBtn").onclick = openSettings;
$("sheetClose").onclick = () => $("sheet").hidden = true;
$("sheet").onclick = e => { if (e.target === $("sheet")) $("sheet").hidden = true; };
$("saveSvc").onclick = () => {
  store.set("drive-backend", $("sBackend").value.trim()); store.set("drive-token", $("sToken").value.trim());
  store.set("groq-key", api.cleanGroq($("sGroq").value)); store.set("tomtom-key", api.cleanKey($("sTomTom").value));
  $("sGroq").value = api.cleanGroq($("sGroq").value); store.set("groq-plan", $("sPlan").value);
  nav.refreshTraffic(); checkServices();
};
async function checkServices() {
  const el = $("svcStatus"); el.className = "status"; el.textContent = "Checking…";
  try {
    const h = await api.health();
    const lines = [h.mode === "backend" ? "Using the NOVA Drive backend." : h.mode === "phone" ? "Using keys saved on this phone." : "No services configured yet."];
    if (h.tomtom) {
      const t = await api.testTomTom(); h.tomtom = t.ok;
      lines.push("TomTom search & routes: " + (t.search === "OK" ? "working ✓" : t.search));
      lines.push("TomTom live traffic: " + (t.tiles === "OK" ? "working ✓ (" + t.trafficStyle + " style)" : t.tiles));
      if (t.tiles === "OK") nav.refreshTraffic();
      const x = !t.ok && api.explainTomTom(t.search !== "OK" ? t.search : t.tiles); if (x) lines.push("→ " + x);
    } else lines.push("TomTom (traffic, routes): no key saved");
    if (h.groq) {
      const g = await api.testGroq(), k = store.get("groq-key", "");
      lines.push("Groq (NOVA's brain and voice): " + (g.ok ? "working ✓" : g.message));
      if (k && !api.groqKeyLooksRight(k)) lines.push("→ This doesn't look like a Groq key (they start with gsk_). Check you copied the whole key.");
      if (g.ok) voice.test().catch(() => {});
    } else lines.push("Groq (NOVA's brain and voice): no key saved");
    if (h.mode === "backend" && !h.authorised) lines.push("Passphrase not accepted.");
    el.textContent = lines.join("\n"); el.style.whiteSpace = "pre-line";
    el.classList.add(h.tomtom && h.groq && (h.mode !== "backend" || h.authorised) ? "ok" : "bad");
  } catch (e) { el.textContent = "Can't reach the backend: " + e.message; el.classList.add("bad"); }
}
// Turn the voice error into something actionable (e.g. Groq needs the Orpheus terms accepted once)
function voiceHelp(el) {
  const d = state.voice.detail || "", url = (d.match(/https:\/\/console\.groq\.com\/\S+?(?=[.\s]|$)/) || [])[0];
  el.textContent = "";
  if (/terms/i.test(d) && url) {
    el.append("NOVA's voice needs a one-time approval on Groq: ");
    const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener"; a.textContent = "accept the Orpheus terms"; el.append(a);
    el.append(" (signed in as your Groq account's admin), then test again.");
  } else el.textContent = d || "Voice unavailable.";
}
function paintVoice() { const el = $("voiceStatus"); if (state.voice.status === "error") { voiceHelp(el); el.className = "status bad"; return; } el.textContent = state.voice.status === "unknown" ? "Not tested yet" : state.voice.detail; el.className = "status " + (state.voice.status === "ok" ? "ok" : state.voice.status === "error" ? "bad" : ""); }
subscribe(path => { if (path.startsWith("voice.") && !$("sheet").hidden) paintVoice(); });
$("testVoice").onclick = () => { audio.unlock(); say("Hi, it's NOVA. Can you hear me okay?", { prio: 3, cat: "status", emotion: "cheerful" }); setTimeout(paintVoice, 2500); };
[["thAccel", "accel"], ["thBrake", "brake"], ["thCorner", "corner"]].forEach(([id, k]) => {
  $(id).oninput = e => {
    const v = +e.target.value; e.target.nextElementSibling.textContent = v.toFixed(2) + " g";
    const t = store.get("drive-thresholds", {}), base = events.DEFAULTS[k];
    t[k] = { ...base, ...(t[k] || {}), enter: v, exit: +(v * 0.5).toFixed(2) }; store.set("drive-thresholds", t);
  };
});
$("recal").onclick = () => { imu.recalibrate(); caption("Sensors reset. I'll relearn which way is forward as you drive."); };
$("resetOdo").onclick = () => { if (confirm("Reset the total distance driven to 0?")) { store.set("drive-odo", 0); set("odo", { total: 0, trip: state.odo.trip }); } };
function diag() {
  const g = state.gps, i = state.imu, c = state.cams;
  $("diag").textContent = [
    `GPS: ${g.ok ? `±${Math.round(g.acc)} m` : g.error || "waiting"}`,
    `Motion: ${i.ok ? `${i.hz} Hz, ${i.calibrated ? "forward learnt" : "learning forward"}` : i.error || "off"}`,
    `Wake word: ${state.wake.status}`,
    `App version: ${window.HD_VERSION || "dev"}`,
    `Cameras: front ${c.front}, rear ${c.rear}, both at once: ${c.concurrent ?? "not tried"}`,
    `Screen on: ${lock ? "yes" : "not granted"}`,
  ].join("\n");
}
setInterval(() => { if (!$("sheet").hidden) diag(); }, 1000);

// Restore odometer on load
set("odo", { total: store.get("drive-odo", 0), trip: 0 });
window.__nova = { caption, onCommand, state, imu, events, gps, nav, voice, audio, vision, nova };   // for diagnostics in DevTools

// ── Lane guide + Guided Overtaking ──
const gEl = $("laneView");
async function openGuide() {
  audio.unlock();
  if (!cams.isOpen("rear")) {
    $("camRear").querySelector("[data-act=open]").click();
    for (let i = 0; i < 40 && !cams.isOpen("rear") && state.cams.rear !== "denied" && state.cams.rear !== "busy" && state.cams.rear !== "error"; i++) await new Promise(r => setTimeout(r, 150));
  }
  const s = cams.stream("rear");
  if (!s) { caption("The lane guide needs the road camera, and it couldn't start."); return; }
  gEl.hidden = false; document.body.classList.add("guiding");
  guide.start(s, gEl.querySelector("video"), gEl.querySelector("canvas"));
}
function closeGuide() { guide.stop(); gEl.hidden = true; document.body.classList.remove("guiding"); $("overBtn").classList.remove("on"); $("gReasons").hidden = true; }
$("guideBtn").onclick = openGuide;
$("guideClose").onclick = closeGuide;
$("overBtn").onclick = () => {
  audio.unlock();
  if (guide.overtaking()) { guide.stopOvertake(); return; }
  guide.startOvertake();
};
guide.onGuide(e => {
  if (e.type === "say") say(e.text, { prio: e.urgent ? 4 : 3, cat: "hazard", emotion: e.urgent ? "urgent" : "calm" });
  if (e.type === "overtake") { $("overBtn").classList.toggle("on", e.on); if (!e.on) $("gReasons").hidden = true; }
  if (e.type === "frame") {
    const l = e.lanes, kind = p => p ? p.kind : "?";
    $("gStat").textContent = !l.ok ? "Lane markings not clear: guide hidden" :
      e.flow && e.flow.blocked ? (isFinite(e.flow.dist) ? `Holding behind the vehicle ahead (~${Math.round(e.flow.dist)} m)` : "Holding: something in our lane") + (e.flow.side ? ` · ${e.flow.side} lane looks open` : "") :
      `Lane clear · left ${kind(l.leftPaint)}, right ${kind(l.rightPaint)}` + (e.reasons ? ` · ${e.gaps} gap${e.gaps === 1 ? "" : "s"} fit 2×5 m` : "");
    $("gSpd").textContent = Math.round((state.gps.speed || 0) * 3.6);
    const r = $("gReasons");
    if (e.reasons) {
      const secs = Math.max(0, Math.ceil((e.until - Date.now()) / 1000));
      r.hidden = false;
      r.innerHTML = `<b>Guided overtaking · ${secs}s · your call</b>` + (e.reasons.length ? e.reasons.map(x => `<p>${x.t}</p>`).join("") : "<p>Nothing flagged by the camera. Check mirrors and blind spot.</p>");
    }
  }
});
