(() => {
"use strict";
const $ = id => document.getElementById(id);
const body = document.body;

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
  if (m === "chat") { stopListening(true); scrollMsgs(); }
}
$("modeChat").onclick = () => setMode("chat");
$("modeVoice").onclick = () => setMode("voice");

// ── Socket ──────────────────────────────────────────────────────────────────
// Two ways to reach Nova's brain: the Flask server (socket.io) or, on GitHub
// Pages, NovaBrain running right in the browser (brain.js).
let connected = true;
const handlers = {};
const on = (ev, fn) => { handlers[ev] = fn; };
let send;
if (window.NovaBrain) {
  NovaBrain.onReminder = text => handlers.reminder && handlers.reminder({ text });
  send = (ev, data) => {
    NovaBrain.answer(data.text, data.mood)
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
  addMsg("u", text);
  pending++; showTyping();
  setState("thinking");
  send("user_message", { text, mood: NovaMood.requested() });
}

on("nova_reply", d => {
  pending = Math.max(0, pending - 1);
  if (!pending) hideTyping();
  if (d.heard) { addMsg("u", d.heard); $("heard").textContent = "You: " + d.heard; }
  NovaMood.fromReply(d.mood_tag);
  addMsg("n", d.text, d.sources || [], d.map_url);
  if (pending) showTyping();
  showCaption(d.text, d.sources || [], d.map_url);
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
  if (mode === "voice") {
    const t = document.createElement("div"); t.className = "toast"; t.textContent = "⏰ " + d.text;
    body.appendChild(t); setTimeout(() => t.remove(), 8000);
  }
  if ("Notification" in window && Notification.permission === "granted") new Notification("Nova", { body: d.text });
  say(d.text);
});

// ── Chat UI ─────────────────────────────────────────────────────────────────
function scrollMsgs() { const m = $("msgs"); m.scrollTop = m.scrollHeight; }
function linkList(sources, mapUrl) {
  const frag = document.createDocumentFragment();
  sources.slice(0, 3).forEach(s => {
    if (!s.url) return;
    const a = document.createElement("a"); a.href = s.url; a.target = "_blank"; a.rel = "noopener";
    a.textContent = "↗ " + (s.title || s.url); frag.appendChild(a);
  });
  return frag;
}
function mapChip(url) {
  const a = document.createElement("a"); a.className = "chip map"; a.href = url; a.target = "_blank"; a.rel = "noopener";
  a.textContent = "🗺 Open in Google Maps"; return a;
}
function addMsg(who, text, sources = [], mapUrl = null) {
  const d = document.createElement("div");
  d.className = "bubble " + who;
  if (who === "n") { const nm = document.createElement("div"); nm.className = "nm"; nm.textContent = "NOVA"; d.appendChild(nm); }
  d.appendChild(document.createTextNode(text));
  const links = linkList(sources);
  if (links.childNodes.length) { const s = document.createElement("div"); s.className = "src"; s.appendChild(links); d.appendChild(s); }
  if (mapUrl) d.appendChild(mapChip(mapUrl));
  $("msgs").appendChild(d); scrollMsgs();
}
function showTyping() {
  hideTyping();
  const d = document.createElement("div"); d.className = "typing"; d.id = "typing";
  d.innerHTML = "<i></i><i></i><i></i>"; $("msgs").appendChild(d); scrollMsgs();
}
function hideTyping() { const t = $("typing"); if (t) t.remove(); }

$("form").addEventListener("submit", e => {
  e.preventDefault();
  const inp = $("inp"), t = inp.value.trim();
  if (!t) return;
  inp.value = "";
  unlockSpeech();
  stopSpeaking();
  ask(t, "chat");
});

let speakReplies = localStorage.getItem("nova-speak") === "1";
function paintSpeak() { $("speakToggle").classList.toggle("on", speakReplies); }
$("speakToggle").onclick = () => {
  speakReplies = !speakReplies; localStorage.setItem("nova-speak", speakReplies ? "1" : "0");
  paintSpeak(); unlockSpeech(); if (!speakReplies) stopSpeaking();
};
paintSpeak();

// ── Voice caption ───────────────────────────────────────────────────────────
function showCaption(text, sources, mapUrl) {
  $("said").textContent = text;
  const box = $("vlinks"); box.innerHTML = "";
  if (mapUrl) box.appendChild(mapChip(mapUrl));
  sources.slice(0, 3).forEach(s => {
    if (!s.url) return;
    const a = document.createElement("a"); a.className = "chip"; a.href = s.url; a.target = "_blank"; a.rel = "noopener";
    a.textContent = "↗ " + (s.title || "Source"); box.appendChild(a);
  });
  $("caption").scrollTop = 0;
}

// ── Speech out (browser text-to-speech) ─────────────────────────────────────
const synth = window.speechSynthesis;
let voice = null;
function pickVoice() {
  if (!synth) return;
  const vs = synth.getVoices().filter(v => /^en/i.test(v.lang));
  const prefs = [/samantha/i, /ava/i, /google uk english female/i, /zira/i, /female/i, /en-in/i, /google us english/i];
  for (const p of prefs) { const v = vs.find(v => p.test(v.name) || p.test(v.lang)); if (v) { voice = v; return; } }
  voice = vs[0] || null;
}
if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }
let unlocked = false;
function unlockSpeech() {          // iOS only lets speech start from a tap
  if (!synth || unlocked) return;
  const u = new SpeechSynthesisUtterance(" "); u.volume = 0; synth.speak(u); unlocked = true;
}
function stopSpeaking() { if (synth) synth.cancel(); }
function say(text, done) {
  if (!synth) { if (done) setTimeout(done, 1200); return; }
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  const mv = NovaMood.voice();           // mood colours her voice too
  u.rate = mv.rate; u.pitch = mv.pitch;
  let finished = false;
  const end = () => { if (finished) return; finished = true; clearInterval(keep); if (done) done(); };
  u.onend = end; u.onerror = end;
  // Chrome stops long utterances after ~15s unless nudged.
  const keep = setInterval(() => { if (!synth.speaking) end(); else { synth.pause(); synth.resume(); } }, 10000);
  synth.speak(u);
}

// ── Speech in ───────────────────────────────────────────────────────────────
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, recorder = null, recTimer = null;

function startListening() {
  stopSpeaking();
  $("heard").textContent = "";
  if (SR) {
    rec = new SR();
    const lang = navigator.language || "en-IN";
    rec.lang = /^en/i.test(lang) ? lang : "en-IN";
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
        $("said").textContent = "I need microphone permission, sir. Allow it in your browser settings and tap again.";
      } else if (e.error === "no-speech") {
        $("said").textContent = "I didn't hear anything, sir. Tap the mic and try again.";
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
    $("said").textContent = "Voice input isn't supported in this browser, sir. Try Chrome or Safari, or use Chat.";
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
      fr.onload = () => { origin = "voice"; setState("thinking"); pending++; showTyping(); send("voice_message", { audio: fr.result, mood: NovaMood.requested() }); };
      fr.readAsDataURL(new Blob(chunks, { type: chunks[0].type || "audio/webm" }));
    };
    recorder.start(); setState("listening");
    recTimer = setTimeout(() => recorder && recorder.stop(), 15000);
  }).catch(() => { $("said").textContent = "I need microphone permission, sir."; setState("idle"); });
}
function stopListening(cancel) {
  if (rec) { if (cancel) rec.abort(); else rec.stop(); }
  if (recorder && recorder.state === "recording") { recorder._cancel = !!cancel; recorder.stop(); }
}

$("micBtn").onclick = () => {
  unlockSpeech();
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
    $("setKey").value = s.key; $("setName").value = s.name; $("setCity").value = s.city; $("setModel").value = s.model;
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
    sheet.hidden = true;
  });
  $("clearMem").onclick = () => {
    if (confirm("Forget everything Nova has remembered on this phone?")) { B.clearMemory(); $("clearMem").textContent = "Memory cleared"; }
  };
  if (!B.settings().key) setTimeout(open, 400);
}

// ── Install as an app (Chrome "Add to Home screen" with Nova's face) ──────
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register(BASE === "./" ? "./sw.js" : "/sw.js").catch(() => {});
}
let installEvt = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; $("installBtn").hidden = false; });
$("installBtn").onclick = async () => {
  if (!installEvt) return;
  installEvt.prompt(); await installEvt.userChoice.catch(() => {});
  installEvt = null; $("installBtn").hidden = true;
};
window.addEventListener("appinstalled", () => { $("installBtn").hidden = true; });

setMode(mode);
window.novaDebug = { setState, ask };   // handy for testing from the console

if ("Notification" in window && Notification.permission === "default") {
  document.addEventListener("click", () => Notification.requestPermission(), { once: true });
}
})();
