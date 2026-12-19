// ლოგიკა, რომელსაც იყენებს როგორც ბრაუზერი (app.js), ისე სერვერი (server.js).
(function (root) {
  // თბილისის უბნები, რომელთა ირგვლივაც იქმნება სადემონსტრაციო ადგილები
  const HUBS = [
    { name: 'რუსთაველის გამზირი', lat: 41.6995, lng: 44.7975, kinds: ['zone', 'street'] },
    { name: 'თავისუფლების მოედანი', lat: 41.6938, lng: 44.8015, kinds: ['zone', 'lot'] },
    { name: 'ვაკე, ჭავჭავაძის გამზ.', lat: 41.7097, lng: 44.7705, kinds: ['zone', 'street'] },
    { name: 'საბურთალო, პეკინის გამზ.', lat: 41.7238, lng: 44.7672, kinds: ['street', 'zone'] },
    { name: 'მარჯანიშვილი', lat: 41.7092, lng: 44.7995, kinds: ['zone', 'street'] },
    { name: 'ძველი თბილისი', lat: 41.6900, lng: 44.8075, kinds: ['zone', 'lot'] },
    { name: 'დიდუბე', lat: 41.7385, lng: 44.7765, kinds: ['street', 'lot'] },
    { name: 'ისანი', lat: 41.6905, lng: 44.8425, kinds: ['street', 'zone'] },
  ];

  // რამდენ ხანს ითვლება მომხმარებლის შეტყობინება აქტუალურად
  const TTL = { free: 20 * 60e3, taken: 45 * 60e3 };
  // თბილისის საზღვრები (დაახლოებით)
  const BOX = { minLat: 41.62, maxLat: 41.86, minLng: 44.65, maxLng: 45.05 };

  const id = () => Math.random().toString(36).slice(2, 10);

  function dist(a, b) {
    const R = 6371e3, t = Math.PI / 180;
    const dLat = (b[0] - a[0]) * t, dLng = (b[1] - a[1]) * t;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * t) * Math.cos(b[0] * t) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  const inBox = (lat, lng) =>
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= BOX.minLat && lat <= BOX.maxLat && lng >= BOX.minLng && lng <= BOX.maxLng;

  function areaOf(lat, lng) {
    let best = null, bd = Infinity;
    for (const h of HUBS) {
      const d = dist([lat, lng], [h.lat, h.lng]);
      if (d < bd) { bd = d; best = h; }
    }
    return bd < 1500 ? best.name : 'თბილისი';
  }

  function makeSeed(now = Date.now()) {
    const out = [];
    for (const h of HUBS) {
      for (let i = 0; i < 9; i++) {
        out.push({
          id: id(),
          lat: +(h.lat + (Math.random() - 0.5) * 0.007).toFixed(6),
          lng: +(h.lng + (Math.random() - 0.5) * 0.009).toFixed(6),
          status: Math.random() < 0.4 ? 'free' : 'taken',
          kind: h.kinds[i % h.kinds.length],
          area: h.name,
          updated: Math.round(now - Math.random() * 15 * 60e3),
          demo: true,
        });
      }
    }
    return out;
  }

  // სადემონსტრაციო ადგილები დროდადრო იცვლიან მდგომარეობას — „ცოცხალი“ ქალაქის იმიტაცია
  function simulate(spots, now = Date.now()) {
    let n = 0;
    for (const s of spots) {
      if (s.demo && Math.random() < 0.08) {
        s.status = s.status === 'free' ? 'taken' : 'free';
        s.updated = now;
        n++;
      }
    }
    return n;
  }

  // მომხმარებლის ძველი შეტყობინებების წაშლა
  const prune = (spots, now = Date.now()) =>
    spots.filter(s => s.demo || now - s.updated < (TTL[s.status] || TTL.free));

  // ახალი ადგილი, ან უკვე არსებულის განახლება, თუ 10 მ-ში უკვე არის მონიშნული
  function upsert(spots, lat, lng, status, now = Date.now()) {
    const near = spots.find(s => dist([lat, lng], [s.lat, s.lng]) < 10);
    if (near) {
      near.status = status;
      near.updated = now;
      return near;
    }
    const s = {
      id: id(),
      lat: +lat.toFixed(6),
      lng: +lng.toFixed(6),
      status,
      kind: 'street',
      area: areaOf(lat, lng),
      updated: now,
      demo: false,
    };
    spots.push(s);
    return s;
  }

  // OpenStreetMap: თბილისის ავტოსადგომები, დამტენები და შშმ პირთა ადგილები
  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

  function overpassQuery() {
    const b = `${BOX.minLat},${BOX.minLng},${BOX.maxLat},${BOX.maxLng}`;
    return `[out:json][timeout:90];
(
  nwr["amenity"="parking"](${b});
  nwr["amenity"="charging_station"](${b});
  nwr["amenity"="parking_space"]["parking_space"="disabled"](${b});
  nwr["amenity"="parking_space"]["wheelchair"="designated"](${b});
);
out center tags;`;
  }

  function parseOverpass(json) {
    const out = { updated: Date.now(), parking: [], ev: [], dis: [] };
    for (const e of (json && json.elements) || []) {
      const lat = e.lat ?? (e.center && e.center.lat);
      const lng = e.lon ?? (e.center && e.center.lon);
      const g = e.tags || {};
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const p = { lat: +lat.toFixed(5), lng: +lng.toFixed(5) };
      const n = g['name:ka'] || g.name || undefined;
      const ne = g['name:en'] || undefined;
      const nr = g['name:ru'] || undefined;
      if (g.amenity === 'parking') {
        if (g.access === 'private' || g.access === 'no') continue;
        out.parking.push({
          ...p, n, ne, nr,
          fee: g.fee === 'yes' ? 1 : g.fee === 'no' ? 0 : undefined,
          cap: parseInt(g.capacity, 10) || undefined,
          type: g.parking || undefined,
        });
      } else if (g.amenity === 'charging_station') {
        out.ev.push({ ...p, n, ne, nr, op: g.operator || g.brand || undefined });
      } else if (g.amenity === 'parking_space') {
        out.dis.push(p);
      }
    }
    return out;
  }

  const api = { HUBS, TTL, BOX, OVERPASS, id, dist, inBox, areaOf, makeSeed, simulate, prune, upsert, overpassQuery, parseOverpass };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ParkingCore = api;
})(this);
