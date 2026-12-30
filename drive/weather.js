// Weather and air at the destination compared with here, for the trip briefing.
// Open-Meteo: free, no key. Only the two points (here and the destination) are sent, rounded to ~10 km.
const r2 = x => Math.round(x * 10) / 10;           // about 10 km: weather doesn't need more

// India's CPCB AQI from PM2.5 (µg/m³): breakpoints 30/60/90/120/250
const BANDS = [[0, 30, 0, 50, "good"], [30, 60, 50, 100, "satisfactory"], [60, 90, 100, 200, "moderate"],
               [90, 120, 200, 300, "poor"], [120, 250, 300, 400, "very poor"], [250, 500, 400, 500, "severe"]];
export function aqiFromPm25(pm) {
  if (pm == null || !isFinite(pm)) return null;
  const b = BANDS.find(b => pm <= b[1]) || BANDS[BANDS.length - 1];
  const aqi = Math.round(b[2] + (Math.min(pm, b[1]) - b[0]) * (b[3] - b[2]) / (b[1] - b[0]));
  return { aqi, label: b[4], pm: Math.round(pm) };
}

const CODES = { 0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "cloudy", 45: "foggy", 48: "foggy", 51: "drizzle", 53: "drizzle", 55: "drizzle",
  61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "freezing rain", 71: "snow", 73: "snow", 75: "snow", 80: "showers", 81: "showers",
  82: "heavy showers", 95: "thunderstorms", 96: "thunderstorms with hail", 99: "thunderstorms with hail" };
const DIRS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

async function getJSON(url) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}

// here/there: {lat, lon}. Resolves to null pieces rather than failing: the briefing works without weather.
export async function compare(here, there) {
  const lat = `${r2(here.lat)},${r2(there.lat)}`, lon = `${r2(here.lon)},${r2(there.lon)}`;
  const [wx, air] = await Promise.all([
    getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m&timezone=auto`).catch(() => null),
    getJSON(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=pm2_5`).catch(() => null),
  ]);
  const pick = (d, i) => (Array.isArray(d) ? d[i] : i === 0 ? d : null);
  const one = i => { const c = wx && pick(wx, i) && pick(wx, i).current; if (!c) return null;
    return { temp: c.temperature_2m, feels: c.apparent_temperature, rain: c.precipitation, sky: CODES[c.weather_code] || "", code: c.weather_code,
             wind: c.wind_speed_10m, gust: c.wind_gusts_10m, windFrom: DIRS[Math.round(((c.wind_direction_10m || 0) % 360) / 45) % 8] }; };
  const airOne = i => { const c = air && pick(air, i) && pick(air, i).current; return c ? aqiFromPm25(c.pm2_5) : null; };
  return { here: one(0), there: one(1), airHere: airOne(0), airThere: airOne(1) };
}
