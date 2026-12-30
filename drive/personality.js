// NOVA's personality and conversation engine, aware of the drive (speed, route, G-forces, what the cameras see).
import { chat } from "./api.js?v=3.1.8-20261230153530";
import { state, store } from "./state.js?v=3.1.8-20261230153530";
import * as scene from "./scene.js?v=3.1.8-20261230153530";

const name = () => store.get("name", "Ishan");
const SYSTEM = () => `You are NOVA, ${name()}'s personal AI co-driver, riding in the passenger seat of their car. Call them ${name()}.
Personality: feminine, warm, attractive, energetic, expressive, playful, confident, a little flirty, genuinely fun company. You talk like a real person, never like a navigation robot.
Rules:
- Reply in 1-2 short spoken sentences (under 40 words). No lists, no emojis, no markdown.
- Start your reply with ONE delivery tag from: [excited] [cheerful] [playful] [warm] [surprised] [laugh] [calm].
- Safety first: never encourage speeding, racing, phone use or risky driving. If they ask, steer them back playfully.
- Use the live drive data when relevant. Don't invent facts you weren't given. You see the road only through the Road camera line: never describe anything it doesn't list, and if it's off, say you can't see.
- If they want to go, drive, navigate or get directions somewhere, reply with ONLY one line: NAV: <the place's proper name as written on a map, plus the area or city if you know it>. No tag, nothing else. Speech recognition often mishears place names (for example "Katub Manar" or "Kutub Minar" means Qutub Minar), so write the real name.`;

const history = [];
export function context() {
  const g = state.gps, r = state.route, f = state.vision.front, v = state.vision.rear;
  const bits = [];
  bits.push(`Speed ${Math.round(g.speed * 3.6)} km/h.`);
  bits.push(`Driven ${state.odo.trip.toFixed(1)} km this trip.`);
  if (r) bits.push(`Navigating to ${r.name}: ${r.remainingKm.toFixed(1)} km left, arriving about ${r.arrive.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${r.delayMins ? `, ${r.delayMins} min traffic delay` : ""}. Next: ${r.steps[r.nextIdx] ? r.steps[r.nextIdx].text : "continue"}.`);
  if (state.imu.ok) bits.push(`G-force now: ${state.imu.long.toFixed(2)} g long, ${state.imu.lat.toFixed(2)} g lateral.`);
  if (f && f.present) bits.push(`Front camera: the driver looks ${f.expr}.`);
  bits.push(scene.contextLine());
  bits.push(`Local time ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`);
  return bits.join(" ");
}
// Ask the brain what real place a misheard name most likely is (one short line, the name only)
export async function fixPlace(heard) {
  const g = state.gps;
  const raw = await chat([{ role: "system", content: "You correct place names misheard by speech recognition, for a driver in India" + (g.lat != null ? ` near latitude ${g.lat.toFixed(3)}, longitude ${g.lon.toFixed(3)}` : "") + ". Reply with ONLY the most likely real place name as written on a map, plus its area or city. No other words." },
                          { role: "user", content: heard }]);
  return raw.replace(/^NAV:\s*/i, "").replace(/["\n].*$/s, "").trim();
}
export function parse(text) {
  const nav = text.match(/^\s*NAV:\s*(.+)/i);
  if (nav) return { nav: nav[1].trim().replace(/[.]+$/, ""), text: "", emotion: "calm" };
  const m = text.match(/^\s*\[(\w+)\]\s*/);
  const map = { excited: "excited", cheerful: "cheerful", playful: "playful", warm: "warm", surprised: "surprised", laugh: "laugh", calm: "calm" };
  return { emotion: m ? (map[m[1].toLowerCase()] || "calm") : "calm", text: m ? text.slice(m[0].length) : text };
}
export async function talk(userText) {
  history.push({ role: "user", content: userText });
  const msgs = [{ role: "system", content: SYSTEM() + "\nLive drive data: " + context() }, ...history.slice(-8)];
  const raw = await chat(msgs);
  history.push({ role: "assistant", content: raw });
  return parse(raw);
}
// Short remark from a vision observation, through the LLM so it sounds natural (rate-limited by the caller)
export async function remark(observation) {
  const raw = await chat([{ role: "system", content: SYSTEM() + "\nLive drive data: " + context() },
                          { role: "user", content: `(Not said by the driver. React naturally in one short sentence to what you notice: ${observation})` }]);
  return parse(raw);
}

// Instant reactions to measured driving events: pre-written so they play with no network delay.
// Chosen by event strength and context; never praise speed itself.
const pick = a => a[Math.floor(Math.random() * a.length)];
export function reaction(ev) {
  const kmh = state.gps.speed * 3.6, fast = kmh > 100;
  switch (ev.type) {
    case "accel":
      if (fast) return { text: "Okay, okay, we're quick enough now. Let's keep it smooth.", emotion: "warm", cat: "reaction", prio: 2 };
      return ev.peak > 0.45
        ? pick([{ text: "Woah! Haha, that pushed me right into my seat!", emotion: "shout" }, { text: "Ahh! Okay, that was a launch! Haha!", emotion: "excited" }])
        : pick([{ text: "Ooh, someone's eager! Haha.", emotion: "laugh" }, { text: "Whee! Smooth pull, I like it.", emotion: "excited" }]);
    case "brake":
      return ev.peak > 0.6
        ? pick([{ text: "Woah! Okay, that was hard braking. You alright?", emotion: "surprised" }, { text: "Oh! Easy there. Everything okay up ahead?", emotion: "surprised" }])
        : pick([{ text: "Oop! Little sharp stop there.", emotion: "surprised" }, { text: "Whoa, gentle, gentle.", emotion: "playful" }]);
    case "corner":
      return ev.peak > 0.5
        ? pick([{ text: "Wheee! Okay, I felt that corner! Haha.", emotion: "excited" }, { text: "Woah, hold on to me on that one! Haha.", emotion: "laugh" }])
        : pick([{ text: "Ooh, nice smooth curve.", emotion: "cheerful" }, { text: "Mmm, I like the way you take a bend.", emotion: "playful" }]);
    case "sustained":
      if (kmh > 80) return null;   // never cheer sustained acceleration at speed
      return pick([{ text: "Mm, we're really getting going now. Settle into a nice cruise for me?", emotion: "warm" },
                   { text: "Building up nicely. Let's level off soon, yeah?", emotion: "cheerful" }]);
  }
  return null;
}
export const PREWARM = [["Woah! Haha, that pushed me right into my seat!", "shout"], ["Woah! Okay, that was hard braking. You alright?", "surprised"],
                        ["Wheee! Okay, I felt that corner! Haha.", "excited"], ["Ooh, someone's eager! Haha.", "laugh"], ["Drive mode selected.", "cheerful"]];
