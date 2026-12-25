/* ============================================================
   Mana Kita? — trip planning, no page code in here.

   Times are hours as decimals: 11.5 is 11.30am, 25 is 1am next day.
   A "stop" is { id, role }; role is what the stop is for in the day
   (eat, sweet or do), because some places can be more than one. A stop
   may carry "gap": hours of free time before setting off for it, and
   "low": true when the cheap order in places.js is the plan.
   ============================================================ */
const Planner = (() => {
  const KM_PER_LITRE = 15;          // compact car
  const MOST_STOPS = 9;

  /* One-way toll estimates between zones, in RM, for a Class 1 car.
     Built from published plaza rates (KESAS 2.00, LDP 2.10, SPRINT 2.00,
     MEX 3.50) plus rough NKVE and ELITE fares. Keys are alphabetical. */
  const TOLL = {
    'subang|west': 0, 'pj|west': 2, 'kl|west': 4, 'north|west': 4, 'south|west': 4.2, 'coast|west': 2,
    'pj|subang': 2.1, 'kl|subang': 2.3, 'north|subang': 4.2, 'south|subang': 4.1, 'coast|subang': 4,
    'kl|pj': 2, 'north|pj': 2.1, 'pj|south': 4.1, 'coast|pj': 6.1,
    'kl|north': 2, 'kl|south': 3.5, 'coast|kl': 6,
    'north|south': 5.5, 'coast|north': 8, 'coast|south': 0
  };

  const rad = d => d * Math.PI / 180;
  function crow(a, b) {
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }

  /* Slower at rush hour on weekdays and through weekend afternoons */
  function traffic(day, t) {
    const h = t % 24, weekend = day === 0 || day === 6;
    if (weekend) return h >= 12 && h < 20 ? 1.15 : 1;
    return (h >= 7 && h < 9.5) || (h >= 17 && h < 20) ? 1.4 : 1;
  }

  /* One journey: distance, minutes and toll */
  function leg(a, b, day, t) {
    const line = crow(a, b);
    if (line < 0.7) return { walk: true, km: +(line * 1.3).toFixed(1), min: Math.max(3, Math.round(line * 1.3 * 14)), toll: 0 };
    const km = line * 1.32;
    // town streets, then main roads, then highway; plus 5 minutes to park
    const drive = Math.min(km, 5) / 22 + Math.min(Math.max(km - 5, 0), 15) / 42 + Math.max(km - 20, 0) / 65;
    const min = Math.round(drive * 60 * traffic(day, t) + 5);
    const toll = a.zone === b.zone || km < 6 ? 0 : TOLL[[a.zone, b.zone].sort().join('|')] ?? 0;
    return { walk: false, km: +km.toFixed(1), min, toll };
  }

  const isOpen = (p, day) => !(p.closed || []).includes(day);
  const hours = (p, day) => (p.by && p.by[day]) || p.open;

  /* RM for two at a place: a walk around, the cheap order, or a normal one */
  const priceOf = (p, role, low) => role === 'do' && p.visit != null ? p.visit : low && p.low ? p.low[0] : p.cost;
  const hasLow = (p, role) => !!p.low && !(role === 'do' && p.visit != null);

  /* Walk through the day and work out every time, distance and cost.
     trip: { from, to, start, end, day, home, people, price, budget }
     budget is the most the whole trip may cost in RM; 0 means no limit. */
  function schedule(trip, stops, byId) {
    let t = trip.start, here = trip.from, km = 0, min = 0, toll = 0, spend = 0;
    const items = stops.map(s => {
      t += s.gap || 0;
      const p = byId(s.id), l = leg(here, p, trip.day, t), [from, to] = hours(p, trip.day);
      const arrive = t + l.min / 60, start = Math.max(arrive, from);
      let leave = start + p.stay / 60, warn = '';
      if (!isOpen(p, trip.day)) warn = 'Closed on this day';
      else if (arrive >= to) warn = 'Closed by the time you arrive';
      else if (leave > to) { if (to - start < p.stay / 60 * 0.6) warn = 'Closes soon after you arrive'; leave = to; }
      if (!warn && start - arrive > 0.5) warn = 'You would be early for opening';
      leave = Math.max(leave, start);
      const cost = Math.round(priceOf(p, s.role, s.low) * trip.people / 2);
      km += l.km; min += l.min; toll += l.toll; spend += cost;
      t = leave; here = p;
      return { stop: s, place: p, leg: l, arrive, start, leave, cost, warn };
    });
    let home = null;
    if (trip.home && items.length) {
      home = leg(here, trip.from, trip.day, t);
      km += home.km; min += home.min; toll += home.toll; t += home.min / 60;
    }
    const drivenKm = items.reduce((n, i) => n + (i.leg.walk ? 0 : i.leg.km), 0) + (home && !home.walk ? home.km : 0);
    const petrol = drivenKm / KM_PER_LITRE * trip.price;
    return { items, home, finish: t, late: t > trip.end + 0.01, km, min, toll, spend, petrol, total: spend + petrol + toll };
  }

  /* Three ways to spend the same day */
  const STYLES = {
    see:  { name: 'See and do',     price: 0.05, soft: 999, sweets: 1, pattern: ['do', 'do', 'sweet'] },
    food: { name: 'Mostly eating',  price: 0.03, soft: 999, sweets: 3, pattern: ['sweet', 'do'] },
    save: { name: 'Keep it cheap',  price: 0.35, soft: 60, sweets: 1, pattern: ['do', 'sweet', 'do'], low: true }
  };

  /* Small repeatable shuffle, so "Try other places" changes the answer */
  function noise(id, seed) {
    let h = 2166136261 ^ seed;
    for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return ((h >>> 0) % 1000) / 1000;
  }

  /* Which places could fit the slot, best first */
  function candidates(trip, places, ctx) {
    const { here, t, role, used, tags = [], spare = [], price = 0.08, soft = 999, stretch = 1, low = false } = ctx, out = [];
    for (const p of places) {
      if (!p.kinds.includes(role) || used.includes(p.id) || !isOpen(p, trip.day)) continue;
      if (trip.status?.[p.id] === 'been') continue;
      if (trip.diet !== 'all' && role !== 'do' && !dietOk(p.diet, trip.diet)) continue;
      if (trip.rain && !p.indoor) continue;
      const far = crow(p, trip.to) * 1.32;
      if (far > trip.to.reach * stretch) continue;
      const l = leg(here, p, trip.day, t), [from, to] = hours(p, trip.day);
      const arrive = t + l.min / 60, start = Math.max(arrive, from), stay = p.stay / 60;
      if (start - arrive > 0.34 || to - start < stay * 0.75) continue;
      const leave = Math.min(start + stay, to);
      if (leave + (trip.home ? leg(p, trip.from, trip.day, leave).min / 60 : 0) > trip.end) continue;
      const mid = (start + leave) / 2, cost = priceOf(p, role, low);
      let score = p.pop * 8 + noise(p.id, trip.seed) * (trip.seed ? 26 : 8) - l.min * 0.8 - far * 0.5 - cost * price;
      if (trip.status?.[p.id] === 'want') score += 30;
      if (p.region === trip.to.id) score += 14;
      if (p.best) score += mid >= p.best[0] && mid <= p.best[1] ? 10 : -6;
      if (!p.indoor && role === 'do' && mid > 11.5 && mid < 16) score -= 12;   // midday heat
      if (tags.includes(p.tag)) score -= 22;
      if (spare.includes(p.id)) score -= 20;
      if (p.kinds[0] !== role) score -= 5;
      if (cost > soft) score -= 40;
      out.push({ place: p, leg: l, score });
    }
    return out.sort((a, b) => b.score - a.score);
  }
  /* Asking for Muslim-owned also accepts certified; friendly accepts all three */
  const RANK = { none: 0, friendly: 1, muslim: 2, jakim: 3 };
  const dietOk = (has, want) => RANK[has] >= RANK[want];

  /* Fill the day from start to end, one stop at a time */
  function build(trip, places, styleId, spare = [], tweak = {}) {
    const style = { ...STYLES[styleId], ...tweak }, stops = [], tags = [];
    let t = trip.start, here = trip.from, lunch = false, dinner = false, sweets = 0, step = 0, gap = 0;
    while (stops.length < MOST_STOPS) {
      const eta = t + (stops.length ? 12 : leg(here, trip.to, trip.day, t).min) / 60;
      const roles = [];
      if (!lunch && eta >= 11 && eta < 15) roles.push('eat');
      if (!dinner && eta >= 18 && eta < 21.75) roles.push('eat');
      const sweetOk = sweets < style.sweets || (eta > 21 && sweets < style.sweets + 1);
      const next = style.pattern[step % style.pattern.length];
      if (!stops.length && eta < 11) roles.push('sweet');             // start early days with breakfast
      if (next === 'sweet' && sweetOk) roles.push('sweet', 'do'); else roles.push('do', ...(sweetOk ? ['sweet'] : []));

      let chosen = null, role = null;
      search: for (const stretch of [1, Math.max(1, Math.min(1.7, 24 / trip.to.reach))]) for (role of roles) {   // look nearby first, then wider
        const list = candidates(trip, places, { here, t, role, used: stops.map(s => s.id), tags, spare, price: style.price, soft: style.soft, low: style.low, stretch });
        if (list.length) { chosen = list[0]; break search; }
      }
      if (!chosen) {
        // Nothing open right now: idle a little and look again, but not all day
        if (!stops.length || t + 0.5 >= trip.end - 1) break;
        t += 0.25; gap += 0.25; continue;
      }
      const p = chosen.place, [from, to] = hours(p, trip.day);
      const start = Math.max(t + chosen.leg.min / 60, from);
      stops.push({ id: p.id, role, ...(gap && { gap }), ...(style.low && hasLow(p, role) && { low: true }) }); tags.push(p.tag); gap = 0;
      if (role === 'eat') { if (start < 16) lunch = true; else dinner = true; } else step++;
      if (role === 'sweet') sweets++;
      t = Math.min(start + p.stay / 60, to); here = p;
    }
    return stops;
  }

  /* Keep stop k at the time it had before, turning any slack into free time.
     Without this, dropping a stop drags dinner and night stops too early. */
  function settle(trip, stops, byId, k, was) {
    if (!stops[k]) return stops;
    const next = stops.map((s, j) => { if (j !== k) return s; const { gap, ...rest } = s; return rest; });
    const gap = Math.floor((was - schedule(trip, next, byId).items[k].arrive) * 4 + 0.001) / 4;
    if (gap >= 0.5) next[k].gap = gap;
    return next;
  }
  /* A day that already runs late closes the hole instead, to get home sooner */
  function remove(trip, stops, byId, i) {
    const now = schedule(trip, stops, byId), next = stops.filter((_, j) => j !== i);
    return now.late || !next[i] ? next : settle(trip, next, byId, i, now.items[i + 1].arrive);
  }

  /* Bring a day under the budget. First order cheaper at the same places,
     biggest saving first, then swap in cheaper places, and only drop a stop
     when neither helps. Meals are the last thing to go. Any time that frees
     up is filled with free or cheap places, and if money is still left the
     better orders come back. */
  function afford(trip, places, byId, stops) {
    const sum = x => schedule(trip, x, byId);
    if (!trip.budget || sum(stops).total <= trip.budget) return stops;
    const order = (list, i, low) => list.map((s, j) => { if (j !== i) return s; const { low: _, ...rest } = s; return low ? { ...rest, low: true } : rest; });
    const saving = s => { const p = byId(s.id); return hasLow(p, s.role) ? p.cost - p.low[0] : 0; };
    const byGain = low => stops.map((s, i) => i).filter(i => !!stops[i].low !== low && saving(stops[i]) > 0).sort((a, b) => saving(stops[b]) - saving(stops[a]));
    const wasLow = stops.some(s => s.low);
    for (const i of byGain(true)) { if (sum(stops).total <= trip.budget) break; stops = order(stops, i, true); }
    while (stops.length && sum(stops).total > trip.budget) {
      const need = sum(stops).total - trip.budget;
      const cheaper = stops.flatMap((_, i) => options(trip, places, byId, stops, i, false, 99)).filter(o => o.extra < -0.5);
      const enough = cheaper.filter(o => -o.extra >= need).sort((a, b) => b.extra - a.extra);
      const best = enough[0] || cheaper.sort((a, b) => a.extra - b.extra)[0];
      if (best) { stops = best.stops; continue; }
      const less = stops.map((s, i) => {
        const next = remove(trip, stops, byId, i), after = sum(next);
        return { next, rank: (s.role === 'eat' ? 1e6 : 0) + after.items.filter(x => x.warn).length * 1e4 + after.total };
      }).sort((a, b) => a.rank - b.rank);
      stops = less[0].next;
    }
    while (stops.length && stops.length < MOST_STOPS) {
      const sweets = stops.filter(s => s.role === 'sweet').length;
      const more = [...stops, null].flatMap((_, i) => options(trip, places, byId, stops, i, true, 99))
        .filter(o => !o.over && (o.role === 'do' || (o.role === 'sweet' && !sweets))).sort((a, b) => b.score - a.score);
      if (!more.length) break;
      stops = more[0].stops;
    }
    if (!wasLow) for (const i of byGain(false)) { const next = order(stops, i, false); if (sum(next).total <= trip.budget) stops = next; }
    return stops;
  }

  /* Less criss-crossing: trade the times of two stops that are not meals when
     that saves driving and nothing else gets worse. */
  function untangle(trip, byId, stops) {
    const rate = list => {
      const s = schedule(trip, list, byId);
      let bad = s.min + (s.late ? 1e4 : 0) + (trip.budget && s.total > trip.budget ? 1e4 : 0);
      for (const i of s.items) {
        const p = i.place, mid = (i.start + i.leave) / 2;
        if (i.warn) bad += 1e4;
        if (i.leave - i.start < p.stay / 60 * 0.75) bad += 1e3;
        if (p.best && (mid < p.best[0] || mid > p.best[1])) bad += 20;
        if (!p.indoor && i.stop.role === 'do' && mid > 11.5 && mid < 16) bad += 15;
        if (i.stop.role === 'eat' && !(mid >= 11 && mid < 16 || mid >= 17.75 && mid < 22.5)) bad += 1e3;
        bad += (i.start - i.arrive) * 60;
      }
      for (let k = 1; k < list.length; k++) if (list[k].role !== 'do' && list[k - 1].role !== 'do') bad += 30;      // no two sittings in a row
      return bad;
    };
    let best = stops, score = rate(stops);
    for (let again = true, n = 0; again && n < 6; n++) {
      again = false;
      for (let i = 0; i < best.length; i++) for (let j = i + 1; j < best.length; j++) {
        if (best[i].role === 'eat' || best[j].role === 'eat') continue;
        const next = [...best], put = (stop, at) => { const { gap, ...rest } = stop; return best[at].gap ? { ...rest, gap: best[at].gap } : rest; };
        next[i] = put(best[j], i); next[j] = put(best[i], j);
        const now = rate(next);
        if (now < score - 4) { best = next; score = now; again = true; }
      }
    }
    return best;
  }

  function plans(trip, places) {
    const index = new Map(places.map(p => [p.id, p])), byId = id => index.get(id), total = stops => schedule(trip, stops, byId).total;
    // The cheap plan chooses first, and is the cheapest of a few attempts
    const tries = [0.35, 0.7, 1.4].map(price => build(trip, places, 'save', [], { price }));
    const most = Math.max(...tries.map(x => x.length));
    let save = tries.filter(x => x.length >= most - 1).sort((a, b) => total(a) - total(b))[0];
    const ids = stops => stops.map(s => s.id);
    /* Empty hours: free time between stops plus getting home early. A missing meal counts as three. */
    const idle = stops => trip.end - schedule(trip, stops, byId).finish + stops.reduce((n, s) => n + (s.gap || 0), 0) + 3 * Math.max(0, 2 - stops.filter(s => s.role === 'eat').length);
    /* On a budget, also try days planned on cheap orders from the start, and
       take one of those when it leaves clearly less empty time. */
    const fit = (first, style, spare = []) => {
      let best = afford(trip, places, byId, first);
      if (!trip.budget) return best;
      for (const price of [0.35, 1.4]) {
        if (best.length && idle(best) < 0.75) break;
        const next = afford(trip, places, byId, build(trip, places, style, spare, { price, low: true }));
        if (next.length && (!best.length || idle(next) < idle(best) - 0.5)) best = next;
      }
      return best;
    };
    save = fit(save, 'save');
    let see = fit(build(trip, places, 'see', ids(save)), 'see', ids(save));
    const others = [...ids(save), ...ids(see)], food = fit(build(trip, places, 'food', others), 'food', others);
    if (see.length >= save.length - 1 && total(see) < total(save)) [see, save] = [save, see];
    const made = {};
    for (const [id, stops] of Object.entries({ see, food, save })) made[id] = { id, name: STYLES[id].name, stops: untangle(trip, byId, stops) };
    // Where there are few places, two styles can land on the same stops: show those once
    const seen = new Set();
    return ['save', 'see', 'food'].map(id => made[id]).filter((p, i, list) => {
      if (!p.stops.length && list.some(x => x.stops.length)) return false;
      const key = ids(p.stops).sort().join();
      return !seen.has(key) && seen.add(key);
    }).sort((a, b) => Object.keys(STYLES).indexOf(a.id) - Object.keys(STYLES).indexOf(b.id));
  }

  /* Choices for stop i (or for a new stop before i when insert is true).
     Only offers places that keep the rest of the day working. */
  function options(trip, places, byId, stops, i, insert = false, limit = 6) {
    const now = schedule(trip, stops, byId);
    const before = now.items[i - 1], gap = insert ? 0 : stops[i].gap || 0,
      t = (before ? before.leave : trip.start) + gap, here = before ? before.place : trip.from;
    const bad = now.items.filter(x => x.warn).length;
    const roles = insert ? ['do', 'sweet', 'eat'] : [stops[i].role];
    const cheap = insert ? stops.some(s => s.low) : !!stops[i].low;      // stay on cheap orders once a day uses them
    const open = { ...trip, end: Math.max(trip.end, now.finish) };
    const found = new Map(), tags = stops.filter((_, j) => insert || j !== i).map(s => byId(s.id).tag);
    for (const role of roles)
      for (const c of candidates(open, places, { here, t, role, used: stops.map(s => s.id), tags, low: cheap })) {
        if (found.has(c.place.id)) continue;
        const put = low => {
          let next = [...stops]; next.splice(i, insert ? 0 : 1, { id: c.place.id, role, ...(gap && { gap }), ...(low && { low }) });
          const after = now.items[insert ? i : i + 1];
          if (after && !now.late) next = settle(trip, next, byId, i + 1, after.arrive);
          return [next, schedule(trip, next, byId)];
        };
        const canLow = hasLow(c.place, role);
        let low = cheap && canLow, [next, s] = put(low);
        if (!low && canLow && trip.budget && s.total > trip.budget) [next, s] = put(low = true);
        if (s.finish > open.end + 0.01 || s.items.filter(x => x.warn).length > bad) continue;
        found.set(c.place.id, { ...c, role, low, stops: next, extra: s.total - now.total, over: !!trip.budget && s.total > trip.budget, finish: s.finish });
      }
    return [...found.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /* Switch one stop between the cheap order and the normal one */
  const reorder = (stops, i) => stops.map((s, j) => { if (j !== i) return s; const { low, ...rest } = s; return low ? rest : { ...rest, low: true }; });

  function clock(t) {
    const m = Math.round(t * 60 / 5) * 5, h = Math.floor(m / 60) % 24, mm = m % 60;
    return `${h % 12 || 12}${mm ? '.' + String(mm).padStart(2, '0') : ''}${h < 12 ? 'am' : 'pm'}`;
  }
  const span = min => min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;

  return { leg, schedule, plans, options, remove, reorder, priceOf, hasLow, clock, span, crow, STYLES };
})();
if (typeof module !== 'undefined') module.exports = Planner;
