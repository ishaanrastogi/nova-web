(() => {
"use strict";
const $ = id => document.getElementById(id);


// NOVA's voice is ONE voice, everywhere: Groq Orpheus (Canopy Labs), voice "autumn".
// No phone voices and no other voices. If Orpheus can't speak (no key, terms not accepted,
// network), she stays silent, her reply still shows as text, and a note says why.
// The language choice below only sets the accent NOVA *listens* for; her voice never changes.
const NOVA_VOICE_MODEL = "canopylabs/orpheus-v1-english", NOVA_VOICE = "autumn";
const PROFILES = {
  us: { label: "US English",      flag: "🇺🇸", rec: "en-US" },
  uk: { label: "British English", flag: "🇬🇧", rec: "en-GB" },
  in: { label: "Indian English",  flag: "🇮🇳", rec: "en-IN" },
};
const ORDER = ["us", "uk", "in"];
const SAMPLE = "[cheerful] Hey sir, it's Nova. All set and ready when you are!";

let choice = localStorage.getItem("nova-voice") || "us";
if (!PROFILES[choice]) choice = "us";

// ── Orpheus ──────────────────────────────────────────────────────────────────
const groqKey = () => (window.NovaBrain ? NovaBrain.settings().key : "");
let status = "ok", statusMsg = "";        // ok | nokey | error
const audio = new Audio();
audio.preload = "auto";
let audioUnlocked = false;
const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (_) {}   // iPhone: play with the silent switch on

function chunks(text) {           // Orpheus takes at most 200 characters: split by sentence
  const out = []; let cur = "";
  (text.match(/[^.!?…]+[.!?…]*\s*/g) || [text]).forEach(s => {
    if ((cur + s).length > 180 && cur) { out.push(cur.trim()); cur = ""; }
    while (s.length > 180) { let cut = s.lastIndexOf(" ", 180); if (cut < 1) cut = 180; out.push(s.slice(0, cut).trim()); s = s.slice(cut); }
    cur += s;
  });
  if (cur.trim()) out.push(cur.trim());
  return out;
}
async function orpheus(text) {
  const r = await fetch("https://api.groq.com/openai/v1/audio/speech", {
    method: "POST",
    headers: { "Authorization": "Bearer " + groqKey(), "Content-Type": "application/json" },
    body: JSON.stringify({ model: NOVA_VOICE_MODEL, voice: NOVA_VOICE, input: text.slice(0, 200), response_format: "wav" }),
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw new Error((d.error && d.error.message) || ("HTTP " + r.status));
  }
  return URL.createObjectURL(await r.blob());
}
let lastNote = 0;
function silentNote(msg) {        // tell him once in a while why she's quiet, never more than every 60 s
  if (Date.now() - lastNote < 60000) return; lastNote = Date.now();
  if (window.novaToast) window.novaToast(msg, 6000);
}
function explain(err) {
  if (/terms/i.test(err)) return "🔇 Nova's voice needs the Orpheus terms accepted on Groq (console.groq.com → Playground → Orpheus). Replies show as text until then.";
  if (/401|invalid api key/i.test(err)) return "🔇 Groq didn't accept your key, so Nova can't speak. Check it in Settings.";
  if (/429|rate limit/i.test(err)) return "🔇 Nova's voice hit Groq's rate limit; she'll speak again shortly.";
  return "🔇 Nova's voice couldn't reach Groq (" + err.slice(0, 80) + "). Replies show as text.";
}
let playToken = 0;
async function sayStudio(text, done) {
  const token = ++playToken;
  const parts = chunks(text);
  if (!parts.length) { done && done(); return; }
  parts[0] = moodTag() + parts[0];
  let next = orpheus(parts[0]);
  for (let i = 0; i < parts.length; i++) {
    let url;
    try { url = await next; }
    catch (e) {
      if (token !== playToken) return;
      status = "error"; statusMsg = e.message; paint();
      console.warn("[voice] Orpheus failed, staying silent:", e.message);
      silentNote(explain(e.message));
      done && done(); return;
    }
    if (token !== playToken) return;
    status = "ok"; statusMsg = "";
    if (i + 1 < parts.length) next = orpheus(parts[i + 1]);   // fetch ahead while this plays
    audio.src = url; audio.playbackRate = 1;
    await new Promise(res => { audio.onended = res; audio.onerror = res; audio.play().catch(res); });
    URL.revokeObjectURL(url);
    if (token !== playToken) return;
  }
  done && done();
}

// ── Sounding human ───────────────────────────────────────────────────────────
// Small, mood-based nudges (big pitch jumps are what make phone voices sound robotic)
// Mood colours her delivery through Orpheus directions; the voice itself stays Autumn
const MOOD_TAG = { calm: "", happy: "[cheerful] ", flirty: "[playful] ", seduced: "[warm] ", angry: "[annoyed] ", sad: "[sad] " };
const moodTag = () => MOOD_TAG[(window.NovaMood && NovaMood.current()) || "calm"] || "";
// Say things the way a person reads them aloud
function speakable(text) {
  return text
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_`#>|~]/g, "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "")
    .replace(/(\d)\s?km\b/gi, "$1 kilometres").replace(/(\d)\s?min\b/gi, "$1 minutes").replace(/(\d)\s?°C\b/g, "$1 degrees")
    .replace(/\bETA\b/g, "E T A").replace(/\be\.g\./gi, "for example").replace(/\s*—\s*/g, ", ").replace(/\s*–\s*/g, " to ")
    .replace(/\s{2,}/g, " ").trim();
}
function unlock() {               // iPhone only lets sound start from a tap
  if (!audioUnlocked) { audio.src = SILENT; audio.play().catch(() => {}); audioUnlocked = true; }
}
function stop() { playToken++; audio.pause(); }
function say(text, done) {
  stop();
  const t = speakable(text);
  if (!t) { done && done(); return; }
  if (!groqKey()) { status = "nokey"; paint(); silentNote("🔇 Add your Groq key in Settings so Nova can speak with her voice."); done && done(); return; }
  sayStudio(t, done);
}

// ── Picker UI: her voice (fixed) + the accent she listens for ──────────────────
const btn = $("voiceBtn"), menu = $("voicePicker");
function paint() {
  if (!btn) return;
  const p = PROFILES[choice];
  btn.innerHTML = "<span>" + p.flag + "</span>" + p.label.replace(" English", "");
  menu.innerHTML = "";
  const v = document.createElement("div"); v.className = "fixed-voice";
  v.innerHTML = "<b>🎙️ Her voice: Orpheus · Autumn</b><small>" +
    (status === "nokey" ? "Add your Groq key in Settings to hear her" : status === "error" ? "Silent: " + statusMsg.slice(0, 90) : "Always the same voice, everywhere") +
    "</small><button>▶ Hear her</button>";
  v.querySelector("button").onclick = e => { e.stopPropagation(); unlock(); say(SAMPLE); };
  menu.appendChild(v);
  const h = document.createElement("small"); h.className = "listen-h"; h.textContent = "She listens for:"; menu.appendChild(h);
  ORDER.forEach(k => {
    const q = PROFILES[k], b = document.createElement("button");
    b.className = k === choice ? "on" : "";
    b.innerHTML = "<span>" + q.flag + "</span><div><b>" + q.label + "</b><small>Speech recognition accent</small></div>";
    b.onclick = e => { e.stopPropagation(); choice = k; localStorage.setItem("nova-voice", k); paint(); };
    menu.appendChild(b);
  });
}
if (btn) {
  btn.onclick = e => { e.stopPropagation(); paint(); menu.hidden = !menu.hidden; const mp = $("moodPicker"); if (mp) mp.hidden = true; };
  document.addEventListener("click", e => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
}
paint();

window.NovaVoice = {
  say, stop, unlock,
  current: () => choice,
  recLang: () => PROFILES[choice].rec,
  style: () => choice,
};
})();
