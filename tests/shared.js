/* What every test file needs */
const test = require('node:test'), assert = require('node:assert');
const { PLACES, REGIONS, TOWNS } = require('../places.js');
const P = require('../planner.js');

const all = PLACES.map(p => ({ zone: REGIONS[p.region].zone, ...p }));
const index = new Map(all.map(p => [p.id, p])), byId = id => index.get(id);
const trip = o => ({ from: TOWNS['shah-alam'], to: { id: 'kl', ...REGIONS.kl }, day: 6, start: 11, end: 23,
  home: true, people: 2, price: 1.99, diet: 'all', rain: false, seed: 0, status: {}, ...o });

/* No plan may cost more than its budget. Split by starting town, so the files can run side by side. */
function checkBudgets(part, parts) {
  Object.values(TOWNS).filter((_, i) => i % parts === part).forEach(from => {
    for (const [id, r] of Object.entries(REGIONS)) for (const budget of [50, 100, 200, 400]) for (const people of [2, 4]) {
      const t = trip({ from, to: { id, ...r }, budget, people });
      for (const p of P.plans(t, all)) if (p.stops.length) {
        const s = P.schedule(t, p.stops, byId);
        assert.ok(s.total <= budget && !s.late);
        assert.ok(!s.items.some(i => i.warn.startsWith('Closed')));
      }
    }
  });
}
module.exports = { checkBudgets, test, assert, PLACES, REGIONS, TOWNS, P, all, byId, trip };
