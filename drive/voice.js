// NOVA's voice: one neural voice identity (Groq Orpheus "autumn"), expressive delivery via direction tags.
// No browser speech synthesis and no other voice: if the service fails she stays silent and Settings shows why.
import { tts } from "./api.js?v=3.0.3-20261226232547";
import * as audio from "./audio.js?v=3.0.3-20261226232547";
import { set } from "./state.js?v=3.0.3-20261226232547";

// Orpheus on Groq takes bracketed directions; each request is at most 200 characters.
// Groq documents free-text 1-2 word directions ([cheerful], [excited], [whisper], [dramatic gasp], [giggling]…);
// unfamiliar ones are ignored, never read out.
const EMOTION = { excited: "[excited]", shout: "[excited shout]", surprised: "[dramatic gasp]", laugh: "[giggling]",
                  cheerful: "[cheerful]", playful: "[playful]", warm: "[warm]", urgent: "[confidently]", calm: "", whisper: "[whisper]" };
const cache = new Map();                  // short reaction lines are cached so they play instantly next time

function chunks(text, tag) {
  const room = 200 - (tag ? tag.length + 1 : 0);
  const parts = text.replace(/\s+/g, " ").trim().match(/[^.!?]+[.!?]*\s*/g) || [text];
  const out = []; let cur = "";
  parts.forEach(p => {
    if ((cur + p).length <= room) cur += p;
    else { if (cur) out.push(cur.trim()); cur = p.length <= room ? p : p.slice(0, room); }
  });
  if (cur.trim()) out.push(cur.trim());
  return out.map(c => (tag ? tag + " " : "") + c);
}
const speakable = t => t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").replace(/https?:\/\/\S+/g, "")
  .replace(/\bkm\/h\b/gi, "kilometres an hour").replace(/\bkm\b/gi, "kilometres").replace(/\bmin\b/gi, "minutes").replace(/\bETA\b/g, "E T A");

async function fetchBuffer(input, signal) {
  if (cache.has(input)) return cache.get(input);
  const p = (async () => {
    const data = await tts(input, signal);
    return audio.context().decodeAudioData(data);
  })();
  if (input.length < 90) cache.set(input, p);
  p.catch(() => cache.delete(input));
  return p;
}

let failures = 0;
function report(ok, detail) {
  if (ok) { failures = 0; set("voice.status", "ok"); set("voice.detail", "NOVA's voice is working"); }
  else { failures++; set("voice.status", "error"); set("voice.detail", detail); }
}

// speak(text, { prio, cat, emotion }) → true if accepted
export function speak(text, { prio = 1, cat = "chat", emotion = "calm" } = {}) {
  text = speakable(text || ""); if (!text.trim()) return false;
  if (!audio.allowed(cat, prio)) return false;
  const tag = EMOTION[emotion] || "";
  const pieces = chunks(text, tag);
  audio.submit({ prio, cat, run: () => {
    const ctl = new AbortController();
    // fetch the first chunk now and the rest ahead of time, so speech is continuous
    const bufs = pieces.map(p => fetchBuffer(p, ctl.signal).then(b => (report(true), b)).catch(e => {
      if (e.name !== "AbortError") { report(false, "Voice service unavailable: " + e.message); console.warn("[nova voice]", e.message); }
      return null;
    }));
    const h = audio.playChunks(bufs);
    return { promise: h.promise, stop: () => { ctl.abort(); h.stop(); } };
  }});
  return true;
}
export const stop = () => audio.clear();
export async function test() {
  try { const b = await fetchBuffer("[cheerful] Hi, it's NOVA. Can you hear me?"); report(true); return b; }
  catch (e) { report(false, "Voice service unavailable: " + e.message); throw e; }
}
export function prewarm(lines) { lines.forEach(l => { const [t, e] = l; fetchBuffer(chunks(speakable(t), EMOTION[e] || "")[0]).catch(() => {}); }); }
