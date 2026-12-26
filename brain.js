// Nova's brain running entirely in the browser (for GitHub Pages hosting).
// A port of route_command() from web_nova.py. Settings and memory live in
// localStorage on this device only; the Groq key is never sent anywhere but Groq.
(() => {
"use strict";
const LS = {
  get: (k, d) => { try { const v = localStorage.getItem("nova-" + k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
  set: (k, v) => localStorage.setItem("nova-" + k, JSON.stringify(v)),
};
// NOVA's brain is ONE model, everywhere and always: OpenAI GPT-OSS 20B on Groq.
// Web search uses the same model with Groq's built-in browser_search tool.
const DEFAULT_MODEL = "openai/gpt-oss-20b";

const settings = () => ({
  key:   LS.get("groq-key", ""),
  tomtom: LS.get("tomtom-key", ""),
  model: DEFAULT_MODEL,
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
  p += docContext(lastQuery);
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
  const body = { model: DEFAULT_MODEL, messages: [{ role: "system", content: system }, ...(opts.history || []), { role: "user", content: user }],
                 reasoning_effort: "low", max_completion_tokens: opts.search ? 3000 : 1500 };
  if (opts.search) { body.tools = [{ type: "browser_search" }]; body.tool_choice = "required"; }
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
  // browser_search reports the web pages it read.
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
function getPosition(timeout = 9000, precise = false) {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }),
      () => res(null),
      { enableHighAccuracy: true, timeout, maximumAge: precise ? 0 : 5 * 60 * 1000 });
  });
}
// For routes: a fresh GPS fix, and if it's rough (> 60 m) wait a moment for a sharper one
async function precisePosition() {
  if (!navigator.geolocation) return null;
  return new Promise(res => {
    let best = null, done = false;
    const finish = () => { if (done) return; done = true; navigator.geolocation.clearWatch(id); res(best); };
    const id = navigator.geolocation.watchPosition(p => {
      const c = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy };
      if (!best || c.acc < best.acc) best = c;
      if (c.acc <= 60) finish();
    }, () => finish(), { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
    setTimeout(finish, 8000);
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
               famous: !!(tags.wikipedia || tags.wikidata), rating: tags.stars,
               wp: tags.wikipedia, wd: tags.wikidata, img: tags.image };
    }).filter(p => p.name && !seen.has(p.name) && seen.add(p.name))
      .sort((a, b) => (b.famous - a.famous) || (a.d - b.d)).slice(0, 8);
}

// ── A photo for each place: Wikipedia, then Wikidata, then Wikimedia Commons near the spot
const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
const commonsFile = f => "https://commons.wikimedia.org/wiki/Special:FilePath/" + encodeURIComponent(f.replace(/^File:/, "")) + "?width=500";
async function placePhoto(p) {
  try {
    if (p.img && /^https:\/\/.+\.(jpe?g|png|webp)$/i.test(p.img)) return p.img;
    if (p.img && /^File:/.test(p.img)) return commonsFile(p.img);
    if (p.wp) {
      const [lang, ...t] = p.wp.split(":");
      const d = await (await fetch("https://" + (t.length ? lang : "en") + ".wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent((t.length ? t.join(":") : lang).replace(/ /g, "_")))).json();
      if (d.thumbnail) return d.thumbnail.source.replace(/\/\d+px-/, "/500px-");
    }
    if (p.wd) {
      const d = await (await fetch("https://www.wikidata.org/w/api.php?action=wbgetclaims&property=P18&format=json&origin=*&entity=" + p.wd)).json();
      const f = d.claims && d.claims.P18 && d.claims.P18[0].mainsnak.datavalue.value;
      if (f) return commonsFile(f);
    }
    // Photos taken right at the spot
    const d = await (await fetch("https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=geosearch&ggsnamespace=6&ggsradius=120&ggslimit=6&prop=imageinfo&iiprop=url|mime&iiurlwidth=500&ggscoord=" + p.lat + "|" + p.lon)).json();
    const pages = d.query ? Object.values(d.query.pages) : [];
    // Only photos whose file name mentions the place, so we never show a random picture
    const words = p.name.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3);
    const ok = pages.filter(x => words.some(w => x.title.toLowerCase().includes(w)))
                    .map(x => x.imageinfo && x.imageinfo[0]).filter(i => i && /jpeg|png|webp/.test(i.mime));
    if (ok.length) return ok[0].thumburl;
  } catch (_) {}
  return null;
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
  }   // (no coordinates here, so no leave-time offer)
  lastTrip = { places: places.slice(0, 6).map(p => ({ name: p.name, lat: p.lat, lon: p.lon })) };
  const list = places.map((p, i) => (i + 1) + ". " + p.name + " (" + p.kind + ", " + p.d.toFixed(1) + " km away)").join("\n");
  const text = await ask(buildPrompt(true),
    "He asked: " + command + "\nHe is in " + where + " right now (from his phone's GPS). Your mood is " + mood +
    ", so pick places that feel " + vibe + ".\nNearby places from the map:\n" + list +
    "\nRecommend the best 3 or 4 for this mood, say roughly how far each is, and why it suits the mood. Start directly, plain speech, no lists.");
  // Offer to work out when to leave, for the places she actually mentioned
  const said = text.toLowerCase();
  const picks = places.filter(p => said.includes(p.name.toLowerCase())).concat(places).filter((p, i, a) => a.indexOf(p) === i).slice(0, 3);
  lastTrip.places.sort((a, b) => (said.includes(b.name.toLowerCase()) - said.includes(a.name.toLowerCase())));
  awaitingLeave = true;
  const chips = picks.map(p => ({ label: "🚗 When to leave for " + p.name, q: "When should I leave for " + p.name + "?" }));
  // Picture cards: the places she mentioned first
  const shown = places.filter(p => said.includes(p.name.toLowerCase())).concat(places).filter((p, i, a) => a.indexOf(p) === i).slice(0, 5);
  const photos = await Promise.all(shown.map(p => withTimeout(placePhoto(p), 4500)));
  const cards = shown.map((p, i) => ({
    name: p.name, kind: p.kind, km: +p.d.toFixed(1), photo: photos[i],
    url: "https://www.google.com/maps/search/?api=1&query=" + p.lat + "," + p.lon,
    q: "When should I leave for " + p.name + "?",
  }));
  return { text: text.trim() + " Want me to tell you what time to leave, with the traffic and ETA?", sources: [], map_url, chips, cards };
}

// ── Personal clock: his time zone, from GPS when allowed ─────────────────
const deviceTZ = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
function clockInfo() { return LS.get("clock", null) || { tz: deviceTZ(), place: null, from: "device" }; }
async function syncClock() {        // where is he, and what time zone is that?
  const pos = await getPosition(6000);
  if (!pos) return clockInfo();
  try {
    const d = await (await fetch("https://api.open-meteo.com/v1/forecast?forecast_days=1&timezone=auto&latitude=" + pos.lat + "&longitude=" + pos.lon)).json();
    const c = { tz: d.timezone || deviceTZ(), place: await placeName(pos.lat, pos.lon), from: "gps", at: Date.now() };
    LS.set("clock", c); return c;
  } catch (_) { return clockInfo(); }
}
// Offset (minutes) of a time zone at a given moment, e.g. Asia/Kolkata → +330
function tzOffset(tz, at = Date.now()) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(new Date(at)).map(x => [x.type, x.value]));
  return (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at / 1000) * 1000) / 60000;
}
// "2026-12-11T19:30" in his zone → timestamp
function wallToMs(wall, tz) {
  const [d, t = "00:00"] = wall.split("T"); const [y, mo, da] = d.split("-").map(Number); const [h, mi] = t.split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, da, h, mi);
  return guess - tzOffset(tz, guess) * 60000;
}
const fmtIn = (ms, tz, opts) => new Date(ms).toLocaleString("en-IN", { timeZone: tz, ...opts });
const whenText = (ms, tz) => {
  const day = fmtIn(ms, tz, { year: "numeric", month: "numeric", day: "numeric" });
  const today = fmtIn(Date.now(), tz, { year: "numeric", month: "numeric", day: "numeric" });
  const tom = fmtIn(Date.now() + 864e5, tz, { year: "numeric", month: "numeric", day: "numeric" });
  const time = fmtIn(ms, tz, { hour: "numeric", minute: "2-digit" });
  return (day === today ? "today at " : day === tom ? "tomorrow at " : fmtIn(ms, tz, { weekday: "long", day: "numeric", month: "short" }) + " at ") + time;
};

// ── Reminders: saved on the phone, fired by Nova, the calendar or a push ─
const reminders = () => LS.get("reminders", []);
const saveReminders = r => LS.set("reminders", r);
function ntfyTopic() { return LS.get("ntfy", ""); }
async function pushLater(r) {      // phone notification even when Nova is closed (ntfy app)
  const topic = ntfyTopic(); if (!topic) return false;
  const inSecs = Math.round((r.at - Date.now()) / 1000);
  if (inSecs > 3 * 86400) return false;                       // ntfy keeps scheduled pushes up to 3 days
  try {
    const q = (inSecs > 10 ? "at=" + Math.round(r.at / 1000) + "&" : "") + "title=" + encodeURIComponent("⏰ Nova reminder") + "&tags=alarm_clock&priority=high&click=" + encodeURIComponent(location.href.split("#")[0]);
    const res = await fetch("https://ntfy.sh/" + topic + "?" + q, { method: "POST", body: r.text });
    return res.ok;
  } catch (_) { return false; }
}
function calendarLinks(r) {
  const z = ms => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const end = r.at + 15 * 60000;
  const google = "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent("⏰ " + r.text) +
                 "&dates=" + z(r.at) + "/" + z(end) + "&details=" + encodeURIComponent("Reminder from Nova");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Nova//EN", "BEGIN:VEVENT", "UID:" + r.id + "@nova",
    "DTSTAMP:" + z(Date.now()), "DTSTART:" + z(r.at), "DTEND:" + z(end), "SUMMARY:⏰ " + r.text.replace(/[,;]/g, " "),
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + r.text.replace(/[,;]/g, " "), "TRIGGER:PT0S", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  return { google, ics };
}
async function makeReminder(command) {
  const clock = await syncClock();
  const tz = clock.tz;
  const nowWall = fmtIn(Date.now(), tz, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "long" });
  let what = null, at = null;
  // Quick path: "in 10 minutes", "in 2 hours"
  const rel = command.toLowerCase().match(/\bin\s+(\d+|an?|half an?)\s*(second|sec|minute|min|hour|hr|day)s?\b/);
  if (rel) {
    const n = /half/.test(rel[1]) ? 0.5 : /^an?$/.test(rel[1]) ? 1 : +rel[1];
    const mul = { second: 1, sec: 1, minute: 60, min: 60, hour: 3600, hr: 3600, day: 86400 }[rel[2]];
    at = Date.now() + n * mul * 1000;
  }
  // Ask the model for the rest ("at 7", "tomorrow morning", "next Friday at 6 pm")
  const raw = await ask("You turn reminder requests into JSON. The user's local time now is " + nowWall + " (" + tz + ")." +
    " Reply ONLY with JSON like {\"what\":\"call mom\",\"when\":\"2026-12-11T19:30\"} where when is in the user's local time." +
    " Vague times: morning 09:00, afternoon 15:00, evening 19:00, tonight 21:00. If a time has passed today, use tomorrow." +
    " what is short and in second person, without 'remind me to'. If there is no time at all, when is null.", command);
  try {
    const j = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    what = (j.what || "").trim() || null;
    if (!at && j.when) at = wallToMs(j.when, tz);
  } catch (_) {}
  if (!what) { const mm = command.match(/(?:to|that|about)\s+(.+?)(?:\s+(?:in|at|on|tomorrow|tonight|today|by|after)\b.*)?$/i); what = mm ? mm[1] : command; }
  if (!at) return { text: "When should I remind you, sir? Say something like 'at 7 pm' or 'in 20 minutes'.", chips: null };
  if (at < Date.now() - 60000) at += 864e5;
  const r = { id: Math.random().toString(36).slice(2, 10), text: what.replace(/^./, c => c.toUpperCase()), at, tz, created: Date.now(), done: false };
  r.pushed = await pushLater(r);
  saveReminders(reminders().concat(r));
  armReminders();
  const when = whenText(at, tz);
  const where = clock.from === "gps" && clock.place ? " (" + clock.place + " time)" : "";
  const closed = r.pushed ? " I'll ping your phone even if Nova is closed." : " Add it to your calendar below so it rings even if Nova is closed.";
  return { text: "Done sir! I'll remind you to " + r.text.replace(/^./, c => c.toLowerCase()) + " " + when + where + "." + closed, reminder: { ...r, ...calendarLinks(r) } };
}
// Fire due reminders while Nova is open (and catch up on ones missed while closed)
let armTimer = null;
function armReminders() {
  clearTimeout(armTimer);
  const list = reminders(), now = Date.now();
  let changed = false;
  list.forEach(r => {
    if (r.done || r.at > now + 500) return;
    r.done = true; changed = true;
    const late = now - r.at > 90000;
    NovaBrain.onReminder && NovaBrain.onReminder((late ? "Sir, you missed a reminder (" + whenText(r.at, r.tz) + "): " : "Sir, reminder: ") + r.text, r);
  });
  if (changed) saveReminders(list.filter(r => !r.done || now - r.at < 7 * 864e5));
  const next = list.filter(r => !r.done).sort((a, b) => a.at - b.at)[0];
  if (next) armTimer = setTimeout(armReminders, Math.min(next.at - now, 60000));
}
function listRemindersText() {
  const up = reminders().filter(r => !r.done).sort((a, b) => a.at - b.at);
  if (!up.length) return "You have no reminders coming up, sir.";
  return "You have " + up.length + " reminder" + (up.length > 1 ? "s" : "") + ": " + up.map(r => r.text + " " + whenText(r.at, r.tz)).join("; ") + ".";
}
function cancelReminder(q) {
  const up = reminders().filter(r => !r.done);
  const hit = up.find(r => r.text.toLowerCase().split(/\s+/).some(w => w.length > 3 && q.includes(w))) || (up.length === 1 ? up[0] : null);
  if (!hit) return up.length ? "Which reminder, sir? " + listRemindersText() : "There's nothing to cancel, sir.";
  saveReminders(reminders().filter(r => r.id !== hit.id)); armReminders();
  return "Cancelled the reminder to " + hit.text.toLowerCase() + "." + (hit.pushed ? " (If you also got the phone push set, it may still arrive.)" : "");
}

// ── Trips: when to leave, traffic and ETA ───────────────────────────────
// Live traffic needs a key (TomTom, free tier). Without one: OSRM road route +
// a typical-traffic model by hour of day, clearly labelled as an estimate.
let lastTrip = null;        // places from the last suggestion, with coordinates
let lastDest = null;        // the last place we routed to or showed on the map
const MAPWORDS = ["open map","open the map","open a map","open maps","show me where","show where","on the map","on a map","on map",
                  "show me the route","show the route","show route","show me the way","map of","map for","where is","where's","locate","pin it","show me on"];
let awaitingLeave = false;  // Nova just asked "want to know when to leave?"
const LEAVE = ["when should i leave","what time should i leave","when to leave","when do i leave","time to leave","leave for",
               "eta","traffic to","traffic on the way","how long to get","how long will it take","how long does it take",
               "how far is","route to","directions to","take me to","get me to","navigate to","when should we leave"];
const YES = ["yes","yeah","yep","yup","sure","ok","okay","please","haan","han","ha","ya","yes please","sure thing","do it","go ahead","of course","why not"];
const isYes = q => { const t = q.replace(/[.!?,]+/g, "").trim(); return YES.includes(t) || YES.some(y => t.startsWith(y + " ")); };

// Usual traffic by hour (1 = empty roads). Peaks around 9 am and 6–7 pm.
const RUSH = [1,1,1,1,1,1.05,1.15,1.3,1.55,1.6,1.45,1.3,1.25,1.25,1.25,1.3,1.4,1.6,1.7,1.6,1.4,1.25,1.15,1.05];
function usualTraffic(d) {
  const h = d.getHours() + d.getMinutes() / 60, a = RUSH[Math.floor(h) % 24], b = RUSH[(Math.floor(h) + 1) % 24];
  const f = a + (b - a) * (h % 1);
  const weekend = d.getDay() === 0 || d.getDay() === 6;
  return weekend ? 1 + (f - 1) * 0.55 : f;
}
const level = r => r < 1.15 ? "light" : r < 1.4 ? "moderate" : "heavy";
const clock = d => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const OFFSETS = [0, 15, 30, 45, 60, 90, 120];   // minutes from now

async function findPlace(name, near) {
  try {
    // Strong bias to where he is, so "Cyber Hub" means the one near him, not one in another country
    const u = "https://photon.komoot.io/api/?limit=6&lang=en&q=" + encodeURIComponent(name) +
              (near ? "&lat=" + near.lat + "&lon=" + near.lon + "&location_bias_scale=0.1&zoom=12" : "");
    const asPlace = f => ({ name: f.properties.name || name, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0],
                            town: f.properties.osm_key === "place" });
    const fs = (await (await fetch(u)).json()).features.map(asPlace);
    const norm = t => t.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    const want = norm(name);
    const isNear = f => near && km(near, f) < 150;
    const exact = fs.filter(f => norm(f.name) === want);
    if (exact.find(isNear)) return exact.find(isNear);
    // A city or country with exactly that name wins ("Paris" → Paris, not a shop called "Delsey Paris")
    const g0 = (await (await fetch("https://photon.komoot.io/api/?limit=1&lang=en&q=" + encodeURIComponent(name))).json()).features[0];
    const g = g0 && asPlace(g0);
    if (g && g.town && norm(g.name) === want) return g;
    const good = fs.filter(f => (" " + norm(f.name) + " ").includes(" " + want + " "));
    return good.find(isNear) || exact[0] || good[0] || g || fs[0] || null;
  } catch (_) {}
  return null;
}
function thinLine(pts, max = 300) {
  if (pts.length <= max) return pts;
  const step = pts.length / max, out = [];
  for (let i = 0; i < pts.length; i += step) out.push(pts[Math.floor(i)]);
  out.push(pts[pts.length - 1]); return out;
}
async function routeTomTom(from, to, key) {
  const base = "https://api.tomtom.com/routing/1/calculateRoute/" + from.lat + "," + from.lon + ":" + to.lat + "," + to.lon +
               "/json?traffic=true&travelMode=car&routeType=fastest&key=" + encodeURIComponent(key);
  const now = Date.now();
  const runs = await Promise.all(OFFSETS.map(async (m, i) => {
    const dep = new Date(now + m * 60000 + (i ? 0 : 0));
    const u = base + "&departAt=" + (i ? encodeURIComponent(dep.toISOString().replace(/\.\d+Z$/, "Z")) : "now") + (i ? "" : "&routeRepresentation=polyline");
    const r = await fetch(u); if (!r.ok) throw Object.assign(new Error("TomTom " + r.status), { status: r.status });
    const d = (await r.json()).routes[0];
    return { d, dep };
  }));
  const first = runs[0].d;
  return {
    km: first.summary.lengthInMeters / 1000,
    line: thinLine(first.legs[0].points.map(p => [p.latitude, p.longitude])),
    options: runs.map(({ d, dep }) => {
      const s = d.summary, mins = Math.round(s.travelTimeInSeconds / 60);
      const free = s.noTrafficTravelTimeInSeconds || (s.travelTimeInSeconds - (s.trafficDelayInSeconds || 0));
      return { depart: +dep, mins, arrive: +dep + s.travelTimeInSeconds * 1000, level: level(s.travelTimeInSeconds / Math.max(60, free)) };
    }),
    live: true,
  };
}
async function routeEstimate(from, to) {
  const u = "https://router.project-osrm.org/route/v1/driving/" + from.lon + "," + from.lat + ";" + to.lon + "," + to.lat + "?overview=full&geometries=geojson";
  const d = (await (await fetch(u)).json()).routes[0];
  if (!d) throw new Error("no road route");
  const now = Date.now();
  return {
    km: d.distance / 1000,
    line: thinLine(d.geometry.coordinates.map(([lo, la]) => [la, lo])),
    options: OFFSETS.map(m => {
      const dep = new Date(now + m * 60000), f = usualTraffic(dep);
      const secs = d.duration * f;
      return { depart: +dep, mins: Math.max(1, Math.round(secs / 60)), arrive: +dep + secs * 1000, level: level(f) };
    }),
    live: false,
  };
}

async function planTrip(q) {
  const pos = await precisePosition();
  let from = pos;
  if (!from) { const c = await findPlace(recall("city") || settings().city); if (c) from = c; }
  if (!from) return { text: "I can't tell where you are, sir. Allow location for Nova and ask me again." };
  // Which place? One from my last list, or whatever he named
  const known = (lastTrip && lastTrip.places) || [];
  let to = known.find(p => q.includes(p.name.toLowerCase())) ||
           known.find(p => p.name.toLowerCase().split(/\s+/).some(w => w.length > 3 && q.includes(w)));
  if (!to) {
    const m = q.match(/\b(?:leave for|get to|traffic (?:to|in|near|at|around|on)|route to|directions (?:to|for)|take me to|get me to|navigate to|drive to|eta (?:to|for)|how far is|how to reach|reach|go to|way to|where is|where's|map of|map for|locate|show me|near|around|in|at|to)\s+(?:the\s+)?(.+)/);
    let name = m && m[1].replace(/[?.!]+$/, "")
      .replace(/\b(from here|right now|now|today|tonight|please|on (?:the |a )?map|in maps?|the traffic|traffic|for me)\b/g, "").replace(/\s+/g, " ").trim();
    if (name && /^(there|it|that( place)?|this( place)?|where|here|me|where it is|the way)$/.test(name)) name = null;
    if (name) to = await findPlace(name, from);
    if (!to) to = lastDest || known[0] || null;
    // "how's the traffic?" with no place: around his home city
    if (!to && has(q, ["traffic", "jam"])) to = await findPlace(recall("city") || settings().city, from);
  }
  if (!to) return { text: "Which place should I show you, sir? Tell me its name." };
  lastDest = to;
  let r, note = "";
  const key = settings().tomtom;
  if (key) { try { r = await routeTomTom(from, to, key); } catch (e) { note = e.status === 403 || e.status === 401 ? " (Your TomTom key didn't work, so these are estimates.)" : ""; } }
  if (!r) { try { r = await routeEstimate(from, to); } catch (_) { r = null; } }
  if (!r) {   // no road route (too far, across water…): still show where it is
    const trip = { name: to.name, from: { lat: from.lat, lon: from.lon, acc: from.acc ? Math.round(from.acc) : null }, to: { lat: to.lat, lon: to.lon },
      km: +km(from, to).toFixed(0), line: [], options: [], best: 0, live: false,
      gmaps: "https://www.google.com/maps/search/?api=1&query=" + to.lat + "," + to.lon };
    return { text: "Here's " + to.name + " on the map, sir. It's about " + trip.km + " km away, too far for a road route.", trip, map_url: trip.gmaps };
  }
  const now = r.options[0];
  const best = r.options.reduce((a, b) => (b.mins < a.mins - 2 ? b : a), now);
  const trip = {
    name: to.name, from: { lat: from.lat, lon: from.lon, acc: from.acc ? Math.round(from.acc) : null }, to: { lat: to.lat, lon: to.lon },
    km: +r.km.toFixed(1), line: r.line, options: r.options, best: r.options.indexOf(best), live: r.live,
    gmaps: "https://www.google.com/maps/dir/?api=1&origin=" + from.lat + "," + from.lon + "&destination=" + to.lat + "," + to.lon + "&travelmode=driving",
  };
  const facts = "Trip to " + to.name + ", " + trip.km + " km by road. " +
    "Leave now: about " + now.mins + " min, arrive around " + clock(new Date(now.arrive)) + ", " + now.level + " traffic. " +
    (best !== now ? "Best time to leave: " + clock(new Date(best.depart)) + ", about " + best.mins + " min with " + best.level + " traffic. " : "Leaving now is the best time; waiting won't help. ") +
    (trip.km < 1.5 ? "It's close enough to walk, about " + Math.round(trip.km / 5 * 60) + " min on foot. " : "") +
    (r.live ? "This is live traffic." : "Traffic is estimated from usual patterns for this time of day; Google Maps has the live picture.") + note;
  const text = await ask(buildPrompt(false),
    "He asked when to leave and how the traffic looks. Facts:\n" + facts +
    "\nThe route map is already open on his screen; never say you can't show a map." +
    "\nTell him in 2 or 3 short sentences: when to leave, the ETA and the traffic. Use the times exactly. Mention it's an estimate if it isn't live. Plain speech.");
  return { text, trip, map_url: trip.gmaps };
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

// Web search: GPT-OSS 20B with Groq's browser_search tool; fall back to Wikipedia (still answered by GPT-OSS 20B).
async function searchAnswer(question, long, instruction) {
  try {
    const r = await groq(buildPrompt(long), question + (instruction ? "\n" + instruction : ""), { search: true });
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
  let sources = [], map_url = null, text, chips = null, trip = null, cards = null, reminder = null;
  const offered = awaitingLeave; awaitingLeave = false;

  if (has(q, REMIND) || has(q, ["my reminders", "any reminders"])) {
    if (/\b(cancel|delete|remove|stop|clear)\b/.test(q)) text = cancelReminder(q);
    else if (/\b(what|list|show|any|my reminders)\b/.test(q) && !/remind me (to|about|at|in|that)/.test(q)) text = listRemindersText();
    else { const r = await makeReminder(command); text = r.text; reminder = r.reminder || null; }
  }
  else if ((offered && isYes(q)) || has(q, LEAVE) || has(q, ROUTE) || has(q, MAPWORDS) || /\bmaps?\b/.test(q) ||
           (lastTrip && /\b(leave|go|reach|get there)\b/.test(q) && lastTrip.places.some(p => q.includes(p.name.toLowerCase())))) {
    if (offered && isYes(q) && lastTrip && lastTrip.places.length > 1) {
      text = "Sure! Which one, sir? " + lastTrip.places.slice(0, 3).map(p => p.name).join(", or ") + "?";
      chips = lastTrip.places.slice(0, 3).map(p => ({ label: "🚗 " + p.name, q: "When should I leave for " + p.name + "?" }));
    } else ({ text, trip, map_url = null } = await planTrip(q));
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
    ({ text, sources, map_url, chips = null, cards = null } = await suggestPlaces(command, moodNow));
  }
  else if (has(q, LOCAL)) {
    const pos = has(q, ["near me", "nearby", "around me", "close by"]) ? await getPosition(7000) : null;
    const here = pos ? await placeName(pos.lat, pos.lon) : area;
    map_url = pos ? "https://www.google.com/maps/search/" + encodeURIComponent(command.replace(/near me|nearby|around me|close by/g, "").trim()) + "/@" + pos.lat + "," + pos.lon + ",14z"
                  : mapsSearch(command + " " + area);
    ({ text, sources } = await searchAnswer("Best " + command.replace(/near me|nearby|around me|close by/g, "") + " in " + here + ", top rated", true,
      "List every place with one sentence. Start directly. Plain speech."));
  }
  else if (has(q, NEWS)) {
    ({ text, sources } = await searchAnswer("Latest India news: " + command, false, "Summarise the top 3 stories in plain speech."));
  }
  else if ((docContext(q), docContext.asked || docContext.best >= 2)) {   // a question his documents can answer
    text = await ask(buildPrompt(true), command, { history: history() });
  }
  else if (has(q, STOCK) || isInternet(q)) {
    ({ text, sources } = await searchAnswer(command, needsLong(command)));
  }
  else {
    text = await ask(buildPrompt(needsLong(command)), command, { history: history() });
  }
  const [mood_tag, rest] = splitMood(text);
  return { text: clean(rest), sources, map_url, mood_tag, chips, trip, cards, reminder };
}

// Nova quietly remembers what he tells her about himself
const ABOUT_ME = ["i am ", "i'm ", "im ", "my ", "i live", "i work", "i study", "i have ", "i've got", "call me", "i was born",
                  "i like", "i love", "i enjoy", "i prefer", "i hate", "i don't like", "i dont like", "i always", "i usually", "i'm allergic", "mine is"];
async function autoRemember(text) {
  const t = " " + text.toLowerCase() + " ";
  if (!ABOUT_ME.some(w => t.includes(" " + w)) || /\?\s*$/.test(text.trim())) return [];
  try {
    const known = Object.keys(recallAll()).join(", ");
    const ex = await ask("Pull out lasting personal facts the user states about himself (name, birthday, home, work, family, pets, likes, dislikes, habits, allergies, goals). " +
      "Ignore requests, questions and passing moods. Reuse an existing key when it fits; existing keys: " + (known || "none") + ". " +
      "Reply ONLY as key|value lines, or NONE.", text);
    const saved = [];
    ex.split("\n").forEach(line => {
      if (!line.includes("|")) return;
      const [k, ...rest] = line.split("|"); const key = k.trim().toLowerCase(), v = rest.join("|").trim();
      if (key && v && key.length < 40 && v.length < 160 && !/^none$/i.test(v)) { remember(key, v); saved.push(key); }
    });
    return saved;
  } catch (_) { return []; }
}

async function answer(text, mood, voice, current) {
  wantMood = mood || "auto";
  lastQuery = text || "";
  moodNow = (mood && mood !== "auto") ? mood : (current || "calm");
  voiceStyle = voice || "us";
  const t = text.toLowerCase().trim();
  if (has(t, FAREWELL)) return { text: "Goodbye sir. I'll miss you already.", sources: [], map_url: null, mood: "bye", mood_tag: "sad" };
  if (GREET.includes(t.replace(/[.,!?]+$/, ""))) return { text: "Yes sir!", sources: [], map_url: null, mood: "speak" };
  const command = t.includes("nova") ? t.replace(/nova|hey|hello/g, "").replace(/^[\s,!]+|[\s,!]+$/g, "") : text;
  if (!command) return { text: "Yes sir!", sources: [], map_url: null, mood: "speak" };
  try {
    const learning = has(command.toLowerCase(), REMEMBER) ? Promise.resolve([]) : autoRemember(command);
    const r = await route(command);
    saveConversation(command, r.text);
    const learned = await learning;
    return { ...r, learned, mood: "speak" };
  } catch (e) {
    if (e instanceof NoKey) {
      NovaBrain.onNeedKey && NovaBrain.onNeedKey();
      return { text: "I need your Groq API key first, sir. Tap the gear at the top and paste it in. It's free from console.groq.com.", sources: [], map_url: null, mood: "speak" };
    }
    if (e.status === 401) return { text: "Groq says that API key isn't valid, sir. Check it in settings.", sources: [], map_url: null, mood: "speak" };
    if (e.status === 429) return { text: "Groq's rate limit hit, sir. Give me a few seconds and ask again.", sources: [], map_url: null, mood: "speak" };
    if (e.status === 404 || /model/i.test(e.message)) return { text: "Groq couldn't run my brain (GPT-OSS 20B) just now, sir: " + e.message.slice(0, 120), sources: [], map_url: null, mood: "speak" };
    console.error(e);
    return { text: "Sorry sir, something went wrong: " + e.message, sources: [], map_url: null, mood: "speak" };
  }
}

// ── His documents: full text kept on the phone, searched when he asks ──
const DOC_LIMIT = 400000;            // characters across all documents (localStorage is ~5 MB)
const docs = () => LS.get("docs", []);
function saveDoc(name, text, pages) {
  let list = docs().filter(d => d.name !== name);
  list.push({ id: Math.random().toString(36).slice(2, 9), name, pages, text: text.slice(0, 200000), added: Date.now() });
  while (list.reduce((n, d) => n + d.text.length, 0) > DOC_LIMIT && list.length > 1) list.shift();   // drop the oldest
  try { LS.set("docs", list); } catch (_) { list = list.slice(-1); LS.set("docs", list); }
}
let lastQuery = "";
function docContext(q) {
  const list = docs(); if (!list.length) return "";
  const words = (q.toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter(w => !["the","and","what","who","when","where","which","does","did","have","about","tell","from","with","that","this","your","you","for","are","was","nova","sir","please","know","can"].includes(w));
  const wantsDocs = /\b(cv|resume|résumé|document|pdf|file|my profile|my notes|i uploaded|my report)\b/.test(q.toLowerCase());
  const chunks = [];
  list.forEach(d => { for (let i = 0; i < d.text.length; i += 1200) chunks.push({ name: d.name, i, t: d.text.slice(i, i + 1400) }); });
  chunks.forEach(c => { const low = c.t.toLowerCase(); c.score = words.reduce((n, w) => n + (low.split(w).length - 1), 0) + (wantsDocs && c.i === 0 ? 3 : 0); });
  const top = chunks.filter(c => c.score > 0).sort((a, b) => b.score - a.score).slice(0, wantsDocs ? 4 : 3);
  docContext.best = top.length ? top[0].score : 0; docContext.asked = wantsDocs;
  if (!top.length) return "";
  return "\n\nFrom documents he gave you (use them to answer, mention the document when helpful):\n" +
         top.map(c => "[" + c.name + "] " + c.t).join("\n---\n");
}

// Read a document he gave Nova and keep the facts about him
async function learnFromDocument(name, text, pages) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length < 40) return { saved: [], note: "empty" };
  saveDoc(name, clean, pages || 1);
  const parts = [];
  for (let i = 0; i < clean.length && parts.length < 5; i += 9000) parts.push(clean.slice(i, i + 9000));
  const saved = new Set();
  for (const part of parts) {
    const known = Object.keys(recallAll()).join(", ");
    const ex = await ask("You read a document the user gave you about himself, called '" + name + "'. " +
      "Extract every lasting personal fact about HIM: name, age or birthday, contact city, education, school or college, degrees, jobs, employers, roles, skills, projects, achievements, languages, interests, family, health notes, goals. " +
      "Skip facts about other people unless they relate to him (e.g. 'sister|Riya'). Reuse existing keys when they fit; existing keys: " + (known || "none") + ". " +
      "Never include passwords, ID numbers, bank or card details. Reply ONLY as key|value lines, at most 40, or NONE.", part, { max: 1500 });
    ex.split("\n").forEach(line => {
      if (!line.includes("|")) return;
      const [k, ...rest] = line.split("|"); const key = k.replace(/^[-*\d.\s]+/, "").trim().toLowerCase(), v = rest.join("|").trim();
      if (!key || !v || key.length > 40 || v.length > 200 || /^none$/i.test(v)) return;
      if (/password|passport|aadhaar|pan number|ssn|account number|card number|cvv|otp/.test(key)) return;
      remember(key, v); saved.add(key);
    });
  }
  const m = mem(); m.conversations.push({ time: new Date().toISOString(), user: "[gave Nova the PDF " + name + "]", nova: "Learned " + saved.size + " facts" });
  m.conversations = m.conversations.slice(-50); saveMem(m);
  return { saved: [...saved] };
}

window.NovaBrain = {
  answer, settings, LS, DEFAULT_MODEL, learnFromDocument,
  docs: () => docs().map(d => ({ id: d.id, name: d.name, pages: d.pages, chars: d.text.length, added: d.added })),
  deleteDoc: id => LS.set("docs", docs().filter(d => d.id !== id)),
  facts: recallAll, remember, forget, clock: clockInfo, syncClock, tzOffset,
  reminders: () => reminders().filter(r => !r.done).sort((a, b) => a.at - b.at),
  cancelReminderById: id => { saveReminders(reminders().filter(r => r.id !== id)); armReminders(); },
  calendarLinks, armReminders, whenText,
  ntfy: { topic: ntfyTopic, set: t => LS.set("ntfy", t) },
  conversations: () => mem().conversations,
  clearConversations: () => { const m = mem(); m.conversations = []; saveMem(m); },
  memoryCount: () => Object.keys(mem().facts).length,
  clearMemory: () => saveMem({ facts: {}, conversations: [] }),
  onReminder: null, onNeedKey: null,
};
})();
