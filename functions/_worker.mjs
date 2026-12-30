// NOVA Drive backend: a Cloudflare Worker that keeps the API keys off the phone and out of public code.
// Configuration (all environment variables / secrets, nothing hard-coded):
//   TOMTOM_KEY      TomTom API key (secret)
//   GROQ_KEY        Groq API key (secret)
//   DRIVE_TOKEN     shared passphrase the app sends in X-Nova-Token (secret)
//   ALLOWED_ORIGIN  comma-separated origins allowed to call it, e.g. https://ishaanrastogi.github.io

const TOMTOM = "https://api.tomtom.com";
const GROQ = "https://api.groq.com/openai/v1";
// Only these TomTom paths may be proxied
const TOMTOM_ALLOWED = [/^\/traffic\/map\/4\/tile\/flow\//, /^\/maps\/orbis\/traffic\/tile\/flow\//, /^\/routing\/1\/calculateRoute\//, /^\/search\/2\/(search|geocode|reverseGeocode)\//];

function cors(env, origin) {
  const ok = (env.ALLOWED_ORIGIN || "").split(",").map(s => s.trim()).filter(Boolean);
  const allow = ok.includes(origin) ? origin : ok[0] || "null";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "Content-Type, X-Nova-Token",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
const json = (obj, status, h) => new Response(JSON.stringify(obj), { status, headers: { ...h, "Content-Type": "application/json" } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get("Origin") || "";
    const h = cors(env, origin);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });

    const allowed = (env.ALLOWED_ORIGIN || "").split(",").map(s => s.trim());
    // Map tiles are loaded by <img>, which can't send headers: they carry the token as ?t=
    const token = req.headers.get("X-Nova-Token") || url.searchParams.get("t") || "";
    if (url.pathname === "/health") {
      return json({ ok: true, tomtom: !!env.TOMTOM_KEY, groq: !!env.GROQ_KEY, voice: "autumn",
                    authorised: !!env.DRIVE_TOKEN && token === env.DRIVE_TOKEN }, 200, h);
    }
    if (!env.DRIVE_TOKEN || token !== env.DRIVE_TOKEN) return json({ error: "unauthorised" }, 401, h);
    if (origin && !allowed.includes(origin)) return json({ error: "origin not allowed" }, 403, h);

    // ── TomTom ──
    if (url.pathname.startsWith("/tomtom/")) {
      if (!env.TOMTOM_KEY) return json({ error: "TOMTOM_KEY not set" }, 503, h);
      const path = url.pathname.slice("/tomtom".length);
      if (!TOMTOM_ALLOWED.some(r => r.test(path))) return json({ error: "path not allowed" }, 400, h);
      const q = new URLSearchParams(url.search); q.delete("t"); q.set("key", env.TOMTOM_KEY);
      const r = await fetch(TOMTOM + path + "?" + q.toString(), { method: req.method, body: req.method === "POST" ? await req.text() : undefined,
        headers: req.method === "POST" ? { "Content-Type": "application/json" } : {}, cf: path.includes("/tile/") ? { cacheTtl: 60 } : undefined });
      const out = new Response(r.body, r); Object.entries(h).forEach(([k, v]) => out.headers.set(k, v));
      return out;
    }

    // ── Groq chat ──
    if (url.pathname === "/groq/chat" && req.method === "POST") {
      if (!env.GROQ_KEY) return json({ error: "GROQ_KEY not set" }, 503, h);
      const body = await req.json();
      const r = await fetch(GROQ + "/chat/completions", { method: "POST",
        headers: { "Authorization": "Bearer " + env.GROQ_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "openai/gpt-oss-20b", messages: body.messages, max_completion_tokens: 400, reasoning_effort: "low" }) });
      return new Response(r.body, { status: r.status, headers: { ...h, "Content-Type": "application/json" } });
    }

    // ── NOVA's voice (one fixed voice identity) ──
    if (url.pathname === "/groq/tts" && req.method === "POST") {
      if (!env.GROQ_KEY) return json({ error: "GROQ_KEY not set" }, 503, h);
      const { input } = await req.json();
      const r = await fetch(GROQ + "/audio/speech", { method: "POST",
        headers: { "Authorization": "Bearer " + env.GROQ_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "canopylabs/orpheus-v1-english", voice: "autumn", input: String(input).slice(0, 200), response_format: "wav" }) });
      return new Response(r.body, { status: r.status, headers: { ...h, "Content-Type": r.headers.get("Content-Type") || "audio/wav" } });
    }
    return json({ error: "not found" }, 404, h);
  },
};
