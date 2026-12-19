// თბილისის პარკინგი — მარტივი სერვერი დამატებითი პაკეტების გარეშე.
// გაშვება: node server.js   (შემდეგ გახსენი http://localhost:3000)
const http = require('http');
const fs = require('fs');
const path = require('path');
const core = require('./public/shared.js');

const PORT = +process.env.PORT || 3000;
const DEMO = process.env.DEMO !== '0'; // DEMO=0 გამორთავს გამოგონილ ადგილებს
const DATA = path.join(__dirname, 'data.json');
const PUB = path.join(__dirname, 'public');

let spots = load();

function load() {
  let s = [];
  try {
    s = JSON.parse(fs.readFileSync(DATA, 'utf8'));
    if (!Array.isArray(s)) s = [];
  } catch { /* პირველი გაშვება */ }
  s = s.filter(x => !x.demo);
  return DEMO ? s.concat(core.makeSeed()) : s;
}

let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFile(DATA, JSON.stringify(spots.filter(x => !x.demo)), () => {});
  }, 500);
}

// Server-Sent Events: ყველა გახსნილ ბრაუზერს ცვლილება მაშინვე მიუვა
const clients = new Set();
function broadcast() {
  const msg = `data: ${JSON.stringify(spots)}\n\n`;
  for (const c of clients) c.write(msg);
}
function changed() { save(); broadcast(); }

setInterval(() => {
  const before = spots.length;
  spots = core.prune(spots);
  let n = spots.length !== before ? 1 : 0;
  if (DEMO) n += core.simulate(spots);
  if (n) changed();
}, 15000);
setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 25000);

// მარტივი ლიმიტი: ერთი მისამართიდან წუთში მაქსიმუმ 20 შეტყობინება
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const a = (hits.get(ip) || []).filter(t => now - t < 60e3);
  a.push(now);
  hits.set(ip, a);
  return a.length > 20;
}

function readBody(req) {
  return new Promise((ok, fail) => {
    let b = '';
    req.on('data', c => {
      b += c;
      if (b.length > 2048) { fail(new Error('too big')); req.destroy(); }
    });
    req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch (e) { fail(e); } });
  });
}

const json = (res, code, obj) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  try {
    if (p === '/api/spots' && req.method === 'GET') return json(res, 200, spots);

    if (p === '/api/events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      res.write(`data: ${JSON.stringify(spots)}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    if (req.method === 'POST' && (p === '/api/spots' || p.startsWith('/api/spots/'))) {
      if (limited(req.socket.remoteAddress)) return json(res, 429, { error: 'ძალიან ბევრი მოთხოვნა, ცოტა მოიცადე' });
      const b = await readBody(req);
      const status = b.status === 'free' || b.status === 'taken' ? b.status : null;
      if (!status) return json(res, 400, { error: 'არასწორი სტატუსი' });

      if (p === '/api/spots') {
        const lat = Number(b.lat), lng = Number(b.lng);
        if (!core.inBox(lat, lng)) return json(res, 400, { error: 'ადგილი უნდა იყოს თბილისის ფარგლებში' });
        const s = core.upsert(spots, lat, lng, status);
        changed();
        return json(res, 201, s);
      }

      const id = decodeURIComponent(p.slice('/api/spots/'.length));
      const s = spots.find(x => x.id === id);
      if (!s) return json(res, 404, { error: 'ადგილი ვეღარ მოიძებნა' });
      s.status = status;
      s.updated = Date.now();
      changed();
      return json(res, 200, s);
    }

    if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' });

    const file = path.join(PUB, path.normalize(p === '/' ? '/index.html' : p));
    if (!file.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  } catch {
    json(res, 400, { error: 'არასწორი მოთხოვნა' });
  }
}).listen(PORT, () => console.log(`თბილისის პარკინგი: http://localhost:${PORT}`));
