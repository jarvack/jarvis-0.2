// Weather for the dashboard and the briefing, from Open-Meteo (free, no key, no account). It's sent the town's
// coordinates and nothing else. The town is the one typed in the dashboard's settings.
const CODES = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Light showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorms', 96: 'Storms with hail', 99: 'Storms with hail' };
export const sky = (c) => CODES[c] ?? 'Unknown';
const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
const getJson = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(15_000) }); if (!r.ok) throw new Error(`weather ${r.status}`); return r.json(); };

/** "Rockville, MD" → { name, lat, lon, us }. Throws when there's no such place. */
export async function findPlace(text, get = getJson) {
  const [town, ...rest] = String(text ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!town) throw new Error('Type a town, like “Rockville, MD”.');
  const want = rest.map((r) => (STATES[r.toUpperCase()] ?? r).toLowerCase());
  const { results = [] } = await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(town)}&count=20&language=en&format=json`);
  const fits = (p) => want.every((w) => [p.admin1, p.country, p.country_code, p.admin2].some((x) => String(x ?? '').toLowerCase() === w));
  const p = results.find(fits);
  if (!p) throw new Error(`I couldn't find ${text}. Try the town and state, like “Rockville, MD”.`);
  return { name: p.country_code === 'US' && p.admin1 ? `${p.name}, ${p.admin1}` : `${p.name}, ${p.country ?? ''}`.replace(/, $/, ''), lat: p.latitude, lon: p.longitude, us: p.country_code === 'US' };
}
/** What a town is known for, from Wikipedia, when it has a page that's really about that place. → { text, url } or null. */
export async function aboutTown(p, get = getJson) {
  for (const title of [p.name, p.name.split(',')[0]]) {
    const j = await get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`).catch(() => null), c = j?.coordinates;
    if (j?.type === 'standard' && c && Math.abs(c.lat - p.lat) < 0.6 && Math.abs(c.lon - p.lon) < 0.8 && j.extract) return { text: String(j.extract).replace(/\s+/g, ' ').slice(0, 700), url: /^https:\/\/en\.wikipedia\.org\//.test(j.content_urls?.desktop?.page ?? '') ? j.content_urls.desktop.page : null };
  }
  return null;
}
export async function readWeather(place, get = getJson) {
  const j = await get(`https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&forecast_days=6&timezone=auto${place.us ? '&temperature_unit=fahrenheit&wind_speed_unit=mph' : ''}`);
  const r = (v) => (Number.isFinite(v) ? Math.round(v) : null), c = j.current ?? {}, d = j.daily ?? {}, h = j.hourly ?? {};
  const from = Math.max(0, (h.time ?? []).findIndex((t) => t >= String(c.time ?? '').slice(0, 13)));
  return {
    at: Date.now(), unit: place.us ? '°F' : '°C', wind: place.us ? 'mph' : 'km/h',
    now: { temp: r(c.temperature_2m), feels: r(c.apparent_temperature), humidity: r(c.relative_humidity_2m), wind: r(c.wind_speed_10m), sky: sky(c.weather_code), code: c.weather_code },
    hours: (h.time ?? []).slice(from, from + 12).map((t, i) => ({ t: t.slice(11, 16), temp: r(h.temperature_2m?.[from + i]), rain: r(h.precipitation_probability?.[from + i]) })),
    days: (d.time ?? []).map((t, i) => ({ day: t, high: r(d.temperature_2m_max?.[i]), low: r(d.temperature_2m_min?.[i]), rain: r(d.precipitation_probability_max?.[i]), sky: sky(d.weather_code?.[i]), code: d.weather_code?.[i], sunrise: d.sunrise?.[i]?.slice(11, 16), sunset: d.sunset?.[i]?.slice(11, 16) })),
  };
}
export const weatherLine = (w, place) => (w ? `${place}: ${w.now.temp}${w.unit}, ${w.now.sky.toLowerCase()}, feels ${w.now.feels}; today ${w.days[0]?.low} to ${w.days[0]?.high}${w.unit}, ${w.days[0]?.sky.toLowerCase()}, ${w.days[0]?.rain ?? 0}% chance of rain or snow` : '');
