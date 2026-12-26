// Talks to NOVA's services. Preferred: the NOVA Drive backend (keys live there as environment variables).
// Fallback while the backend isn't deployed: keys the owner saved in Settings on this phone (never in the published code).
import { store } from "./state.js";

const cfg = () => ({
  backend: (store.get("drive-backend", "") || "").replace(/\/+$/, ""),
  token: store.get("drive-token", ""),
  groq: store.get("groq-key", ""),
  tomtom: store.get("tomtom-key", ""),
});
export const mode = () => cfg().backend ? "backend" : (cfg().groq || cfg().tomtom ? "phone" : "none");
export const hasTomTom = () => !!(cfg().backend || cfg().tomtom);
export const hasGroq = () => !!(cfg().backend || cfg().groq);
// NOVA is fixed, everywhere: brain = OpenAI GPT-OSS 20B, voice = Orpheus "autumn" (both on Groq). Never change these.
const NOVA_BRAIN = "openai/gpt-oss-20b", NOVA_VOICE = "autumn";

async function check(r) {
  if (r.ok) return r;
  let msg = "HTTP " + r.status;
  try { const d = await r.clone().json(); msg = (d.error && (d.error.message || d.error)) || msg; } catch (_) {}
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
  const c = cfg(), q = new URLSearchParams(params);
  let url;
  if (c.backend) { url = c.backend + "/tomtom" + path + "?" + q; }
  else { q.set("key", c.tomtom); url = "https://api.tomtom.com" + path + "?" + q; }
  const r = await fetch(url, { headers: c.backend ? { "X-Nova-Token": c.token } : {} });
  return (await check(r)).json();
}
export function trafficTileUrl() {
  const c = cfg(), path = "/traffic/map/4/tile/flow/relative0-dark/{z}/{x}/{y}.png";
  if (c.backend) return c.backend + "/tomtom" + path + "?thickness=8&t=" + encodeURIComponent(c.token);
  if (c.tomtom) return "https://api.tomtom.com" + path + "?thickness=8&key=" + encodeURIComponent(c.tomtom);
  return null;
}
export async function health() {
  const c = cfg();
  if (!c.backend) return { mode: mode(), tomtom: !!c.tomtom, groq: !!c.groq };
  const r = await fetch(c.backend + "/health", { headers: { "X-Nova-Token": c.token } });
  return { mode: "backend", ...(await r.json()) };
}
