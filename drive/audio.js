// Audio management: one output channel for NOVA, with priorities, interruption and cooldowns.
// Priorities: 4 safety/hazard · 3 navigation · 2 driving reaction · 1 conversation · 0 ambient remark
import { set } from "./state.js?v=3.1.7-20261230143908";

let ctx = null, current = null;          // current = { prio, source, id, done }
const queue = [];                        // waiting utterances: { prio, id, play(): Promise, cancel() }
const lastByCat = new Map();
let lastEnd = 0;
export const COOLDOWN = { hazard: 4000, nav: 0, reaction: 9000, chat: 0, remark: 45000, status: 0 };
const MIN_GAP = 700;                     // breathing room between separate utterances

let out = null;                          // master volume for NOVA's voice: lets her fade down instead of cutting off
export function unlock() {
  if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)(); out = ctx.createGain(); out.connect(ctx.destination); }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}
export const context = () => unlock();
// A copy of NOVA's voice as a MediaStream, for recordings (created on first use)
let tapNode = null;
export function voiceStream() { const c = unlock(); if (!tapNode) tapNode = c.createMediaStreamDestination(); return tapNode.stream; }
export const busy = () => !!current || queue.length > 0;

// May this category speak now? (cooldowns stop NOVA repeating herself)
export function allowed(cat, prio) {
  const t = lastByCat.get(cat) || 0, cd = COOLDOWN[cat] ?? 0;
  if (Date.now() - t < cd) return false;
  if (current && current.prio > prio) return prio >= 3;   // queue nav/safety behind louder things, drop lesser ones
  return true;
}

// item: { prio, cat, run(ctx) → { promise, stop() } }
export function submit(item) {
  lastByCat.set(item.cat, Date.now());
  if (current && item.prio > current.prio) { interrupt(); }          // higher priority cuts in
  else if (current && item.prio <= 1 && current.prio >= 2) return;   // chit-chat never queues behind events
  // replace queued items of the same category (only the freshest matters)
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].cat === item.cat && item.cat !== "chat") queue.splice(i, 1);
  queue.push(item); queue.sort((a, b) => b.prio - a.prio);
  pump();
}
export function interrupt(minPrio = 99) {
  if (current && current.prio < minPrio) { try { current.stop(); } catch (_) {} current = null; set("voice.speaking", false); }
}
export function clear() { queue.length = 0; interrupt(); }

// Ducking: lower her voice smoothly (when you start talking over her), and bring it back if you stop.
let fadeT = null;
function ramp(to, ms) {
  if (!ctx || !out) return;
  const g = out.gain, t = ctx.currentTime;
  g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(to, t + ms / 1000);
}
let fading = false, level = 1;          // level: where her volume should be (1 normal, lower while ducked)
export function duck(to = 0.25, ms = 350) { if (!fading) { level = to; ramp(to, ms); } }
export function unduck(ms = 600) { if (!fading) { level = 1; ramp(1, ms); } }
export const ducked = () => !!out && out.gain.value < 0.95;
// Fade her out over ms, then stop and drop what was queued; volume is back to normal for whatever she says next.
// keep: remember the rest of what she was saying, so she can continue after you've spoken (see takeCut)
let cut = null;
export const takeCut = () => { const c = cut; cut = null; return c; };
export const dropCut = () => { cut = null; };
export function fadeStop(ms = 500, keep = false) {
  if (!current) { clear(); return; }
  if (keep && !fading && current.rest && (current.cat === "chat" || current.cat === "nav")) { const r = current.rest(); if (r) cut = { text: r, cat: current.cat }; }
  if (fading) return;
  fading = true; ramp(0, ms);
  fadeT = setTimeout(() => { try { clear(); } finally { fading = false; level = 1; } }, ms + 30);
}

async function pump() {
  if (current || !queue.length) return;
  const wait = MIN_GAP - (Date.now() - lastEnd);
  if (wait > 0) { setTimeout(pump, wait); return; }
  const item = queue.shift();
  const h = item.run(unlock());
  current = { prio: item.prio, stop: h.stop, rest: h.rest, cat: item.cat };
  set("voice.speaking", true);
  try { await h.promise; } catch (_) {}
  if (current && current.stop === h.stop) { current = null; set("voice.speaking", false); }
  lastEnd = Date.now();
  pump();
}

// Play a list of AudioBuffer promises back to back (chunks of one utterance), stoppable.
export function playChunks(bufferPromises) {
  let stopped = false, src = null, at = 0;
  const promise = (async () => {
    for (const [i, p] of bufferPromises.entries()) {
      at = i;
      const buf = await p; if (stopped || !buf) return;
      await new Promise(res => {
        src = ctx.createBufferSource(); src.buffer = buf; src.connect(out || ctx.destination);
        // each new piece starts at the volume it should have (a fade or duck on an idle node can leave it stale)
        if (out && !fading) { const t = ctx.currentTime; out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(level, t); }
        if (tapNode) src.connect(tapNode);                 // Calm Mode recording: NOVA's voice also goes into the video
        src.onended = res; src.start();
      });
      if (stopped) return;
    }
  })();
  return { promise, stop: () => { stopped = true; try { src && src.stop(); } catch (_) {} }, at: () => at };
}
