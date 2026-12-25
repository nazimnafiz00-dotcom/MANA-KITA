/* Run with: node --test */
const { test, assert, PLACES, REGIONS, TOWNS, P, all, byId, trip } = require('./shared.js');

test('every place has the fields the planner needs', () => {
  assert.equal(new Set(PLACES.map(p => p.id)).size, PLACES.length);
  for (const p of PLACES) {
    assert.ok(REGIONS[p.region], p.id);
    assert.ok(p.kinds.length && p.kinds.every(k => ['eat', 'sweet', 'do'].includes(k)), p.id);
    assert.ok(p.open[0] < p.open[1] && p.stay > 0 && Number.isInteger(p.cost), p.id);
    assert.ok(P.crow(p, REGIONS[p.region]) * 1.32 <= REGIONS[p.region].reach, p.id + ' is out of reach of its region');
    assert.ok(p.diet !== 'none' || p.badge, p.id + ' needs a badge');
    if (p.low) assert.ok(Number.isInteger(p.low[0]) && p.low[0] < p.cost && p.low[1], p.id + ' cheap order');
    if (p.kinds[0] !== 'do' && p.id !== 'rebung') assert.ok(p.low, p.id + ' needs a cheap order');   // rebung is a fixed-price buffet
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

test('one name per area, and each area has something free', () => {
  for (const [id, r] of Object.entries(REGIONS)) {
    assert.ok(!/ and |&|,/.test(r.name), r.name);
    assert.ok(PLACES.filter(p => p.region === id && !p.cost).length >= 2, id);
  }
});

test('the example trip gets a full day, with two meals, on RM150', () => {
  // The example trip still gets a full day, with two meals, on RM150
  const t = trip({ budget: 150 });
  for (const p of P.plans(t, all)) {
    assert.ok(p.stops.length >= 5, p.id + ' ' + p.stops.length);
    assert.equal(p.stops.filter(s => s.role === 'eat').length, 2, p.id);
  }
});

test('RM80 for two still fills a day, with two meals', () => {
  // Kuala Selangor and Banting are left out: petrol and toll take a third of it
  for (const id of Object.keys(REGIONS).filter(k => k !== 'kselangor' && k !== 'coast')) for (const day of [0, 3, 6]) {
    const t = trip({ to: { id, ...REGIONS[id] }, budget: 80, day });
    for (const p of P.plans(t, all)) {
      const s = P.schedule(t, p.stops, byId), idle = p.stops.reduce((n, x) => n + (x.gap || 0), 0) + 23 - s.finish;
      const say = `${id} day ${day} ${p.id}: ${p.stops.length} stops, ${idle.toFixed(1)}h empty`;
      assert.ok(s.total <= 80 && p.stops.length >= 7 && idle <= 3.5, say);
      assert.equal(p.stops.filter(x => x.role === 'eat').length, 2, say);
    }
  }
});

test('the cheap order can be switched on and off', () => {
  const t = trip(), save = P.plans(t, all).find(p => p.id === 'save').stops, i = save.findIndex(s => s.low);
  assert.ok(i >= 0, 'the cheap plan uses cheap orders');
  const place = byId(save[i].id), a = P.schedule(t, save, byId), b = P.schedule(t, P.reorder(save, i), byId);
  assert.equal(a.items[i].cost, place.low[0]);
  assert.equal(b.items[i].cost, place.cost);
  assert.deepEqual(P.reorder(P.reorder(save, i), i), save);
});

test('walking around a night market is free, eating there is not', () => {
  const cost = role => P.schedule(trip(), [{ id: 'lorong-tar', role }], byId).items[0].cost;
  assert.equal(cost('do'), 0); assert.ok(cost('eat') > 0);
});

test('clock', () => {
  assert.deepEqual([0, 11, 11.5, 12, 23, 25].map(P.clock), ['12am', '11am', '11.30am', '12pm', '11pm', '1am']);
});
