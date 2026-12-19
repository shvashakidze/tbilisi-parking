{
const C = window.ParkingCore;
const TBILISI = [41.6938, 44.8015]; // თავისუფლების მოედანი
const KIND = { street: 'ქუჩის პარკირება', zone: 'თბილისის პარკინგის ზონა', lot: 'ავტოსადგომი' };
const S = { spots: [], me: TBILISI, real: false, radius: 500, mode: 'local', picking: false, lastReport: 0 };
const $ = id => document.getElementById(id);
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtD = m => m < 1000 ? Math.max(10, Math.round(m / 10) * 10) + ' მ' : (m / 1000).toFixed(1) + ' კმ';
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'ახლახან' : m + ' წთ წინ'; };
const nav = s => `https://www.google.com/maps/dir/?api=1&destination=${Number(s.lat)},${Number(s.lng)}&travelmode=driving`;

// შენახული პარამეტრები
let prefs = {};
try { prefs = JSON.parse(localStorage.getItem('tp-prefs')) || {}; } catch {}
if ([300, 500, 1000, 2000].includes(prefs.radius)) S.radius = prefs.radius;
if (prefs.demo === false) $('demo').checked = false;
function savePrefs() {
  try { localStorage.setItem('tp-prefs', JSON.stringify({ radius: S.radius, demo: $('demo').checked })); } catch {}
}

// რუკა
const map = L.map('map', { zoomControl: false }).setView(TBILISI, 15);
L.control.zoom({ position: 'topright' }).addTo(map);
const mq = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : mq.matches; };
let tiles = null, tilesDark = null;
function setTiles() {
  const d = isDark();
  if (tiles && d === tilesDark) return;
  tilesDark = d;
  if (tiles) tiles.remove();
  tiles = L.tileLayer('https://{s}.basemaps.cartocdn.com/' + (d ? 'dark_all' : 'rastertiles/voyager') + '/{z}/{x}/{y}{r}.png', {
    subdomains: 'abcd', maxZoom: 20,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  }).addTo(map);
}
setTiles();
mq.addEventListener('change', setTiles);
const themeObserver = new MutationObserver(setTiles);
themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

const PINS = {
  free: L.divIcon({ className: 'pin free', html: 'P', iconSize: [30, 30] }),
  taken: L.divIcon({ className: 'pin taken', html: 'P', iconSize: [26, 26] }),
};
const meIcon = real => L.divIcon({ className: 'me-dot' + (real ? '' : ' approx'), iconSize: [20, 20] });
const meMarker = L.marker(TBILISI, { icon: meIcon(false), interactive: false, zIndexOffset: 1000 }).addTo(map);
const accCircle = L.circle(TBILISI, { radius: 0, stroke: false, fillColor: '#1450d2', fillOpacity: 0.12, interactive: false }).addTo(map);
const rCircle = L.circle(TBILISI, { radius: S.radius, color: '#1450d2', weight: 1.5, dashArray: '6 6', fill: false, interactive: false }).addTo(map);
const markers = new Map();

function popup(s) {
  const free = s.status === 'free';
  return `<div class="pop">
    <b class="st ${free ? 'free' : 'taken'}">${free ? 'თავისუფალია' : 'დაკავებულია'}</b>
    <div>${esc(s.area)} · ${esc(KIND[s.kind] || '')}</div>
    <div class="meta">${fmtD(C.dist(S.me, [s.lat, s.lng]))} შენგან · განახლდა ${ago(s.updated)}${s.demo ? ' · დემო' : ''}</div>
    <div class="btns">
      <button type="button" data-act="${free ? 'taken' : 'free'}" data-id="${esc(s.id)}">${free ? 'უკვე დაკავდა' : 'გათავისუფლდა'}</button>
      ${free ? `<a class="go" href="${nav(s)}" target="_blank" rel="noopener">მარშრუტი</a>` : ''}
    </div></div>`;
}

function render() {
  const showDemo = $('demo').checked, now = Date.now(), seen = new Set();
  const vis = S.spots.filter(s => showDemo || !s.demo);

  for (const s of vis) {
    seen.add(s.id);
    const age = (now - s.updated) / 60000;
    const op = s.status === 'free' ? Math.max(0.5, 1 - age / 40) : 0.85;
    let m = markers.get(s.id);
    if (!m) {
      m = L.marker([s.lat, s.lng], { icon: PINS[s.status] || PINS.free, opacity: op, title: s.area }).addTo(map);
      m.bindPopup(l => popup(l._spot));
      markers.set(s.id, m);
    } else {
      if (m._spot.status !== s.status) m.setIcon(PINS[s.status] || PINS.free);
      m.setOpacity(op);
    }
    m._spot = s;
    m.setZIndexOffset(s.status === 'free' ? 500 : 0);
    if (m.isPopupOpen()) m.getPopup().update();
  }
  for (const [id, m] of markers) if (!seen.has(id)) { m.remove(); markers.delete(id); }

  const near = vis
    .filter(s => s.status === 'free')
    .map(s => ({ s, d: C.dist(S.me, [s.lat, s.lng]) }))
    .filter(x => x.d <= S.radius)
    .sort((a, b) => a.d - b.d);

  $('count').textContent = near.length;
  $('rlabel').textContent = fmtD(S.radius);
  $('list').innerHTML = near.length
    ? near.slice(0, 40).map(({ s, d }) => `<li>
        <span class="mini" aria-hidden="true">P</span>
        <div><div class="d">${fmtD(d)}</div>
          <div class="meta">${esc(s.area)} · ${esc(KIND[s.kind] || '')} · ${ago(s.updated)}${s.demo ? ' · დემო' : ''}</div></div>
        <div class="btns">
          <button type="button" data-act="show" data-id="${esc(s.id)}">რუკაზე</button>
          <a class="go" href="${nav(s)}" target="_blank" rel="noopener">მარშრუტი</a>
        </div></li>`).join('')
    : `<li class="empty">${esc(fmtD(S.radius))} რადიუსში თავისუფალი ადგილი ჯერ არ ჩანს. გაზარდე რადიუსი ან სცადე ცოტა ხანში.</li>`;
}

// მონაცემები: სერვერი (ყველა მომხმარებლისთვის საერთო) ან ლოკალური რეჟიმი
function loadLocal() {
  try {
    const s = JSON.parse(localStorage.getItem('tp-spots'));
    if (Array.isArray(s) && s.length) return C.prune(s);
  } catch {}
  return C.makeSeed();
}
function saveLocal() { try { localStorage.setItem('tp-spots', JSON.stringify(S.spots)); } catch {} }

async function send(url, payload) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'შეცდომა, სცადე თავიდან');
  return j;
}
async function refresh() {
  try { const r = await fetch('/api/spots', { cache: 'no-store' }); if (r.ok) { S.spots = await r.json(); render(); } } catch {}
}

async function addSpot(lat, lng) {
  if (S.mode === 'api') { await send('/api/spots', { lat, lng, status: 'free' }); await refresh(); return; }
  if (!C.inBox(lat, lng)) throw new Error('ადგილი უნდა იყოს თბილისის ფარგლებში');
  C.upsert(S.spots, lat, lng, 'free');
  saveLocal(); render();
}
async function setStatus(id, status) {
  if (S.mode === 'api') { await send('/api/spots/' + encodeURIComponent(id), { status }); await refresh(); return; }
  const s = S.spots.find(x => x.id === id);
  if (s) { s.status = status; s.updated = Date.now(); saveLocal(); render(); }
}

async function report(lat, lng) {
  if (Date.now() - S.lastReport < 5000) { toast('ცოტა მოიცადე და სცადე თავიდან'); return; }
  try {
    await addSpot(lat, lng);
    S.lastReport = Date.now();
    toast(S.mode === 'api' ? 'მადლობა! ადგილი ახლა ყველა მძღოლს უჩანს' : 'ადგილი დაემატა (ჯერჯერობით მხოლოდ ამ მოწყობილობაზე)');
  } catch (err) { toast(err.message); }
}

// მდებარეობა
let watchId = null;
function setMe(p) {
  const next = [p.coords.latitude, p.coords.longitude];
  const moved = !S.real || C.dist(S.me, next) > 15;
  S.me = next; S.real = true;
  meMarker.setLatLng(next).setIcon(meIcon(true));
  accCircle.setLatLng(next).setRadius(Math.min(p.coords.accuracy || 0, 500));
  rCircle.setLatLng(next);
  const out = !C.inBox(next[0], next[1]);
  $('note').hidden = !out;
  if (out) $('note').textContent = 'როგორც ჩანს, თბილისის გარეთ ხარ — აპლიკაცია მხოლოდ თბილისის ადგილებს აჩვენებს.';
  if (moved) render();
}
function noLoc(msg) {
  if (S.real) return;
  $('note').hidden = false;
  $('note').textContent = msg + ' მანძილი ითვლება თავისუფლების მოედნიდან. ადგილის დასამატებლად გამოიყენე „მონიშნე რუკაზე“.';
  render();
}
function locate(fly) {
  if (!('geolocation' in navigator)) { noLoc('ამ ბრაუზერს მდებარეობის განსაზღვრა არ შეუძლია.'); return; }
  navigator.geolocation.getCurrentPosition(
    p => { setMe(p); if (fly) map.setView(S.me, 16); },
    err => { noLoc(err.code === 1 ? 'მდებარეობაზე წვდომა არ არის ნებადართული.' : 'მდებარეობა ვერ განისაზღვრა.'); if (fly && !S.real) map.setView(TBILISI, 15); },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 20000 });
  if (watchId === null) watchId = navigator.geolocation.watchPosition(setMe, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
}

// UI
let toastTimer;
function toast(m) {
  const t = $('toast');
  t.textContent = m; t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 3200);
}
function syncChips() {
  document.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(+c.dataset.r === S.radius)));
}
function startPick() { S.picking = true; $('hint').hidden = false; map.getContainer().classList.add('picking'); }
function stopPick() { S.picking = false; $('hint').hidden = true; map.getContainer().classList.remove('picking'); }

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const { act, id } = b.dataset;
  if (act === 'show') {
    const m = markers.get(id);
    if (m) { map.setView(m.getLatLng(), 18); m.openPopup(); }
    return;
  }
  try {
    await setStatus(id, act);
    map.closePopup();
    toast(act === 'free' ? 'მადლობა! ადგილი მოინიშნა თავისუფლად' : 'მადლობა! ადგილი მოინიშნა დაკავებულად');
  } catch (err) { toast(err.message); }
});
document.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => {
  S.radius = +c.dataset.r;
  savePrefs(); syncChips();
  rCircle.setRadius(S.radius);
  render();
  map.fitBounds(rCircle.getBounds(), { padding: [16, 16] });
}));
$('demo').addEventListener('change', () => { savePrefs(); render(); });
$('locate').addEventListener('click', () => locate(true));
$('leave').addEventListener('click', () => {
  if (!S.real) { toast('ზუსტი მდებარეობა უცნობია — დააჭირე რუკაზე იმ ადგილს'); startPick(); return; }
  report(S.me[0], S.me[1]);
});
$('pick').addEventListener('click', startPick);
$('cancelPick').addEventListener('click', stopPick);
map.on('click', e => { if (S.picking) { stopPick(); report(e.latlng.lat, e.latlng.lng); } });

async function boot() {
  syncChips();
  try {
    const r = await fetch('/api/spots', { cache: 'no-store' });
    if (!r.ok) throw new Error();
    const data = await r.json();
    if (!Array.isArray(data)) throw new Error();
    S.spots = data; S.mode = 'api';
    const es = new EventSource('/api/events');
    es.onmessage = e => { try { S.spots = JSON.parse(e.data); render(); } catch {} };
    setInterval(refresh, 60000);
  } catch {
    S.mode = 'local';
    S.spots = loadLocal();
    setInterval(() => {
      const before = S.spots.length;
      S.spots = C.prune(S.spots);
      if (C.simulate(S.spots) || S.spots.length !== before) { saveLocal(); render(); }
    }, 15000);
  }
  $('mode').textContent = S.mode === 'api' ? '● ცოცხალი კავშირი სერვერთან' : 'ლოკალური რეჟიმი: მონიშვნები მხოლოდ ამ მოწყობილობაზეა';
  render();
  locate(true);
  setInterval(render, 60000); // „N წთ წინ“ განახლება
}
boot();
}
