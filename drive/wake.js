// Wake word: "hello", "hi" or "hey NOVA" starts a question. Browser speech recognition, paused while NOVA speaks.
import { set, state, subscribe } from "./state.js?v=3.1.0-20261228200453";

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const WAKE = /\b(hello|hi|hey|hiya)\b[\s,!.]*(nova)?[\s,!.]*/i;
let held = false, rec = null, armed = false, awaiting = false, timer = null, onCmd = null, onWake = null, fails = 0;

export const supported = !!SR;
export function start(handlers) {
  onCmd = handlers.command; onWake = handlers.wake;
  if (!SR) { set("wake.status", "unsupported"); return; }
  armed = true; listen();
  subscribe(path => { if (path === "voice.speaking") state.voice.speaking ? pause() : listen(); });
}
export function stop() { armed = false; pause(); set("wake.status", "off"); }
function pause() { if (rec) { const r = rec; rec = null; r.onend = null; try { r.abort(); } catch (_) {} } }
function listen() {
  if (!armed || rec || state.voice.speaking || document.hidden || (held && !awaiting)) return;
  try {
    rec = new SR(); rec.lang = "en-IN"; rec.continuous = true; rec.interimResults = true;
    rec.onresult = heard;
    rec.onerror = e => { if (e.error === "audio-capture" && held) { set("wake.status", "mic-busy"); done(); return; } if (e.error === "not-allowed" || e.error === "service-not-allowed") { armed = false; set("wake.status", "denied"); set("permissions.mic", "denied"); } };
    rec.onend = () => { rec = null; if (armed && !document.hidden) setTimeout(listen, ++fails > 6 ? 3000 : 300); };
    rec.start(); set("wake.status", awaiting ? "listening" : "ready"); set("permissions.mic", "granted");
  } catch (_) { rec = null; }
}
function heard(e) {
  fails = 0;
  let fin = "", interim = "";
  for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) fin += r[0].transcript; else interim += r[0].transcript; }
  if (awaiting) { if (fin.trim()) { done(); onCmd(fin.trim()); } return; }
  const t = (fin || interim).trim(), m = t.match(WAKE); if (!m) return;
  const rest = t.slice(m.index + m[0].length).trim();
  if (fin && rest.split(/\s+/).length >= 2) { onCmd(rest); return; }
  if (fin || !rest) begin();
}
export function begin() {
  if (awaiting) return;
  awaiting = true; set("wake.status", "listening"); onWake && onWake();
  clearTimeout(timer); timer = setTimeout(done, 10000);
  if (armed && !rec) listen();
}
function done() { if (held) pause(); awaiting = false; clearTimeout(timer); set("wake.status", armed ? "ready" : "off"); }
export const resume = () => { fails = 0; listen(); };
// Track Recording owns the microphone: the "hello" wake word pauses until it ends (tapping the orb still tries)
export function hold(on) { held = on; if (on) { if (!awaiting) pause(); } else { fails = 0; listen(); } }
document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
