/* Run with: node --test */
const test = require('node:test'), assert = require('node:assert');
const { PLACES, REGIONS, TOWNS } = require('../places.js');
const P = require('../planner.js');

const all = PLACES.map(p => ({ zone: REGIONS[p.region].zone, ...p }));
const byId = id => all.find(p => p.id === id);
const trip = o => ({ from: TOWNS['shah-alam'], to: { id: 'kl', ...REGIONS.kl }, day: 6, start: 11, end: 23,
  home: true, people: 2, price: 1.99, diet: 'all', rain: false, seed: 0, status: {}, ...o });

test('every place has the fields the planner needs', () => {
  assert.equal(new Set(PLACES.map(p => p.id)).size, PLACES.length);
  for (const p of PLACES) {
    assert.ok(REGIONS[p.region], p.id);
    assert.ok(p.kinds.length && p.kinds.every(k => ['eat', 'sweet', 'do'].includes(k)), p.id);
    assert.ok(p.open[0] < p.open[1] && p.stay > 0 && Number.isInteger(p.cost), p.id);
    assert.ok(P.crow(p, REGIONS[p.region]) * 1.32 <= REGIONS[p.region].reach, p.id + ' is out of reach of its region');
    assert.ok(p.diet !== 'none' || p.badge, p.id + ' needs a badge');
  }
});

test('Shah Alam to KL on Saturday, 11am to 11pm, gives three full days', () => {
  const t = trip(), plans = P.plans(t, all);
  assert.equal(plans.length, 3);
  for (const p of plans) {
    const s = P.schedule(t, p.stops, byId);
    assert.ok(p.stops.length >= 5, p.id);
    assert.ok(p.stops.filter(x => x.role === 'eat').length === 2, p.id + ' has lunch and dinner');
    assert.ok(s.finish <= 23 && s.finish > 20.5, `${p.id} ends ${s.finish}`);
  }
});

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

test('swapping keeps the day on time, and prices add up', () => {
  const t = trip(), plan = P.plans(t, all)[0], s = P.schedule(t, plan.stops, byId);
  assert.ok(Math.abs(s.total - (s.spend + s.petrol + s.toll)) < 1e-9);
  plan.stops.forEach((_, i) => {
    for (const o of P.options(t, all, byId, plan.stops, i)) {
      const next = P.schedule(t, o.stops, byId);
      assert.ok(!next.late);
      assert.ok(Math.abs(next.total - s.total - o.extra) < 1e-9);
    }
  });
});

test('a budget is never exceeded, and people count towards it', () => {
  for (const from of Object.values(TOWNS)) for (const [id, r] of Object.entries(REGIONS))
    for (const budget of [50, 100, 200, 400]) for (const people of [2, 4]) {
      const t = trip({ from, to: { id, ...r }, budget, people });
      for (const p of P.plans(t, all)) if (p.stops.length) {
        const s = P.schedule(t, p.stops, byId);
        assert.ok(s.total <= budget && !s.late);
        assert.ok(!s.items.some(i => i.warn.startsWith('Closed')));
      }
    }
  // The example trip still gets a full day, with two meals, on RM150
  const t = trip({ budget: 150 });
  for (const p of P.plans(t, all)) {
    assert.ok(p.stops.length >= 5, p.id + ' ' + p.stops.length);
    assert.equal(p.stops.filter(s => s.role === 'eat').length, 2, p.id);
  }
});

test('removing a stop leaves the evening where it was, unless the day runs late', () => {
  const t = trip(), stops = P.plans(t, all)[0].stops, before = P.schedule(t, stops, byId);
  const after = P.schedule(t, P.remove(t, stops, byId, 2), byId);
  assert.ok(Math.abs(after.items.at(-1).start - before.items.at(-1).start) < 0.75);
  const tight = { ...t, end: before.finish - 1 };
  assert.ok(P.schedule(tight, P.remove(tight, stops, byId, 2), byId).finish < before.finish - 0.5);
});

test('visited places are skipped, food scales with people, petrol does not', () => {
  const t = trip(), first = P.plans(t, all)[0].stops;
  const again = P.plans(trip({ status: { [first[0].id]: 'been' } }), all);
  assert.ok(again.every(p => !p.stops.some(s => s.id === first[0].id)));
  const a = P.schedule(t, first, byId), b = P.schedule(trip({ people: 4 }), first, byId);
  assert.ok(Math.abs(b.spend - a.spend * 2) <= first.length);
  assert.equal(a.petrol, b.petrol);
});

test('clock', () => {
  assert.deepEqual([0, 11, 11.5, 12, 23, 25].map(P.clock), ['12am', '11am', '11.30am', '12pm', '11pm', '1am']);
});
