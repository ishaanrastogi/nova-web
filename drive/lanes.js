// Live lane-marking detection from the road camera, on the phone (no footage leaves it).
// Classic computer vision, no model download: bright/yellow thin "ridges" in the lower part of the frame,
// RANSAC straight-line fits for the left and right markings, smoothing across frames, and a dashed/solid check.
// Honest limits: needs visible painted markings. Faded paint, no markings (common on smaller Indian roads),
// night glare, rain, or a car right in front → confidence drops and the guide hides instead of guessing.

const SW = 200;                    // analysis width in pixels (height follows the video's aspect ratio)
const cv = document.createElement("canvas"), g = cv.getContext("2d", { willReadFrequently: true });
let SH = 112, prev = { L: null, R: null }, seen = [], laneW = null, cx = null;

function fit(pts, sign) {          // RANSAC fit of x = a*y + b; sign = -1 for the left marking, +1 for the right
  if (pts.length < 16) return null;
  let best = null, bestN = 0;
  for (let it = 0; it < 70; it++) {
    const p = pts[(Math.random() * pts.length) | 0], q = pts[(Math.random() * pts.length) | 0];
    if (Math.abs(p[1] - q[1]) < 6) continue;
    const a = (q[0] - p[0]) / (q[1] - p[1]), b = p[0] - a * p[1];
    if (sign * a < 0.25 || sign * a > 4.5) continue;            // must lean the right way (towards the vanishing point)
    let n = 0; for (const r of pts) if (Math.abs(a * r[1] + b - r[0]) < 2.2) n++;
    if (n > bestN) { bestN = n; best = { a, b }; }
  }
  if (!best || bestN < 14) return null;
  // least-squares refine on the inliers
  const ins = pts.filter(r => Math.abs(best.a * r[1] + best.b - r[0]) < 2.2);
  let sy = 0, sx = 0, syy = 0, sxy = 0; for (const [x, y] of ins) { sy += y; sx += x; syy += y * y; sxy += x * y; }
  const n = ins.length, d = n * syy - sy * sy; if (Math.abs(d) < 1e-6) return null;
  const a = (n * sxy - sy * sx) / d, b = (sx - a * sy) / n;
  if (sign * a < 0.25) return null;
  return { a, b, n, pts: ins };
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
  if (!video || video.readyState < 2 || !video.videoWidth) return null;
  SH = Math.round(SW * video.videoHeight / video.videoWidth);
  if (cv.width !== SW || cv.height !== SH) { cv.width = SW; cv.height = SH; }
  g.drawImage(video, 0, 0, SW, SH);
  const px = g.getImageData(0, 0, SW, SH).data;
  const y0 = Math.round(SH * 0.58), lum = new Float32Array(SW * SH), yel = new Uint8Array(SW * SH), marks = new Uint8Array(SW * SH);
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    const r = px[i], gg = px[i + 1], b = px[i + 2];
    lum[j] = 0.299 * r + 0.587 * gg + 0.114 * b;
    yel[j] = (r + gg) / 2 - b > 45 && r > 120 ? 1 : 0;
  }
  const left = [], right = [], mid = cx ?? SW / 2;
  for (let y = y0; y < SH; y++) {
    const t = (y - y0) / (SH - y0), d = Math.round(2 + 5 * t);     // marking width grows towards the bottom
    let s = 0; for (let x = 0; x < SW; x++) s += lum[y * SW + x];
    const mean = s / SW;
    for (let x = d; x < SW - d; x++) {
      const j = y * SW + x, L = lum[j];
      const ridge = L - Math.max(lum[j - d], lum[j + d]);
      if ((ridge > 16 && L > mean + 18) || (yel[j] && ridge > 6)) {
        marks[j] = 1;
        (x < mid ? left : right).push([x, y]);
      }
    }
  }
  const fl = fit(left, -1), fr = fit(right, +1);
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
    if (ok) cx = ((L.a * SH + L.b) + (R.a * SH + R.b)) / 2;
  }
  seen.push(ok && fl && fr ? 1 : ok ? 0.5 : 0); if (seen.length > 8) seen.shift();
  const conf = seen.reduce((a, b) => a + b, 0) / seen.length;
  if (ok) prev = { L, R }; else if (conf < 0.2) { prev = { L: null, R: null }; cx = null; }
  const show = ok && conf >= 0.45;
  const out = {
    ok: show, conf: +conf.toFixed(2), w: SW, h: SH, y0,
    left: show ? L : null, right: show ? R : null,
    vanishY: show ? (L.b - R.b) / (R.a - L.a) : null,
    leftPaint: show && fl ? paint(fl, marks, y0) : null,
    rightPaint: show && fr ? paint(fr, marks, y0) : null,
  };
  return out;
}
// x of a fitted line at a normalised height (0 top … 1 bottom), as a fraction of the frame width
export const xAt = (line, yn, h, w) => (line.a * yn * h + line.b) / w;
