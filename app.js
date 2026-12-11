(() => {
"use strict";
const $ = id => document.getElementById(id);
const body = document.body;
// ── Haptics ──────────────────────────────────────────────────────────────
// Android/Chrome: real Vibration API. iPhone (iOS 18+): Safari has no vibrate(),
// but toggling an <input type=checkbox switch> plays the system haptic tick,
// so patterns are played as a run of ticks.
const canVibrate = typeof navigator.vibrate === "function";
const tickLabel = (() => {
  if (canVibrate) return null;
  const l = document.createElement("label");
  l.setAttribute("aria-hidden", "true");
  l.style.cssText = "position:fixed;left:-9999px;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
  const i = document.createElement("input"); i.type = "checkbox"; i.setAttribute("switch", ""); i.tabIndex = -1;
  l.appendChild(i); document.body.appendChild(l); return l;
})();
const hapticTick = () => { try { tickLabel && tickLabel.click(); } catch (_) {} };
function buzz(p = 8) {
  const pat = Array.isArray(p) ? p : [p];
  if (canVibrate) { try { navigator.vibrate(pat); } catch (_) {} return; }
  // iPhone: one tick per short pulse, a quick run of ticks for a long one
  let t = 0;
  pat.forEach((ms, i) => {
    if (i % 2 === 0) { const n = Math.max(1, Math.round(ms / 70)); for (let k = 0; k < n; k++) setTimeout(hapticTick, t + k * 70); }
    t += ms;
  });
}
const MOOD_BUZZ = {
  angry: [70, 40, 70, 40, 70, 40, 200],        // sharp, rapid bursts
  happy: [120, 60, 120, 60, 320],              // longer, bouncy
};

// Keep the views just under the header, whatever its height (notches, font size…)
const topBar = document.querySelector(".top");
const fitTop = () => document.documentElement.style.setProperty("--top-h", topBar.offsetHeight + "px");
new ResizeObserver(fitTop).observe(topBar); fitTop();

function toast(text, ms = 2600) {
  const t = document.createElement("div"); t.className = "toast"; t.textContent = text;
  body.appendChild(t);
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 320); }, ms);
}

// ── States (same as the Mac app's NovaWindow.STATES) ─────────────────────────
const STATES = {
  idle:      { ring: "#CC4444", label: "Tap to talk",  img: "listen", sub: "Always ready, sir." },
  listening: { ring: "#C21FB2", label: "Listening…",   img: "listen", sub: "Listening…" },
  thinking:  { ring: "#7B21CA", label: "Thinking…",    img: "think",  sub: "Thinking…" },
  speaking:  { ring: "#D94E7D", label: "Speaking…",    img: "speak",  sub: "Speaking…" },
  bye:       { ring: "#FF6EB4", label: "Goodbye 💗",   img: "bye",    sub: "Goodbye 💗" },
};
const BASE = body.dataset.base || "/static/";
const IMG = n => BASE + n + ".jpg";
Object.values(STATES).forEach(s => { const i = new Image(); i.src = IMG(s.img); });

let state = "idle";
let front = $("imgA"), back = $("imgB");
function setState(s) {
  if (!STATES[s] || s === state) return;
  const prev = STATES[state].img;
  state = s;
  body.className = body.className.replace(/state-\w+/, "state-" + s);
  const st = STATES[s];
  $("stateLabel").textContent = st.label;
  $("sub").textContent = connected ? st.sub : "Reconnecting…";
  $("avatar").src = IMG(st.img);
  if (window.NovaMood) NovaMood.setImage(st.img);
  if (st.img !== prev) {            // crossfade like the Mac fade/blur
    back.src = IMG(st.img);
    back.classList.remove("hidden");
    front.classList.add("hidden");
    [front, back] = [back, front];
  }
}

// ── Ring animation (port of NovaWindow._animate) ────────────────────────────
const cv = $("ring"), cx2 = cv.getContext("2d");
const DPR = Math.min(window.devicePixelRatio || 1, 3);
cv.width = cv.height = 240 * DPR; cx2.scale(DPR, DPR);
let tick = 0;
const SPEEDS = { idle: .4, listening: 1.2, thinking: .8, speaking: 1.8, bye: .5 };
function rad(a) { return a * Math.PI / 180; }
function animate() {
  requestAnimationFrame(animate);
  if (body.classList.contains("mode-chat")) return;
  const t = tick++ * 0.05 * 0.66, c = 120, rb = 58, col = STATES[state].ring;
  cx2.clearRect(0, 0, 240, 240);
  cx2.fillStyle = cx2.strokeStyle = col; cx2.lineCap = "round"; cx2.lineWidth = 3;
  if (state === "listening") {
    for (let i = 0; i < 8; i++) {
      const a = rad(i * 45 + t * 60), r = rb + 14, d = 3 + 2 * Math.abs(Math.sin(t * 2 + i));
      cx2.beginPath(); cx2.arc(c + r * Math.cos(a), c + r * Math.sin(a), d, 0, 7); cx2.fill();
    }
  } else if (state === "thinking") {
    for (let i = 0; i < 6; i++) {
      const a = (t * 80 + i * 60) % 360, r = rb + 14;
      cx2.beginPath();
      cx2.arc(c, c, r, rad(a), rad(a + 25)); cx2.stroke();
    }
  } else if (state === "speaking") {
    for (let i = 0; i < 12; i++) {
      const a = rad(i * 30), h = 10 + 12 * Math.abs(Math.sin(t * 3.5 + i * .7)), ri = rb + 4, ro = ri + h;
      cx2.beginPath(); cx2.moveTo(c + ri * Math.cos(a), c + ri * Math.sin(a));
      cx2.lineTo(c + ro * Math.cos(a), c + ro * Math.sin(a)); cx2.stroke();
    }
  } else if (state === "bye") {
    for (let i = 0; i < 10; i++) {
      const a = rad(i * 36 + t * 30), r = rb + 10 + 8 * Math.sin(t * 2 + i), d = 2 + Math.abs(Math.sin(t + i * .9));
      cx2.beginPath(); cx2.arc(c + r * Math.cos(a), c + r * Math.sin(a), d, 0, 7); cx2.fill();
    }
  }
  const rr = rb + 4 * Math.sin(t * SPEEDS[state]);
  cx2.lineWidth = 2; cx2.globalAlpha = .8;
  cx2.beginPath(); cx2.arc(c, c, rr, 0, 7); cx2.stroke(); cx2.globalAlpha = 1;
}
animate();

// ── Mode switch ─────────────────────────────────────────────────────────────
let mode = localStorage.getItem("nova-mode") || "voice";
function setMode(m) {
  mode = m; localStorage.setItem("nova-mode", m);
  body.classList.toggle("mode-chat", m === "chat");
  body.classList.toggle("mode-voice", m === "voice");
  $("modeChat").classList.toggle("on", m === "chat");
  $("modeVoice").classList.toggle("on", m === "voice");
  if (m === "chat") { stopListening(true); scrollMsgs(true); }
}
$("modeChat").onclick = () => { if (mode !== "chat") { buzz(); setMode("chat"); } };
$("modeVoice").onclick = () => { if (mode !== "voice") { buzz(); setMode("voice"); } };

// ── Socket ──────────────────────────────────────────────────────────────────
// Two ways to reach Nova's brain: the Flask server (socket.io) or, on GitHub
// Pages, NovaBrain running right in the browser (brain.js).
let connected = true;
const handlers = {};
const on = (ev, fn) => { handlers[ev] = fn; };
let send;
if (window.NovaBrain) {
  NovaBrain.onReminder = text => handlers.reminder && handlers.reminder({ text });
  setTimeout(() => NovaBrain.armReminders(), 1500);           // fire anything due, catch up on missed ones
  document.addEventListener("visibilitychange", () => { if (!document.hidden) NovaBrain.armReminders(); });
  send = (ev, data) => {
    NovaBrain.answer(data.text, data.mood, data.voice, data.current)
      .catch(e => ({ text: "Sorry sir, something went wrong: " + e.message, sources: [], map_url: null, mood: "speak" }))
      .then(r => handlers.nova_reply(r));
  };
} else {
  const socket = io({ transports: ["websocket", "polling"] });
  connected = false;
  socket.on("connect", () => { connected = true; $("sub").textContent = STATES[state].sub; });
  socket.on("disconnect", () => { connected = false; $("sub").textContent = "Reconnecting…"; });
  socket.on("nova_reply", d => handlers.nova_reply(d));
  socket.on("reminder", d => handlers.reminder(d));
  send = (ev, data) => socket.emit(ev, data);
}

let origin = null, interrupted = false, pending = 0;   // "chat" or "voice": where the pending question came from
function ask(text, from) {
  origin = from;
  $("vSuggest").hidden = true;
  addMsg("u", text);
  pending++; showTyping();
  setState("thinking");
  send("user_message", { text, mood: NovaMood.requested(), voice: NovaVoice.style(), current: NovaMood.current() });
}

on("nova_reply", d => {
  pending = Math.max(0, pending - 1);
  if (!pending) hideTyping();
  if (d.heard) { addMsg("u", d.heard); $("heard").textContent = "You: " + d.heard; }
  NovaMood.fromReply(d.mood_tag);
  if (MOOD_BUZZ[NovaMood.current()]) buzz(MOOD_BUZZ[NovaMood.current()]);
  addMsg("n", d.text, d.sources || [], d.map_url, { chips: d.chips, trip: d.trip, cards: d.cards, reminder: d.reminder });
  if (d.learned && d.learned.length) setTimeout(() => toast("💭 I'll remember your " + d.learned.join(", ")), 900);
  showCaption(d.text, d.sources || [], d.map_url);
  if (d.cards && d.cards.length) $("vlinks").prepend(placeCards(d.cards, "voice"));
  else if (d.chips && d.chips.length) $("vlinks").prepend(quickChips(d.chips, "voice"));
  if (origin === "drive" && window.NovaDrive && NovaDrive.active()) {     // asked by wake word in Drive mode
    NovaDrive.reply(d.text);
    if (NovaDrive.isMuted()) { setState("idle"); NovaDrive.replied(); }
    else say(d.text, () => { setState("idle"); NovaDrive.replied(); });
    return;
  }
  if (d.trip && window.NovaTrip) NovaTrip.open(d.trip);
  const bye = d.mood === "bye";
  const talk = origin === "voice" || speakReplies;
  if (talk) {
    setState(bye ? "bye" : "speaking");
    say(d.text, () => afterReply(bye));
  } else {
    setState(bye ? "bye" : "speaking");
    setTimeout(() => afterReply(bye), bye ? 2500 : 1200);
  }
});
function afterReply(bye) {
  if (bye) {
    $("handsFree").checked = false;
    setTimeout(() => setState("idle"), 1200);
    return;
  }
  setState("idle");
  const relisten = !interrupted && origin === "voice" && mode === "voice" && $("handsFree").checked;
  interrupted = false;
  if (relisten) startListening();
}

on("reminder", d => {
  const div = document.createElement("div");
  div.className = "reminder"; div.textContent = "⏰ " + d.text;
  $("msgs").appendChild(div); scrollMsgs();
  if (mode === "voice") toast("⏰ " + d.text, 8000);
  buzz([60, 80, 60]);
  if ("Notification" in window && Notification.permission === "granted") {
    const opts = { body: d.text, icon: BASE + "icon-192.png", badge: BASE + "icon-192.png", tag: "nova-" + Date.now(), vibrate: [120, 60, 120] };
    navigator.serviceWorker && navigator.serviceWorker.ready
      ? navigator.serviceWorker.ready.then(r => r.showNotification("⏰ Nova", opts)).catch(() => new Notification("⏰ Nova", opts))
      : new Notification("⏰ Nova", opts);
  }
  say(d.text);
});

// ── Chat UI ─────────────────────────────────────────────────────────────────
function scrollMsgs(instant) {
  const m = $("msgs");
  requestAnimationFrame(() => m.scrollTo({ top: m.scrollHeight, behavior: instant ? "auto" : "smooth" }));
}
function linkList(sources, mapUrl) {
  const frag = document.createDocumentFragment();
  sources.slice(0, 3).forEach(s => {
    if (!s.url) return;
    const a = document.createElement("a"); a.href = s.url; a.target = "_blank"; a.rel = "noopener";
    a.textContent = "↗ " + (s.title || s.url); frag.appendChild(a);
  });
  return frag;
}
function mapChip(url, label) {
  const a = document.createElement("a"); a.className = "chip map"; a.href = url; a.target = "_blank"; a.rel = "noopener";
  a.textContent = label || "🗺 Open in Google Maps"; return a;
}
// Chat history is kept on this device, so Nova remembers the conversation after a reload.
const HISTORY_MAX = 60;
let history = [];
try { history = JSON.parse(localStorage.getItem("nova-chat") || "[]"); } catch (_) { history = []; }
const saveHistory = () => { try { localStorage.setItem("nova-chat", JSON.stringify(history.slice(-HISTORY_MAX))); } catch (_) {} };

function addMsg(who, text, sources = [], mapUrl = null, opts = {}) {
  const d = document.createElement("div");
  d.className = "bubble " + who + (opts.still ? " still" : "");
  const emoji = opts.emoji || NovaMood.MOODS[NovaMood.current()].emoji;
  if (who === "n") {
    const nm = document.createElement("div"); nm.className = "nm"; nm.textContent = "NOVA";
    const em = document.createElement("span"); em.className = "me"; em.textContent = emoji;
    nm.appendChild(em); d.appendChild(nm);
  }
  if (who === "n" && !opts.still && !opts.welcome && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    // New replies flow in word by word, like she's saying them
    const words = text.split(/(\s+)/); let i = 0;
    const step = Math.max(10, Math.min(35, 1400 / Math.max(1, words.length / 2)));
    words.forEach(w => {
      if (/^\s*$/.test(w)) { d.appendChild(document.createTextNode(w)); return; }
      const sp = document.createElement("span"); sp.className = "w"; sp.textContent = w; sp.style.animationDelay = (i++ * step) + "ms"; d.appendChild(sp);
    });
  } else d.appendChild(document.createTextNode(text));
  const links = linkList(sources);
  if (links.childNodes.length) { const s = document.createElement("div"); s.className = "src"; s.appendChild(links); d.appendChild(s); }
  if (opts.trip) {
    const r = document.createElement("button"); r.type = "button"; r.className = "chip map"; r.textContent = "🗺️ Show route & traffic";
    r.onclick = () => { buzz(); window.NovaTrip && NovaTrip.open(opts.trip); };
    d.appendChild(r);
    d.appendChild(mapChip(opts.trip.gmaps, "🧭 Directions in Google Maps"));
  } else if (mapUrl) d.appendChild(mapChip(mapUrl));
  if (opts.reminder) d.appendChild(reminderCard(opts.reminder));
  if (opts.cards && opts.cards.length) d.appendChild(placeCards(opts.cards, "chat"));
  else if (opts.chips && opts.chips.length) d.appendChild(quickChips(opts.chips, "chat"));
  if (who === "n" && !opts.welcome) {
    const acts = document.createElement("div"); acts.className = "acts";
    const play = document.createElement("button"); play.type = "button"; play.textContent = "🔊 Replay";
    play.onclick = () => { buzz(); unlockSpeech(); setState("speaking"); say(text, () => setState("idle")); };
    const copy = document.createElement("button"); copy.type = "button"; copy.textContent = "📋 Copy";
    copy.onclick = () => { buzz(); (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast("Copied"), () => toast("Couldn't copy")); };
    acts.append(play, copy); d.appendChild(acts);
  }
  const typing = $("typing");
  $("msgs").insertBefore(d, typing && !opts.still ? typing : null);
  if (!opts.still && !opts.welcome) { history.push({ who, text, sources, mapUrl, emoji, chips: opts.chips, trip: opts.trip, cards: opts.cards, reminder: opts.reminder }); saveHistory(); }
  if (!opts.still) scrollMsgs();
  paintSuggest();
}

function welcome() {
  addMsg("n", "Hello sir! I'm Nova, your personal AI. Type to me here, tap a suggestion below, or switch to Voice to talk.", [], null, { welcome: true, emoji: "👋" });
}
function restoreHistory() {
  if (!history.length) { welcome(); return; }
  history.slice(-HISTORY_MAX).forEach(h => addMsg(h.who, h.text, h.sources || [], h.mapUrl, { still: true, emoji: h.emoji, chips: h.chips, trip: h.trip, cards: h.cards, reminder: h.reminder }));
  scrollMsgs(true);
}
function clearChat() {
  history = []; saveHistory();
  $("msgs").innerHTML = ""; welcome(); paintSuggest(); toast("Chat cleared");
}

// Suggestion chips: one tap asks Nova
const SUGGESTIONS = [
  ["☀️ Weather", "What's the weather today?"],
  ["📍 Places to visit", "Suggest me a nice place to visit"],
  ["☕ Cafes nearby", "Suggest some good cafes near me"],
  ["⏰ Reminder", "Remind me in 10 minutes to drink water"],
  ["😂 Joke", "Tell me a joke"],
  ["📰 News", "What's the latest news?"],
  ["💭 Memory", "What do you know about me?"],
];
function fillSuggest(box, from) {
  box.innerHTML = "";
  SUGGESTIONS.forEach(([label, q]) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = label;
    b.onclick = () => { buzz(); unlockSpeech(); stopSpeaking(); if (from === "voice") $("heard").textContent = "You: " + q; ask(q, from); };
    box.appendChild(b);
  });
  if (from === "chat") {
    const c = document.createElement("button"); c.type = "button"; c.id = "clearChat"; c.textContent = "🧹 Clear chat";
    c.onclick = () => { buzz(); if (confirm("Clear this chat? Nova's memories stay.")) clearChat(); };
    box.appendChild(c);
  }
}
// Reminder card: when, add to calendar, phone alerts, cancel
function downloadIcs(r) {
  const blob = new Blob([r.ics], { type: "text/calendar" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "nova-reminder.ics";
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function reminderCard(r) {
  const c = document.createElement("div"); c.className = "remcard";
  const t = document.createElement("div"); t.className = "rt"; t.textContent = "⏰ " + r.text;
  const w = document.createElement("div"); w.className = "rw";
  w.textContent = window.NovaBrain ? NovaBrain.whenText(r.at, r.tz) + " · " + r.tz.replace(/_/g, " ") : new Date(r.at).toLocaleString();
  const row = document.createElement("div"); row.className = "rb";
  const cal = document.createElement("button"); cal.type = "button"; cal.textContent = "📅 Add to calendar";
  cal.onclick = () => { buzz(); downloadIcs(r); };
  const g = document.createElement("a"); g.href = r.google; g.target = "_blank"; g.rel = "noopener"; g.textContent = "Google Calendar ↗";
  const push = document.createElement("button"); push.type = "button";
  push.textContent = r.pushed ? "📲 Phone alert set" : "📲 Get phone alerts"; if (r.pushed) push.className = "on";
  push.onclick = () => { buzz(); if (!r.pushed) openData("dNtfy"); };
  const x = document.createElement("button"); x.type = "button"; x.textContent = "✕ Cancel";
  x.onclick = () => { buzz(); NovaBrain.cancelReminderById(r.id); c.style.opacity = .45; x.disabled = cal.disabled = true; x.textContent = "Cancelled"; };
  row.append(cal, g, push, x); c.append(t, w, row);
  return c;
}
// Quick replies Nova offers (e.g. "When to leave for …")
function quickChips(list, from) {
  const box = document.createElement("div"); box.className = "qchips";
  list.forEach(c => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = c.label;
    b.onclick = () => { buzz(); unlockSpeech(); stopSpeaking(); if (from === "voice") $("heard").textContent = "You: " + c.q; ask(c.q, from); };
    box.appendChild(b);
  });
  return box;
}
// Swipeable picture cards for suggested places
const KIND_EMOJI = { park: "🌳", garden: "🌷", viewpoint: "🌄", cafe: "☕", "ice cream": "🍦", restaurant: "🍽️", bar: "🍸", museum: "🏛️",
  gallery: "🖼️", zoo: "🦁", aquarium: "🐠", "theme park": "🎢", attraction: "✨", mall: "🛍️", monument: "🗿", "sports centre": "🏟️",
  "fitness centre": "🏋️", water: "🌊", "place of worship": "🛕", fort: "🏰", memorial: "🕊️" };
function placeCards(cards, from) {
  const row = document.createElement("div"); row.className = "pcards";
  cards.forEach((c, i) => {
    const card = document.createElement("div"); card.className = "pcard"; card.style.animationDelay = (i * 70) + "ms";
    const pic = document.createElement("a"); pic.className = "pic"; pic.href = c.url; pic.target = "_blank"; pic.rel = "noopener";
    pic.dataset.emoji = KIND_EMOJI[c.kind] || "📍";
    if (c.photo) {
      const img = new Image(); img.alt = c.name; img.loading = "lazy"; img.decoding = "async"; img.referrerPolicy = "no-referrer";
      img.onload = () => img.classList.add("in"); img.onerror = () => img.remove(); img.src = c.photo;
      pic.appendChild(img);
    }
    const km = document.createElement("span"); km.className = "km"; km.textContent = c.km + " km"; pic.appendChild(km);
    const nm = document.createElement("b"); nm.textContent = c.name;
    const kd = document.createElement("small"); kd.textContent = (KIND_EMOJI[c.kind] || "📍") + " " + (c.kind || "place");
    const go = document.createElement("button"); go.type = "button"; go.textContent = "🚗 When to leave";
    go.onclick = () => { buzz(); unlockSpeech(); stopSpeaking(); if (from === "voice") $("heard").textContent = "You: " + c.q; ask(c.q, from); };
    card.append(pic, nm, kd, go); row.appendChild(card);
  });
  return row;
}
function paintSuggest() {
  const c = $("clearChat"); if (c) c.hidden = !history.length;
}
function showTyping() {
  if ($("typing")) return;
  const d = document.createElement("div"); d.className = "typing"; d.id = "typing";
  d.innerHTML = "<i></i><i></i><i></i>"; $("msgs").appendChild(d); scrollMsgs();
}
function hideTyping() { const t = $("typing"); if (t) t.remove(); }

$("inp").addEventListener("input", () => {
  const has = !!$("inp").value.trim();
  $("sendBtn").disabled = !has;
  $("cSuggest").hidden = has;            // tidy the composer while typing
});
$("form").addEventListener("submit", e => {
  e.preventDefault();
  const inp = $("inp"), t = inp.value.trim();
  if (!t) return;
  buzz();
  inp.value = ""; $("sendBtn").disabled = true; $("cSuggest").hidden = false;
  unlockSpeech();
  stopSpeaking();
  ask(t, "chat");
});

let speakReplies = localStorage.getItem("nova-speak") === "1";
function paintSpeak() { $("speakToggle").classList.toggle("on", speakReplies); }
$("speakToggle").onclick = () => {
  speakReplies = !speakReplies; localStorage.setItem("nova-speak", speakReplies ? "1" : "0");
  paintSpeak(); unlockSpeech(); buzz(); if (!speakReplies) stopSpeaking();
  toast(speakReplies ? "🔊 Nova will read replies aloud" : "🔇 Replies stay silent", 1800);
};
paintSpeak();

// ── Voice caption ───────────────────────────────────────────────────────────
function showCaption(text, sources, mapUrl) {
  const said = $("said"); said.innerHTML = "";
  const words = text.split(/(\s+)/);
  const step = Math.max(12, Math.min(45, 1800 / Math.max(1, words.length)));   // longer replies reveal faster
  let i = 0;
  words.forEach(w => {
    if (/^\s+$/.test(w)) { said.appendChild(document.createTextNode(w)); return; }
    const sp = document.createElement("span"); sp.className = "w"; sp.textContent = w;
    sp.style.animationDelay = (i++ * step) + "ms"; said.appendChild(sp);
  });
  const box = $("vlinks"); box.innerHTML = "";
  if (mapUrl) box.appendChild(mapChip(mapUrl));
  sources.slice(0, 3).forEach(s => {
    if (!s.url) return;
    const a = document.createElement("a"); a.className = "chip"; a.href = s.url; a.target = "_blank"; a.rel = "noopener";
    a.textContent = "↗ " + (s.title || "Source"); box.appendChild(a);
  });
  $("caption").scrollTop = 0;
}

// ── Speech out (voice.js picks the accent and the most natural voice) ───────
const synth = window.speechSynthesis;
const unlockSpeech = () => NovaVoice.unlock();
const stopSpeaking = () => NovaVoice.stop();
const say = (text, done) => NovaVoice.say(text, done);
window.novaAsk = (text, from) => ask(text, from);

// ── Speech in ───────────────────────────────────────────────────────────────
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, recorder = null, recTimer = null;

function startListening() {
  stopSpeaking();
  $("heard").textContent = "";
  if (SR) {
    rec = new SR();
    rec.lang = NovaVoice.recLang();          // match the accent Nova speaks in
    rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    let finalText = "";
    rec.onresult = e => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
      }
      $("heard").textContent = "You: " + (finalText + interim);
    };
    rec.onerror = e => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        toast("🎤 I need microphone permission, sir. Allow it in your browser settings and tap again.", 4500);
      } else if (e.error === "no-speech") {
        toast("I didn't hear anything, sir. Tap the mic and try again.");
      }
    };
    rec.onend = () => {
      rec = null;
      const t = finalText.trim();
      if (t) { $("heard").textContent = "You: " + t; ask(t, "voice"); }
      else if (state === "listening") setState("idle");
    };
    try { rec.start(); setState("listening"); } catch (_) { setState("idle"); }
    return;
  }
  // Fallback: record audio and let the server transcribe it.
  if (window.NovaBrain || !navigator.mediaDevices || !window.MediaRecorder) {
    toast("Voice input isn't supported in this browser, sir. Try Chrome or Safari, or use Chat.", 4500);
    return;
  }
  navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
    const chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = e => chunks.push(e.data);
    recorder.onstop = () => {
      clearTimeout(recTimer);
      stream.getTracks().forEach(t => t.stop());
      const cancelled = recorder && recorder._cancel; recorder = null;
      if (cancelled || !chunks.length) { setState("idle"); return; }
      const fr = new FileReader();
      fr.onload = () => { origin = "voice"; setState("thinking"); pending++; showTyping(); send("voice_message", { audio: fr.result, mood: NovaMood.requested(), voice: NovaVoice.style() }); };
      fr.readAsDataURL(new Blob(chunks, { type: chunks[0].type || "audio/webm" }));
    };
    recorder.start(); setState("listening");
    recTimer = setTimeout(() => recorder && recorder.stop(), 15000);
  }).catch(() => { toast("🎤 I need microphone permission, sir.", 4000); setState("idle"); });
}
function stopListening(cancel) {
  if (rec) { if (cancel) rec.abort(); else rec.stop(); }
  if (recorder && recorder.state === "recording") { recorder._cancel = !!cancel; recorder.stop(); }
}

$("micBtn").onclick = () => {
  unlockSpeech(); buzz(12);
  if (state === "listening") { stopListening(false); return; }
  if (state === "speaking" || state === "bye") { interrupted = true; stopSpeaking(); setState("idle"); return; }
  if (state === "thinking") return;
  startListening();
};

// ── Settings (browser-only version) ────────────────────────────────────────
if (window.NovaBrain) {
  const B = NovaBrain, sheet = $("sheet");
  $("gearBtn").hidden = false;
  const open = () => {
    const s = B.settings();
    $("setKey").value = s.key; $("setName").value = s.name; $("setCity").value = s.city; $("setModel").value = s.model; $("setTomTom").value = s.tomtom || "";
    sheet.hidden = false;
  };
  $("gearBtn").onclick = open;
  B.onNeedKey = open;
  sheet.addEventListener("click", e => { if (e.target === sheet) sheet.hidden = true; });
  $("settingsForm").addEventListener("submit", e => {
    e.preventDefault();
    B.LS.set("groq-key", $("setKey").value.trim());
    B.LS.set("name", $("setName").value.trim() || "Ishan");
    B.LS.set("city", $("setCity").value.trim() || "Gurgaon");
    B.LS.set("model", $("setModel").value.trim() || B.DEFAULT_MODEL);
    B.LS.set("tomtom-key", $("setTomTom").value.trim());
    sheet.hidden = true;
  });
  // ── PDFs: Nova reads them and remembers what's about him ──
  let pdfjs = null;
  function loadPdfJs() {
    if (pdfjs) return Promise.resolve(pdfjs);
    return new Promise((res, rej) => {
      const sc = document.createElement("script");
      sc.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
      sc.onload = () => { pdfjs = window.pdfjsLib; pdfjs.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"; res(pdfjs); };
      sc.onerror = rej; document.head.appendChild(sc);
    });
  }
  async function readPdf(file) {
    const lib = await loadPdfJs();
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const n = Math.min(doc.numPages, 60); let text = "";
    for (let i = 1; i <= n; i++) {
      const pg = await doc.getPage(i);
      const c = await pg.getTextContent();
      text += c.items.map(it => it.str).join(" ") + "\n";
    }
    return { text, pages: doc.numPages };
  }
  async function learnPdf(file) {
    if (!file) return;
    if (!B.settings().key) { open(); toast("Add your Groq key first"); return; }
    setMode("chat");
    addMsg("u", "📄 " + file.name);
    pending++; showTyping(); setState("thinking");
    let msg;
    try {
      const { text, pages } = await readPdf(file);
      if (text.replace(/\s/g, "").length < 40) msg = "I opened " + file.name + ", sir, but there's no readable text in it. It looks like a scanned image. Try a PDF with selectable text.";
      else {
        const r = await B.learnFromDocument(file.name, text, pages);
        const facts = B.facts();
        msg = r.saved.length
          ? "I read " + file.name + " (" + pages + " page" + (pages > 1 ? "s" : "") + ") and remembered " + r.saved.length + " things about you: " +
            r.saved.slice(0, 8).map(k => k + " (" + facts[k] + ")").join(", ") + (r.saved.length > 8 ? ", and more" : "") +
            ". I've kept the whole document too, so ask me anything about it. It's in ⚙️ → My data."
          : "I read " + file.name + " (" + pages + " page" + (pages > 1 ? "s" : "") + ") and kept the whole thing, sir. Ask me anything about it.";
      }
    } catch (e) {
      msg = e && e.status === 401 ? "Groq says your API key isn't valid, sir." : "Sorry sir, I couldn't read that PDF (" + ((e && e.message) || "unknown error") + ").";
    }
    pending = Math.max(0, pending - 1); if (!pending) hideTyping();
    addMsg("n", msg); setState("speaking"); setTimeout(() => setState("idle"), 1500);
    if (speakReplies) say(msg);
  }
  $("attachBtn").hidden = false;
  $("attachBtn").onclick = () => { buzz(); $("pdfIn").click(); };
  $("pdfIn").onchange = e => { const f = e.target.files[0]; e.target.value = ""; learnPdf(f); };

  // ── My data ──
  const ds = $("dataSheet");
  const esc = t => String(t);
  let clockTimer = null;
  function paintClock() {
    const c = B.clock();
    const now = new Date().toLocaleTimeString("en-IN", { timeZone: c.tz, hour: "numeric", minute: "2-digit", second: "2-digit" });
    const off = B.tzOffset(c.tz), sign = off < 0 ? "−" : "+", h = Math.floor(Math.abs(off) / 60), m = Math.abs(off) % 60;
    $("dClock").innerHTML = "";
    $("dClock").append(now);
    const sm = document.createElement("small");
    sm.textContent = c.tz.replace(/_/g, " ") + " (UTC" + sign + h + (m ? ":" + String(m).padStart(2, "0") : "") + ")" + (c.place ? " · " + c.place + " via GPS" : " · from this phone");
    $("dClock").append(sm);
  }
  function row(kText, vNode, onDel) {
    const r = document.createElement("div"); r.className = "drow";
    const k = document.createElement("span"); k.className = "k"; k.textContent = kText;
    const del = document.createElement("button"); del.type = "button"; del.textContent = "✕"; del.setAttribute("aria-label", "Delete");
    del.onclick = () => { buzz(); r.classList.add("out"); setTimeout(() => { onDel(); paintData(); }, 280); };
    if (kText) r.append(k); r.append(vNode, del); return r;
  }
  function paintData() {
    paintClock();
    // reminders
    const rem = $("dRem"); rem.innerHTML = "";
    const list = B.reminders();
    if (!list.length) rem.innerHTML = '<div class="empty">No reminders yet. Try "remind me at 7 pm to call mom".</div>';
    list.forEach(r => {
      const t = document.createElement("div"); t.className = "t"; t.textContent = r.text;
      const sm = document.createElement("small"); sm.textContent = B.whenText(r.at, r.tz) + (r.pushed ? " · 📲 phone alert" : ""); t.append(sm);
      rem.append(row("", t, () => B.cancelReminderById(r.id)));
    });
    // facts
    const f = $("dFacts"); f.innerHTML = "";
    const facts = B.facts(), keys = Object.keys(facts);
    if (!keys.length) f.innerHTML = '<div class="empty">Nothing yet. Tell Nova about yourself and she\'ll remember.</div>';
    keys.forEach(k => {
      const v = document.createElement("input"); v.className = "v"; v.value = esc(facts[k]); v.setAttribute("aria-label", k);
      v.onchange = () => { const nv = v.value.trim(); if (nv) { B.remember(k, nv); toast("Saved"); } };
      f.append(row(k, v, () => B.forget(k)));
    });
    // documents
    const dl = $("dDocs"); dl.innerHTML = "";
    const dd = B.docs();
    if (!dd.length) dl.innerHTML = '<div class="empty">No documents yet. Import a PDF (CV, notes, profile) and Nova will know it.</div>';
    dd.forEach(d => {
      const t = document.createElement("div"); t.className = "t"; t.textContent = "📄 " + d.name;
      const sm = document.createElement("small"); sm.textContent = d.pages + " page" + (d.pages > 1 ? "s" : "") + " · " + Math.max(1, Math.round(d.chars / 1000)) + "k characters · added " + new Date(d.added).toLocaleDateString(); t.append(sm);
      dl.append(row("", t, () => B.deleteDoc(d.id)));
    });
    // chats
    const conv = B.conversations().length;
    $("dChats").textContent = history.length + " messages in this chat · " + conv + " conversations in Nova's memory";
    // ntfy
    const topic = B.ntfy.topic();
    $("dNtfy").textContent = topic ? "📲 Phone alerts: ON (tap to turn off)" : "📲 Turn on phone alerts";
    $("dNtfy").classList.toggle("primary", !!topic);
    $("dNtfyLink").hidden = !topic;
    if (topic) $("dNtfyLink").href = "https://ntfy.sh/" + topic;
    const np = "Notification" in window ? Notification.permission : "unsupported";
    $("dNotif").textContent = np === "granted" ? "🔔 Notifications allowed" : np === "denied" ? "🔕 Notifications blocked in browser settings" : np === "unsupported" ? "🔔 Add Nova to Home Screen for notifications" : "🔔 Allow notifications while Nova is open";
    $("dNotif").disabled = np !== "default";
  }
  function openData(focusId) {
    sheet.hidden = true; paintData(); ds.hidden = false;
    clearInterval(clockTimer); clockTimer = setInterval(paintClock, 1000);
    if (focusId) setTimeout(() => $(focusId).scrollIntoView({ behavior: "smooth", block: "center" }), 350);
  }
  window.openData = openData;
  const closeData = () => { ds.hidden = true; clearInterval(clockTimer); };
  $("openData").onclick = () => { buzz(); openData(); };
  $("dataClose").onclick = closeData;
  ds.addEventListener("click", e => { if (e.target === ds) closeData(); });
  $("dSyncClock").onclick = async () => { buzz(); $("dSyncClock").textContent = "Finding you…"; await B.syncClock(); $("dSyncClock").textContent = "📍 Update from GPS"; paintClock(); };
  $("dNtfy").onclick = () => {
    buzz();
    if (B.ntfy.topic()) { if (confirm("Turn off phone alerts? Reminders already sent may still arrive.")) B.ntfy.set(""); }
    else {
      const rnd = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
      B.ntfy.set("nova-" + rnd);
      toast("Now open the ntfy app and subscribe to your topic", 4000);
      setTimeout(() => window.open("https://ntfy.sh/nova-" + rnd, "_blank"), 600);
    }
    paintData();
  };
  $("dNotif").onclick = () => { buzz(); Notification.requestPermission().then(paintData); };
  $("dPdf").onclick = () => { buzz(); closeData(); $("pdfIn").click(); };
  $("dPdf2").onclick = () => { buzz(); closeData(); $("pdfIn").click(); };
  $("dAdd").addEventListener("submit", e => {
    e.preventDefault();
    const k = $("dKey").value.trim(), v = $("dVal").value.trim();
    if (!k || !v) return;
    B.remember(k, v); $("dKey").value = $("dVal").value = ""; buzz(); toast("💭 Remembered " + k); paintData();
  });
  $("dClearChats").onclick = () => { if (confirm("Delete all chat history on this phone? Memories stay.")) { B.clearConversations(); clearChat(); paintData(); } };
  $("dExport").onclick = () => {
    buzz();
    const out = { app: "Nova", exported: new Date().toISOString(), data: {} };
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k.startsWith("nova-") || /key$/.test(k)) continue;           // never export API keys
      try { out.data[k] = JSON.parse(localStorage.getItem(k)); } catch (_) { out.data[k] = localStorage.getItem(k); }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }));
    a.download = "nova-data-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast("Exported");
  };
  $("dImportBtn").onclick = () => $("dImport").click();
  $("dImport").onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) { e.target.value = ""; closeData(); learnPdf(file); return; }
    try {
      const j = JSON.parse(await file.text());
      if (j.app !== "Nova" || !j.data) throw new Error("not a Nova export");
      if (!confirm("Replace Nova's data on this phone with this file?")) return;
      Object.entries(j.data).forEach(([k, v]) => { if (k.startsWith("nova-") && !/key$/.test(k)) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); });
      toast("Imported. Reloading…"); setTimeout(() => location.reload(), 900);
    } catch (err) { toast("That file isn't a Nova export"); }
    e.target.value = "";
  };
  $("dWipe").onclick = () => {
    if (!confirm("Delete EVERYTHING Nova has on this phone: memories, reminders, chats, settings and keys?")) return;
    if (!confirm("Really? This can't be undone.")) return;
    Object.keys(localStorage).filter(k => k.startsWith("nova-")).forEach(k => localStorage.removeItem(k));
    toast("All data deleted"); setTimeout(() => location.reload(), 900);
  };
  $("clearMem").onclick = () => {
    if (confirm("Forget everything Nova has remembered on this phone?")) { B.clearMemory(); $("clearMem").textContent = "Memory cleared"; }
  };
  if (!B.settings().key) setTimeout(open, 400);
}

// ── Install as an app (Chrome "Add to Home screen" with Nova's face) ──────
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register(BASE === "./" ? "./sw.js" : "/sw.js").catch(() => {});
}
// ── Menu: everything that used to crowd the header ─────────────────────────
{
  const ms = $("menuSheet");
  $("menuMood").append($("moodPicker"));
  $("menuVoice").append($("voicePicker"));
  $("menuInstall").append($("installBtn"));
  const paintMenu = () => {
    $("mChat").classList.toggle("on", mode === "chat");
    $("mVoice").classList.toggle("on", mode === "voice");
    $("mbMode").textContent = mode === "chat" ? "💬" : "🎙️";
  };
  const openMenu = () => { paintMenu(); ms.hidden = false; buzz(8); };
  const closeMenu = () => { ms.hidden = true; };
  window.closeMenu = closeMenu;
  $("menuBtn").onclick = openMenu;
  ms.addEventListener("click", e => { if (e.target === ms) closeMenu(); });
  $("mChat").onclick = () => { $("modeChat").click(); paintMenu(); setTimeout(closeMenu, 180); };
  $("mVoice").onclick = () => { $("modeVoice").click(); paintMenu(); setTimeout(closeMenu, 180); };
  $("mDrive").onclick = () => { closeMenu(); $("driveBtn").click(); };
  $("mSettings").onclick = () => { closeMenu(); $("gearBtn").click(); };
  $("mData").onclick = () => { closeMenu(); if (window.openData) window.openData(); };
  if (!window.NovaBrain) { $("mSettings").hidden = true; $("mData").hidden = true; }
  // the menu stays open while picking a mood or voice, so you can see what changed
  ["moodPicker", "voicePicker"].forEach(id => $(id).addEventListener("click", e => e.stopPropagation()));
  const mo = new MutationObserver(paintMenu); mo.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  paintMenu();
}

let installEvt = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; $("installBtn").hidden = false; });
$("installBtn").onclick = async () => {
  if (!installEvt) return;
  installEvt.prompt(); await installEvt.userChoice.catch(() => {});
  installEvt = null; $("installBtn").hidden = true;
};
window.addEventListener("appinstalled", () => { $("installBtn").hidden = true; });

fillSuggest($("vSuggest"), "voice");
fillSuggest($("cSuggest"), "chat");
restoreHistory();
setMode(mode);
window.novaDebug = { setState, ask };   // handy for testing from the console

if ("Notification" in window && Notification.permission === "default") {
  document.addEventListener("click", () => Notification.requestPermission(), { once: true });
}
})();
