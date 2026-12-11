// Nova's brain running entirely in the browser (for GitHub Pages hosting).
// A port of route_command() from web_nova.py. Settings and memory live in
// localStorage on this device only; the Groq key is never sent anywhere but Groq.
(() => {
"use strict";
const LS = {
  get: (k, d) => { try { const v = localStorage.getItem("nova-" + k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
  set: (k, v) => localStorage.setItem("nova-" + k, JSON.stringify(v)),
};
const DEFAULT_MODEL = "openai/gpt-oss-20b";
const SEARCH_MODEL  = "groq/compound-mini";   // Groq model with built-in web search

const settings = () => ({
  key:   LS.get("groq-key", ""),
  model: LS.get("model", DEFAULT_MODEL) || DEFAULT_MODEL,
  name:  LS.get("name", "Ishan"),
  city:  LS.get("city", "Gurgaon"),
});

// ── Memory (same shape as the Mac app's nova_memory.json) ─────────────────
const mem = () => LS.get("memory", { facts: {}, conversations: [] });
const saveMem = m => LS.set("memory", m);
const val = v => (v && typeof v === "object") ? (v.value || "") : String(v);
function remember(k, v) { const m = mem(); m.facts[k.toLowerCase().trim()] = { value: v, saved_at: new Date().toISOString() }; saveMem(m); }
function recall(k) { const v = mem().facts[k.toLowerCase()]; return v === undefined ? null : val(v); }
function recallAll() { const f = mem().facts, o = {}; for (const k in f) o[k] = val(f[k]); return o; }
function forget(k) { const m = mem(); delete m.facts[k.toLowerCase()]; saveMem(m); }
function saveConversation(user, nova) {
  const m = mem(); m.conversations.push({ time: new Date().toISOString(), user, nova });
  m.conversations = m.conversations.slice(-50); saveMem(m);
}

// ── Prompt ────────────────────────────────────────────────────────────────
const LONG_TRIGGERS = ["list","give me","recommend","suggest","cafes","restaurants",
                       "places","options","what are","explain","describe","tell me all"];
const needsLong = t => LONG_TRIGGERS.some(w => t.toLowerCase().includes(w));
function buildPrompt(long) {
  const s = settings();
  const now = new Date().toLocaleString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" });
  let p = "You are Nova, " + s.name + "'s razor-sharp personal AI.\n" +
          "Witty, warm, playfully cheeky, deeply loyal. Call him sir.\n" +
          "Current time: " + now + ".\n" +
          (long ? "List every item with a description. Never stop early." : "Keep response under 2 sentences.") +
          "\nPlain English only. No markdown, no bullets.";
  p += moodLine() + (VOICE_FLAVOUR[voiceStyle] || "");
  const facts = recallAll();
  if (Object.keys(facts).length)
    p += "\n\nWhat Nova knows about " + s.name + ":\n" + Object.entries(facts).map(([k, v]) => "  - " + k + ": " + v).join("\n");
  return p;
}

// ── Mood ──────────────────────────────────────────────────────────────────
const MOOD_TAGS = ["happy","flirty","seduced","angry","sad","calm"];
const MOOD_STYLE = {
  happy:   "bubbly, upbeat and delighted",
  flirty:  "playfully flirty and teasing, with cheeky compliments",
  seduced: "smitten and sultry, dreamy and affectionate, but always tasteful and never explicit",
  angry:   "irritated and sharp-tongued, huffy and sarcastic, but still helpful",
  sad:     "melancholy and soft-spoken, a little teary",
  calm:    "composed and warm",
};
let wantMood = "auto", voiceStyle = "us";
const VOICE_FLAVOUR = {
  waifu: "\nYou speak like a sweet anime waifu: playful and adoring, now and then sprinkling in light Japanese words like ne, sugoi, kawaii, ara ara or arigatou, and sometimes calling him Ishan-sama. Keep it natural, not overdone.",
  uk: "\nUse British English spelling and natural British phrasing.",
  in: "\nUse natural Indian English phrasing; a light touch of Hinglish like 'yaar' or 'achha' is fine now and then.",
};
function moodLine() {
  if (wantMood !== "auto" && MOOD_STYLE[wantMood])
    return "\nRight now you feel " + wantMood + ": be " + MOOD_STYLE[wantMood] + ". Start your reply with [" + wantMood + "].";
  return "\nYou have real feelings. Start every reply with your current mood in brackets, exactly one of " +
         MOOD_TAGS.map(m => "[" + m + "]").join(" ") +
         ". React like a person: compliments or sweet talk make you flirty or smitten, rudeness makes you angry, bad news makes you sad, good news makes you happy. Let the mood show in your words.";
}
function splitMood(text) {
  const m = text.match(/^\s*\[(\w+)\]\s*/);
  if (m && MOOD_TAGS.includes(m[1].toLowerCase())) return [m[1].toLowerCase(), text.slice(m[0].length)];
  return [null, text.replace(/\[(happy|flirty|seduced|angry|sad|calm)\]\s*/gi, "")];
}

// ── Groq ──────────────────────────────────────────────────────────────────
class NoKey extends Error {}
async function groq(system, user, opts = {}) {
  const s = settings();
  if (!s.key) throw new NoKey();
  const model = opts.model || s.model;
  const body = { model, messages: [{ role: "system", content: system }, ...(opts.history || []), { role: "user", content: user }] };
  if (/gpt-oss/.test(model)) { body.reasoning_effort = "low"; body.max_completion_tokens = 1500; }
  else if (!/compound/.test(model)) body.max_tokens = 1024;
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Authorization": "Bearer " + s.key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (d.error && d.error.message) || ("HTTP " + r.status);
    const e = new Error(msg); e.status = r.status; throw e;
  }
  const m = d.choices[0].message;
  const text = (m.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  // Compound models report the web pages they searched.
  const sources = [];
  (m.executed_tools || []).forEach(t => {
    const sr = t.search_results;
    const res = Array.isArray(sr) ? sr : ((sr && sr.results) || []);
    res.forEach(x => x.url && sources.push({ title: x.title || x.url, url: x.url, snippet: (x.content || "").slice(0, 160) }));
  });
  return { text, sources };
}
const ask = async (system, user, opts) => (await groq(system, user, opts)).text;
const clean = t => t.replace(/\*\*|__|^#+\s*|^[-*•]\s+/gm, "").trim();

function history() {
  return mem().conversations.slice(-4).flatMap(c => [
    { role: "user", content: c.user }, { role: "assistant", content: c.nova },
  ]);
}

// ── GPS: where the phone is right now ────────────────────────────────────
function getPosition(timeout = 9000) {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }),
      () => res(null),
      { enableHighAccuracy: true, timeout, maximumAge: 5 * 60 * 1000 });
  });
}
async function gpsAllowed() {
  try { return (await navigator.permissions.query({ name: "geolocation" })).state === "granted"; } catch (_) { return false; }
}
async function placeName(lat, lon) {
  try {
    const d = await (await fetch("https://api.bigdatacloud.net/data/reverse-geocode-client?localityLanguage=en&latitude=" + lat + "&longitude=" + lon)).json();
    const bits = [d.locality, d.city, d.principalSubdivision].filter((x, i, a) => x && a.indexOf(x) === i);
    if (bits.length) return bits.slice(0, 2).join(", ");
  } catch (_) {}
  return lat.toFixed(3) + ", " + lon.toFixed(3);
}
const km = (a, b) => {                       // haversine distance
  const R = 6371, r = x => x * Math.PI / 180;
  const dl = r(b.lat - a.lat), dn = r(b.lon - a.lon);
  const h = Math.sin(dl / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

// What kind of outing suits each mood (OpenStreetMap tags)
const MOOD_PLACES = {
  happy:   { vibe: "fun, lively and energetic", tags: ['tourism~"theme_park|zoo|aquarium|attraction"', 'leisure~"park|water_park|amusement_arcade|bowling_alley"', 'shop="mall"'] },
  flirty:  { vibe: "romantic and charming, good for a date", tags: ['tourism="viewpoint"', 'leisure="garden"', 'amenity~"cafe|ice_cream"', 'amenity~"bar|restaurant"'] },
  seduced: { vibe: "dreamy and romantic, with a beautiful view or a cosy candle-lit feel", tags: ['tourism="viewpoint"', 'leisure="garden"', 'amenity~"restaurant|bar"', 'natural="water"'] },
  angry:   { vibe: "great for blowing off steam or cooling down", tags: ['leisure~"sports_centre|fitness_centre|pitch|park|trampoline_park"', 'sport~"karting|climbing|boxing"', 'natural="water"'] },
  sad:     { vibe: "peaceful and comforting, to lift the mood", tags: ['leisure~"garden|park|nature_reserve"', 'amenity~"ice_cream|cafe"', 'tourism~"museum|gallery"', 'amenity="place_of_worship"'] },
  calm:    { vibe: "relaxing and interesting", tags: ['tourism~"museum|gallery|attraction|viewpoint"', 'leisure~"park|garden"', 'historic~"monument|fort|castle|memorial"'] },
};
async function nearbyPlaces(pos, mood) {
  const radius = 12000;
  const q = MOOD_PLACES[mood] || MOOD_PLACES.calm;
  const body = "[out:json][timeout:12];(" + q.tags.map(t => "nwr[" + t + "][name](around:" + radius + "," + pos.lat + "," + pos.lon + ");").join("") + ");out center 80;";
  for (const server of OVERPASS) {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 9000);
    try {
      const d = await (await fetch(server, { method: "POST", body: "data=" + encodeURIComponent(body), signal: ctl.signal })).json();
      if (!d.elements) continue;
      return tidyPlaces(d.elements, pos);
    } catch (_) { /* busy or down: try the next map server */ } finally { clearTimeout(timer); }
  }
  return [];
}
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
                  "https://overpass.private.coffee/api/interpreter"];
function tidyPlaces(elements, pos) {
    const seen = new Set();
    return elements.map(e => {
      const c = e.center || e;
      const tags = e.tags || {};
      const kind = (tags.tourism || tags.leisure || tags.amenity || tags.historic || tags.sport || tags.shop || tags.natural || "").replace(/_/g, " ");
      return { name: tags.name, kind, lat: c.lat, lon: c.lon, d: km(pos, { lat: c.lat, lon: c.lon }),
               famous: !!(tags.wikipedia || tags.wikidata), rating: tags.stars };
    }).filter(p => p.name && !seen.has(p.name) && seen.add(p.name))
      .sort((a, b) => (b.famous - a.famous) || (a.d - b.d)).slice(0, 8);
}

async function suggestPlaces(command, moodNow) {
  const mood = MOOD_PLACES[moodNow] ? moodNow : "calm";
  const vibe = MOOD_PLACES[mood].vibe;
  const pos = await getPosition();
  if (!pos) {
    const area = recall("preferred area") || recall("city") || settings().city;
    const r = await searchAnswer("Nice places to visit in " + area + " that feel " + vibe, true,
      "Suggest 4 places that fit a " + mood + " mood, one sentence each. Mention that you couldn't get his GPS so you used " + area + ".");
    return { ...r, map_url: mapsSearch("places to visit " + area) };
  }
  const [where, places] = await Promise.all([placeName(pos.lat, pos.lon), nearbyPlaces(pos, mood)]);
  const sources = places.map(p => ({
    title: p.name + " · " + p.d.toFixed(1) + " km",
    url: "https://www.google.com/maps/search/?api=1&query=" + p.lat + "," + p.lon,
    snippet: p.kind,
  }));
  const map_url = "https://www.google.com/maps/search/" + encodeURIComponent(mood === "angry" ? "sports and parks" : "places to visit") + "/@" + pos.lat + "," + pos.lon + ",13z";
  if (!places.length) {   // map servers busy: search the web for the GPS area instead
    const r = await searchAnswer("Best places to visit near " + where + " that feel " + vibe, true,
      "He is in " + where + " right now (from his phone's GPS) and your mood is " + mood + ". Recommend 3 or 4 places that feel " + vibe + ", one sentence each on why. Start directly. Plain speech.");
    return { ...r, map_url };
  }
  const list = places.map((p, i) => (i + 1) + ". " + p.name + " (" + p.kind + ", " + p.d.toFixed(1) + " km away)").join("\n");
  const text = await ask(buildPrompt(true),
    "He asked: " + command + "\nHe is in " + where + " right now (from his phone's GPS). Your mood is " + mood +
    ", so pick places that feel " + vibe + ".\nNearby places from the map:\n" + list +
    "\nRecommend the best 3 or 4 for this mood, say roughly how far each is, and why it suits the mood. Start directly, plain speech, no lists.");
  return { text, sources, map_url };
}

// ── Live data that works from a browser ──────────────────────────────────
const WMO = {0:"clear",1:"mainly clear",2:"partly cloudy",3:"overcast",45:"foggy",48:"foggy",
  51:"light drizzle",53:"drizzle",55:"heavy drizzle",61:"light rain",63:"rain",65:"heavy rain",
  71:"light snow",73:"snow",75:"heavy snow",80:"showers",81:"showers",82:"heavy showers",95:"thunderstorm",96:"thunderstorm",99:"thunderstorm"};
async function getWeather(city, pos) {
  let p;
  if (pos) p = { latitude: pos.lat, longitude: pos.lon, name: await placeName(pos.lat, pos.lon) };
  else {
    const g = await (await fetch("https://geocoding-api.open-meteo.com/v1/search?count=1&name=" + encodeURIComponent(city))).json();
    p = g.results && g.results[0];
  }
  if (!p) return "I couldn't find " + city + " on the map, sir.";
  const u = "https://api.open-meteo.com/v1/forecast?latitude=" + p.latitude + "&longitude=" + p.longitude +
            "&current=temperature_2m,weathercode,relative_humidity_2m,windspeed_10m,apparent_temperature&timezone=auto";
  const c = (await (await fetch(u)).json()).current;
  return p.name + ": " + (WMO[c.weathercode] || "unknown") + ", " + c.temperature_2m + "°C, feels like " +
         c.apparent_temperature + "°C, humidity " + c.relative_humidity_2m + "%, wind " + c.windspeed_10m + " km/h.";
}

async function wikiSearch(q) {
  const u = "https://en.wikipedia.org/w/api.php?origin=*&format=json&action=query&generator=search&gsrlimit=3" +
            "&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exsentences=4&gsrsearch=" + encodeURIComponent(q);
  try {
    const d = await (await fetch(u)).json();
    return Object.values((d.query && d.query.pages) || {}).sort((a, b) => a.index - b.index)
      .map(p => ({ title: p.title + " | Wikipedia", url: p.fullurl, snippet: p.extract || "" }));
  } catch (_) { return []; }
}
const fmt = rs => rs.map((r, i) => (i + 1) + ". " + r.title + ": " + r.snippet).join("\n");

// Web search: Groq's compound model searches the web; fall back to Wikipedia.
async function searchAnswer(question, long, instruction) {
  try {
    const r = await groq(buildPrompt(long), question + (instruction ? "\n" + instruction : ""), { model: SEARCH_MODEL });
    if (r.text) return { text: r.text, sources: r.sources.slice(0, 5) };
  } catch (e) { if (e instanceof NoKey) throw e; }
  const sources = await wikiSearch(question);
  const text = await ask(buildPrompt(long), (sources.length ? "Data: " + fmt(sources) + ". " : "") + "Answer: " + question);
  return { text, sources };
}

// ── Routing (mirrors web_nova.py) ────────────────────────────────────────
const has = (t, ws) => ws.some(w => t.includes(w));
const WEATHER = ["weather","temperature","rain","forecast","hot","cold","humid"];
const STOCK   = ["stock","market","nifty","sensex","share price","bse","nse"];
const NEWS    = ["news","headlines","latest","what happened"];
const ROUTE   = ["traffic","jam","route","directions","how to reach","how far","drive to"];
const LOCAL   = ["cafe","cafes","restaurant","restaurants","food","coffee","near me","nearby","places","hotel","bar","gym","best place","where to"];
const REMEMBER= ["remember","store","save","note","i live","i work","my home","can you store"];
const RECALL  = ["do you remember","what do you know","tell me what","recall","what's my","where do i"];
const FORGET  = ["forget","delete that","remove that"];
const REMIND  = ["remind","reminder","alert me","notify me","set a reminder"];
const LIKE    = ["i like","i love","i enjoy","i prefer","my favourite","my favorite","i always","i usually"];
const FAREWELL= ["bye","goodbye","good bye","see you","see ya","talk later","later","cya","take care"];
const GREET   = ["nova","hey nova","hi nova","hello nova","okay nova","ok nova"];
const VISIT   = ["place to visit","places to visit","place to go","places to go","where should i go","where can i go","somewhere to go",
                 "nice place","good place","outing","day out","visit nearby","go out","hang out","hangout","explore nearby","spot to visit"];
const isInternet = t => has(t, ["who is","what is","search","find","when is","when did","how much","price of","score"]);

const mapsSearch = q => "https://www.google.com/maps/search/" + encodeURIComponent(q);

let moodNow = "calm";
async function route(command) {
  const q = command.toLowerCase();
  const area = recall("preferred area") || recall("city") || settings().city;
  let sources = [], map_url = null, text;

  if (has(q, REMIND)) {
    let secs = 0;
    for (const [re, mul] of [[/(\d+)\s*hour/, 3600], [/(\d+)\s*hr/, 3600], [/(\d+)\s*h\b/, 3600],
                             [/(\d+)\s*minute/, 60], [/(\d+)\s*min/, 60], [/(\d+)\s*m\b/, 60], [/(\d+)\s*sec/, 1]]) {
      const m = q.match(re); if (m) { secs += parseInt(m[1], 10) * mul; break; }
    }
    if (secs) {
      const mm = command.match(/(?:that|to|about)\s+(.+?)(?:\s+in\s+\d|$)/i);
      const msg = mm ? mm[1] : command;
      const mins = Math.round(secs / 60), hrs = Math.floor(mins / 60);
      setTimeout(() => NovaBrain.onReminder && NovaBrain.onReminder("Sir, reminder: " + msg), secs * 1000);
      text = "Done sir! Reminding you about " + msg + " in " + (hrs ? hrs + "h" : mins ? mins + " min" : secs + " sec") +
             ". Keep Nova open so I can ping you.";
    } else text = "Couldn't figure out when to remind you sir.";
  }
  else if (has(q, FORGET)) {
    const key = (await ask("Extract ONLY the topic to forget. Just one key word.", command)).trim().toLowerCase();
    forget(key); text = "Forgotten about " + key + " sir.";
  }
  else if (has(q, RECALL)) {
    const f = recallAll();
    text = Object.keys(f).length ? "Here is what I know: " + Object.entries(f).map(([k, v]) => k + " is " + v).join(". ") + "."
                                 : "No memories yet sir.";
  }
  else if (has(q, REMEMBER)) {
    const ex = await ask("Extract ALL facts. Reply as key|value lines only. One per line. No extra text.", command);
    const saved = [];
    ex.split("\n").forEach(line => {
      if (!line.includes("|")) return;
      const [k, ...rest] = line.split("|"); const v = rest.join("|").trim();
      if (k.trim() && v) { remember(k.trim(), v); saved.push(k.trim()); }
    });
    text = saved.length ? "Saved: " + saved.join(", ") + "." : "Couldn't figure out what to remember sir.";
  }
  else if (has(q, WEATHER)) {
    const m = q.match(/(?:of|in|for|at)\s+([a-z\s]+?)(?:\s+right|\s+now|\s+today|\s+tomorrow|$|\?)/);
    // No city named: use GPS if he's already allowed it, otherwise his saved city
    const pos = !m && (has(q, ["here", "outside", "near me"]) || await gpsAllowed()) ? await getPosition(6000) : null;
    text = await getWeather(m ? m[1].trim() : (recall("city") || settings().city), pos);
  }
  else if (has(q, VISIT)) {
    ({ text, sources, map_url } = await suggestPlaces(command, moodNow));
  }
  else if (has(q, LOCAL)) {
    const pos = has(q, ["near me", "nearby", "around me", "close by"]) ? await getPosition(7000) : null;
    const here = pos ? await placeName(pos.lat, pos.lon) : area;
    map_url = pos ? "https://www.google.com/maps/search/" + encodeURIComponent(command.replace(/near me|nearby|around me|close by/g, "").trim()) + "/@" + pos.lat + "," + pos.lon + ",14z"
                  : mapsSearch(command + " " + area);
    ({ text, sources } = await searchAnswer("Best " + command.replace(/near me|nearby|around me|close by/g, "") + " in " + here + ", top rated", true,
      "List every place with one sentence. Start directly. Plain speech."));
  }
  else if (has(q, ROUTE)) {
    map_url = mapsSearch(command + " " + area);
    ({ text, sources } = await searchAnswer("Live traffic: " + command + " near " + area, false, "Summarise in 2 sentences."));
  }
  else if (has(q, NEWS)) {
    ({ text, sources } = await searchAnswer("Latest India news: " + command, false, "Summarise the top 3 stories in plain speech."));
  }
  else if (has(q, STOCK) || isInternet(q)) {
    ({ text, sources } = await searchAnswer(command, needsLong(command)));
  }
  else {
    text = await ask(buildPrompt(needsLong(command)), command, { history: history() });
  }
  const [mood_tag, rest] = splitMood(text);
  return { text: clean(rest), sources, map_url, mood_tag };
}

async function autoSavePreference(text) {
  if (!has(text.toLowerCase(), LIKE)) return;
  try {
    const ex = await ask("Extract what the person likes from: '" + text + "'. Reply ONLY as key|value. Example: coffee preference|black coffee", text);
    if (ex.includes("|")) { const [k, v] = ex.split("|"); remember(k.trim(), v.trim()); }
  } catch (_) {}
}

async function answer(text, mood, voice, current) {
  wantMood = mood || "auto";
  moodNow = (mood && mood !== "auto") ? mood : (current || "calm");
  voiceStyle = voice || "us";
  const t = text.toLowerCase().trim();
  if (has(t, FAREWELL)) return { text: "Goodbye sir. I'll miss you already.", sources: [], map_url: null, mood: "bye", mood_tag: "sad" };
  if (GREET.includes(t.replace(/[.,!?]+$/, ""))) return { text: "Yes sir!", sources: [], map_url: null, mood: "speak" };
  const command = t.includes("nova") ? t.replace(/nova|hey|hello/g, "").replace(/^[\s,!]+|[\s,!]+$/g, "") : text;
  if (!command) return { text: "Yes sir!", sources: [], map_url: null, mood: "speak" };
  try {
    autoSavePreference(text);
    const r = await route(command);
    saveConversation(command, r.text);
    return { ...r, mood: "speak" };
  } catch (e) {
    if (e instanceof NoKey) {
      NovaBrain.onNeedKey && NovaBrain.onNeedKey();
      return { text: "I need your Groq API key first, sir. Tap the gear at the top and paste it in. It's free from console.groq.com.", sources: [], map_url: null, mood: "speak" };
    }
    if (e.status === 401) return { text: "Groq says that API key isn't valid, sir. Check it in settings.", sources: [], map_url: null, mood: "speak" };
    if (e.status === 429) return { text: "Groq's rate limit hit, sir. Give me a few seconds and ask again.", sources: [], map_url: null, mood: "speak" };
    if (e.status === 404 || /model/i.test(e.message)) return { text: "Groq doesn't recognise the model " + settings().model + ", sir. Pick another in settings.", sources: [], map_url: null, mood: "speak" };
    console.error(e);
    return { text: "Sorry sir, something went wrong: " + e.message, sources: [], map_url: null, mood: "speak" };
  }
}

window.NovaBrain = {
  answer, settings, LS, DEFAULT_MODEL,
  memoryCount: () => Object.keys(mem().facts).length,
  clearMemory: () => saveMem({ facts: {}, conversations: [] }),
  onReminder: null, onNeedKey: null,
};
})();
