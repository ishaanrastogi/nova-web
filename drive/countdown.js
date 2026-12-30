// Signal countdown timers (the red/green LED numbers next to most Gurgaon signals), read on the phone.
// No OCR model: the digits are seven-segment LEDs, so we find lit blobs near the detected light and check which
// of the seven segments are on. A reading is only trusted when it counts down by one each second for 3+ readings,
// so a misread number can't trigger anything.
const cv = document.createElement("canvas"), cg = cv.getContext("2d", { willReadFrequently: true });
const SEG = { "1111110": 0, "0110000": 1, "1101101": 2, "1111001": 3, "0110011": 4, "1011011": 5, "1011111": 6, "1110000": 7, "1110010": 7,
              "1111111": 8, "1111011": 9, "0011111": 6, "1110011": 9 };

// lit LED pixel of the given colour
function lit(r, g, b, col) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx < 140 || mx - mn < 55) return false;
  return col === "red" ? r > 160 && g < 0.62 * r && b < 0.7 * r
       : col === "green" ? g > 140 && g > r * 1.15
       : r > 170 && g > 110 && b < 0.6 * g;          // amber
}

// mask → connected blobs (4-neighbour), after joining LED gaps with a 1px dilation
function blobs(mask, W, H) {
  const d = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (mask[i] || mask[i - 1] || mask[i + 1] || mask[i - W] || mask[i + W]) d[i] = 1;
  }
  const seen = new Uint8Array(W * H), out = [];
  for (let i = 0; i < W * H; i++) {
    if (!d[i] || seen[i]) continue;
    let x0 = W, y0 = H, x1 = 0, y1 = 0, n = 0; const st = [i]; seen[i] = 1;
    while (st.length) {
      const j = st.pop(), x = j % W, y = (j / W) | 0; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const k of [j - 1, j + 1, j - W, j + W]) if (k >= 0 && k < W * H && d[k] && !seen[k]) { seen[k] = 1; st.push(k); }
    }
    out.push({ x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, n });
  }
  return out;
}

function digit(mask, W, b) {
  const asp = b.w / b.h;
  if (asp < 0.34) return 1;
  const on = (fx, fy) => {                          // share of lit pixels in a small window around (fx, fy)
    const cx = b.x0 + fx * (b.w - 1), cy = b.y0 + fy * (b.h - 1), rx = Math.max(1, b.w * 0.12), ry = Math.max(1, b.h * 0.07);
    let n = 0, t = 0;
    for (let y = Math.round(cy - ry); y <= Math.round(cy + ry); y++) for (let x = Math.round(cx - rx); x <= Math.round(cx + rx); x++) { t++; if (mask[y * W + x]) n++; }
    return n / t > 0.3 ? "1" : "0";
  };
  const key = on(0.5, 0.06) + on(0.9, 0.28) + on(0.9, 0.72) + on(0.5, 0.94) + on(0.1, 0.72) + on(0.1, 0.28) + on(0.5, 0.5);
  return SEG[key] ?? null;
}

// video: the camera <video>; light: { box:[x,y,w,h] normalised } from the detector (or null: search the upper middle)
// returns { n, col } or null
export function read(video, light, col) {
  const VW = video.videoWidth, VH = video.videoHeight; if (!VW) return null;
  let rx, ry, rw, rh;
  if (light) {                                       // countdowns sit beside, above or below the signal head
    const [x, y, w, h] = light.box;
    rx = x - 2.2 * w; ry = y - 0.8 * h; rw = 5.4 * w; rh = 2.8 * h;
  } else { rx = 0.2; ry = 0.05; rw = 0.6; rh = 0.45; }
  rx = Math.max(0, rx); ry = Math.max(0, ry); rw = Math.min(1 - rx, rw); rh = Math.min(1 - ry, rh);
  const sw = rw * VW, sh = rh * VH; if (sw < 16 || sh < 16) return null;
  const W = Math.min(240, Math.round(sw * Math.min(3, 120 / Math.max(1, sh)))), H = Math.round(W * sh / sw);
  cv.width = W; cv.height = H; cg.drawImage(video, rx * VW, ry * VH, sw, sh, 0, 0, W, H);
  const px = cg.getImageData(0, 0, W, H).data;
  let best = null;
  for (const c of col ? [col] : ["red", "green"]) {
    const mask = new Uint8Array(W * H);
    for (let i = 0, j = 0; i < px.length; i += 4, j++) mask[j] = lit(px[i], px[i + 1], px[i + 2], c) ? 1 : 0;
    // digit-shaped blobs: taller than wide, at least 9px tall, not the round lamp
    const bl = blobs(mask, W, H).filter(b => b.h >= 9 && b.w / b.h < 0.85 && b.w / b.h > 0.1 && b.n > b.h * 1.2);
    // group into a number: 1–2 blobs of similar height, side by side on one line
    bl.sort((a, b) => a.x0 - b.x0);
    for (let i = 0; i < bl.length; i++) {
      const grp = [bl[i]];
      for (let j = i + 1; j < bl.length && grp.length < 2; j++) {
        const p = grp[grp.length - 1], q = bl[j];
        if (Math.abs(q.h - p.h) < p.h * 0.25 && Math.abs(q.y0 - p.y0) < p.h * 0.2 && q.x0 - p.x1 < p.h * 0.6) grp.push(q);
      }
      const ds = grp.map(b => digit(mask, W, b));
      if (ds.some(d => d == null)) continue;
      const n = +ds.join("");
      const h = Math.max(...grp.map(b => b.h));
      if (!best || grp.length > best.len || (grp.length === best.len && h > best.h)) best = { n, col: c, h, len: grp.length };
    }
  }
  return best && best.n > 0 && best.n < 200 ? { n: best.n, col: best.col } : null;
}

// Trust only a steady count-down: readings ~1 s apart dropping by ~1 each
let hist = [];
export function track(r, now) {
  hist = hist.filter(h => now - h.t < 8000);
  if (!r) return null;
  hist.push({ ...r, t: now });
  const same = hist.filter(h => h.col === r.col);
  if (same.length < 3) return null;
  // fit: value + elapsed seconds should stay constant (± 1)
  const k = same.map(h => h.n + (h.t - same[0].t) / 1000), m = k[k.length - 1];
  const good = k.filter(v => Math.abs(v - m) <= 1.2).length;
  const span = (same[same.length - 1].t - same.find(h => Math.abs(h.n + (h.t - same[0].t) / 1000 - m) <= 1.2).t) / 1000;
  if (good < 3 || span < 1.6) return null;
  return { secs: Math.max(0, Math.round(m - (now - same[0].t) / 1000)), col: r.col };
}
export const reset = () => { hist = []; };
