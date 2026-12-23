// The town map: OpenStreetMap data from OpenFreeMap (free, no key), drawn in Jarvis' own colours with the buildings
// standing up. The tiles come from the internet; nothing about the person is sent but the squares they look at.
const S = 'https://tiles.openfreemap.org/';
const by = (...stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops];
const is = (...v) => ['match', ['get', 'class'], v, true, false];
const text = (id, layer, filter, size, color, more = {}) => ({ id, type: 'symbol', source: 'omt', 'source-layer': layer, ...(filter ? { filter } : {}), layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': size, ...more }, paint: { 'text-color': color, 'text-halo-color': '#02070c', 'text-halo-width': 1.4 } });
const road = (id, classes, color, width, more = {}) => ({ id, type: 'line', source: 'omt', 'source-layer': 'transportation', filter: is(...classes), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width, ...more } });
export const STYLE = {
  version: 8, glyphs: `${S}fonts/{fontstack}/{range}.pbf`,
  sources: { omt: { type: 'vector', url: `${S}planet`, attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://openmaptiles.org">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' } },
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': '#040e17' } },
    { id: 'green', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: is('wood', 'grass', 'wetland', 'farmland'), paint: { 'fill-color': ['match', ['get', 'class'], 'wood', '#07222a', '#06191f'], 'fill-opacity': 0.85 } },
    { id: 'use', type: 'fill', source: 'omt', 'source-layer': 'landuse', paint: { 'fill-color': ['match', ['get', 'class'], ['school', 'university', 'college'], '#0f3350', ['stadium', 'pitch', 'playground'], '#0a3a3c', ['residential', 'suburb', 'neighbourhood'], '#061623', '#071a28'], 'fill-opacity': 0.9 } },
    { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': '#07262b', 'fill-opacity': 0.5 } },
    { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': '#0a3a5c' } },
    { id: 'stream', type: 'line', source: 'omt', 'source-layer': 'waterway', paint: { 'line-color': '#11527e', 'line-width': by(10, 0.5, 18, 5) } },
    road('path', ['path', 'track', 'pedestrian'], '#1c5371', by(13, 0.4, 18, 2.4), { 'line-dasharray': [2, 2] }), road('rail', ['rail', 'transit'], '#33617a', by(10, 0.4, 18, 2)),
    road('lane', ['service', 'minor'], '#1c6388', by(12, 0.5, 14, 1.4, 18, 9)), road('street', ['tertiary', 'secondary'], '#2c8dbd', by(9, 0.6, 14, 2.6, 18, 13)),
    road('main-glow', ['primary', 'trunk', 'motorway'], '#6fdcff', by(6, 3, 14, 12, 18, 34), { 'line-blur': by(6, 3, 18, 22), 'line-opacity': 0.22 }), road('main', ['primary', 'trunk', 'motorway'], '#7fdcfb', by(5, 0.6, 14, 3.4, 18, 16)),
    { id: 'line', type: 'line', source: 'omt', 'source-layer': 'boundary', filter: ['<=', ['get', 'admin_level'], 6], paint: { 'line-color': '#5aa8cc', 'line-width': 1, 'line-dasharray': [4, 3], 'line-opacity': 0.6 } },
    { id: 'buildings', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 13, paint: { 'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 5], 0, '#0f4163', 12, '#1a6f9e', 60, '#58c6f2'], 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.82 } },
    text('roads', 'transportation_name', null, by(12, 10, 18, 15), '#a7d8ee', { 'symbol-placement': 'line' }), text('waters', 'water_name', null, 12, '#6fb4dc'),
    text('spots', 'poi', ['all', ['<=', ['coalesce', ['get', 'rank'], 99], 25], ['has', 'name']], 12, '#ffd9a0', { 'text-anchor': 'top', 'text-max-width': 8 }), text('towns', 'place', is('city', 'town', 'village', 'suburb', 'hamlet', 'neighbourhood'), by(6, 11, 14, 19), '#eafaff'),
  ],
};
let ready = null;
const load = () => (ready ??= new Promise((ok, bad) => { const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'vendor/maplibre-gl.css'; const s = document.createElement('script'); s.src = 'vendor/maplibre-gl.js'; s.onload = () => ok(window.maplibregl); s.onerror = () => bad(new Error('map')); document.head.append(c, s); }));

/** A map in an element. onTrouble(true) when tiles can't be reached, (false) once they can. */
export async function townMap(el, place, { onTrouble = () => {} } = {}) {
  const G = await load(), map = new G.Map({ container: el, style: STYLE, center: [place.lon, place.lat], zoom: 14.2, pitch: 56, bearing: -18, attributionControl: { compact: false }, maxPitch: 75 });
  map.addControl(new G.NavigationControl({ visualizePitch: true }), 'bottom-right');
  const pin = document.createElement('div'); pin.className = 'pin'; let mark = new G.Marker({ element: pin }).setLngLat([place.lon, place.lat]).addTo(map);
  let seen = false; map.on('data', (e) => { if (e.dataType === 'source' && e.tile && !seen) { seen = true; onTrouble(false); } }); map.on('error', () => { if (!seen) onTrouble(true); });
  return { resize: () => map.resize(), go(p, zoom = 14.2) { mark.setLngLat([p.lon, p.lat]); map.flyTo({ center: [p.lon, p.lat], zoom, pitch: 56 }); }, tilt(on) { map.easeTo({ pitch: on ? 56 : 0, bearing: on ? -18 : 0 }); map.setLayoutProperty('buildings', 'visibility', on ? 'visible' : 'none'); } };
}
