// Talks to NOVA's services. Preferred: the NOVA Drive backend (keys live there as environment variables).
// Fallback while the backend isn't deployed: keys the owner saved in Settings on this phone (never in the published code).
import { store } from "./state.js?v=3.2.0-20261230160525";

const cfg = () => ({
  backend: (store.get("drive-backend", "") || "").replace(/\/+$/, ""),
  token: store.get("drive-token", ""),
  groq: store.get("groq-key", ""),
  tomtom: cleanKey(store.get("tomtom-key", "")),
});
// Keys pasted on a phone often carry spaces, line breaks or quotes: strip them
export const cleanKey = k => String(k || "").replace(/[\s"'`<>]/g, "");
export const mode = () => cfg().backend ? "backend" : (cfg().groq || cfg().tomtom ? "phone" : "none");
export const hasTomTom = () => !!(cfg().backend || cfg().tomtom);
export const hasGroq = () => !!(cfg().backend || cfg().groq);
// NOVA is fixed, everywhere: brain = OpenAI GPT-OSS 20B, voice = Orpheus "autumn" (both on Groq). Never change these.
const NOVA_BRAIN = "openai/gpt-oss-20b", NOVA_VOICE = "autumn";

async function check(r) {
  if (r.ok) return r;
  let msg = "HTTP " + r.status;
  try {
    const raw = await r.clone().text(); let d = {};
    try { d = JSON.parse(raw); } catch (_) { const m = raw.match(/<(?:message|errorText|description)>([^<]+)</i); d = { message: m ? m[1] : raw.replace(/<[^>]+>/g, " ").trim().slice(0, 160) }; }     // Groq: error.message · TomTom: detailedError.message / errorText / error.description
    const m = (d.error && (d.error.message || d.error.description || (typeof d.error === "string" && d.error))) ||
              (d.detailedError && d.detailedError.message) || d.errorText || d.message;
    if (m) msg = m + " (HTTP " + r.status + ")";
  } catch (_) {}
  const e = new Error(msg); e.status = r.status; throw e;
}

export async function chat(messages) {
  const model = NOVA_BRAIN;
  const c = cfg();
  const r = c.backend
    ? await fetch(c.backend + "/groq/chat", { method: "POST", headers: { "Content-Type": "application/json", "X-Nova-Token": c.token }, body: JSON.stringify({ model, messages }) })
    : await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST",
        headers: { "Authorization": "Bearer " + c.groq, "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages, max_completion_tokens: 400, reasoning_effort: "low" }) });
  const d = await (await check(r)).json();
  return (d.choices[0].message.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

export async function tts(input, signal) {
  const c = cfg();
  const r = c.backend
    ? await fetch(c.backend + "/groq/tts", { method: "POST", signal, headers: { "Content-Type": "application/json", "X-Nova-Token": c.token }, body: JSON.stringify({ input }) })
    : await fetch("https://api.groq.com/openai/v1/audio/speech", { method: "POST", signal,
        headers: { "Authorization": "Bearer " + c.groq, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "canopylabs/orpheus-v1-english", voice: NOVA_VOICE, input: input.slice(0, 200), response_format: "wav" }) });
  return (await check(r)).arrayBuffer();
}

export async function tomtom(path, params = {}) {
  const c = cfg(), q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => (Array.isArray(v) ? v : [v]).forEach(x => q.append(k, x)));     // arrays repeat the key
  let url;
  if (c.backend) { url = c.backend + "/tomtom" + path + "?" + q; }
  else { q.set("key", c.tomtom); url = "https://api.tomtom.com" + path + "?" + q; }
  const r = await fetch(url, { headers: c.backend ? { "X-Nova-Token": c.token } : {} });
  return (await check(r)).json();
}
// Traffic flow tile sources to try, best-looking first; the one TomTom accepts is remembered.
// Legacy Traffic API v4 styles, then the Orbis Maps raster flow tiles (apiVersion=1, style as a query parameter).
const ORBIS = "/maps/orbis/traffic/tile/flow/{z}/{x}/{y}.png";
export const TRAFFIC_STYLES = ["relative0-dark", "relative0", "relative", "orbis-dark", "orbis-light"];
export const trafficStyle = () => { const s = store.get("traffic-style", TRAFFIC_STYLES[0]); return TRAFFIC_STYLES.includes(s) ? s : TRAFFIC_STYLES[0]; };
export function trafficTileUrl(style = trafficStyle()) {
  const c = cfg();
  const orbis = style.startsWith("orbis-");
  const path = orbis ? ORBIS : "/traffic/map/4/tile/flow/" + style + "/{z}/{x}/{y}.png";
  const extra = orbis ? "apiVersion=1&style=" + style.slice(6) + "&" : "";
  // No "thickness": TomTom rejects it with the relative0 / relative0-dark styles (HTTP 400)
  if (c.backend) return c.backend + "/tomtom" + path + "?" + extra + "t=" + encodeURIComponent(c.token);
  if (c.tomtom) return "https://api.tomtom.com" + path + "?" + extra + "key=" + encodeURIComponent(c.tomtom);
  return null;
}
// A real check that TomTom accepts the key, for search/routing and for the traffic tiles (two separate APIs)
export async function testTomTom() {
  const c = cfg(); if (!c.backend && !c.tomtom) return { ok: false, search: "no key saved", tiles: "no key saved" };
  const out = { ok: true };
  try { await tomtom("/search/2/search/Gurgaon.json", { limit: 1 }); out.search = "OK"; }
  catch (e) { out.ok = false; out.search = e.message; }
  const t = await findTrafficStyle(); out.tiles = t.ok ? "OK" : t.message; out.trafficStyle = t.style; if (!t.ok) out.ok = false;
  return out;
}
// Ask TomTom for one Delhi NCR traffic tile in each style until one is accepted (JSON error bodies say why not)
export async function tryTrafficTile(style) {
  const u = trafficTileUrl(style).replace("{z}", "12").replace("{x}", "2925").replace("{y}", "1714");
  try {
    const r = await fetch(u, { headers: { Accept: "image/png, application/json" }, cache: "no-store" });
    if (!r.ok) { await check(r); }
    const b = await r.blob();
    return /image/.test(b.type) ? { ok: true } : { ok: false, message: "unexpected reply (" + (b.type || "empty") + ")" };
  } catch (e) { return { ok: false, message: e.message }; }
}
export async function findTrafficStyle() {
  let first = null;
  for (const style of [trafficStyle(), ...TRAFFIC_STYLES.filter(x => x !== trafficStyle())]) {
    const r = await tryTrafficTile(style);
    if (r.ok) { store.set("traffic-style", style); return { ok: true, style }; }
    if (!first) first = style + ": " + r.message;
    if (!/400/.test(r.message)) break;        // a key or network problem won't be fixed by another style
  }
  return { ok: false, message: first };
}
export function explainTomTom(msg) {
  if (/401|missing valid authentication|invalid key/i.test(msg)) return "TomTom doesn't recognise this key. Re-copy it from developer.tomtom.com → Dashboard → Keys (the whole key, nothing else).";
  if (/403|forbidden|not authorized|developer inactive|inactive/i.test(msg)) return "TomTom refused this key for this API. In the TomTom dashboard, open the key and make sure all APIs (Search, Routing, Traffic) are enabled and no domain restriction blocks ishaanrastogi.github.io.";
  if (/429|over.*limit|quota|qps/i.test(msg)) return "TomTom's free daily limit was reached. It resets tomorrow.";
  if (/failed to fetch|network|load failed/i.test(msg)) return "Couldn't reach TomTom: check the phone's internet connection.";
  return "";
}
export async function health() {
  const c = cfg();
  if (!c.backend) return { mode: mode(), tomtom: !!c.tomtom, groq: !!c.groq };
  const r = await fetch(c.backend + "/health", { headers: { "X-Nova-Token": c.token } });
  return { mode: "backend", ...(await r.json()) };
}
