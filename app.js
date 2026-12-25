/* ============================================================
   Mana Kita? — the page: inputs, plan, map, lists, sheets.
   Places live in places.js, trip logic in planner.js.
   ============================================================ */
{
  const { clock, span } = Planner;
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const KINDS = { eat: 'A meal', sweet: 'Cafe or dessert', do: 'Something to do' };
  const DIETS = { jakim: 'JAKIM Halal', muslim: 'Muslim-Owned', friendly: 'Muslim-friendly, not certified' };
  const BADGE = { jakim: 'Halal', muslim: 'Muslim-owned', friendly: 'Muslim-friendly', none: 'Not stated' };
  const DIET_FILTER = { all: 'Anything', friendly: 'Muslim-friendly or better', muslim: 'Muslim-owned or certified', jakim: 'JAKIM certified only' };
  const FUEL = { budi: [1.99, 'RM1.99 with BUDI95'], full: [3.37, 'RM3.37 unsubsidised'] };

  const BUDGET = Object.fromEntries([['0', 'No limit'], ...[50, 80, 100, 150, 200, 250, 300, 400, 500, 700].map(n => [n, 'RM' + n])]);

  /* ---------- Storage: may be missing or blocked, so always guarded ---------- */
  const store = {
    get(k, or) { try { return JSON.parse(localStorage.getItem('manakita.' + k)) ?? or; } catch { return or; } },
    set(k, v) { try { localStorage.setItem('manakita.' + k, JSON.stringify(v)); return true; } catch { return false; } },
    drop(k) { try { localStorage.removeItem('manakita.' + k); } catch {} }
  };

  /* ---------- Helpers ---------- */
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rm = n => 'RM' + Math.round(n);
  const km = n => (n < 10 ? n.toFixed(1) : Math.round(n)) + ' km';
  const options = (o, on) => Object.entries(o).map(([k, v]) => `<option value="${esc(k)}"${k === String(on) ? ' selected' : ''}>${esc(v)}</option>`).join('');
  const range = (a, b, step) => Array.from({ length: Math.round((b - a) / step) + 1 }, (_, i) => a + i * step);
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  /* ---------- Places: the built-in list plus the ones added here ---------- */
  /* Spots saved by the first version had no pin or opening times; fill those in */
  function upgrade(x) {
    if (x.kinds) return x;
    const region = { 'shah-alam': 'west', 'subang-pj': 'pj', kl: 'kl', 'banting-putrajaya': 'coast' }[x.area] || 'west';
    const cat = x.cats?.[0], kind = cat === 'Dinner' ? 'eat' : cat === 'Cafe' || cat === 'Dessert' ? 'sweet' : 'do';
    return { ...x, region, kinds: [kind], tag: cat || 'Spot', open: [10, 22], stay: 60, indoor: !x.cats?.includes('Outdoor'),
      diet: x.diet === 'porkfree' ? 'friendly' : x.diet || 'none', know: [x.know, x.hours && 'Hours noted: ' + x.hours].filter(Boolean).join(' ') };
  }
  const full = x => ({ ...x, zone: x.zone || REGIONS[x.region].zone, lat: x.lat ?? REGIONS[x.region].lat, lng: x.lng ?? REGIONS[x.region].lng, pop: x.pop ?? 3 });
  const BUILT_IN = PLACES.map(full);
  let custom = store.get('custom', []).map(upgrade);
  const status = store.get('status', {});               // { placeId: 'want' | 'been' }
  const all = () => [...custom.map(full), ...BUILT_IN];
  const byId = id => all().find(p => p.id === id);

  /* ---------- State ---------- */
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const dates = {};
  for (let i = 0; i < 21; i++) {
    const d = new Date(today); d.setDate(d.getDate() + i);
    dates[iso(d)] = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  const dayOf = date => new Date(date + 'T00:00').getDay();
  const nextSaturday = Object.keys(dates).find(d => dayOf(d) === 6);

  const saved = store.get('trip', {});
  const trip = {
    from: TOWNS[saved.from] ? saved.from : store.get('origin', 's') === 'b' ? 'banting' : 'shah-alam',
    to: REGIONS[saved.to] ? saved.to : 'kl',
    date: dates[saved.date] ? saved.date : nextSaturday,
    start: saved.start ?? 11, end: saved.end ?? 23, people: saved.people ?? 2, budget: BUDGET[saved.budget] ? saved.budget : 0,
    diet: DIET_FILTER[saved.diet] ? saved.diet : 'all', rain: !!saved.rain, seed: saved.seed ?? 0,
    fuel: store.get('fuel', 'budi') === 'full' ? 'full' : 'budi'
  };
  let here = null;                     // GPS position, kept in memory only
  let plans = [], active = 'see', open = null, undo = null, view = 'plan', region = 'all', kind = 'all', editing = null;

  /* The trip in the form planner.js wants */
  const forPlanner = () => ({
    from: trip.from === 'me' ? here : TOWNS[trip.from], to: { id: trip.to, ...REGIONS[trip.to] },
    day: dayOf(trip.date), start: trip.start, end: trip.end, home: true, people: trip.people, budget: trip.budget,
    price: FUEL[trip.fuel][0], diet: trip.diet, rain: trip.rain, seed: trip.seed, status
  });
  const current = () => plans.find(p => p.id === active);
  const fromName = () => trip.from === 'me' ? 'your location' : TOWNS[trip.from].name;

  function save() {
    store.set('trip', { ...trip, from: trip.from === 'me' ? 'shah-alam' : trip.from, active, plans: trip.from === 'me' ? null : plans });
    store.set('fuel', trip.fuel);
  }
  function replan() {
    open = undo = null;
    plans = trip.end - trip.start >= 3 ? Planner.plans(forPlanner(), all()) : [];
    if (plans.length && !current()) active = plans[0].id;
    save(); render();
  }

  /* ---------- Google Maps links ---------- */
  const PLACE_TAIL = { kl: 'Kuala Lumpur', pj: 'Selangor', west: 'Selangor', south: 'Malaysia', coast: 'Selangor' };
  const query = p => p.custom && p.pinned ? `${p.lat},${p.lng}` : [p.name, p.where, PLACE_TAIL[p.region]].filter(Boolean).join(', ');
  function directions(points) {
    const q = new URLSearchParams({ api: 1, travelmode: 'driving', destination: points.at(-1) });
    if (points[0]) q.set('origin', points[0]);          // left out, Google starts from where you are
    if (points.length > 2) q.set('waypoints', points.slice(1, -1).join('|'));
    return 'https://www.google.com/maps/dir/?' + q;
  }
  const homeQuery = () => trip.from === 'me' ? (here ? `${here.lat},${here.lng}` : '') : TOWNS[trip.from].name + ', Malaysia';

  /* ============================================================
     PLAN
     ============================================================ */
  function renderTabs(t) {
    $('tabs').hidden = !plans.length;
    $('tabs').style.gridTemplateColumns = `repeat(${plans.length || 1}, minmax(0, 1fr))`;
    $('tabs').innerHTML = plans.map((p, i) => {
      const s = Planner.schedule(t, p.stops, byId), on = p.id === active;
      return `<button data-plan="${p.id}" aria-pressed="${on}" class="min-w-0 text-left px-3 sm:px-6 py-4 ${i ? 'border-l border-line' : 'sm:pl-8'} border-b-2 transition-colors duration-150 ${on ? 'bg-surface border-b-matcha' : 'border-b-transparent hover:bg-surface'}">
        <span class="block text-[14px] leading-5 ${on ? '' : 'text-stone'}">${p.name}</span>
        <span class="block font-serif text-[26px] sm:text-[32px] leading-tight num">${rm(s.total)}</span>
        <span class="block text-[13px] text-stone num !whitespace-normal">${p.stops.length} ${p.stops.length === 1 ? 'stop' : 'stops'}, ${km(s.km)}</span>
      </button>`;
    }).join('');
  }

  const legRow = (l, from, to) => `
    <div class="grid grid-cols-[62px_28px_1fr] sm:grid-cols-[88px_28px_1fr] gap-x-3 items-center min-h-12 text-[13px] text-stone">
      <span></span><span class="justify-self-center h-full border-l border-dashed border-stone/50" aria-hidden="true"></span>
      <p class="flex flex-wrap gap-x-3"><span class="num">${span(l.min)} ${l.walk ? 'walk' : 'drive'}, ${km(l.km)}${l.toll ? `, toll about RM${l.toll.toFixed(2)}` : ''}</span>
        <a class="link inline-flex items-center" target="_blank" rel="noopener" href="${esc(directions([from, to]))}">Live time</a></p>
    </div>`;

  function choiceList(list, base) {
    if (!list.length) return `<p class="py-4 text-stone text-[14px]">Nothing else is open and close enough at this time.</p>`;
    return `<ul class="border border-line bg-surface">${list.map((o, i) => `
      <li class="${i ? 'border-t border-line' : ''}"><button data-choose="${i}" class="w-full text-left px-4 py-3 flex items-baseline gap-4 transition-colors duration-150 hover:bg-paper">
        <span class="min-w-0 flex-1"><span class="block font-medium">${esc(o.place.name)}${status[o.place.id] === 'want' ? ' <span class="text-matcha font-normal">Nak Pergi</span>' : ''}</span>
          <span class="block text-[13px] text-stone">${esc(o.place.tag)}, ${esc(o.place.where || REGIONS[o.place.region].name)}</span></span>
        <span class="text-right text-[13px] text-stone shrink-0 num">${o.leg.walk ? span(o.leg.min) + ' walk' : span(o.leg.min) + ', ' + km(o.leg.km)}
          <span class="block text-ink">${base === 'add' || Math.round(o.extra) ? `${o.extra >= 0 ? 'RM' + Math.round(o.extra) + ' more' : 'RM' + Math.round(-o.extra) + ' less'}` : 'Same price'}</span>${o.over ? '<span class="block text-matcha">Over budget</span>' : ''}</span>
      </button></li>`).join('')}</ul>`;
  }

  let choices = [];
  function renderPlan(t) {
    const plan = current();
    if (!plan) {
      $('plan').innerHTML = `<div class="py-16"><p class="font-serif text-[28px] leading-tight">That is a short trip.</p><p class="mt-2 text-stone">Leave at least three hours between setting off and getting home.</p></div>`;
      return null;
    }
    const s = Planner.schedule(t, plan.stops, byId), spare = t.end - s.finish;
    if (!plan.stops.length && open !== 'add') {
      $('plan').innerHTML = `<div class="py-16"><p class="font-serif text-[28px] leading-tight">Nothing fits this trip.</p><p class="mt-2 text-stone max-w-[46ch]">${t.budget ? `RM${t.budget} for ${t.people} may be too tight once petrol and toll are paid. Try a higher budget or a closer area.` : 'Try a longer day, a different food setting, or untick the rainy day box.'}</p>
        <button data-undo class="btn mt-6" ${undo ? '' : 'hidden'}>Undo</button></div>`;
      return s;
    }
    if (open !== null) choices = Planner.options(t, all(), byId, plan.stops, open === 'add' ? plan.stops.length : typeof open === 'string' ? +open.slice(4) : open, typeof open === 'string');

    const mark = (time, pin, body) => `<div class="grid grid-cols-[62px_28px_1fr] sm:grid-cols-[88px_28px_1fr] gap-x-3 items-start"><p class="num text-[14px] pt-0.5">${time}</p>${pin}<div class="min-w-0">${body}</div></div>`;
    const pin = (n, home) => `<span class="pin ${home ? 'pin-home' : ''}" aria-hidden="true">${n}</span>`;

    const rows = s.items.map((it, i) => {
      const p = it.place, prev = i ? query(s.items[i - 1].place) : homeQuery();
      const wait = it.start - it.arrive, gap = it.stop.gap;
      return `<li>${gap ? `<p class="pl-[114px] sm:pl-[131px] pt-3 text-[13px] text-stone">${span(gap * 60)} free first. <button data-fill="${i}" aria-expanded="${open === 'fill' + i}" class="link min-h-9 text-ink font-medium">${open === 'fill' + i ? 'Never mind' : 'Add a stop here'}</button></p>${open === 'fill' + i ? `<div class="pl-[114px] sm:pl-[131px] pb-3">${choiceList(choices, 'add')}</div>` : ''}` : ''}
        ${legRow(it.leg, prev, query(p))}
        ${mark(`${clock(it.start)}<span class="block text-stone text-[13px]">to ${clock(it.leave)}</span>`, pin(i + 1), `
          <div class="flex items-start justify-between gap-4">
            <h2 class="font-serif text-[26px] leading-[1.1] break-words"><button data-open="${esc(p.id)}" class="text-left underline decoration-transparent decoration-1 underline-offset-4 hover:decoration-ink transition-colors duration-150">${esc(p.name)}</button></h2>
            <p class="num font-medium pt-1">${it.cost ? rm(it.cost) : 'Free'}</p>
          </div>
          <p class="text-[13px] text-stone">${esc(p.tag)}, ${esc(p.where || REGIONS[p.region].name)}</p>
          ${p.vibe ? `<p class="mt-1 max-w-[52ch]">${esc(p.vibe)}</p>` : ''}
          ${it.warn ? `<p class="mt-1 font-medium text-matcha">${it.warn}${wait > 0.5 && it.warn.includes('early') ? `, by ${span(Math.round(wait * 12) * 5)}` : ''}</p>` : ''}
          <div class="flex flex-wrap items-center gap-x-5 text-[14px]">
            ${p.kinds.includes('eat') || p.kinds.includes('sweet') ? `<span class="label ${p.diet === 'none' ? '' : '!text-matcha'}">${esc(p.badge || BADGE[p.diet])}</span>` : ''}
            <button data-swap="${i}" aria-expanded="${open === i}" class="link min-h-11 font-medium">${open === i ? 'Keep this one' : 'Swap'}</button>
            <button data-remove="${i}" class="link min-h-11 text-stone" aria-label="Remove ${esc(p.name)}">Remove</button>
          </div>
          ${open === i ? `<div class="pb-3">${choiceList(choices)}</div>` : ''}`)}</li>`;
    }).join('');

    const line = (a, b) => `<div class="flex justify-between gap-6 py-2 border-t border-line"><dt>${a}</dt><dd class="num">${b}</dd></div>`;
    const stops = s.items.map(i => query(i.place));
    $('plan').innerHTML = `
      <div class="pt-6">${mark(clock(t.start), pin('A', true), `<p class="font-medium pt-0.5">Leave ${esc(fromName())}</p>`)}</div>
      <ol>${rows}</ol>
      <div class="grid grid-cols-[62px_28px_1fr] sm:grid-cols-[88px_28px_1fr] gap-x-3"><span></span><span class="justify-self-center h-full border-l border-dashed border-stone/50" aria-hidden="true"></span>
        <div class="min-w-0"><button data-add aria-expanded="${open === 'add'}" class="link min-h-11 text-[14px] font-medium">${open === 'add' ? 'Never mind' : 'Add a stop'}</button>${open === 'add' ? `<div class="pb-3">${choiceList(choices, 'add')}</div>` : ''}</div></div>
      ${s.home ? legRow(s.home, stops.at(-1), homeQuery()) : ''}
      ${mark(clock(s.finish), pin('A', true), `<p class="font-medium pt-0.5">Back at ${esc(fromName())}</p>
        <p class="text-[14px] ${s.late ? 'text-matcha font-medium' : 'text-stone'}">${s.late ? `${span(Math.max(5, Math.round(-spare * 12) * 5))} later than you wanted. Remove or swap a stop.` : spare >= 0.25 ? `${span(Math.round(spare * 12) * 5)} to spare` : 'Right on time'}</p>`)}

      <div class="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2">
        <a class="btn-solid inline-flex items-center" target="_blank" rel="noopener" href="${esc(directions([homeQuery(), ...stops, homeQuery()]))}">Open route in Google Maps</a>
        <button data-copy class="btn">Copy plan</button>
        <button data-shuffle class="link min-h-11 text-[14px]">Try other places</button>
        <button data-undo class="link min-h-11 text-[14px]" ${undo ? '' : 'hidden'}>Undo</button>
      </div>
      <p id="copied" role="status" class="text-[14px] text-matcha mt-2"></p>

      <section class="mt-8 max-w-[460px]">
        <h2 class="label mb-2">Cost for ${t.people === 1 ? 'one' : t.people}</h2>
        <dl class="text-[15px]">
          ${line('Food and activities', rm(s.spend))}
          ${line(`Petrol, ${km(s.km)}`, 'RM' + s.petrol.toFixed(2))}
          ${line('Toll, estimated', 'RM' + s.toll.toFixed(2))}
          <div class="flex justify-between items-baseline gap-6 py-3 border-t border-ink"><dt class="font-medium">Total</dt><dd class="num text-[22px] font-medium text-matcha">${rm(s.total)}</dd></div>
        </dl>
        ${t.budget ? `<p class="font-medium">${s.total > t.budget ? `RM${Math.ceil(s.total - t.budget)} over your RM${t.budget} budget. Swap or remove a stop.` : `RM${Math.floor(t.budget - s.total)} left from your RM${t.budget} budget.`}</p>` : ''}
        <p class="text-[14px] text-stone num !whitespace-normal">${t.people > 1 ? `About ${rm(s.total / t.people)} each. ` : ''}${span(s.min)} on the road in total.</p>
      </section>`;
    return s;
  }

  /* The plan as plain text, for WhatsApp */
  function asText() {
    const t = forPlanner(), s = Planner.schedule(t, current().stops, byId);
    return [`${fromName()} to ${REGIONS[trip.to].name}, ${new Date(trip.date + 'T00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`, '',
      `${clock(t.start)}  Leave ${fromName()}`,
      ...s.items.map(i => `${clock(i.start)}  ${i.place.name}, ${i.place.where || REGIONS[i.place.region].name} (${i.cost ? rm(i.cost) : 'free'}, ${span(i.leg.min)} ${i.leg.walk ? 'walk' : 'drive'})`),
      `${clock(s.finish)}  Home`, '', `About ${rm(s.total)} for ${t.people}, ${km(s.km)}. Times are estimates.`,
      directions([trip.from === 'me' ? '' : homeQuery(), ...s.items.map(i => query(i.place))])].join('\n');
  }

  /* ============================================================
     MAP
     Tiles come from OpenStreetMap. A plain coastline and town names
     sit underneath, so the map still reads if tiles cannot load.
     ============================================================ */
  const COAST = [[2.05,102.2],[2.341,102.052],[2.376,101.987],[2.422,101.926],[2.395,101.865],[2.451,101.858],[2.501,101.818],[2.586,101.775],[2.596,101.714],[2.628,101.674],[2.652,101.566],[2.689,101.501],[2.717,101.48],[2.792,101.429],[2.819,101.4],[2.834,101.31],[2.849,101.285],[2.895,101.303],[2.912,101.282],[2.972,101.332],[3.003,101.372],[3.077,101.364],[3.113,101.328],[3.254,101.303],[3.32,101.249],[3.349,101.217],[3.379,101.188],[3.482,101.102],[3.601,101.058],[3.69,100.932],[3.768,100.871],[3.9,100.7],[4.6,100.6],[4.6,103],[2.05,103]];
  let map = null, layer = null, shown = '';
  function startMap() {
    if (!window.L) { $('map').innerHTML = '<p class="p-6 text-stone">The map could not load. The plan still works.</p>'; return; }
    map = L.map('map', { scrollWheelZoom: false, dragging: !L.Browser.mobile, zoomSnap: 0.25, minZoom: 8, maxZoom: 18 }).setView([3.05, 101.6], 10);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    map.createPane('ground').style.zIndex = 150;
    L.polygon(COAST, { pane: 'ground', renderer: L.svg({ pane: 'ground' }), stroke: true, color: '#CFCABF', weight: 1, fillColor: '#F1EEE7', fillOpacity: 1, interactive: false }).addTo(map);
    for (const t of Object.values(TOWNS)) L.marker(t, { pane: 'ground', interactive: false, keyboard: false, icon: L.divIcon({ className: 'town', html: t.name, iconSize: null }) }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
    layer = L.layerGroup().addTo(map);
  }
  function drawMap(t, s) {
    if (!map) return;
    const items = s?.items ?? [], key = JSON.stringify([trip.from, t.from, trip.to, items.map(i => i.place.id)]);
    if (key === shown) return;
    shown = key; layer.clearLayers();
    const icon = (n, home) => L.divIcon({ className: '', html: `<span class="pin ${home ? 'pin-home' : ''}">${n}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] });
    const line = (pts, o) => L.polyline(pts, { color: '#2F4F3E', weight: 2, interactive: false, ...o }).addTo(layer);
    const pts = items.map(i => [i.place.lat, i.place.lng]), home = [t.from.lat, t.from.lng];
    if (pts.length) { line([home, pts[0]], { dashArray: '3 6' }); line(pts); line([pts.at(-1), home], { dashArray: '3 6' }); }
    L.marker(home, { icon: icon('A', true), title: fromName(), alt: 'Start: ' + fromName() }).addTo(layer);
    items.forEach((it, i) => L.marker(pts[i], { icon: icon(i + 1), title: it.place.name, alt: `Stop ${i + 1}: ${it.place.name}`, zIndexOffset: 100 })
      .on('click', () => openDetail(it.place.id)).addTo(layer));
    // Frame the stops; the start is included when that does not shrink them to a dot
    const dest = L.latLngBounds(pts.length ? pts : [[t.to.lat, t.to.lng]]), withHome = L.latLngBounds([...pts, home, [t.to.lat, t.to.lng]]);
    const near = Planner.crow(t.from, t.to) < 12;
    map.invalidateSize({ animate: false });
    map.fitBounds(near || !pts.length ? withHome : dest, { padding: [36, 36], maxZoom: 15, animate: false });
  }

  /* ============================================================
     ALL PLACES, NAK PERGI, DAH PERGI
     ============================================================ */
  const ICON = on => `<svg class="icon ${on === 'want' ? '!fill-matcha' : ''} ${on ? 'text-matcha' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v16l-6-4.5L6 20z"/>${on === 'been' ? '<path d="m9.2 9.8 2 2 3.6-3.8"/>' : ''}</svg>`;
  const saveButton = p => `<button data-save="${esc(p.id)}" aria-pressed="${!!status[p.id]}" aria-label="${status[p.id] === 'been' ? 'Dah Pergi: ' : status[p.id] ? 'Remove from Nak Pergi: ' : 'Save to Nak Pergi: '}${esc(p.name)}" class="-mt-2.5 -mr-3 size-11 shrink-0 grid place-items-center text-stone hover:text-matcha transition-colors duration-150">${ICON(status[p.id])}</button>`;
  function hoursText(p) {
    const say = ([a, b]) => b - a >= 24 ? 'Open 24 hours' : `${clock(a)} to ${clock(b)}`;
    return say(p.open) + Object.entries(p.by || {}).map(([d, h]) => `, ${DAYS[d]} ${say(h)}`).join('');
  }
  const closedText = p => {
    const c = p.closed || [];
    if (c.length > 3) return 'Open ' + [1, 2, 3, 4, 5, 6, 0].filter(d => !c.includes(d)).map(d => DAYS[d]).join(' and ') + ' only';
    return c.length ? 'Closed ' + c.map(d => DAYS[d]).join(', ') : '';
  };

  function renderPlaces() {
    const list = all().filter(p => (view === 'all' || status[p.id] === view) && (region === 'all' || p.region === region) && (kind === 'all' || p.kinds.includes(kind)));
    const row = (key, name, opts, on) => `<div role="group" aria-label="${name}" class="no-bar flex gap-6 overflow-x-auto border-b border-line">${Object.entries({ all: name === 'Area' ? 'All areas' : 'Everything', ...opts }).map(([k, v]) =>
      `<button class="tab" data-${key}="${k}" aria-pressed="${on === k}">${esc(v)}</button>`).join('')}</div>`;
    const scroll = [...document.querySelectorAll('#filters .no-bar')].map(e => e.scrollLeft);
    $('filters').innerHTML = row('region', 'Area', Object.fromEntries(Object.entries(REGIONS).map(([k, r]) => [k, r.name])), region) + row('kind', 'Type', KINDS, kind);
    document.querySelectorAll('#filters .no-bar').forEach((e, i) => e.scrollLeft = scroll[i] || 0);
    $('count').textContent = list.length ? `${list.length} ${list.length === 1 ? 'place' : 'places'}${view === 'want' ? ', suggested first in your plans' : view === 'been' ? ', left out of new plans' : ''}`
      : view === 'want' ? 'Nothing here yet. Save a place with its bookmark and plans will suggest it first.' : view === 'been' ? 'Nothing here yet. Mark a place as Dah Pergi and plans will leave it out.' : 'Nothing matches both filters.';
    $('grid').hidden = !list.length;
    $('grid').innerHTML = list.map(p => `
      <li data-open="${esc(p.id)}" class="group flex flex-col p-5 sm:p-6 border-r border-b border-line cursor-pointer transition-colors duration-150 hover:bg-surface">
        <div class="flex items-start justify-between gap-3"><p class="label pt-0.5">${esc(p.tag)}</p>${saveButton(p)}</div>
        <h2 class="font-serif text-[28px] leading-[1.05] mt-2 break-words"><button data-open="${esc(p.id)}" class="text-left underline decoration-transparent decoration-1 underline-offset-4 group-hover:decoration-ink transition-colors duration-150">${esc(p.name)}</button></h2>
        <p class="text-[13px] text-stone mt-1">${esc(p.where || REGIONS[p.region].name)}</p>
        <p class="mt-2 mb-5 max-w-[44ch]">${esc(p.vibe)}</p>
        <div class="mt-auto pt-2 border-t border-line flex justify-between gap-4 text-[14px]">
          <p class="num !whitespace-normal">${esc(hoursText(p))}<span class="block text-stone text-[13px]">${esc(closedText(p))}</span></p>
          <p class="text-right shrink-0"><span class="num">${p.cost ? rm(p.cost) + ' for two' : 'Free'}</span><span class="label block ${p.diet === 'none' ? '' : '!text-matcha'}">${esc(p.badge || BADGE[p.diet])}</span></p>
        </div>
      </li>`).join('');
  }

  /* ============================================================
     DETAILS
     ============================================================ */
  function openDetail(id) {
    const p = byId(id); if (!p) return;
    const q = encodeURIComponent(query(p)), st = status[id];
    const block = (title, body) => body ? `<section class="py-4 border-t border-line grid gap-1 sm:grid-cols-[132px_1fr] sm:gap-4"><h3 class="label">${title}</h3><div class="min-w-0 break-words">${body}</div></section>` : '';
    $('detail').dataset.id = id;
    $('detail').innerHTML = `
      <div class="px-5 sm:px-8 pb-10">
        <div class="sticky top-0 z-10 -mx-5 sm:-mx-8 px-5 sm:px-8 bg-surface border-b border-line flex items-center justify-between gap-4 min-h-16">
          <p class="label">${esc(p.tag)}</p><button data-close class="link text-[14px] min-h-11">Close</button>
        </div>
        <h2 id="detailTitle" class="font-serif text-[40px] leading-[1.02] mt-7 break-words">${esc(p.name)}</h2>
        <p class="mt-2 text-stone">${esc(p.where || REGIONS[p.region].name)}</p>
        ${p.vibe ? `<p class="mt-4 text-[17px]">${esc(p.vibe)}</p>` : ''}
        <div class="flex flex-wrap gap-2 my-6">
          <button data-set="want" aria-pressed="${st === 'want'}" class="chip !min-h-11">Nak Pergi</button>
          <button data-set="been" aria-pressed="${st === 'been'}" class="chip !min-h-11">Dah Pergi</button>
        </div>
        ${block('Cost for two', `<p class="num">${p.cost ? rm(p.cost) : 'Free'}</p>${p.costNote ? `<p class="text-stone">${esc(p.costNote)}</p>` : ''}`)}
        ${block('Dietary', `<p class="font-medium">${esc(DIETS[p.diet] || p.badge || 'Not stated')}</p>${p.dietNote ? `<p class="text-stone">${esc(p.dietNote)}</p>` : ''}`)}
        ${block('Hours', `<p class="num !whitespace-normal">${esc(hoursText(p))}</p><p class="text-stone">${esc(closedText(p) || 'No regular closing day')}</p>`)}
        ${block('Best time', p.best ? `<span class="num">${clock(p.best[0])} to ${clock(p.best[1])}</span>` : '')}
        ${block('Allow', span(p.stay))}
        ${block('Parking', esc(p.parking))}
        ${block(p.kinds[0] === 'do' ? 'What to do' : 'What to order', p.order?.length ? `<ul class="grid gap-1.5">${p.order.map(o => `<li>${esc(o)}</li>`).join('')}</ul>` : '')}
        ${block('Good to know', esc(p.know))}
        <div class="border-t border-line pt-5 flex flex-wrap gap-x-8 gap-y-1">
          <a class="link inline-flex items-center min-h-11 font-medium" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&amp;query=${q}">Open in Google Maps</a>
          <a class="link inline-flex items-center min-h-11 font-medium" target="_blank" rel="noopener" href="https://waze.com/ul?q=${q}&amp;navigate=yes">Open in Waze</a>
        </div>
        ${p.custom ? `<div class="flex gap-8 mt-4 text-[14px] text-stone"><button data-edit class="link min-h-11">Edit this spot</button><button data-delete class="link min-h-11">Delete this spot</button></div>` : ''}
      </div>`;
    if (!$('detail').open) $('detail').showModal();
    $('detail').scrollTop = 0;
  }
  function setStatus(id, value) {
    if (value) status[id] = value; else delete status[id];
    store.set('status', status); render();
  }

  /* ============================================================
     RENDER AND EVENTS
     ============================================================ */
  function render() {
    const n = v => all().filter(p => status[p.id] === v).length;
    $('views').innerHTML = [['plan', 'Plan a day'], ['all', 'All places'], ['want', `Nak Pergi <span class="num">${n('want')}</span>`], ['been', `Dah Pergi <span class="num">${n('been')}</span>`]]
      .map(([k, v]) => `<button class="tab" data-view="${k}" aria-pressed="${view === k}">${v}</button>`).join('');
    $('planner').hidden = view !== 'plan'; $('places').hidden = view === 'plan';
    if (view !== 'plan') return renderPlaces();
    const t = forPlanner(); renderTabs(t); drawMap(t, renderPlan(t));
  }

  /* Redrawing replaces the pressed button; hand focus to its twin */
  function redraw(b, act) {
    const a = [...b.attributes].find(x => x.name.startsWith('data-'));
    act();
    document.querySelector(`button[${a.name}="${CSS.escape(a.value)}"]:not([hidden])`)?.focus({ preventScroll: true });
  }
  function change(stops) { undo = { id: active, stops: current().stops }; current().stops = stops; open = null; save(); render(); }

  document.addEventListener('click', e => {
    const b = e.target.closest('button, a'), d = b?.dataset ?? {}, plan = current();
    if (d.view) return redraw(b, () => { view = d.view; render(); });
    if (d.plan) return redraw(b, () => { active = d.plan; open = undo = null; save(); render(); });
    if (d.region) return redraw(b, () => { region = d.region; render(); });
    if (d.kind) return redraw(b, () => { kind = d.kind; render(); });
    if (d.swap) return redraw(b, () => { open = open === +d.swap ? null : +d.swap; render(); });
    if ('add' in d) return redraw(b, () => { open = open === 'add' ? null : 'add'; render(); });
    if (d.fill) return redraw(b, () => { open = open === 'fill' + d.fill ? null : 'fill' + d.fill; render(); });
    if (d.choose) { const i = open === 'add' ? plan.stops.length : typeof open === 'string' ? +open.slice(4) : open; change(choices[+d.choose].stops); return document.querySelector(`[data-swap="${i}"]`)?.focus({ preventScroll: true }); }
    if (d.remove) { change(Planner.remove(forPlanner(), plan.stops, byId, +d.remove)); return document.querySelector('[data-undo]')?.focus({ preventScroll: true }); }
    if ('undo' in d && undo) { plans.find(p => p.id === undo.id).stops = undo.stops; undo = null; open = null; save(); return render(); }
    if ('shuffle' in d) return redraw(b, () => { trip.seed++; replan(); });
    if ('copy' in d) {
      const say = m => { if ($('copied')) $('copied').textContent = m; };
      const no = () => say('Copying is blocked in this browser.');
      try { navigator.clipboard.writeText(asText()).then(() => say('Copied. Paste it into WhatsApp.'), no); } catch { no(); }
      return;
    }
    if (d.save) return redraw(b, () => setStatus(d.save, status[d.save] ? null : 'want'));
    if ('close' in d) return b.closest('dialog').close();
    if (b?.tagName === 'A') return;
    const o = e.target.closest('[data-open]'); if (o) openDetail(o.dataset.open);
  });

  $('detail').addEventListener('click', e => {
    if (e.target === $('detail')) return $('detail').close();      // backdrop
    const b = e.target.closest('button'), id = $('detail').dataset.id; if (!b) return;
    if (b.dataset.set) {
      setStatus(id, status[id] === b.dataset.set ? null : b.dataset.set);
      document.querySelectorAll('#detail [data-set]').forEach(x => x.setAttribute('aria-pressed', status[id] === x.dataset.set));
    }
    if ('edit' in b.dataset) { $('detail').close(); openForm(custom.find(x => x.id === id)); }
    if ('delete' in b.dataset) {
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Press again to delete'; return; }
      custom = custom.filter(x => x.id !== id); store.set('custom', custom);
      plans.forEach(p => p.stops = p.stops.filter(s => s.id !== id)); undo = open = null; save();
      $('detail').close(); setStatus(id, null);
    }
  });
  $('drawer').addEventListener('click', e => { if (e.target === $('drawer')) $('drawer').close(); });

  /* ---------- Trip inputs ---------- */
  const note = m => { $('tripNote').textContent = m; $('tripNote').hidden = !m; };
  function fillTrip() {
    const byName = Object.fromEntries(Object.entries(TOWNS).map(([k, t]) => [k, t.name]).sort((a, b) => a[1].localeCompare(b[1])));
    $('t-from').innerHTML = options({ ...byName, me: 'My location' }, trip.from);
    $('t-to').innerHTML = options(Object.fromEntries(Object.entries(REGIONS).map(([k, r]) => [k, r.name])), trip.to);
    $('t-date').innerHTML = options(dates, trip.date);
    const times = (a, b) => range(a, b, 0.5).map(t => `<option value="${t}">${clock(t)}</option>`).join('');
    $('t-start').innerHTML = times(6, 21); $('t-start').value = trip.start;
    $('t-end').innerHTML = times(9, 26); $('t-end').value = trip.end;
    $('t-people').innerHTML = range(1, 8, 1).map(n => `<option>${n}</option>`).join(''); $('t-people').value = trip.people;
    $('t-budget').innerHTML = options(BUDGET, trip.budget);
    $('t-diet').innerHTML = options(DIET_FILTER, trip.diet);
    $('t-fuel').innerHTML = options(Object.fromEntries(Object.entries(FUEL).map(([k, f]) => [k, f[1]])), trip.fuel);
    $('t-rain').checked = trip.rain;
  }
  $('trip').addEventListener('submit', e => e.preventDefault());
  $('moreBtn').onclick = () => {                              // phones only: the second row folds away
    const shut = $('more').classList.toggle('max-sm:hidden');
    $('moreBtn').setAttribute('aria-expanded', !shut); $('moreBtn').textContent = shut ? 'People, food, petrol, rain' : 'Fewer options';
  };
  $('trip').addEventListener('change', e => {
    const el = e.target, key = el.id.slice(2); note('');
    if (key === 'from' && el.value === 'me') {
      const back = m => { el.value = trip.from; note(m); };
      if (!navigator.geolocation) return back('This browser cannot share your location. Choose the nearest town instead.');
      note('Finding you');
      return navigator.geolocation.getCurrentPosition(({ coords }) => {
        const at = { lat: +coords.latitude.toFixed(4), lng: +coords.longitude.toFixed(4) };
        const town = Object.values(TOWNS).sort((a, b) => Planner.crow(at, a) - Planner.crow(at, b))[0];
        if (Planner.crow(at, town) > 80) return back('You seem to be outside the Klang Valley. Choose a town to start from.');
        here = { ...at, name: 'Your location', zone: town.zone }; trip.from = 'me'; note(''); replan();
      }, () => back('Your location is not available here. Choose the nearest town instead.'), { timeout: 10000 });
    }
    trip[key] = key === 'rain' ? el.checked : ['start', 'end', 'people', 'budget'].includes(key) ? +el.value : el.value;
    if (!trip.budget && (key === 'people' || key === 'fuel')) { save(); return render(); }      // same plan, new prices
    trip.seed = 0; replan();
  });

  /* ============================================================
     ADD A SPOT
     A half-filled form is kept as a draft until it is saved.
     ============================================================ */
  const form = $('form');
  $('f-kind').innerHTML = options(KINDS);
  $('f-region').innerHTML = options(Object.fromEntries(Object.entries(REGIONS).map(([k, r]) => [k, r.name])));
  $('f-diet').innerHTML = options({ none: 'Not sure, or no food', ...DIETS });
  $('f-opens').innerHTML = range(0, 23.5, 0.5).map(t => `<option value="${t}">${clock(t)}</option>`).join('');
  $('f-closes').innerHTML = range(1, 30, 0.5).map(t => `<option value="${t}">${clock(t)}${t >= 24 ? ' next day' : ''}</option>`).join('');
  $('f-stay').innerHTML = [30, 45, 60, 75, 90, 120, 150, 180].map(m => `<option value="${m}">${span(m)}</option>`).join('');
  $('f-closed').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => `<label class="flex items-center gap-2 min-h-11"><input type="checkbox" id="f-closed-${d}" name="closed" value="d${d}" class="size-4 accent-matcha">${DAYS[d].slice(0, 3)}</label>`).join('');

  const readForm = () => { const d = new FormData(form); return { ...Object.fromEntries(d), closed: d.getAll('closed'), indoor: d.getAll('indoor') }; };
  function fillForm(v) {
    form.reset();
    const start = { opens: '11', closes: '22', stay: '60', region: trip.to, indoor: ['yes'], ...v };
    for (const [k, val] of Object.entries(start)) {
      if (Array.isArray(val)) form.querySelectorAll(`[name="${k}"]`).forEach(c => c.checked = val.includes(c.value));
      else if (form.elements[k]) { form.elements[k].value = val; if (form.elements[k].selectedIndex === -1) form.elements[k].selectedIndex = 0; }
    }
    $('f-pin').setCustomValidity(''); $('f-closes').setCustomValidity('');
  }
  function openForm(x) {
    editing = x ?? null;
    $('drawerTitle').textContent = x ? 'Edit Spot' : 'Add a Spot';
    fillForm(x ? { name: x.name, vibe: x.vibe, kind: x.kinds[0], region: x.region, pin: x.pinned ? `${x.lat}, ${x.lng}` : '', opens: x.open[0], closes: x.open[1], stay: x.stay,
      cost: x.cost, closed: (x.closed || []).map(d => 'd' + d), indoor: x.indoor ? ['yes'] : [], diet: x.diet, dietNote: x.dietNote, order: (x.order || []).join('\n'), know: x.know } : store.get('draft', null));
    $('drawer').showModal(); $('drawer').scrollTop = 0;
  }
  /* Reads "3.07, 101.51" or a full Google Maps address */
  function readPin(text) {
    if (!text.trim()) return null;
    const m = text.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || text.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || text.match(/(-?\d+\.\d+)\s*(?:,|%2C)\s*(-?\d+\.\d+)/i);
    if (!m) return 'No position in that link. Open it in Google Maps, then copy the full address, or leave this empty.';
    const at = { lat: +m[1], lng: +m[2] }, near = Object.entries(REGIONS).sort((a, b) => Planner.crow(at, a[1]) - Planner.crow(at, b[1]))[0];
    return Planner.crow(at, near[1]) * 1.32 > near[1].reach * 1.7 ? 'That is too far from the areas this page plans for.' : { ...at, region: near[0] };
  }
  form.addEventListener('input', () => { $('f-pin').setCustomValidity(''); $('f-closes').setCustomValidity(''); if (!editing) store.set('draft', readForm()); });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const v = readForm(), name = v.name.trim(), at = readPin(v.pin);
    const wrong = (id, m) => { $(id).setCustomValidity(m); $(id).reportValidity(); };
    if (!name) { $('f-name').value = ''; return $('f-name').reportValidity(); }
    if (typeof at === 'string') return wrong('f-pin', at);
    if (+v.closes <= +v.opens) return wrong('f-closes', 'Closing time should be after opening. Past midnight is at the end of the list.');
    const { lat, lng, pinned, ...old } = editing ?? {};
    const spot = { ...old, id: editing?.id ?? 'own-' + Date.now(), custom: true, name, vibe: v.vibe.trim(), region: at?.region ?? v.region, ...(at ? { lat: at.lat, lng: at.lng, pinned: true } : {}),
      kinds: [v.kind], tag: { eat: 'Meal', sweet: 'Cafe', do: 'Activity' }[v.kind], open: [+v.opens, +v.closes], stay: +v.stay, cost: Math.round(+v.cost), closed: v.closed.map(d => +d.slice(1)),
      indoor: v.indoor.length > 0, diet: v.diet, dietNote: v.dietNote.trim(), order: v.order.split('\n').map(o => o.trim()).filter(Boolean), know: v.know.trim() };
    custom = editing ? custom.map(x => x.id === spot.id ? spot : x) : [spot, ...custom];
    const kept = store.set('custom', custom);
    if (!editing) { store.drop('draft'); status[spot.id] = 'want'; store.set('status', status); }   // so plans suggest it first
    $('drawer').close(); view = editing ? view : 'want'; region = kind = 'all'; render();
    if (!kept) $('count').textContent = 'Added for now, but this browser is blocking storage, so it will be gone on reload.';
  });
  $('addBtn').onclick = () => openForm();

  /* ---------- Start: reuse the last plan if it is still valid ---------- */
  fillTrip(); startMap();
  if (dates[saved.date] && Array.isArray(saved.plans) && saved.plans.length && saved.plans.every(p => Planner.STYLES[p.id] && p.stops?.every(s => byId(s.id)))) {
    plans = saved.plans; active = plans.some(p => p.id === saved.active) ? saved.active : plans[0].id; render();
  } else replan();
}
