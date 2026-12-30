// Listening. Browser speech recognition, kept alive by a watchdog. Three modes, chosen in settings or by voice:
//   listen: listening mode: whatever you say is for her, no wake word needed (the wake word still works)
//   wake:   normal mode: she only responds after "hello / hi / hey / yo NOVA" (default)
//   off:    no listening at all; NOVA only guides. Tapping her bubble listens for one question.
// Talking over her lowers her voice; when she's interrupted for you, she remembers the rest and picks it up after.
import { set, state, store, subscribe } from "./state.js?v=3.3.0-20261230163005";
import * as audio from "./audio.js?v=3.3.0-20261230163005";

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
const mode = () => { const m = store.get("listen-mode", "wake"); return m === "always" ? "wake" : m; };   // "always" was 3.1.5's name for normal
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
  return mode() !== "off" || awaiting || once;
}
function refresh() {
  if (!armed) return;
  if (!wanted()) { if (rec && !awaiting) pause(); status(); return; }
  if (!rec) listen();
  status();
}
function status() {
  if (!armed) return set("wake.status", "off");
  if (awaiting) return set("wake.status", "listening");
  set("wake.status", mode() === "off" ? "paused" : !rec ? "starting" : mode() === "listen" ? "open" : "ready");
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

  const own = echo(t), n = norm(t).split(" ").filter(Boolean).length, open = mode() === "listen";
  // talking over her: as soon as you start speaking she lowers her voice; if you stop, she comes back up.
  // "Stop" / "quiet" fades her out for good. Her own voice is ignored throughout.
  if (state.voice.speaking && !own) {
    audio.duck(0.25, 350);
    clearTimeout(unduckT); unduckT = setTimeout(() => { if (state.voice.speaking && !awaiting) audio.unduck(700); }, 1800);
    if (HUSH.test(t) && n <= 3 && !CALLED.test(t)) { audio.dropCut(); audio.fadeStop(500); return; }
  }

  // called by name anywhere, or "hello / hi / hey / yo" at the start; check the other spellings the recogniser offered too
  const hit = [t, ...alts].map(x => x.match(CALLED) || x.match(BARE)).find(Boolean);
  if (!hit) {
    // listening mode: anything you say (two words or more, and not her own voice) is for her
    if (open && !own && n >= 2) { begin({ quiet: true }); if (fin) words = t; clearTimeout(quietT); quietT = setTimeout(() => finish((words || t).trim()), fin ? 900 : 1600); caption("“" + t + "”"); }
    return;
  }
  if (state.voice.speaking && echo(t)) return;
  const src = [t, ...alts].find(x => x.match(CALLED) || x.match(BARE)) || t;
  const rest = src.slice(hit.index + hit[0].length).trim();
  if (HUSH.test(rest) && rest.split(/\s+/).length <= 2) { audio.dropCut(); audio.fadeStop(500); return; }   // "NOVA, stop" just silences her
  begin();
  if (rest) { words = fin ? rest : ""; clearTimeout(quietT); quietT = setTimeout(() => finish((words || rest).trim()), fin ? 900 : 1600); caption("“" + rest + "”"); }
}

// Start taking a question: NOVA stops talking, a soft tone plays, and she listens for up to 8 s of silence.
// quiet: listening mode picked you up without a wake word, so no chime. Whatever she was saying fades out and is kept.
export function begin(opts = {}) {
  if (awaiting) return;
  clearTimeout(unduckT); audio.fadeStop(450, true);
  awaiting = true; words = ""; if (opts.tap && mode() === "off") once = true;
  set("wake.status", "listening");
  if (!opts.quiet) tone();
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
  else { caption("I didn't catch that. Say “hello NOVA” again, or tap me."); resumeCut(); }
}
export const listening = () => awaiting;
// after you've spoken: let the app pick up what she was saying (it calls this once her reply, if any, is queued)
let onResume = null;
export const onResumeCut = fn => onResume = fn;
function resumeCut() { const c = audio.takeCut(); if (c && onResume) onResume(c); }
export { resumeCut };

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
