{
const C = window.ParkingCore;
const I = window.ParkingI18n;
const TBILISI = [41.6938, 44.8015]; // თავისუფლების მოედანი
const LOCALE = { ka: 'ka-GE', en: 'en-GB', ru: 'ru-RU' };
const F_DEFAULT = { free: true, taken: true, lots: true, freeOnly: false, ev: false, dis: false, demo: true };

const S = {
  spots: [], me: TBILISI, real: false, dest: null, radius: 500, mode: 'local',
  picking: null, lastReport: 0, lang: 'ka', f: { ...F_DEFAULT },
  osm: null, osmM: null, osmLoading: false, osmFailed: false,
  car: null, results: [], note: null, installEvt: null,
};

const $ = id => document.getElementById(id);
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const t = (k, v) => I.t(S.lang, k, v);
const fmtD = m => m < 1000 ? Math.max(10, Math.round(m / 10) * 10) + ' ' + t('m') : (m / 1000).toFixed(1).replace(/\.0$/, '') + ' ' + t('km');
const ago = ts => { const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? t('just_now') : t('min_ago', { n: m }); };
const nav = (p, mode = 'driving') => `https://www.google.com/maps/dir/?api=1&destination=${Number(p[0])},${Number(p[1])}&travelmode=${mode}`;
const ref = () => S.dest ? [S.dest.lat, S.dest.lng] : S.me;
const fromRef = p => t(S.dest ? 'from_place' : 'from_you', { d: fmtD(C.dist(ref(), p)) });
const areaName = a => I.area(S.lang, a);
const nameOf = o => (S.lang === 'en' && o.ne) || (S.lang === 'ru' && o.nr) || o.n || '';
const hhmm = ts => new Date(ts).toLocaleTimeString(LOCALE[S.lang], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

// ---------- შენახული პარამეტრები ----------
function readJSON(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function writeJSON(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }
const prefs = readJSON('tp-prefs') || {};
if (I.LANGS.includes(prefs.lang)) S.lang = prefs.lang;
if ([300, 500, 1000, 2000].includes(prefs.radius)) S.radius = prefs.radius;
if (prefs.f && typeof prefs.f === 'object') for (const k in F_DEFAULT) if (typeof prefs.f[k] === 'boolean') S.f[k] = prefs.f[k];
if (prefs.demo === false) S.f.demo = false; // ძველი ვერსიის პარამეტრი
const savedCar = readJSON('tp-car');
if (savedCar && Number.isFinite(savedCar.lat) && Number.isFinite(savedCar.lng)) S.car = savedCar;
const savePrefs = () => writeJSON('tp-prefs', { lang: S.lang, radius: S.radius, f: S.f });
const saveCar = () => { try { S.car ? writeJSON('tp-car', S.car) : localStorage.removeItem('tp-car'); } catch {} };

// ---------- რუკა ----------
const map = L.map('map', { zoomControl: false }).setView(TBILISI, 15);
L.control.zoom({ position: 'topright' }).addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, crossOrigin: true,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
const mq = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => { const th = document.documentElement.dataset.theme; return th ? th === 'dark' : mq.matches; };
function setTheme() { map.getContainer().classList.toggle('dark-map', isDark()); }
setTheme();
mq.addEventListener('change', setTheme);
const themeObserver = new MutationObserver(setTheme);
themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

const SVG = {
  car: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M5.2 10.5l1.5-3.9A2.2 2.2 0 0 1 8.8 5h6.4a2.2 2.2 0 0 1 2.1 1.6l1.5 3.9A2.3 2.3 0 0 1 21 12.8V17a1 1 0 0 1-1 1h-1.2a2.2 2.2 0 0 1-4.4 0H9.6a2.2 2.2 0 0 1-4.4 0H4a1 1 0 0 1-1-1v-4.2a2.3 2.3 0 0 1 2.2-2.3zm2.1 0h9.4l-1.1-3a.8.8 0 0 0-.8-.5H9.2a.8.8 0 0 0-.8.5zM6.5 15.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4zm11 0a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M13.5 2L4.5 14h6l-1 8 9-12h-6z"/></svg>',
  wheel: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="3.8" r="1.7" fill="currentColor" stroke="none"/><path d="M11 7.5v5.5h5.5l2.5 5.5"/><path d="M8 10.2a5.5 5.5 0 1 0 7.6 7.3"/></svg>',
  flag: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M6 2h2v20H6zM8 3h11l-2.5 4.5L19 12H8z"/></svg>',
};
document.querySelectorAll('.caric').forEach(e => { e.innerHTML = SVG.car; });

const icon = (cls, html, size) => L.divIcon({ className: cls, html, iconSize: [size, size] });
const PINS = { free: icon('pin free', 'P', 30), taken: icon('pin taken', 'P', 26) };
const LOT_ICON = { paid: icon('lot', 'P', 24), free: icon('lot freelot', 'P', 24) };
const EV_ICON = icon('poi ev', SVG.bolt, 24);
const DIS_ICON = icon('poi dis', SVG.wheel, 24);
const meIcon = real => icon('me-dot' + (real ? '' : ' approx'), '', 20);

const meMarker = L.marker(TBILISI, { icon: meIcon(false), interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(map);
const accCircle = L.circle(TBILISI, { radius: 0, stroke: false, fillColor: '#1450d2', fillOpacity: 0.12, interactive: false }).addTo(map);
const rCircle = L.circle(TBILISI, { radius: S.radius, color: '#1450d2', weight: 1.5, dashArray: '6 6', fill: false, interactive: false }).addTo(map);
const destMarker = L.marker(TBILISI, { icon: icon('poi dest', SVG.flag, 30), zIndexOffset: 900, keyboard: false });
const carMarker = L.marker(TBILISI, { icon: icon('poi carpin', SVG.car, 32), zIndexOffset: 950 });
carMarker.bindPopup(() => `<div class="pop"><b class="st">${esc(t('car_title'))}</b><div class="meta">${esc(t('car_meta_nodist', { time: hhmm(S.car.at) }))}</div><div class="btns"><a class="go" href="${nav([S.car.lat, S.car.lng], 'walking')}" target="_blank" rel="noopener">${esc(t('car_walk'))}</a></div></div>`);

const cluster = count => L.markerClusterGroup({
  disableClusteringAtZoom: 15, maxClusterRadius: 40, showCoverageOnHover: false, spiderfyOnMaxZoom: false,
  iconCreateFunction: c => { const r = count(c.getAllChildMarkers()); return L.divIcon({ className: 'cl ' + r.cls, html: '<b>' + r.n + '</b>', iconSize: [38, 38] }); },
});
const lotsL = cluster(ms => ({ cls: 'lotc', n: ms.length })).addTo(map);
const evL = cluster(ms => ({ cls: 'evc', n: ms.length })).addTo(map);
const disL = L.layerGroup().addTo(map);
const crowd = cluster(ms => {
  const f = ms.filter(m => m._spot && m._spot.status === 'free').length;
  return f ? { cls: 'free', n: f } : { cls: 'taken', n: ms.length };
}).addTo(map);
const markers = new Map();

// ---------- მძღოლების მონიშნული ადგილები ----------
function spotPopup(s) {
  const free = s.status === 'free';
  return `<div class="pop">
    <b class="st ${free ? 'free' : 'taken'}">${esc(t(free ? 'free' : 'taken'))}</b>
    <div>${esc(areaName(s.area))} · ${esc(t('kind_' + s.kind))}</div>
    <div class="meta">${esc(fromRef([s.lat, s.lng]))} · ${esc(t('updated', { ago: ago(s.updated) }))}${s.demo ? ' · ' + esc(t('demo')) : ''}</div>
    <div class="btns">
      <button type="button" data-act="${free ? 'taken' : 'free'}" data-id="${esc(s.id)}">${esc(t(free ? 'set_taken' : 'set_free'))}</button>
      ${free ? `<a class="go" href="${nav([s.lat, s.lng])}" target="_blank" rel="noopener">${esc(t('route'))}</a>` : ''}
    </div></div>`;
}

const visibleSpots = () => S.spots.filter(s => (S.f.demo || !s.demo) && (s.status === 'free' ? S.f.free : S.f.taken));

function renderSpots() {
  const now = Date.now(), seen = new Set(), changed = [];
  for (const s of visibleSpots()) {
    seen.add(s.id);
    const age = (now - s.updated) / 60000;
    const op = s.status === 'free' ? Math.max(0.5, 1 - age / 40) : 0.85;
    let m = markers.get(s.id);
    if (!m) {
      m = L.marker([s.lat, s.lng], { icon: PINS[s.status] || PINS.free, opacity: op });
      m.bindPopup(l => spotPopup(l._spot));
      m._spot = s;
      crowd.addLayer(m);
      markers.set(s.id, m);
    } else {
      if (m._spot.status !== s.status) { m.setIcon(PINS[s.status] || PINS.free); changed.push(m); }
      m.setOpacity(op);
      m._spot = s;
    }
    m.setZIndexOffset(s.status === 'free' ? 500 : 0);
    if (m.isPopupOpen()) m.getPopup().update();
  }
  for (const [id, m] of markers) if (!seen.has(id)) { crowd.removeLayer(m); markers.delete(id); }
  if (changed.length) crowd.refreshClusters(changed);

  const r = ref();
  const near = visibleSpots()
    .filter(s => s.status === 'free')
    .map(s => ({ s, d: C.dist(r, [s.lat, s.lng]) }))
    .filter(x => x.d <= S.radius)
    .sort((a, b) => a.d - b.d);

  $('sum').innerHTML = `<b>${near.length}</b> ${esc(t('sum', { r: fmtD(S.radius) }))}`;
  $('list').innerHTML = !S.f.free
    ? `<li class="empty">${esc(t('f_free'))}: —</li>`
    : near.length
      ? near.slice(0, 40).map(({ s, d }) => `<li>
          <span class="mini" aria-hidden="true">P</span>
          <div><div class="d">${fmtD(d)}</div>
            <div class="meta">${esc(areaName(s.area))} · ${esc(t('kind_' + s.kind))} · ${esc(ago(s.updated))}${s.demo ? ' · ' + esc(t('demo')) : ''}</div></div>
          <div class="btns">
            <button type="button" data-act="show" data-id="${esc(s.id)}">${esc(t('on_map'))}</button>
            <a class="go" href="${nav([s.lat, s.lng])}" target="_blank" rel="noopener">${esc(t('route'))}</a>
          </div></li>`).join('')
      : `<li class="empty">${esc(t('list_empty', { r: fmtD(S.radius) }))}</li>`;
}

// ---------- OpenStreetMap: ავტოსადგომები, დამტენები, შშმ ადგილები ----------
function osmPopup(o, kind) {
  const p = [o.lat, o.lng];
  let title, info = [];
  if (kind === 'lot') {
    title = nameOf(o) || t('lot');
    info.push(t(o.fee === 0 ? 'lot_free' : o.fee === 1 ? 'lot_paid' : 'lot_unknown'));
    if (o.cap) info.push(t('places', { n: o.cap }));
    const ty = { underground: 'lot_underground', 'multi-storey': 'lot_multi', rooftop: 'lot_multi', street_side: 'lot_street', lane: 'lot_street' }[o.type];
    if (ty) info.push(t(ty));
  } else if (kind === 'ev') {
    title = nameOf(o) || t('ev');
    if (nameOf(o)) info.push(t('ev'));
    if (o.op) info.push(o.op);
  } else {
    title = t('dis');
  }
  return `<div class="pop"><b class="st">${esc(title)}</b>
    ${info.length ? `<div>${esc(info.join(' · '))}</div>` : ''}
    <div class="meta">${esc(fromRef(p))} · ${esc(t('osm_src'))}</div>
    <div class="btns"><a class="go" href="${nav(p)}" target="_blank" rel="noopener">${esc(t('route'))}</a></div></div>`;
}

function buildOsm(data) {
  const mk = (o, kind, ic) => { const m = L.marker([o.lat, o.lng], { icon: ic, keyboard: false }); m._o = o; m.bindPopup(() => osmPopup(o, kind)); return m; };
  S.osmM = {
    lots: (data.parking || []).map(o => mk(o, 'lot', o.fee === 0 ? LOT_ICON.free : LOT_ICON.paid)),
    ev: (data.ev || []).map(o => mk(o, 'ev', EV_ICON)),
    dis: (data.dis || []).map(o => mk(o, 'dis', DIS_ICON)),
  };
}

const lotVisible = m => !S.f.freeOnly || m._o.fee === 0;

function applyOsm() {
  if ((S.f.lots || S.f.ev || S.f.dis) && !S.osm) { loadOsm(); return; }
  lotsL.clearLayers(); evL.clearLayers(); disL.clearLayers();
  if (!S.osmM) return;
  if (S.f.lots) lotsL.addLayers(S.osmM.lots.filter(lotVisible));
  if (S.f.ev) evL.addLayers(S.osmM.ev);
  if (S.f.dis) S.osmM.dis.forEach(m => disL.addLayer(m));
}

async function loadOsm() {
  if (S.osm || S.osmLoading) return;
  S.osmLoading = true; S.osmFailed = false;
  renderLots();
  let data = null;
  try { const r = await fetch('osm-parking.json', { cache: 'no-cache' }); if (r.ok) data = await r.json(); } catch {}
  if (!data || !Array.isArray(data.parking)) {
    data = null;
    for (const url of C.OVERPASS) {
      try {
        const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: C.overpassQuery() }) });
        if (r.ok) { data = C.parseOverpass(await r.json()); break; }
      } catch {}
    }
  }
  S.osmLoading = false;
  if (!data) { S.osmFailed = true; renderLots(); return; }
  S.osm = data;
  buildOsm(data);
  applyOsm();
  renderLots();
}

function renderLots() {
  const el = $('lots');
  if (!S.f.lots) { el.innerHTML = `<li class="empty">${esc(t('lots_off'))}</li>`; return; }
  if (!S.osmM) { el.innerHTML = `<li class="empty">${esc(t(S.osmFailed ? 'lots_fail' : 'lots_loading'))}</li>`; return; }
  const r = ref();
  const near = S.osmM.lots
    .map((m, i) => ({ m, i, d: C.dist(r, [m._o.lat, m._o.lng]) }))
    .filter(x => x.d <= 2000 && lotVisible(x.m))
    .sort((a, b) => a.d - b.d)
    .slice(0, 5);
  el.innerHTML = near.length
    ? near.map(({ m, i, d }) => {
        const o = m._o;
        const info = [t(o.fee === 0 ? 'lot_free' : o.fee === 1 ? 'lot_paid' : 'lot_unknown')];
        if (o.cap) info.push(t('places', { n: o.cap }));
        return `<li>
          <span class="mini lotmini${o.fee === 0 ? ' freelot' : ''}" aria-hidden="true">P</span>
          <div><div class="d">${fmtD(d)}</div><div class="meta">${esc(nameOf(o) || t('lot'))} · ${esc(info.join(' · '))}</div></div>
          <div class="btns">
            <button type="button" data-act="lot" data-i="${i}">${esc(t('on_map'))}</button>
            <a class="go" href="${nav([o.lat, o.lng])}" target="_blank" rel="noopener">${esc(t('route'))}</a>
          </div></li>`;
      }).join('')
    : `<li class="empty">${esc(t('lots_empty'))}</li>`;
}

// ---------- მონაცემები: სერვერი ან ლოკალური რეჟიმი ----------
function loadLocal() {
  const s = readJSON('tp-spots');
  return Array.isArray(s) && s.length ? C.prune(s) : C.makeSeed();
}
const saveLocal = () => writeJSON('tp-spots', S.spots);

async function send(url, payload) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || t('err'));
  return j;
}
async function refresh() {
  try { const r = await fetch('/api/spots', { cache: 'no-store' }); if (r.ok) { S.spots = await r.json(); renderSpots(); } } catch {}
}
async function addSpot(lat, lng) {
  if (S.mode === 'api') { await send('/api/spots', { lat, lng, status: 'free' }); await refresh(); return; }
  if (!C.inBox(lat, lng)) throw new Error(t('only_tbilisi'));
  C.upsert(S.spots, lat, lng, 'free');
  saveLocal(); renderSpots();
}
async function setStatus(id, status) {
  if (S.mode === 'api') { await send('/api/spots/' + encodeURIComponent(id), { status }); await refresh(); return; }
  const s = S.spots.find(x => x.id === id);
  if (s) { s.status = status; s.updated = Date.now(); saveLocal(); renderSpots(); }
}
async function report(lat, lng) {
  if (Date.now() - S.lastReport < 5000) { toast(t('wait')); return; }
  try {
    await addSpot(lat, lng);
    S.lastReport = Date.now();
    if (!S.f.free) { S.f.free = true; savePrefs(); syncChips(); renderSpots(); }
    toast(t(S.mode === 'api' ? 'added_api' : 'added_local'));
  } catch (err) { toast(err.message); }
}

// ---------- მდებარეობა ----------
let watchId = null;
function setNote(key, vars) { S.note = key ? { key, vars } : null; renderNote(); }
function renderNote() {
  $('note').hidden = !S.note;
  if (S.note) $('note').textContent = S.note.vars ? t(S.note.key) + ' ' + t(S.note.vars) : t(S.note.key);
}
function setMe(p) {
  const next = [p.coords.latitude, p.coords.longitude];
  const moved = !S.real || C.dist(S.me, next) > 15;
  S.me = next; S.real = true;
  meMarker.setLatLng(next).setIcon(meIcon(true));
  accCircle.setLatLng(next).setRadius(Math.min(p.coords.accuracy || 0, 500));
  if (!S.dest) rCircle.setLatLng(next);
  setNote(C.inBox(next[0], next[1]) ? null : 'loc_outside');
  if (moved) { renderSpots(); renderLots(); renderCar(); }
}
function noLoc(key) {
  if (S.real) return;
  setNote(key, 'loc_suffix');
  renderSpots(); renderLots();
}
function locate(fly) {
  if (!('geolocation' in navigator)) { noLoc('loc_none'); return; }
  navigator.geolocation.getCurrentPosition(
    p => { setMe(p); if (fly && !S.dest) map.setView(S.me, 16); },
    err => { noLoc(err.code === 1 ? 'loc_denied' : 'loc_fail'); },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 20000 });
  if (watchId === null) watchId = navigator.geolocation.watchPosition(setMe, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
}

// ---------- დანიშნულების ადგილის ძებნა ----------
function showResults(html) { $('results').innerHTML = html; $('results').hidden = !html; }
async function doSearch(q) {
  if (q.length < 2) return;
  showResults(`<li class="info">${esc(t('searching'))}</li>`);
  const u = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
    format: 'jsonv2', q, limit: '6', countrycodes: 'ge', bounded: '1',
    viewbox: `${C.BOX.minLng},${C.BOX.maxLat},${C.BOX.maxLng},${C.BOX.minLat}`, 'accept-language': S.lang,
  });
  try {
    const r = await fetch(u);
    if (!r.ok) throw new Error();
    const j = await r.json();
    S.results = (Array.isArray(j) ? j : []).map(x => {
      const parts = String(x.display_name || '').split(',').map(s => s.trim());
      return { lat: +x.lat, lng: +x.lon, name: x.name || parts[0], sub: parts.slice(1, 4).join(', ') };
    }).filter(x => C.inBox(x.lat, x.lng));
    showResults(S.results.length
      ? S.results.map((x, i) => `<li><button type="button" data-act="dest" data-i="${i}"><b>${esc(x.name)}</b><span>${esc(x.sub)}</span></button></li>`).join('')
      : `<li class="info">${esc(t('search_none'))}</li>`);
  } catch {
    showResults(`<li class="info">${esc(t('search_err'))}</li>`);
  }
}
function setDest(x) {
  S.dest = x;
  destMarker.setLatLng([x.lat, x.lng]).addTo(map);
  rCircle.setLatLng([x.lat, x.lng]);
  $('destname').textContent = x.name;
  $('destbar').hidden = false;
  showResults('');
  $('q').value = x.name;
  $('q').blur();
  map.setView([x.lat, x.lng], 16);
  renderSpots(); renderLots();
}
function clearDest() {
  S.dest = null;
  destMarker.remove();
  rCircle.setLatLng(S.me);
  $('destbar').hidden = true;
  $('q').value = '';
  showResults('');
  map.setView(S.me, 16);
  renderSpots(); renderLots();
}

// ---------- ჩემი მანქანა და ტაიმერი ----------
function parkCar(lat, lng) {
  S.car = { lat, lng, at: Date.now(), end: null, warned: false, done: false };
  saveCar(); renderCar();
  toast(t('car_saved'));
}
const fmtT = ms => {
  const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(x).padStart(2, '0');
};
const gcalDate = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
function renderCar() {
  if (!S.car) { $('car').hidden = true; $('carbtn').hidden = false; carMarker.remove(); return; }
  $('carbtn').hidden = true; $('car').hidden = false;
  carMarker.setLatLng([S.car.lat, S.car.lng]).addTo(map);
  $('carmeta').textContent = S.real
    ? t('car_meta', { d: fmtD(C.dist(S.me, [S.car.lat, S.car.lng])), time: hhmm(S.car.at) })
    : t('car_meta_nodist', { time: hhmm(S.car.at) });
  $('carwalk').href = nav([S.car.lat, S.car.lng], 'walking');
  const on = !!S.car.end;
  $('timeroff').hidden = on; $('timeron').hidden = !on;
  if (on) {
    $('tcal').href = 'https://calendar.google.com/calendar/render?' + new URLSearchParams({
      action: 'TEMPLATE', text: t('cal_title'),
      dates: gcalDate(S.car.end - 10 * 60e3) + '/' + gcalDate(S.car.end),
      details: `https://www.google.com/maps/search/?api=1&query=${S.car.lat},${S.car.lng}`,
    });
  }
  tick();
}
function tick() {
  if (!S.car || !S.car.end) return;
  const left = S.car.end - Date.now();
  const el = $('tleft');
  if (left <= 0) {
    el.textContent = t('timer_over'); el.classList.add('over');
    if (!S.car.done) { S.car.done = true; saveCar(); alertUser(t('timer_end_msg')); }
  } else {
    el.textContent = t('timer_left', { t: fmtT(left) }); el.classList.remove('over');
    if (left <= 10 * 60e3 && !S.car.warned) { S.car.warned = true; saveCar(); alertUser(t('timer_soon')); }
  }
}
setInterval(tick, 1000);
function startTimer(min) {
  if (!S.car) return;
  S.car.end = Date.now() + min * 60e3;
  S.car.warned = min <= 10;
  S.car.done = false;
  saveCar(); renderCar();
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
}
function alertUser(msg) {
  toast(msg, 8000);
  try { navigator.vibrate && navigator.vibrate([300, 150, 300]); } catch {}
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const opts = { body: msg, icon: 'icons/icon-192.png', tag: 'tp-timer' };
  const plain = () => { try { new Notification(t('title'), opts); } catch {} };
  if (navigator.serviceWorker) navigator.serviceWorker.getRegistration().then(r => r ? r.showNotification(t('title'), opts) : plain()).catch(plain);
  else plain();
}

// ---------- ინტერფეისი ----------
let toastTimer;
function toast(m, ms = 3200) {
  const el = $('toast');
  el.textContent = m; el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}
function syncChips() {
  document.querySelectorAll('#radius .chip').forEach(c => { c.textContent = fmtD(+c.dataset.r); c.setAttribute('aria-pressed', String(+c.dataset.r === S.radius)); });
  document.querySelectorAll('#filters .chip').forEach(c => c.setAttribute('aria-pressed', String(!!S.f[c.dataset.f])));
  document.querySelectorAll('#tchips .chip').forEach(c => { const m = +c.dataset.min; c.textContent = m < 60 ? m + ' ' + t('min') : m / 60 + ' ' + t('h'); });
  const fo = document.querySelector('[data-f="freeOnly"]');
  if (fo) fo.disabled = !S.f.lots;
}
function startPick(kind) {
  S.picking = kind;
  $('hinttext').textContent = t(kind === 'car' ? 'hint_car' : 'hint_spot');
  $('hint').hidden = false;
  map.getContainer().classList.add('picking');
}
function stopPick() { S.picking = null; $('hint').hidden = true; map.getContainer().classList.remove('picking'); }

function applyLang() {
  document.documentElement.lang = S.lang;
  document.title = t('doc_title');
  document.querySelectorAll('[data-i18n]').forEach(e => { e.textContent = t(e.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach(e => { e.placeholder = t(e.dataset.i18nPh); });
  document.querySelectorAll('[data-i18n-aria]').forEach(e => { const v = t(e.dataset.i18nAria); e.setAttribute('aria-label', v); if (e.tagName === 'BUTTON') e.title = v; });
  $('lang').value = S.lang;
  $('mode').textContent = t(S.mode === 'api' ? 'mode_api' : 'mode_local');
  if (S.picking) $('hinttext').textContent = t(S.picking === 'car' ? 'hint_car' : 'hint_spot');
  map.closePopup();
  showResults('');
  syncChips(); renderNote(); renderSpots(); renderLots(); renderCar();
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) {
    if (!e.target.closest('#search') && !e.target.closest('#results')) showResults('');
    return;
  }
  const { act, id } = b.dataset;
  if (act === 'show') {
    const m = markers.get(id);
    if (m) crowd.zoomToShowLayer(m, () => m.openPopup());
    return;
  }
  if (act === 'lot') {
    const m = S.osmM && S.osmM.lots[+b.dataset.i];
    if (m) lotsL.zoomToShowLayer(m, () => m.openPopup());
    return;
  }
  if (act === 'dest') { const x = S.results[+b.dataset.i]; if (x) setDest(x); return; }
  if (act === 'car') { if (S.car) { map.setView([S.car.lat, S.car.lng], 18); carMarker.openPopup(); } return; }
  if (act === 'free' || act === 'taken') {
    try {
      await setStatus(id, act);
      map.closePopup();
      toast(t(act === 'free' ? 'thanks_free' : 'thanks_taken'));
    } catch (err) { toast(err.message); }
  }
});

document.querySelectorAll('#radius .chip').forEach(c => c.addEventListener('click', () => {
  S.radius = +c.dataset.r;
  savePrefs(); syncChips();
  rCircle.setRadius(S.radius);
  renderSpots();
  map.fitBounds(rCircle.getBounds(), { padding: [16, 16] });
}));
document.querySelectorAll('#filters .chip').forEach(c => c.addEventListener('click', () => {
  const k = c.dataset.f;
  S.f[k] = !S.f[k];
  savePrefs(); syncChips();
  if (['lots', 'freeOnly', 'ev', 'dis'].includes(k)) { applyOsm(); renderLots(); }
  else renderSpots();
}));
document.querySelectorAll('#tchips .chip').forEach(c => c.addEventListener('click', () => startTimer(+c.dataset.min)));
$('tstop').addEventListener('click', () => { if (S.car) { S.car.end = null; saveCar(); renderCar(); } });
$('cardel').addEventListener('click', () => { S.car = null; saveCar(); renderCar(); toast(t('car_deleted')); });
$('carbtn').addEventListener('click', () => {
  if (!S.real) { toast(t('no_loc_pick')); startPick('car'); return; }
  parkCar(S.me[0], S.me[1]);
});
$('lang').addEventListener('change', () => { S.lang = $('lang').value; savePrefs(); applyLang(); });
$('locate').addEventListener('click', () => { if (S.dest) clearDest(); locate(true); });
$('leave').addEventListener('click', () => {
  if (!S.real) { toast(t('no_loc_pick')); startPick('spot'); return; }
  report(S.me[0], S.me[1]);
});
$('pick').addEventListener('click', () => startPick('spot'));
$('cancelPick').addEventListener('click', stopPick);
$('search').addEventListener('submit', e => { e.preventDefault(); doSearch($('q').value.trim()); });
$('q').addEventListener('keydown', e => { if (e.key === 'Escape') { showResults(''); $('q').blur(); } });
$('destclear').addEventListener('click', clearDest);
map.on('click', e => {
  if (!S.picking) return;
  const kind = S.picking;
  stopPick();
  if (kind === 'car') parkCar(e.latlng.lat, e.latlng.lng);
  else report(e.latlng.lat, e.latlng.lng);
});

// ---------- აპლიკაციად დაყენება (PWA) ----------
addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; $('install').hidden = false; });
addEventListener('appinstalled', () => { $('install').hidden = true; S.installEvt = null; });
$('install').addEventListener('click', async () => {
  const e = S.installEvt;
  if (!e) return;
  e.prompt();
  try { await e.userChoice; } catch {}
  S.installEvt = null; $('install').hidden = true;
});
addEventListener('offline', () => toast(t('offline'), 5000));
addEventListener('online', () => toast(t('online')));
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- გაშვება ----------
async function boot() {
  applyLang();
  try {
    const r = await fetch('/api/spots', { cache: 'no-store' });
    if (!r.ok) throw new Error();
    const data = await r.json();
    if (!Array.isArray(data)) throw new Error();
    S.spots = data; S.mode = 'api';
    const es = new EventSource('/api/events');
    es.onmessage = e => { try { S.spots = JSON.parse(e.data); renderSpots(); } catch {} };
    setInterval(refresh, 60000);
  } catch {
    S.mode = 'local';
    S.spots = loadLocal();
    setInterval(() => {
      const before = S.spots.length;
      S.spots = C.prune(S.spots);
      if (C.simulate(S.spots) || S.spots.length !== before) { saveLocal(); renderSpots(); }
    }, 15000);
  }
  $('mode').textContent = t(S.mode === 'api' ? 'mode_api' : 'mode_local');
  renderSpots();
  applyOsm();
  locate(true);
  setInterval(() => { renderSpots(); renderCar(); }, 60000);
}
boot();
}
