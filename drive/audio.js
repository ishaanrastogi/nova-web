// Audio management: one output channel for NOVA, with priorities, interruption and cooldowns.
// Priorities: 4 safety/hazard · 3 navigation · 2 driving reaction · 1 conversation · 0 ambient remark
import { set } from "./state.js?v=3.0.4-20261226233620";

let ctx = null, current = null;          // current = { prio, source, id, done }
const queue = [];                        // waiting utterances: { prio, id, play(): Promise, cancel() }
const lastByCat = new Map();
let lastEnd = 0;
export const COOLDOWN = { hazard: 4000, nav: 0, reaction: 9000, chat: 0, remark: 45000, status: 0 };
const MIN_GAP = 700;                     // breathing room between separate utterances

export function unlock() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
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

async function pump() {
  if (current || !queue.length) return;
  const wait = MIN_GAP - (Date.now() - lastEnd);
  if (wait > 0) { setTimeout(pump, wait); return; }
  const item = queue.shift();
  const h = item.run(unlock());
  current = { prio: item.prio, stop: h.stop };
  set("voice.speaking", true);
  try { await h.promise; } catch (_) {}
  if (current && current.stop === h.stop) { current = null; set("voice.speaking", false); }
  lastEnd = Date.now();
  pump();
}

// Play a list of AudioBuffer promises back to back (chunks of one utterance), stoppable.
export function playChunks(bufferPromises) {
  let stopped = false, src = null;
  const promise = (async () => {
    for (const p of bufferPromises) {
      const buf = await p; if (stopped || !buf) return;
      await new Promise(res => {
        src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination);
        if (tapNode) src.connect(tapNode);                 // Calm Mode recording: NOVA's voice also goes into the video
        src.onended = res; src.start();
      });
      if (stopped) return;
    }
  })();
  return { promise, stop: () => { stopped = true; try { src && src.stop(); } catch (_) {} } };
}
