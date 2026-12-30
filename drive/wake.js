// Listening: "hello", "hi NOVA", "yo NOVA", "hey NOVA, listen"... starts a question, and NOVA goes quiet as soon as
// she's called. Browser speech recognition, kept alive by a watchdog. Two modes, chosen in settings or by voice:
//   always: listening all the time (default)
//   off:    no listening at all; NOVA only guides. Tapping her bubble listens for one question.
import { set, state, store, subscribe } from "./state.js?v=3.1.6-20261230143517";
import * as audio from "./audio.js?v=3.1.6-20261230143517";

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const supported = !!SR;
export const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

// Speech recognition writes "Nova" in many ways, especially with Indian English: accept the common ones.
const NOVA = "(?:nova|novaa|novah|nouva|noba|nava|nowa|nover|noah|lova|no va)";
const GREET = "(?:hello|hallo|helo|hullo|hi+|hey+|hay|hiya|yo+|yoh|oye|ok|okay|listen)";
const CALLED = new RegExp(`\\b(?:${GREET}[\\s,!.]*)?${NOVA}\\b[\\s,!.]*(?:listen\\b[\\s,!.]*)?`, "i");   // "…NOVA…" anywhere
const BARE = new RegExp(`^\\s*${GREET}\\b[\\s,!.]*`, "i");                                             // "hello…" to start
const HUSH = /\b(stop|quiet|shut up|silence|enough|wait|chup|bas)\b/i;

let unduckT = null, rec = null, startedAt = 0, fails = 0, armed = false, once = false;
let awaiting = false, words = "", quietT = null, giveUpT = null, onCmd = null, onWake = null, said = "";
const mode = () => store.get("listen-mode", "always");
// iPhone Safari can't reliably listen and play NOVA's voice at once: there she pauses listening while speaking
// (tap her bubble to stop her). Elsewhere she keeps listening, so you can talk over her.
const listenWhileSpeaking = () => !IOS;

export function start(handlers) {
  onCmd = handlers.command; onWake = handlers.wake;
  if (!SR) { set("wake.status", "unsupported"); return; }
  armed = true; refresh();
  setInterval(refresh, 4000);                         // watchdog: if recognition died for any reason, bring it back
  subscribe(path => { if (path === "voice.speaking") refresh(); });
}
export function stop() { armed = false; pause(); set("wake.status", "off"); }
export function setMode(m) { store.set("listen-mode", m); fails = 0; if (m === "off" && !awaiting) pause(); refresh(); }
export const getMode = mode;
// what NOVA is saying now, so her own voice coming back through the mic isn't taken as you
export function saying(text) { said = norm(text); }
export const resume = () => { fails = 0; refresh(); };

function wanted() {
  if (!armed || document.hidden) return false;
  if (state.voice.speaking && !listenWhileSpeaking() && !awaiting) return false;
  return mode() === "always" || awaiting || once;
}
function refresh() {
  if (!armed) return;
  if (!wanted()) { if (rec && !awaiting) pause(); status(); return; }
  if (!rec) listen();
}
function status() {
  if (!armed) return set("wake.status", "off");
  if (awaiting) return set("wake.status", "listening");
  set("wake.status", mode() === "off" ? "paused" : rec ? "ready" : "starting");
}
function pause() { if (rec) { const r = rec; rec = null; r.onend = null; r.onresult = null; r.onerror = null; try { r.abort(); } catch (_) {} } }
function listen() {
  try {
    const r = new SR(); rec = r;
    r.lang = "en-IN"; r.continuous = true; r.interimResults = true; r.maxAlternatives = 3;
    r.onresult = heard;
    r.onerror = e => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { armed = false; set("wake.status", "denied"); set("permissions.mic", "denied"); return; }
      if (e.error === "audio-capture") set("wake.status", "mic-busy");
      if (e.error === "network") set("wake.status", "offline");
    };
    r.onend = () => {
      if (rec !== r) return;
      rec = null;
      // browsers end recognition every so often by design: restart at once; back off only if it keeps failing fast
      fails = Date.now() - startedAt > 4000 ? 0 : fails + 1;
      if (wanted()) setTimeout(() => { if (!rec && wanted()) listen(); }, Math.min(2000, 150 * 2 ** Math.min(fails, 4)));
      else status();
    };
    startedAt = Date.now(); r.start(); status(); set("permissions.mic", "granted");
  } catch (_) { rec = null; }
}

const norm = t => (t || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
// mostly words NOVA is saying right now → it's her own voice, not you
function echo(t) {
  if (!state.voice.speaking || !said) return false;
  const w = norm(t).split(" ").filter(x => x.length > 2); if (!w.length) return true;
  return w.filter(x => said.includes(x)).length / w.length >= 0.6;
}

function heard(e) {
  let fin = "", interim = "", alts = [];
  for (let i = e.resultIndex; i < e.results.length; i++) {
    const r = e.results[i];
    if (r.isFinal) { fin += r[0].transcript; for (let k = 0; k < r.length; k++) alts.push(r[k].transcript); }
    else interim += r[0].transcript;
  }
  const t = (fin || interim).trim(); if (!t) return;

  if (awaiting) {                                     // taking the question: wait for a short pause after the last word
    if (echo(t)) return;
    if (fin) words = (words + " " + fin).trim();
    clearTimeout(quietT);
    quietT = setTimeout(() => finish((words || interim).trim()), fin ? 900 : 1600);
    caption("“" + (words + (fin ? "" : " " + interim)).trim() + "”");
    return;
  }

  // talking over her: as soon as you start speaking she lowers her voice; if you stop, she comes back up.
  // Calling her name, or "stop" / "quiet", fades her out and she listens. Her own voice is ignored throughout.
  if (state.voice.speaking && !echo(t)) {
    audio.duck(0.25, 350);
    clearTimeout(unduckT); unduckT = setTimeout(() => { if (state.voice.speaking && !awaiting) audio.unduck(700); }, 1800);
    if (CALLED.test(t) || HUSH.test(t)) { audio.fadeStop(500); if (!CALLED.test(t)) return; }
  }

  // called by name anywhere, or "hello / hi / hey / yo" at the start; check the other spellings the recogniser offered too
  const hit = [t, ...alts].map(x => x.match(CALLED) || x.match(BARE)).find(Boolean);
  if (!hit) return;
  if (state.voice.speaking && echo(t)) return;
  const src = [t, ...alts].find(x => x.match(CALLED) || x.match(BARE)) || t;
  const rest = src.slice(hit.index + hit[0].length).trim();
  if (HUSH.test(rest) && rest.split(/\s+/).length <= 2) return;      // "NOVA, stop" just silences her
  begin();
  if (rest) { words = fin ? rest : ""; clearTimeout(quietT); quietT = setTimeout(() => finish((words || rest).trim()), fin ? 900 : 1600); caption("“" + rest + "”"); }
}

// Start taking a question: NOVA stops talking, a soft tone plays, and she listens for up to 8 s of silence.
export function begin(fromTap) {
  if (awaiting) return;
  clearTimeout(unduckT); audio.fadeStop(450);
  awaiting = true; words = ""; if (fromTap && mode() === "off") once = true;
  set("wake.status", "listening");
  tone();
  onWake && onWake();
  clearTimeout(giveUpT); giveUpT = setTimeout(() => { if (!words) finish(""); }, 8000);
  if (!rec) listen();
}
function finish(text) {
  clearTimeout(quietT); clearTimeout(giveUpT);
  if (!awaiting) return;
  awaiting = false; words = ""; once = false;
  status(); refresh();
  if (text) onCmd(text);
  else caption("I didn't catch that. Say “hello NOVA” again, or tap me.");
}
export const listening = () => awaiting;

// a short, soft two-note chime (not a voice), so you know she's listening without her talking over you
function tone() {
  try {
    const c = audio.unlock(), t0 = c.currentTime;
    [[660, 0], [880, 0.11]].forEach(([f, d]) => {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = f; o.type = "sine";
      g.gain.setValueAtTime(0, t0 + d); g.gain.linearRampToValueAtTime(0.12, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.16);
      o.connect(g).connect(c.destination); o.start(t0 + d); o.stop(t0 + d + 0.18);
    });
  } catch (_) {}
}
let captionFn = null;
export const onCaption = fn => captionFn = fn;
const caption = t => captionFn && captionFn(t);

document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); else { fails = 0; refresh(); } });
