// Live lane-marking detection from the road camera, on the phone (no footage leaves it).
// Classic computer vision, no model download: bright/yellow thin "ridges" in the lower part of the frame,
// RANSAC straight-line fits for the left and right markings, smoothing across frames, and a dashed/solid check.
// Honest limits: needs visible painted markings. Faded paint, no markings (common on smaller Indian roads),
// night glare, rain, or a car right in front → confidence drops and the guide hides instead of guessing.

const SW = 200;                    // analysis width in pixels (height follows the video's aspect ratio)
const cv = document.createElement("canvas"), g = cv.getContext("2d", { willReadFrequently: true });
let lastPx = null, SH = 112, prev = { L: null, R: null }, seen = [], laneW = null, cx = null, horizon = null, probe = 0;

function fit(pts, sign) {          // RANSAC fit of x = a*y + b; sign = -1 for the left marking, +1 for the right
  if (pts.length < 12) return null;
  let best = null, bestN = 0;
  for (let it = 0; it < 70; it++) {
    const p = pts[(Math.random() * pts.length) | 0], q = pts[(Math.random() * pts.length) | 0];
    if (Math.abs(p[1] - q[1]) < 6) continue;
    const a = (q[0] - p[0]) / (q[1] - p[1]), b = p[0] - a * p[1];
    if (sign * a < 0.25 || sign * a > 4.5) continue;            // must lean the right way (towards the vanishing point)
    let n = 0; for (const r of pts) if (Math.abs(a * r[1] + b - r[0]) < 2.2) n++;
    if (n > bestN) { bestN = n; best = { a, b }; }
  }
  if (!best || bestN < 10) return null;
  // least-squares refine on the inliers
  const ins = pts.filter(r => Math.abs(best.a * r[1] + best.b - r[0]) < 2.2);
  let sy = 0, sx = 0, syy = 0, sxy = 0; for (const [x, y] of ins) { sy += y; sx += x; syy += y * y; sxy += x * y; }
  const n = ins.length, d = n * syy - sy * sy; if (Math.abs(d) < 1e-6) return null;
  const a = (n * sxy - sy * sx) / d, b = (sx - a * sy) / n;
  if (sign * a < 0.25) return null;
  return { a, b, n, pts: ins };
}
// Up to three candidate lines on one side; keep the one nearest the middle (our own lane's marking),
// so a long solid road edge doesn't win over the nearer dashed lane line.
function fitNear(pts, sign, mid) {
  const cands = []; let rest = pts;
  for (let k = 0; k < 3; k++) {
    const f = fit(rest, sign); if (!f) break;
    cands.push(f);
    rest = rest.filter(r => Math.abs(f.a * r[1] + f.b - r[0]) >= 3.5);
  }
  if (!cands.length) return null;
  const best = Math.max(...cands.map(c => c.n));
  const ok = cands.filter(c => c.n >= Math.max(10, best * 0.25));
  return ok.sort((p, q) => Math.abs(p.a * SH + p.b - mid) - Math.abs(q.a * SH + q.b - mid))[0];
}
// solid/dashed is decided over the last ~1.5 s (majority), so one odd frame doesn't flip it
const kinds = { L: [], R: [] };
function steady(side, p) {
  const h = kinds[side]; h.push(p ? p.kind : "unclear"); if (h.length > 15) h.shift();
  const n = {}; h.forEach(k => n[k] = (n[k] || 0) + 1);
  const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return p ? { ...p, kind: best[1] >= h.length * 0.5 ? best[0] : "unclear" } : (best[0] !== "unclear" && best[1] >= h.length * 0.6 ? { cov: null, runs: null, kind: best[0] } : null);
}
const ema = (o, n, k) => o ? { a: o.a + (n.a - o.a) * k, b: o.b + (n.b - o.b) * k } : { a: n.a, b: n.b };

// How much of the line is painted along its length: solid ≈ continuous, dashed ≈ regular gaps
function paint(line, marks, y0) {
  if (!line) return null;
  let on = 0, tot = 0, runs = 0, was = false;
  for (let y = y0; y < SH; y++) {
    const x = Math.round(line.a * y + line.b); if (x < 2 || x > SW - 3) continue;
    tot++; const hit = marks[y * SW + x] || marks[y * SW + x - 1] || marks[y * SW + x + 1] || marks[y * SW + x - 2] || marks[y * SW + x + 2];
    if (hit) { on++; if (!was) runs++; } was = !!hit;
  }
  if (tot < 12) return null;
  const cov = on / tot;
  return { cov: +cov.toFixed(2), runs, kind: cov > 0.72 ? "solid" : cov > 0.12 && runs >= 2 ? "dashed" : "unclear" };
}

export function analyse(video) {
  if (!video) return null;
  const vw = video.videoWidth || video.width, vh = video.videoHeight || video.height;     // a <video>, or a canvas (tests)
  if ((video.readyState != null && video.readyState < 2) || !vw) return null;
  SH = Math.round(SW * vh / vw);
  if (cv.width !== SW || cv.height !== SH) { cv.width = SW; cv.height = SH; }
  g.drawImage(video, 0, 0, SW, SH);
  const px = g.getImageData(0, 0, SW, SH).data; lastPx = px;
  // Where the road starts depends on how high the phone is mounted: follow the vanishing point once the lane is locked,
  // otherwise try a high and a low starting row in turn.
  const y0 = Math.round(horizon != null ? Math.min(SH * 0.66, Math.max(SH * 0.22, horizon + SH * 0.08)) : SH * (probe++ % 2 ? 0.58 : 0.4));
  const lum = new Float32Array(SW * SH), yel = new Uint8Array(SW * SH), marks = new Uint8Array(SW * SH);
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    const r = px[i], gg = px[i + 1], b = px[i + 2];
    lum[j] = 0.299 * r + 0.587 * gg + 0.114 * b;
    yel[j] = (r + gg) / 2 - b > 45 && r > 120 ? 1 : 0;
  }
  const left = [], right = [], mid = cx ?? SW / 2;
  for (let y = y0; y < SH; y++) {
    // marking width grows towards the bottom; test two widths so both thin and wide (close-up) paint is found
    const t = (y - y0) / (SH - y0), d = Math.round(2 + 4 * t), d2 = d * 2 + 1;
    let s = 0; for (let x = 0; x < SW; x++) s += lum[y * SW + x];
    const mean = s / SW;
    for (let x = d2; x < SW - d2; x++) {
      const j = y * SW + x, L = lum[j];
      // a marking is brighter than the road on BOTH sides (a one-sided edge, like a tar patch or shadow, isn't)
      const ridge = Math.max(L - Math.max(lum[j - d], lum[j + d]), L - Math.max(lum[j - d2], lum[j + d2]));
      if ((ridge > 13 && L > mean + 6) || (yel[j] && ridge > 6)) {
        marks[j] = 1;
        (x < mid ? left : right).push([x, y]);
      }
    }
  }
  const fl = fitNear(left, -1, mid), fr = fitNear(right, +1, mid);
  let L = fl ? ema(prev.L, fl, 0.4) : null, R = fr ? ema(prev.R, fr, 0.4) : null;
  // one marking missing for a moment: rebuild it from the recent lane width at the bottom
  if (L && !R && laneW && prev.R) R = { a: prev.R.a, b: (L.a * SH + L.b + laneW) - prev.R.a * SH };
  if (R && !L && laneW && prev.L) L = { a: prev.L.a, b: (R.a * SH + R.b - laneW) - prev.L.a * SH };
  // sanity: both meet above the analysed area, sensible lane width
  let ok = false;
  if (L && R) {
    const wB = (R.a * SH + R.b) - (L.a * SH + L.b), yv = (L.b - R.b) / (R.a - L.a);
    ok = wB > SW * 0.25 && wB < SW * 1.6 && yv < y0 && yv > -SH;
    if (ok && fl && fr) laneW = laneW ? laneW + (wB - laneW) * 0.2 : wB;
    if (ok) { cx = ((L.a * SH + L.b) + (R.a * SH + R.b)) / 2; horizon = horizon == null ? yv : horizon + (yv - horizon) * 0.2; }
  }
  seen.push(ok && fl && fr ? 1 : ok ? 0.5 : 0); if (seen.length > 8) seen.shift();
  const conf = seen.reduce((a, b) => a + b, 0) / seen.length;
  if (ok) prev = { L, R }; else if (conf < 0.2) { prev = { L: null, R: null }; cx = null; horizon = null; kinds.L = []; kinds.R = []; }
  const show = ok && conf >= 0.45;
  const out = {
    dbg: { marks: self.__laneDebug ? marks : null, nl: left.length, nr: right.length, fl: fl && { a: +fl.a.toFixed(2), n: fl.n }, fr: fr && { a: +fr.a.toFixed(2), n: fr.n }, okGeom: ok },
    ok: show, conf: +conf.toFixed(2), w: SW, h: SH, y0,
    left: show ? L : null, right: show ? R : null,
    vanishY: show ? (L.b - R.b) / (R.a - L.a) : null,
    leftPaint: show ? steady("L", fl ? paint(fl, marks, y0) : null) : null,
    rightPaint: show ? steady("R", fr ? paint(fr, marks, y0) : null) : null,
  };
  return out;
}
// x of a fitted line at a normalised height (0 top … 1 bottom), as a fraction of the frame width
export const xAt = (line, yn, h, w) => (line.a * yn * h + line.b) / w;

// Anything in our lane that doesn't look like road (an auto, a barricade, a cow, a fallen load...), from the last frame.
// The road just in front of the bonnet is the reference; scanning up the middle of the lane, the first rows where most
// pixels clearly differ from it are taken as an obstacle. Returns that row (analysis pixels), or null.
// Shadows only make the road darker, so a darker-only change has to be large to count.
// With lane edges given (fl, fr: functions of y), it checks that lane instead of ours; the road reference still comes
// from just in front of our bonnet.
export function obstacleRow(L, fl, fr) {
  if (!lastPx || !L || !L.ok) return null;
  const ol = y => L.left.a * y + L.left.b, or = y => L.right.a * y + L.right.b;
  const xl = fl || ol, xr = fr || or;
  const yTop = Math.max(L.y0, L.vanishY + (L.h - L.vanishY) * 0.22);
  const ref = { r: 0, g: 0, b: 0, n: 0 };
  for (let y = L.h - 6; y < L.h - 1; y++) for (let x = Math.round(ol(y) + (or(y) - ol(y)) * 0.3); x < or(y) - (or(y) - ol(y)) * 0.3; x++) {
    if (x < 0 || x >= L.w) continue; const i = (y * L.w + x) * 4; ref.r += lastPx[i]; ref.g += lastPx[i + 1]; ref.b += lastPx[i + 2]; ref.n++;
  }
  if (ref.n < 10) return null;
  ref.r /= ref.n; ref.g /= ref.n; ref.b /= ref.n;
  const rl = 0.299 * ref.r + 0.587 * ref.g + 0.114 * ref.b, rc1 = ref.r - ref.g, rc2 = ref.b - ref.g;
  // a row is blocked when one solid stretch of not-road covers 30% or more of the lane's width
  // (a 2 m car can't squeeze past something taking a third of a 3.5 m lane)
  let run = 0;
  for (let y = L.h - 8; y > yTop; y--) {
    const a0 = xl(y), a1 = xr(y), w = a1 - a0, x0 = Math.round(a0 + w * 0.06), x1 = Math.round(a1 - w * 0.06);
    let best = 0, cur = 0;
    for (let x = Math.max(0, x0); x <= Math.min(L.w - 1, x1); x++) {
      const i = (y * L.w + x) * 4, r = lastPx[i], g = lastPx[i + 1], b = lastPx[i + 2];
      const l = 0.299 * r + 0.587 * g + 0.114 * b, chroma = Math.abs((r - g) - rc1) + Math.abs((b - g) - rc2);
      if (chroma > 40 || l - rl > 45 || rl - l > 75) { if (++cur > best) best = cur; } else cur = Math.max(0, cur - 1);   // allow 1-px holes
    }
    if (w >= 6 && best >= w * 0.3) { if (++run >= 3) return y + 2; } else run = 0;
  }
  return null;
}
