// "What do you see, NOVA?": a plain description of the road ahead, built only from what the road camera's detector
// actually found (no guessing). NOVA's brain (GPT-OSS 20B) reads text, not pictures, so this is what she "sees".
import { state } from "./state.js?v=3.1.9-20261230154351";

const NAMES = { car: ["car", "cars"], truck: ["truck or auto", "trucks or autos"], bus: ["bus", "buses"], motorcycle: ["bike", "bikes"],
                bicycle: ["cycle", "cycles"], person: ["person", "people"], dog: ["dog", "dogs"], cow: ["cow", "cows"], horse: ["horse", "horses"],
                cat: ["cat", "cats"], sheep: ["sheep", "sheep"] };
const WIDTH = { car: 1.8, truck: 2.0, bus: 2.5, motorcycle: 0.8, bicycle: 0.6 };      // metres, for a rough distance
const SPAN = 2 * Math.tan(34 * Math.PI / 180);                                        // ~68° wide phone camera
const side = cx => cx < 0.38 ? "left" : cx > 0.62 ? "right" : "ahead";
const dist = o => WIDTH[o.label] && o.box[2] > 0.01 ? WIDTH[o.label] / (o.box[2] * SPAN) : null;
const num = n => ["no", "one", "two", "three", "four", "five", "six"][n] || String(n);
const list = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];

// extra: { lanes } from the lane guide when it's open
export function facts(extra = {}) {
  if (state.cams.rear !== "open") return { off: true };
  const r = state.vision.rear;
  if (!r || performance.now() - r.t > 4000) return { warming: true };
  const objs = r.objs.filter(o => NAMES[o.label]);
  const groups = {};
  objs.forEach(o => { const k = o.label, s = side(o.cx); (groups[k] = groups[k] || { left: 0, ahead: 0, right: 0, n: 0 }); groups[k][s]++; groups[k].n++; });
  const lead = objs.filter(o => WIDTH[o.label] && side(o.cx) === "ahead").sort((a, b) => b.area - a.area)[0];
  return { groups, lead: lead ? { label: lead.label, m: dist(lead) } : null, light: r.light, stop: objs.some(o => o.label === "stop sign") || r.objs.some(o => o.label === "stop sign"),
           people: r.hazards.filter(h => h.kind === "pedestrian"), lanes: extra.lanes || null };
}

// One or two spoken sentences
export function describe(extra) {
  const f = facts(extra);
  if (f.off) return "My road camera's off, so I can't see the road. Open Road cam and ask me again.";
  if (f.warming) return "Give me a second, my road camera's still waking up. Ask me again.";
  const parts = [];
  Object.entries(f.groups).sort((a, b) => b[1].n - a[1].n).forEach(([k, g]) => {
    const where = ["ahead", "left", "right"].filter(s => g[s]).map(s => s === "ahead" ? "ahead" : "on the " + s);
    parts.push(`${num(g.n)} ${NAMES[k][g.n === 1 ? 0 : 1]} ${list(where)}`);
  });
  let s = parts.length ? "I can see " + list(parts.slice(0, 4)) + "." : "I'm not picking up any vehicles, people or animals right now, but I can miss things, so keep your eyes out.";
  if (f.lead && f.lead.m) s += ` The ${NAMES[f.lead.label][0]} right in front is roughly ${Math.max(2, Math.round(f.lead.m / 5) * 5)} metres away.`;
  if (f.light) s += ` The traffic light looks ${f.light}` + (state.countdown && state.countdown.col === f.light ? `, about ${state.countdown.secs} seconds left on the timer.` : ".");
  if (f.stop) s += " There's a stop sign.";
  if (f.lanes && f.lanes.ok) s += ` Lane lines: ${f.lanes.leftPaint || "unclear"} on the left, ${f.lanes.rightPaint || "unclear"} on the right.`;
  return s;
}

// For NOVA's brain: the same facts as one line of context (so free-form questions can't invent things)
export function contextLine(extra) {
  const f = facts(extra);
  if (f.off) return "Road camera: off (you can't see the road; say so if asked).";
  if (f.warming) return "Road camera: starting.";
  return "Road camera (only these were detected, mention nothing else): " + describe(extra).replace(/^I can see /, "");
}
