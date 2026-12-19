// ჩამოტვირთავს თბილისის ავტოსადგომებს, დამტენებს და შშმ ადგილებს OpenStreetMap-იდან.
// გაშვება: node scripts/fetch-osm.js [გამოსავალი ფაილი]
// GitHub Actions ამას ყოველ კვირას და ყოველ ატვირთვაზე უშვებს.
const fs = require('fs');
const path = require('path');
const C = require('../public/shared.js');

const out = process.argv[2] || path.join(__dirname, '..', 'public', 'osm-parking.json');

(async () => {
  for (const url of C.OVERPASS) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        body: new URLSearchParams({ data: C.overpassQuery() }),
        headers: { 'user-agent': 'tbilisi-parking-app' },
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = C.parseOverpass(await r.json());
      if (!d.parking.length) throw new Error('no parking found');
      fs.writeFileSync(out, JSON.stringify(d));
      console.log(`parking ${d.parking.length}, chargers ${d.ev.length}, accessible ${d.dis.length} -> ${out}`);
      return;
    } catch (e) {
      console.error(url, e.message);
    }
  }
  process.exit(1);
})();
