// Guide view: the road camera full screen with a live path + arrows drawn on the lane markings it detects,
// the next navigation turn, and Guided Overtaking. Everything is drawn in the app's blue only.
// Guided Overtaking is information for the driver, who makes every decision: it shows the passing lane, a path
// into it, and gaps between vehicles ahead that look long enough for a 2 m × 5 m car (plus margin), and it speaks
// up about reasons to wait. It never says "go" or "safe": a phone camera can't see blind spots or judge oncoming speed.
import * as lanes from "./lanes.js?v=3.1.0-20261228200453";
import { state, store } from "./state.js?v=3.1.0-20261228200453";

const VEH = new Set(["car", "truck", "bus", "motorcycle", "bicycle"]);
// Hard-coded car size (Ishaan's car and his friend's): 2 m wide, 5 m long.
export const CAR = { width: 2, length: 5 };
const MARGIN = 2;                      // metres kept clear in front of and behind the car when judging a gap
const NEED = CAR.length + 2 * MARGIN;  // 9 m of road between two vehicles
const REAL_W = { car: 1.8, truck: 2.5, bus: 2.55, motorcycle: 0.8, bicycle: 0.6 }, REAL_L = { car: 4.5, truck: 9, bus: 11, motorcycle: 2, bicycle: 1.8 };
const HFOV = 68 * Math.PI / 180;       // typical phone main camera; distances are estimates (roughly ±30%)
// distance to a vehicle from how wide it looks
const distM = (o, vw) => { const f = (vw / 2) / Math.tan(HFOV / 2), px = o.box[2] * vw; return px > 4 ? (REAL_W[o.label] || 1.8) * f / px : Infinity; };
let video = null, canvas = null, g = null, timer = null, phase = 0, last = null;
let over = null, lastGaps = [];
export const gaps = () => lastGaps;                       // { until, reasons: [], said: Set }
const listeners = new Set();
export const onGuide = fn => listeners.add(fn);
const emit = (type, data) => listeners.forEach(fn => fn({ type, ...data }));
export const active = () => !!timer;
export const overtaking = () => !!over;
// Which side traffic keeps to decides which lane you pass in (India: keep left, overtake on the right)
export const keepSide = () => store.get("drive-side", "left");

export function start(stream, videoEl, canvasEl) {
  video = videoEl; canvas = canvasEl; g = canvas.getContext("2d");
  if (video.srcObject !== stream) { video.srcObject = stream; video.play().catch(() => {}); }
  clearInterval(timer); timer = setInterval(frame, 100);
}
export function stop() { clearInterval(timer); timer = null; over = null; if (g) g.clearRect(0, 0, canvas.width, canvas.height); if (video) video.srcObject = null; }

export function startOvertake() {
  over = { until: Date.now() + 15000, reasons: [], said: new Set(), first: true };
  emit("overtake", { on: true });
}
export function stopOvertake() { over = null; emit("overtake", { on: false }); }

// ── Reasons not to overtake, from what the phone can actually measure ──
function reasonsNotTo(L) {
  const r = [], kmh = (state.gps.speed || 0) * 3.6, keepLeft = keepSide() === "left";
  const div = L.ok ? (keepLeft ? L.right : L.left) : null, divPaint = L.ok ? (keepLeft ? L.rightPaint : L.leftPaint) : null;
  if (!L.ok) r.push({ k: "nolanes", t: "Lane markings not clear", say: "I can't see the lane markings, so I can't check this one." });
  else if (divPaint && divPaint.kind === "solid") r.push({ k: "solid", t: "Solid line: no overtaking", say: "Solid line here. No overtaking." });
  const rear = state.vision && state.vision.rear, fresh = rear && performance.now() - rear.t < 1500;
  if (!fresh) r.push({ k: "novision", t: "Road camera recognition not running", say: "My road recognition isn't running yet." });
  else {
    const objs = rear.objs.filter(o => VEH.has(o.label));
    if (div) {
      const inOther = objs.filter(o => {
        const yb = o.box[1] + o.box[3], xb = o.box[0] + o.box[2] / 2, xd = lanes.xAt(div, yb, L.h, L.w);
        return keepLeft ? xb > xd : xb < xd;
      });
      if (inOther.length) {
        const big = inOther.sort((a, b) => b.area - a.area)[0];
        const k = "other:" + Math.round(big.cx * 10);
        const grow = last && last.otherArea ? (big.area - last.otherArea) : 0;
        r.push(grow > 0.004 ? { k: "closing", t: "Vehicle in the passing lane, getting closer", say: "Vehicle coming in the passing lane. Wait." }
                            : { k: "inlane", t: "Vehicle in the passing lane", say: "There's a vehicle in the passing lane." });
        last = { otherArea: big.area };
      } else last = null;
    }
    const lead = objs.filter(o => o.ahead).sort((a, b) => b.area - a.area)[0];
    if (lead && lead.area > 0.18) r.push({ k: "close", t: "Too close to the vehicle ahead", say: "Drop back a little first, we're too close to pass." });
  }
  if (kmh > 100) r.push({ k: "fast", t: "Already above 100 km/h", say: "We're already over a hundred. Let's not." });
  if (state.imu.ok && Math.abs(state.imu.yaw || 0) > 8) r.push({ k: "bend", t: "You're in a bend", say: "We're in a bend. Wait for a straight." });
  const rt = state.route;
  if (rt && rt.nextMeters != null && rt.nextMeters < 300) r.push({ k: "turn", t: `Turn coming up in ${Math.round(rt.nextMeters / 10) * 10} m`, say: "Our turn is coming up." });
  return r;
}

// Gaps between vehicles in our lane, from estimated distances. Only gaps of at least NEED metres are returned.
function findGaps(L, xl, xr, vw) {
  const rear = state.vision && state.vision.rear; if (!rear || performance.now() - rear.t > 1500) return [];
  const inLane = rear.objs.filter(o => VEH.has(o.label)).map(o => {
    const yb = (o.box[1] + o.box[3]) * L.h, xc = (o.box[0] + o.box[2] / 2) * L.w;
    return { o, yb, yt: o.box[1] * L.h, xc, d: distM(o, vw) };
  }).filter(v => v.yb > L.vanishY && v.xc > xl(v.yb) && v.xc < xr(v.yb) && isFinite(v.d)).sort((a, b) => a.d - b.d);
  const out = [];
  for (let i = 0; i + 1 < inLane.length && out.length < 3; i++) {
    const near = inLane[i], far = inLane[i + 1];
    const m = far.d - near.d - (REAL_L[near.o.label] || 4.5);      // road between the near vehicle's front and the far one's back
    if (m >= NEED) out.push({ m, yNear: Math.min(near.yt, near.yb - 2), yFar: far.yb });
  }
  return out.filter(gp => gp.yNear > gp.yFar + 2);
}

// ── Drawing ──
function frame() {
  if (!video || video.readyState < 2) return;
  const cw = canvas.clientWidth * devicePixelRatio, ch = canvas.clientHeight * devicePixelRatio;
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  g.clearRect(0, 0, cw, ch);
  const L = lanes.analyse(video); if (!L) return;
  // object-fit: cover mapping from analysis pixels to screen pixels
  const vw = video.videoWidth, vh = video.videoHeight, s = Math.max(cw / vw, ch / vh), ox = (cw - vw * s) / 2, oy = (ch - vh * s) / 2;
  const P = (x, y) => [ox + (x / L.w) * vw * s, oy + (y / L.h) * vh * s];
  const kmh = (state.gps.speed || 0) * 3.6;
  phase = (phase + 0.02 + kmh / 3000) % 1;
  const D = devicePixelRatio;

  let reasons = null;
  if (over) {
    if (Date.now() > over.until) stopOvertake();
    else {
      reasons = reasonsNotTo(L); over.reasons = reasons;
      const x = reasons.find(x => !over.said.has(x.k));          // one spoken warning at a time, at most every 2.5 s
      if (x && Date.now() - (over.lastSay || 0) > 2500) { over.said.add(x.k); over.lastSay = Date.now(); over.first = false; emit("say", { text: x.say, urgent: ["closing", "solid", "close"].includes(x.k) }); }
      if (over.first) { over.first = false; if (!reasons.length) emit("say", { text: "Nothing flagged from the camera. Mirrors and blind spot are on you.", urgent: false }); }
    }
  }

  if (L.ok) {
    const yTop = L.vanishY + (L.h - L.vanishY) * 0.22, yBot = L.h;
    const xl = y => L.left.a * y + L.left.b, xr = y => L.right.a * y + L.right.b;
    // our lane: soft glowing carpet
    g.beginPath();
    [[xl(yBot), yBot], [xl(yTop), yTop], [xr(yTop), yTop], [xr(yBot), yBot]].forEach(([x, y], i) => { const [X, Y] = P(x, y); i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
    g.closePath();
    const [, gy0] = P(0, yTop), [, gy1] = P(0, yBot);
    const grad = g.createLinearGradient(0, gy0, 0, gy1);
    grad.addColorStop(0, "rgba(91,216,255,0)"); grad.addColorStop(1, over ? "rgba(91,216,255,.10)" : "rgba(91,216,255,.24)");
    g.fillStyle = grad; g.fill();
    // lane edges
    g.lineWidth = 4 * D; g.lineCap = "round";
    [[xl, L.leftPaint], [xr, L.rightPaint]].forEach(([f, p]) => {
      const [x0, y0] = P(f(yBot), yBot), [x1, y1] = P(f(yTop), yTop);
      const lg = g.createLinearGradient(x0, y0, x1, y1); lg.addColorStop(0, "rgba(91,216,255,.85)"); lg.addColorStop(1, "rgba(91,216,255,0)");
      g.strokeStyle = lg; if (p && p.kind === "dashed") g.setLineDash([14 * D, 12 * D]); else g.setLineDash([]);
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]);
    });
    // chevrons flowing forward along the lane centre
    if (!over) for (let i = 0; i < 6; i++) {
      const t = ((i + phase) / 6);                           // 0 = near, 1 = far
      const y = yBot - (yBot - yTop) * (1 - Math.pow(1 - t, 1.6));
      const c = (xl(y) + xr(y)) / 2, half = (xr(y) - xl(y)) * 0.16, hgt = half * 0.55;
      const [ax, ay] = P(c, y - hgt), [lx, ly] = P(c - half, y + hgt * 0.4), [rx, ry] = P(c + half, y + hgt * 0.4), [mx, my] = P(c, y);
      g.beginPath(); g.moveTo(lx, ly); g.lineTo(ax, ay); g.lineTo(rx, ry); g.lineTo(mx, my); g.closePath();
      g.fillStyle = `rgba(91,216,255,${(0.85 * (1 - t)).toFixed(2)})`; g.shadowColor = "#5BD8FF"; g.shadowBlur = 12 * D; g.fill(); g.shadowBlur = 0;
    }
    // Guided Overtaking: passing lane outlined in blue, a path into it, and gaps that fit the car marked in blue
    if (over) {
      const keepLeft = keepSide() === "left", a = keepLeft ? L.right : L.left, b = keepLeft ? L.left : L.right;
      const o = { a: 2 * a.a - b.a, b: 2 * a.b - b.b }, xo = y => o.a * y + o.b, xa = y => a.a * y + a.b;
      g.beginPath();
      [[xa(yBot), yBot], [xa(yTop), yTop], [xo(yTop), yTop], [xo(yBot), yBot]].forEach(([x, y], i) => { const [X, Y] = P(x, y); i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
      g.closePath();
      const og = g.createLinearGradient(0, gy0, 0, gy1); og.addColorStop(0, "rgba(91,216,255,0)"); og.addColorStop(1, "rgba(91,216,255,.34)");
      g.fillStyle = og; g.fill();
      // gaps between vehicles in our lane, nearest first
      const gaps = findGaps(L, xl, xr, vw); lastGaps = gaps;
      g.font = `700 ${13 * D}px -apple-system, Roboto, sans-serif`; g.textAlign = "center";
      gaps.forEach(gp => {
        g.beginPath();
        [[xl(gp.yNear), gp.yNear], [xl(gp.yFar), gp.yFar], [xr(gp.yFar), gp.yFar], [xr(gp.yNear), gp.yNear]].forEach(([x, y], i) => { const [X, Y] = P(x, y); i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
        g.closePath(); g.fillStyle = "rgba(91,216,255,.28)"; g.fill();
        g.lineWidth = 2 * D; g.setLineDash([8 * D, 6 * D]); g.strokeStyle = "#5BD8FF"; g.stroke(); g.setLineDash([]);
        const ym = (gp.yNear + gp.yFar) / 2, [tx, ty] = P((xl(ym) + xr(ym)) / 2, ym);
        g.fillStyle = "#fff"; g.fillText(`~${Math.round(gp.m)} m`, tx, ty + 5 * D);
      });
      g.textAlign = "left";
      // path: out into the passing lane, up it, and back into the first gap (if any). Not drawn across a solid line.
      if (!(reasons || []).some(x => x.k === "solid")) {
      const cOur = y => (xl(y) + xr(y)) / 2, cPass = y => (xa(y) + xo(y)) / 2, at = f => yBot - (yBot - yTop) * f;
      const g0 = gaps[0];
      // drawn in the upper part of the lane: near the car the passing lane is usually outside the camera's view
      const pts = [P(cOur(at(0.3)), at(0.3)), P(cOur(at(0.58)), at(0.58)), P(cPass(at(0.6)), at(0.6))];
      const end = g0 ? P(cOur(g0.yNear + (g0.yFar - g0.yNear) * 0.4), g0.yNear + (g0.yFar - g0.yNear) * 0.4) : P(cPass(at(0.86)), at(0.86));
      g.lineWidth = 9 * D; g.lineCap = "round"; g.strokeStyle = "rgba(91,216,255,.95)"; g.shadowColor = "#5BD8FF"; g.shadowBlur = 16 * D;
      g.beginPath(); g.moveTo(...pts[0]); g.bezierCurveTo(...pts[1], ...pts[2], ...end); g.stroke();
      const ang = Math.atan2(end[1] - pts[2][1], end[0] - pts[2][0]), hd = 18 * D;
      g.beginPath(); g.moveTo(end[0] + Math.cos(ang) * hd, end[1] + Math.sin(ang) * hd);
      g.lineTo(end[0] + Math.cos(ang + 2.4) * hd, end[1] + Math.sin(ang + 2.4) * hd); g.lineTo(end[0] + Math.cos(ang - 2.4) * hd, end[1] + Math.sin(ang - 2.4) * hd);
      g.closePath(); g.fillStyle = "#5BD8FF"; g.fill(); g.shadowBlur = 0;
      }
    }
    // next navigation turn, painted at the far end of the lane
    const rt = state.route, step = rt && rt.steps && rt.steps[rt.nextIdx];
    if (step && rt.nextMeters != null && rt.nextMeters < 400 && /\b(left|right)\b/i.test(step.text) && !over) {
      const dir = /\bleft\b/i.test(step.text) ? -1 : 1, y = yTop + (yBot - yTop) * 0.18, c = (xl(y) + xr(y)) / 2, w = (xr(y) - xl(y));
      const [sx, sy] = P(c, y + w * 0.35), [kx, ky] = P(c, y), [ex, ey] = P(c + dir * w * 0.55, y);
      g.lineWidth = 10 * D; g.strokeStyle = "#5BD8FF"; g.shadowColor = "#5BD8FF"; g.shadowBlur = 16 * D;
      g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(kx, ky, ex, ey); g.stroke();
      const hd = 16 * D; g.beginPath(); g.moveTo(ex + dir * hd, ey); g.lineTo(ex - dir * hd * 0.2, ey - hd); g.lineTo(ex - dir * hd * 0.2, ey + hd); g.closePath(); g.fillStyle = "#5BD8FF"; g.fill(); g.shadowBlur = 0;
    }
  }
  if (!over) lastGaps = [];
  emit("frame", { gaps: over ? lastGaps.length : 0, lanes: { ok: L.ok, conf: L.conf, leftPaint: L.leftPaint, rightPaint: L.rightPaint }, reasons: over ? (reasons || []) : null, until: over ? over.until : 0 });
}
