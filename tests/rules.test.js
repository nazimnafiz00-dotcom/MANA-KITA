/* Every start and area. Slower than the rest, so it has its own file and runs beside them. */
const { test, assert, PLACES, REGIONS, TOWNS, P, all, byId, trip } = require('./shared.js');

test('no plan breaks its own rules, for any start, destination, day or time', () => {
  let n = 0;
  for (const from of Object.values(TOWNS)) for (const [id, r] of Object.entries(REGIONS))
    for (let day = 0; day < 7; day++) for (const [start, end] of [[8, 14], [11, 23], [17, 25]])
      for (const extra of [{}, { rain: true }, { diet: 'muslim', seed: 3 }]) {
        const t = trip({ from, to: { id, ...r }, day, start, end, ...extra });
        const plans = P.plans(t, all);
        assert.equal(new Set(plans.map(p => p.stops.map(x => x.id).sort().join())).size, plans.length, 'no duplicate plans');
        for (const p of plans) {
          const s = P.schedule(t, p.stops, byId); n++;
          assert.ok(!s.late, 'home on time');
          assert.equal(new Set(p.stops.map(x => x.id)).size, p.stops.length, 'no repeats');
          for (const i of s.items) {
            assert.ok(!i.place.closed?.includes(day), i.place.id + ' is closed');
            if (extra.rain) assert.ok(i.place.indoor);
            if (extra.diet && i.stop.role !== 'do') assert.ok(['jakim', 'muslim'].includes(i.place.diet));
          }
        }
      }
  assert.ok(n > 5000, String(n));
});
