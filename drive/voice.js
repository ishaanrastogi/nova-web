// NOVA's voice: one neural voice identity (Groq Orpheus "autumn"), expressive delivery via direction tags.
// No browser speech synthesis and no other voice: if the service fails she stays silent and Settings shows why.
import { tts, voiceAllowed, usage, voiceLimit } from "./api.js?v=3.3.2-20261230181514";
import * as audio from "./audio.js?v=3.3.2-20261230181514";
import { set } from "./state.js?v=3.3.2-20261230181514";

// Orpheus on Groq takes bracketed directions; each request is at most 200 characters.
// Groq documents free-text 1-2 word directions ([cheerful], [excited], [whisper], [dramatic gasp], [giggling]…);
// unfamiliar ones are ignored, never read out.
const EMOTION = { excited: "[excited]", shout: "[excited shout]", surprised: "[dramatic gasp]", laugh: "[giggling]",
                  cheerful: "[cheerful]", playful: "[playful]", warm: "[warm]", urgent: "[confidently]", calm: "", whisper: "[whisper]" };
const cache = new Map();                  // short reaction lines are cached so they play instantly next time
// Lines NOVA has spoken before are also kept on the phone (Cache Storage), in her Autumn voice, so fixed driving alerts
// still play when Groq can't be reached or its daily limit is used up. There is never any other voice.
const STORE = "nova-autumn-v1", keyFor = input => new Request(location.origin + "/__nova-voice/" + encodeURIComponent(input));
const SAVE_MAX = 140;                     // only short, reusable lines are stored
async function stored(input) {
  try { const c = await caches.open(STORE), r = await c.match(keyFor(input)); return r ? r.arrayBuffer() : null; } catch (_) { return null; }
}
async function keep(input, data) {
  if (input.length > SAVE_MAX) return;
  const copy = data.slice(0);              // copy now: decoding the original detaches it
  try { const c = await caches.open(STORE); await c.put(keyFor(input), new Response(copy, { headers: { "Content-Type": "audio/wav" } })); } catch (_) {}
}
export async function storedCount() { try { return (await (await caches.open(STORE)).keys()).length; } catch (_) { return 0; } }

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

async function fetchBuffer(input, signal, prio = 3) {
  if (cache.has(input)) return cache.get(input);
  const p = (async () => {
    let data = await stored(input);
    if (!data) {
      if (!voiceAllowed(prio)) throw Object.assign(new Error("Keeping the rest of today's voice for warnings and directions"), { name: "Budget" });
      data = await tts(input, signal); keep(input, data);
    }
    return audio.context().decodeAudioData(data);
  })();
  if (input.length < 90) { cache.set(input, p); if (cache.size > 40) cache.delete(cache.keys().next().value); }   // decoded audio is big: keep the last 40
  p.catch(() => cache.delete(input));
  return p;
}

let failures = 0;
function report(ok, detail) {
  if (ok) { failures = 0; set("voice.status", "ok"); set("voice.detail", "NOVA's voice is working"); }
  else { failures++; set("voice.status", "error"); set("voice.detail", detail); }
}

// speak(text, { prio, cat, emotion, parts }) → true if accepted.
// parts: the sentence already split into reusable clips (directions: "In 200 metres," + "turn left" + "onto NH48"),
// so each clip is fetched once ever and then played from the phone.
export function speak(text, { prio = 1, cat = "chat", emotion = "calm", parts = null } = {}) {
  text = speakable(text || ""); if (!text.trim()) return false;
  if (!audio.allowed(cat, prio)) return false;
  const tag = EMOTION[emotion] || "";
  const pieces = parts ? parts.map(p => (tag ? tag + " " : "") + speakable(p)) : chunks(text, tag);
  audio.submit({ prio, cat, run: () => {
    const ctl = new AbortController();
    // fetch the first chunk now and the rest ahead of time, so speech is continuous
    const bufs = pieces.map(p => fetchBuffer(p, ctl.signal, prio).then(b => (report(true), b)).catch(e => {
      if (e.name === "Budget") { set("voice.detail", "Saving today's voice for driving: answers show as subtitles (" + usage().voice + " voice clips used today)."); return null; }
      if (e.name !== "AbortError") { report(false, explain(e)); console.warn("[nova voice]", e.message); }
      return null;
    }));
    const h = audio.playChunks(bufs);
    // the rest of the sentence pieces from the one she was on, without delivery tags (for picking up where she left off)
    const rest = () => pieces.slice(h.at()).map(p => p.replace(/^\s*\[[^\]]*\]\s*/, "")).join(" ").trim();
    return { promise: h.promise, stop: () => { ctl.abort(); h.stop(); }, rest };
  }});
  return true;
}
export const stop = () => audio.clear();
export async function test() {
  try { const b = await fetchBuffer("[cheerful] Hi, it's NOVA. Can you hear me?"); report(true); return b; }
  catch (e) { report(false, explain(e)); throw e; }
}
// Why she went quiet, in plain words. Groq's free plan allows Orpheus only 10 requests a minute and 100 a day.
function explain(e) {
  const m = e.message || "";
  if (e.status === 429 || /rate.?limit|quota|tokens per (day|minute)|requests per (day|minute)/i.test(m)) {
    const day = /per day|\bTPD\b|\bRPD\b|daily/i.test(m);
    return (day ? "Groq's daily limit for NOVA's voice is used up" : "Groq's per-minute limit for NOVA's voice was hit")
      + " (free plan: 10 a minute, 100 a day). Alerts she has said before still play from the phone. " + m;
  }
  if (e.status === 401 || e.status === 403 || /invalid api key/i.test(m)) return "Groq doesn't recognise the saved key, so NOVA can't speak. Copy it again from console.groq.com/keys and paste it into Settings → Keys.";
  if (/failed to fetch|network|load failed/i.test(m)) return "No internet connection to Groq. Alerts she has said before still play from the phone.";
  return "Voice service unavailable: " + m;
}

// Fetch the fixed driving lines ahead of time, slowly (one every 7 s, so the free plan's 10-a-minute limit is never hit),
// skipping any already stored on the phone. Once stored, they never use Groq again.
let warmQ = [], warming = false;
export function prewarm(lines) {
  lines.forEach(([t, e]) => warmQ.push(t.startsWith("\u0000") ? t.slice(1) : chunks(speakable(t), EMOTION[e] || "")[0]));
  if (warming) return; warming = true;
  (async function next() {
    while (warmQ.length) {
      const input = warmQ.shift();
      if (input.length > SAVE_MAX || await stored(input)) continue;
      if (usage().voice > voiceLimit() * 0.55) { warmQ.unshift(input); await new Promise(r => setTimeout(r, 600000)); continue; }   // never eat the driving reserve
      if (audio.busy && audio.busy()) { warmQ.unshift(input); await new Promise(r => setTimeout(r, 3000)); continue; }
      try { await fetchBuffer(input, undefined, 1); } catch (e) { if (e.status === 429) { warmQ.unshift(input); await new Promise(r => setTimeout(r, 60000)); continue; } }
      await new Promise(r => setTimeout(r, 7000));
    }
    warming = false;
  })();
}
