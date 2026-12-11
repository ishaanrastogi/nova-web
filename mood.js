// Nova's moods. Her artwork is never changed: each mood is drawn on top of it
// with math (blush, tears, anger marks, sparkles, hearts, rain, glow) and a
// colour grade, anchored to where her face sits in each picture.
(() => {
"use strict";
const $ = id => document.getElementById(id);
const body = document.body;

const MOODS = {
  calm:    { emoji: "🙂", label: "Calm",    rate: 1.05, pitch: 1.1 },
  happy:   { emoji: "😊", label: "Happy",   rate: 1.12, pitch: 1.25 },
  flirty:  { emoji: "😘", label: "Flirty",  rate: 1.0,  pitch: 1.2 },
  seduced: { emoji: "😍", label: "Seduced", rate: 0.9,  pitch: 1.0 },
  angry:   { emoji: "😠", label: "Angry",   rate: 1.18, pitch: 0.9 },
  sad:     { emoji: "😢", label: "Sad",     rate: 0.88, pitch: 0.85 },
};
const ORDER = ["auto", "happy", "flirty", "seduced", "angry", "sad", "calm"];

// Face landmarks in each 732x1100 picture (measured from the artwork).
const FACE = {
  listen: { eyes: [[328, 227], [380, 219]], top: [355, 110] },
  think:  { eyes: [[332, 125], [375, 125]], top: [355, 55] },
  speak:  { eyes: [[333, 128], [375, 128]], top: [355, 60] },
  bye:    { eyes: [[332, 330], [388, 318]], top: [360, 200] },
};
const IW = 732, IH = 1100;

let choice = localStorage.getItem("nova-mood") || "auto";       // what the user picked
const hashMood = (location.hash.match(/mood=(\w+)/) || [])[1];   // e.g. index.html#mood=flirty
if (hashMood && (hashMood === "auto" || hashMood in { calm: 1, happy: 1, flirty: 1, seduced: 1, angry: 1, sad: 1 })) {
  choice = hashMood; localStorage.setItem("nova-mood", choice);
}
let mood = choice === "auto" ? "calm" : choice;              // what Nova shows now
let img = "listen";
let shown = mood, blend = 1;                                 // fade between moods

// ── Picker UI ───────────────────────────────────────────────────────────────
const btn = $("moodBtn"), picker = $("moodPicker");
function paint() {
  const m = MOODS[mood];
  btn.innerHTML = "<span>" + m.emoji + "</span>" + (choice === "auto" ? "Auto · " : "") + m.label;
  body.dataset.mood = mood;
  picker.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.m === choice));
}
ORDER.forEach(k => {
  const b = document.createElement("button");
  b.dataset.m = k;
  b.innerHTML = k === "auto" ? "<span>✨</span>Auto" : "<span>" + MOODS[k].emoji + "</span>" + MOODS[k].label;
  b.onclick = () => {
    choice = k; localStorage.setItem("nova-mood", k);
    if (k !== "auto") set(k);
    picker.hidden = true; paint();
  };
  picker.appendChild(b);
});
btn.onclick = e => { e.stopPropagation(); picker.hidden = !picker.hidden; const vp = $("voicePicker"); if (vp) vp.hidden = true; };
document.addEventListener("click", e => { if (!picker.hidden && !picker.contains(e.target)) picker.hidden = true; });

function set(m) {
  if (!MOODS[m] || m === mood) return;
  shown = mood; blend = 0; mood = m; paint();
  if (m === "angry") shakeUntil = performance.now() + 900;
}

// ── Drawing ─────────────────────────────────────────────────────────────────
const cv = $("fx"), g = cv.getContext("2d");
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = cv.clientWidth; H = cv.clientHeight;
  cv.width = W * DPR; cv.height = H * DPR;
}
window.addEventListener("resize", resize); resize();

// Same maths as CSS object-fit: cover; object-position: center 20%.
function toScreen([x, y]) {
  const s = Math.max(W / IW, H / IH);
  return [(W - IW * s) * 0.5 + x * s, (H - IH * s) * 0.2 + y * s, s];
}

const rnd = (a, b) => a + Math.random() * (b - a);
let parts = [], t0 = performance.now(), shakeUntil = 0, lastShake = 0;

function heart(x, y, r, color, alpha) {
  g.save(); g.globalAlpha = alpha; g.fillStyle = color; g.beginPath();
  for (let i = 0; i <= 40; i++) {               // parametric heart curve
    const t = i / 40 * Math.PI * 2;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    const px = x + hx * r / 16, py = y + hy * r / 16;
    i ? g.lineTo(px, py) : g.moveTo(px, py);
  }
  g.fill(); g.restore();
}
function star(x, y, r, alpha) {                // 4-point sparkle
  g.save(); g.globalAlpha = alpha; g.fillStyle = "#FFF3B0"; g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, rr = i % 2 ? r * 0.28 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.fill(); g.restore();
}
function blush(eye, s, strength, t) {
  const [x, y] = eye, r = 15 * s * 1.6;
  const a = strength * (0.75 + 0.25 * Math.sin(t * 2));
  const gr = g.createRadialGradient(x, y + 22 * s, 0, x, y + 22 * s, r);
  gr.addColorStop(0, "rgba(255,90,140," + a + ")"); gr.addColorStop(1, "rgba(255,90,140,0)");
  g.fillStyle = gr; g.beginPath(); g.ellipse(x, y + 22 * s, r, r * 0.6, 0, 0, 7); g.fill();
  // little anime blush lines
  g.save(); g.strokeStyle = "rgba(255,120,160," + (a * 0.9) + ")"; g.lineWidth = Math.max(1, 1.4 * s);
  for (let i = -1; i <= 1; i++) {
    g.beginPath(); g.moveTo(x + i * 6 * s - 3 * s, y + 25 * s); g.lineTo(x + i * 6 * s + 2 * s, y + 18 * s); g.stroke();
  }
  g.restore();
}
function angerMark(x, y, s, t) {               // the classic "vein" mark: four bent arcs
  const r = 13 * s * (1 + 0.12 * Math.sin(t * 9)), w = Math.max(2, 3.2 * s);
  g.save(); g.translate(x, y); g.strokeStyle = "#FF2A3A"; g.lineWidth = w; g.lineCap = "round";
  g.shadowColor = "#FF0000"; g.shadowBlur = 8;
  for (let i = 0; i < 4; i++) {
    g.save(); g.rotate(i * Math.PI / 2 + Math.PI / 4);
    g.beginPath(); g.arc(r * 1.1, r * 1.1, r * 0.75, Math.PI * 1.05, Math.PI * 1.45); g.stroke();
    g.restore();
  }
  g.restore();
}

function spawn(m, face, chat) {
  if (m === "happy" && Math.random() < (chat ? 0.1 : 0.18)) {
    const [cx, cy, s] = toScreen(face.top);
    if (chat) parts.push({ k: "star", x: rnd(0, W), y: rnd(0, H), life: 0, max: rnd(40, 80), r: rnd(4, 9) });
    else parts.push({ k: "star", x: cx + rnd(-130, 130) * s, y: cy + rnd(-20, 160) * s, life: 0, max: rnd(40, 80), r: rnd(5, 11) });
  }
  if ((m === "flirty" || m === "seduced") && Math.random() < (m === "flirty" ? 0.08 : 0.05)) {
    parts.push({ k: "heart", x: rnd(0.05, 0.95) * W, y: H + 20, vy: -rnd(0.6, 1.6), sw: rnd(0, 6), life: 0, max: rnd(260, 420), r: rnd(7, 16),
                 c: m === "flirty" ? "#FF5FA8" : "#D24BFF" });
  }
  if (m === "angry" && Math.random() < (chat ? 0.12 : 0.25)) {
    parts.push({ k: "ember", x: rnd(0, W), y: H + 5, vy: -rnd(1, 3), life: 0, max: rnd(100, 200), r: rnd(1, 2.6) });
  }
  if (m === "sad") {
    for (let i = 0; i < (chat ? 1 : 2); i++) parts.push({ k: "rain", x: rnd(-40, W), y: -20, vy: rnd(9, 14), life: 0, max: 120, len: rnd(10, 22) });
    if (!chat && Math.random() < 0.025) {
      const e = face.eyes[Math.random() < 0.5 ? 0 : 1];
      parts.push({ k: "tear", ex: e[0], ey: e[1], d: 0, life: 0, max: 110 });
    }
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const t = (now - t0) / 1000;
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.clearRect(0, 0, W, H);
  const chat = body.classList.contains("mode-chat");
  blend = Math.min(1, blend + 0.04);

  // Body language on the portrait itself (transform only, artwork untouched).
  const st = $("stage");
  let tx = 0, ty = 0, rot = 0, sc = 1;
  if (!chat) {
    if (mood === "happy")   ty = -4 * Math.abs(Math.sin(t * 3));
    if (mood === "flirty")  rot = 0.6 * Math.sin(t * 1.6);
    if (mood === "seduced") sc = 1 + 0.012 * Math.sin(t * 1.2);
    if (mood === "sad")     ty = 3 + 1.5 * Math.sin(t * 0.8);
    if (mood === "angry" && (now < shakeUntil || Math.sin(t * 0.9) > 0.985)) {
      if (now - lastShake > 30) { lastShake = now; st._sx = rnd(-4, 4); st._sy = rnd(-3, 3); }
      tx = st._sx || 0; ty = st._sy || 0;
    }
    st.style.setProperty("--mtx", tx + "px"); st.style.setProperty("--mty", ty + "px");
    st.style.setProperty("--mrot", rot + "deg"); st.style.setProperty("--msc", sc);
  } else if (mood === "angry" && now < shakeUntil) {
    const av = $("avatar"); av.style.translate = rnd(-2, 2) + "px " + rnd(-2, 2) + "px";
  } else $("avatar").style.translate = "";
  const face = FACE[img] || FACE.listen;
  const s = toScreen(face.top)[2];
  const eyes = face.eyes.map(e => toScreen(e));
  const fade = chat ? 0 : blend;          // in Chat her face is behind the messages, so only the ambience shows

  // Face expressions
  if (mood === "happy")   eyes.forEach(e => blush(e, s, 0.28 * fade, t));
  if (mood === "flirty")  eyes.forEach(e => blush(e, s, 0.45 * fade, t));
  if (mood === "seduced") {
    eyes.forEach(e => blush(e, s, 0.6 * fade, t));
    eyes.forEach((e, i) => heart(e[0], e[1] - 2 * s, (7 + 1.5 * Math.sin(t * 4 + i)) * s, "#FF4FA0", 0.38 * fade));
  }
  if (mood === "angry") {
    const [hx, hy] = toScreen([face.top[0] + 48, face.top[1] + 40]);
    angerMark(hx, hy, s, t);
    // furrowed-brow shadow
    eyes.forEach(([x, y], i) => {
      g.save(); g.strokeStyle = "rgba(120,0,20," + (0.55 * fade) + ")"; g.lineWidth = 3 * s; g.lineCap = "round";
      g.beginPath(); const d = i ? -1 : 1;
      g.moveTo(x - 12 * s * d, y - 17 * s); g.lineTo(x + 10 * s * d, y - 11 * s); g.stroke(); g.restore();
    });
  }
  if (mood === "sad") {
    eyes.forEach(([x, y]) => {           // glassy eyes
      const gr = g.createRadialGradient(x, y + 4 * s, 0, x, y + 4 * s, 12 * s);
      gr.addColorStop(0, "rgba(160,210,255," + 0.35 * fade + ")"); gr.addColorStop(1, "rgba(160,210,255,0)");
      g.fillStyle = gr; g.beginPath(); g.arc(x, y + 4 * s, 12 * s, 0, 7); g.fill();
    });
  }

  spawn(mood, face, chat);
  parts = parts.filter(p => {
    p.life++;
    const k = 1 - p.life / p.max;
    if (k <= 0) return false;
    if (p.k === "star") {
      const a = Math.sin(Math.PI * p.life / p.max);
      star(p.x, p.y, p.r * a, a);
    } else if (p.k === "heart") {
      p.y += p.vy; const x = p.x + Math.sin(p.life / 30 + p.sw) * 14;
      heart(x, p.y, p.r, p.c, Math.min(1, k * 1.5) * 0.75);
      if (p.y < -30) return false;
    } else if (p.k === "ember") {
      p.y += p.vy; p.x += Math.sin(p.life / 9) * 0.6;
      g.fillStyle = "rgba(255," + (80 + 80 * k | 0) + ",40," + k + ")"; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fill();
    } else if (p.k === "rain") {
      p.y += p.vy; p.x += 1.5;
      g.strokeStyle = "rgba(170,200,255,0.35)"; g.lineWidth = 1;
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - 1.5, p.y - p.len); g.stroke();
      if (p.y > H + 30) return false;
    } else if (p.k === "tear") {
      const [x, y] = toScreen([p.ex, p.ey]);
      p.d += 0.5 + p.life * 0.02;            // speeds up as it rolls down
      const ty = y + 8 * s + p.d * s, r = 3.2 * s;
      g.fillStyle = "rgba(190,225,255," + (0.85 * k) + ")";
      g.beginPath(); g.moveTo(x, ty - r * 2.2);
      g.quadraticCurveTo(x + r, ty - r * 0.3, x, ty + r); g.quadraticCurveTo(x - r, ty - r * 0.3, x, ty - r * 2.2); g.fill();
    }
    return true;
  });
}
requestAnimationFrame(frame);
paint();

window.NovaMood = {
  MOODS,
  requested: () => choice,                    // "auto" or a fixed mood
  fromReply(tag) { if (choice === "auto" && tag && MOODS[tag]) set(tag); },
  setImage(name) { img = name; },
  voice: () => MOODS[mood],
  current: () => mood,
};
})();
