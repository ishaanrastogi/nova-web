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
    match: /^en[-_]US/i, pitch: 1.05, rate: 1.0,
    names: [/ava/i, /samantha/i, /allison/i, /zoe/i, /aria|jenny|michelle/i, /google us english/i, /female/i],
    orpheus: "autumn",
    sample: "Hey sir, it's Nova. All set and ready when you are.",
  },
  uk: {
    label: "British English", flag: "🇬🇧", lang: "en-GB", rec: "en-GB",
    match: /^en[-_]GB/i, pitch: 1.05, rate: 0.98,
    names: [/serena/i, /kate/i, /stephanie/i, /libby|sonia|maisie|mia/i, /martha/i, /google uk english female/i, /female/i],
    sample: "Good evening, sir. Shall I put the kettle on while we sort out your day?",
  },
  in: {
    label: "Indian English", flag: "🇮🇳", lang: "en-IN", rec: "en-IN",
    match: /^en[-_]IN/i, pitch: 1.05, rate: 1.0,
    names: [/neerja/i, /isha/i, /veena/i, /kalpana|heera|swara/i, /google/i, /female/i],
    sample: "Hello sir! Shall we plan something nice for today? I'm all ears.",
  },
  waifu: {
    label: "Japanese waifu English", flag: "🇯🇵", lang: "ja-JP", rec: "en-US",
    match: /^ja[-_]JP/i, pitch: 1.35, rate: 1.0,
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
  const parts = chunks(text);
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
    const mv = window.NovaMood ? NovaMood.voice() : { rate: 1.05 };
    audio.src = url; audio.playbackRate = Math.min(1.15, Math.max(0.9, mv.rate / 1.05));
    await new Promise(res => { audio.onended = res; audio.onerror = res; audio.play().catch(res); });
    URL.revokeObjectURL(url);
    if (token !== playToken) return;
  }
  done && done();
}

// ── Phone voices ─────────────────────────────────────────────────────────────
let keep = null;
function sayBrowser(text, done) {
  if (!synth) { if (done) setTimeout(done, 1200); return; }
  synth.cancel();
  const p = PROFILES[choice], v = picked[choice];
  const u = new SpeechSynthesisUtterance(text);
  u.lang = v ? v.lang : p.lang;          // even without a matching voice, the lang asks for the accent
  if (v) u.voice = v;
  const mv = window.NovaMood ? NovaMood.voice() : { rate: 1.05, pitch: 1.1 };
  u.rate = Math.min(1.6, p.rate * mv.rate / 1.05);
  u.pitch = Math.min(2, p.pitch * mv.pitch / 1.1);
  let finished = false;
  const end = () => { if (finished) return; finished = true; clearInterval(keep); if (done) done(); };
  u.onend = end; u.onerror = end;
  clearInterval(keep);
  // Chrome stops long utterances after ~15s unless nudged.
  keep = setInterval(() => { if (!synth.speaking) end(); else { synth.pause(); synth.resume(); } }, 10000);
  synth.speak(u);
}

let unlocked = false;
function unlock() {               // iOS only lets sound start from a tap
  if (synth && !unlocked) { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; synth.speak(u); unlocked = true; }
  if (!audioUnlocked) { audio.src = SILENT; audio.play().catch(() => {}); audioUnlocked = true; }
}
function stop() {
  playToken++;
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
