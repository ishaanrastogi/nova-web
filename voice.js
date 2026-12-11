// Nova's voices. Each accent picks the most natural voice the phone has
// (premium / enhanced / neural first), and US English can use Groq's studio
// voice (Orpheus) when a Groq key is set. Mood still bends pitch and pace.
(() => {
"use strict";
const $ = id => document.getElementById(id);

// Words that mark the high-quality voices on iOS, macOS, Android, Edge and Chrome.
const NATURAL = [/premium/i, /enhanced/i, /neural/i, /natural/i, /\(online\)/i, /siri/i];

const PROFILES = {
  us: {
    label: "US English", flag: "🇺🇸", lang: "en-US", rec: "en-US",
    match: /^en[-_]US/i, pitch: 1.0, rate: 0.98,
    names: [/ava/i, /samantha/i, /allison/i, /zoe/i, /aria|jenny|michelle/i, /google us english/i, /female/i],
    orpheus: "autumn",
    sample: "Hey sir, it's Nova. All set and ready when you are.",
  },
  uk: {
    label: "British English", flag: "🇬🇧", lang: "en-GB", rec: "en-GB",
    match: /^en[-_]GB/i, pitch: 1.0, rate: 0.95,
    names: [/serena/i, /kate/i, /stephanie/i, /libby|sonia|maisie|mia/i, /martha/i, /google uk english female/i, /female/i],
    sample: "Good evening, sir. Shall I put the kettle on while we sort out your day?",
  },
  in: {
    label: "Indian English", flag: "🇮🇳", lang: "en-IN", rec: "en-IN",
    match: /^en[-_]IN/i, pitch: 1.0, rate: 0.96,
    names: [/neerja/i, /isha/i, /veena/i, /kalpana|heera|swara/i, /google/i, /female/i],
    sample: "Hello sir! Shall we plan something nice for today? I'm all ears.",
  },
  waifu: {
    label: "Japanese waifu English", flag: "🇯🇵", lang: "ja-JP", rec: "en-US",
    match: /^ja[-_]JP/i, pitch: 1.15, rate: 0.98,
    names: [/nanami/i, /kyoko/i, /o-ren/i, /mayu|aoi|shiori/i, /google/i, /haruka|ayumi/i, /female/i],
    sample: "Ne, sir! Nova is so happy to see you. Let's do our best today, okay?",
  },
};
const ORDER = ["us", "uk", "in", "waifu"];
const synth = window.speechSynthesis;

let choice = localStorage.getItem("nova-voice") || "us";
if (!PROFILES[choice]) choice = "us";
let studio = localStorage.getItem("nova-studio") !== "0";   // Groq studio voice for US
let picked = {};                                            // profile -> SpeechSynthesisVoice

function score(v, p) {
  let s = 0;
  if (p.match.test(v.lang)) s += 100; else return -1;
  NATURAL.forEach(r => { if (r.test(v.name)) s += 40; });
  p.names.forEach((r, i) => { if (r.test(v.name)) s += 30 - i * 3; });
  if (/male/i.test(v.name) && !/female/i.test(v.name)) s -= 25;
  if (/compact|eloquence|novelty|bad news|bells|bubbles|cellos|organ|whisper|zarvox|trinoids|albert|jester|superstar/i.test(v.name)) s -= 80;
  if (v.localService) s += 2;
  return s;
}
function pickVoices() {
  if (!synth) return;
  const vs = synth.getVoices();
  ORDER.forEach(k => {
    let best = null, bs = -1;
    vs.forEach(v => { const s = score(v, PROFILES[k]); if (s > bs) { bs = s; best = v; } });
    picked[k] = best;
  });
  paint();
}
// (voices are picked at the bottom, once the picker UI exists)

// ── Groq studio voice (Orpheus) ──────────────────────────────────────────────
const groqKey = () => (window.NovaBrain ? NovaBrain.settings().key : "");
let studioBroken = false, brokenKey = "";        // stop retrying a key Groq refused, until the key changes
const isBroken = () => studioBroken && brokenKey === groqKey();
const useStudio = () => choice === "us" && studio && !!groqKey() && !isBroken();
const audio = new Audio();
audio.preload = "auto";
let audioUnlocked = false;
const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

function chunks(text) {           // Orpheus takes short inputs: split by sentence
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
    body: JSON.stringify({ model: "canopylabs/orpheus-v1-english", voice: PROFILES.us.orpheus, input: text, response_format: "wav" }),
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw new Error((d.error && d.error.message) || ("HTTP " + r.status));
  }
  return URL.createObjectURL(await r.blob());
}
let playToken = 0;
async function sayStudio(text, done) {
  const token = ++playToken;
  const parts = chunks(speakable(text));
  let next = orpheus(parts[0]);
  for (let i = 0; i < parts.length; i++) {
    let url;
    try { url = await next; }
    catch (e) {
      if (token !== playToken) return;
      console.warn("[voice] studio voice failed, using phone voice:", e.message);
      studioBroken = true; brokenKey = groqKey(); paint();
      return sayBrowser(parts.slice(i).join(" "), done);
    }
    if (token !== playToken) return;
    if (i + 1 < parts.length) next = orpheus(parts[i + 1]);   // fetch ahead while this plays
    audio.src = url; audio.preservesPitch = true; audio.playbackRate = Math.min(1.06, Math.max(0.92, tune().rate));
    await new Promise(res => { audio.onended = res; audio.onerror = res; audio.play().catch(res); });
    URL.revokeObjectURL(url);
    if (token !== playToken) return;
  }
  done && done();
}

// ── Sounding human ───────────────────────────────────────────────────────────
// Small, mood-based nudges (big pitch jumps are what make phone voices sound robotic)
const MOOD_TUNE = {
  calm:    { rate: 1.0,  pitch: 1.0,  gap: 220 },
  happy:   { rate: 1.06, pitch: 1.06, gap: 160 },
  flirty:  { rate: 0.96, pitch: 1.03, gap: 260 },
  seduced: { rate: 0.9,  pitch: 0.97, gap: 340 },
  angry:   { rate: 1.08, pitch: 0.95, gap: 140 },
  sad:     { rate: 0.9,  pitch: 0.94, gap: 380 },
};
const tune = () => MOOD_TUNE[(window.NovaMood && NovaMood.current()) || "calm"] || MOOD_TUNE.calm;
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
// Break into sentences; long ones split at a comma so she can breathe
function phrases(text) {
  const out = [];
  (text.match(/[^.!?…]+[.!?…]*["')\]]*\s*/g) || [text]).forEach(sn => {
    sn = sn.trim(); if (!sn) return;
    if (sn.length < 160) { out.push(sn); return; }
    let cur = "";
    sn.split(/(?<=[,;:])\s+/).forEach(part => {
      if ((cur + " " + part).length > 140 && cur) { out.push(cur.trim()); cur = part; } else cur += (cur ? " " : "") + part;
    });
    if (cur.trim()) out.push(cur.trim());
  });
  return out;
}
const wobble = (x, amt) => x * (1 + (Math.random() * 2 - 1) * amt);   // tiny natural variation

// ── Phone voices ─────────────────────────────────────────────────────────────
// Android Chrome cuts speech off if the utterance object is garbage-collected mid-way,
// if pause()/resume() is used as a keep-alive, or if speak() follows cancel() too quickly.
// So: short phrases, every utterance kept referenced, no pause/resume, a beat after cancel.
const live = new Set();
const ANDROID = /android/i.test(navigator.userAgent);
let keep = null;
function sayBrowser(text, done) {
  if (!synth) { if (done) setTimeout(done, 1200); return; }
  const wasBusy = synth.speaking || synth.pending;
  synth.cancel(); clearInterval(keep);
  const token = ++playToken;
  const p = PROFILES[choice], v = picked[choice], t = tune();
  const list = phrases(speakable(text));
  if (!list.length) { done && done(); return; }
  let i = 0, finished = false;
  const end = () => { if (finished) return; finished = true; clearInterval(keep); if (token === playToken && done) done(); };
  const next = () => {
    if (token !== playToken) return end();
    if (i >= list.length) return end();
    const line = list[i++];
    const u = new SpeechSynthesisUtterance(line);
    live.add(u);
    u.lang = v ? v.lang : p.lang;          // even without a matching voice, the lang asks for the accent
    if (v) u.voice = v;
    const q = /\?["')]*$/.test(line), ex = /!["')]*$/.test(line);
    u.rate  = Math.min(1.5, wobble(p.rate * t.rate * (ex ? 1.03 : 1), 0.025));
    u.pitch = Math.min(2, wobble(p.pitch * t.pitch * (q ? 1.05 : ex ? 1.03 : 1), 0.02));
    // Safety net: if the engine never reports the end, move on after a generous estimate
    const guess = setTimeout(() => { if (live.has(u)) { live.delete(u); next(); } }, 2500 + line.length * 110 / u.rate);
    u.onend = () => { clearTimeout(guess); if (!live.delete(u)) return; setTimeout(next, wobble(t.gap * (/,$/.test(line) ? 0.5 : 1), 0.2)); };   // a breath between sentences
    u.onerror = e => { clearTimeout(guess); if (!live.delete(u)) return; (e.error === "interrupted" || e.error === "canceled") ? end() : next(); };
    synth.speak(u);
  };
  // Desktop Chrome stops utterances after ~15s unless nudged; phrases are short, and Android must never be nudged
  if (!ANDROID) keep = setInterval(() => { if (synth.speaking && !synth.paused) { synth.pause(); synth.resume(); } }, 10000);
  setTimeout(next, wasBusy ? 120 : 0);
}

let unlocked = false;
function unlock() {               // iOS only lets sound start from a tap
  if (synth && !unlocked) { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; synth.speak(u); unlocked = true; }
  if (!audioUnlocked) { audio.src = SILENT; audio.play().catch(() => {}); audioUnlocked = true; }
}
function stop() {
  playToken++;
  live.clear();
  if (synth) synth.cancel();
  clearInterval(keep);
  audio.pause();
}
function say(text, done) {
  stop();
  if (useStudio()) sayStudio(text, done); else sayBrowser(text, done);
}

// ── Picker UI ────────────────────────────────────────────────────────────────
const btn = $("voiceBtn"), menu = $("voicePicker");
function voiceName(k) {
  if (k === "us" && studio && groqKey() && !isBroken()) return "Groq studio voice";
  const v = picked[k];
  return v ? v.name.replace(/\s*\(.*?\)\s*/g, " ").trim() : "phone default";
}
function paint() {
  if (!btn) return;
  const p = PROFILES[choice];
  btn.innerHTML = "<span>" + p.flag + "</span>" + p.label.replace(" English", "");
  menu.innerHTML = "";
  ORDER.forEach(k => {
    const q = PROFILES[k], b = document.createElement("button");
    b.className = k === choice ? "on" : "";
    b.innerHTML = "<span>" + q.flag + "</span><div><b>" + q.label + "</b><small>" + voiceName(k) + "</small></div><i>▶</i>";
    b.onclick = e => {
      e.stopPropagation();
      choice = k; localStorage.setItem("nova-voice", k);
      unlock(); paint();
      say(PROFILES[k].sample);              // play a sample so the choice is heard straight away
    };
    menu.appendChild(b);
  });
  if (groqKey()) {
    const t = document.createElement("label"); t.className = "studio";
    t.innerHTML = '<input type="checkbox"' + (studio ? " checked" : "") + '> Use Groq studio voice for US English';
    t.querySelector("input").onchange = e => { studio = e.target.checked; studioBroken = false; localStorage.setItem("nova-studio", studio ? "1" : "0"); paint(); };
    t.onclick = e => e.stopPropagation();
    menu.appendChild(t);
  }
}
if (btn) {
  btn.onclick = e => { e.stopPropagation(); paint(); menu.hidden = !menu.hidden; const mp = $("moodPicker"); if (mp) mp.hidden = true; };
  document.addEventListener("click", e => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
}
if (synth) { pickVoices(); synth.onvoiceschanged = pickVoices; setTimeout(pickVoices, 800); }
paint();

window.NovaVoice = {
  say, stop, unlock,
  current: () => choice,
  recLang: () => PROFILES[choice].rec,
  style: () => choice,
};
})();
