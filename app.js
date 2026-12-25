/* ============================================================
   Mana Kita? — the page: inputs, plan, map, lists, sheets.
   Places live in places.js, trip logic in planner.js.
   ============================================================ */
{
  const { clock, span } = Planner;
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const KINDS = { eat: 'A meal', sweet: 'Cafe or dessert', do: 'Something to do' };
  const PRICES = { free: 'Free', cheap: 'Up to RM20 for two', mid: 'Up to RM40 for two' };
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
  const index = new Map(BUILT_IN.map(p => [p.id, p]));
  const byId = id => index.get(id) ?? all().find(p => p.id === id);

  /* RM for two: the least you can spend at a place, and the range as text */
  const least = p => Math.min(p.cost, p.low?.[0] ?? p.cost, p.visit ?? p.cost);
  const priceText = p => !p.cost ? 'Free' : least(p) === p.cost ? rm(p.cost) + ' for two' : `${least(p) ? rm(least(p)) : 'Free'} to ${rm(p.cost)} for two`;
  const PRICE_OK = { all: () => true, free: p => least(p) === 0, cheap: p => least(p) <= 20, mid: p => least(p) <= 40 };

  /* ---------- Photos: files and credits are in photos.js ---------- */
  const PLAIN = { eat: '<path d="M14 34h36a18 14 0 0 1-36 0zM10 34h44M24 26c-3-4 3-6 0-10M32 26c-3-4 3-6 0-10M40 26c-3-4 3-6 0-10"/>', sweet: '<path d="M16 26h28v10a14 12 0 0 1-28 0zM44 28h4a5 5 0 0 1 0 11h-5M12 52h36M26 20c-2-3 2-5 0-8M34 20c-2-3 2-5 0-8"/>', do: '<path d="M32 54S15 38 15 26a17 17 0 0 1 34 0c0 12-17 28-17 28z"/><circle cx="32" cy="26" r="6"/>' };
  function photo(p, cls = '') {
    const f = PHOTOS[p.id];
    if (f) return `<img class="photo ${cls}" src="photos/${f.file}" alt="" loading="lazy" decoding="async">`;
    return `<span class="photo ${cls} !grid place-items-center text-stone" aria-hidden="true"><svg viewBox="0 0 64 64" class="w-1/4 fill-none stroke-current" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${PLAIN[p.kinds[0]]}</svg></span>`;
  }

  /* ---------- State ---------- */
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const firstDay = iso(today), dayOf = date => new Date(date + 'T00:00').getDay();
  const goodDate = d => /^\d{4}-\d\d-\d\d$/.test(d) && d >= firstDay && !isNaN(new Date(d + 'T00:00'));
  const saturday = new Date(today); saturday.setDate(saturday.getDate() + (6 - saturday.getDay()));
  const longDate = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  const saved = store.get('trip', {});
  const trip = {
    from: TOWNS[saved.from] ? saved.from : store.get('origin', 's') === 'b' ? 'banting' : 'shah-alam',
    to: REGIONS[saved.to] ? saved.to : 'kl',
    date: goodDate(saved.date) ? saved.date : iso(saturday),
    start: saved.start ?? 11, end: saved.end ?? 23, people: saved.people ?? 2, budget: BUDGET[saved.budget] ? saved.budget : 0,
    diet: DIET_FILTER[saved.diet] ? saved.diet : 'all', rain: !!saved.rain, seed: saved.seed ?? 0,
    fuel: store.get('fuel', 'budi') === 'full' ? 'full' : 'budi'
  };
  let here = null;                     // GPS position, kept in memory only
  let plans = [], active = 'see', open = null, undo = null, view = 'plan', region = 'all', kind = 'all', price = 'all', editing = null;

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
  const tail = r => ({ kl: 'Kuala Lumpur', south: 'Malaysia', gombak: 'Malaysia', ampang: 'Malaysia', kajang: 'Malaysia' })[r] || 'Selangor';
  const query = p => p.custom && p.pinned ? `${p.lat},${p.lng}` : [p.name, p.where, tail(p.region)].filter(Boolean).join(', ');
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
    $('tabs').style.gridTemplateColumns = `repeat(${Math.max(plans.length, 2)}, minmax(0, 1fr))`;
    $('when').textContent = `${longDate(trip.date)}, ${fromName()} to ${REGIONS[trip.to].name}`;
    const used = [];
    $('tabs').innerHTML = plans.map(p => {
      const s = Planner.schedule(t, p.stops, byId), on = p.id === active;
      // Each plan leads with a photo the others have not used
      const own = s.items.map(i => i.place).filter(x => PHOTOS[x.id]);
      const lead = [...own.filter(x => p.id === 'food' ? x.kinds[0] !== 'do' : x.kinds[0] === 'do'), ...own].find(x => !used.includes(PHOTOS[x.id].file)) || own[0] || s.items[0]?.place;
      if (lead && PHOTOS[lead.id]) used.push(PHOTOS[lead.id].file);
      return `<button data-plan="${p.id}" aria-pressed="${on}" class="group min-w-0 text-left pb-3 border-b-2 transition-colors duration-150 ${on ? 'border-matcha' : 'border-transparent hover:border-line'}">
        ${lead ? `<span class="block transition-opacity duration-150 ${on ? '' : 'opacity-70 group-hover:opacity-100'}">${photo(lead, 'sm:!aspect-[16/9]')}</span>` : ''}
        <span class="block mt-3 text-[14px] sm:text-[16px] leading-5 ${on ? 'font-medium' : 'text-stone'}">${p.name}</span>
        <span class="block font-serif text-[26px] sm:text-[32px] leading-tight num">${rm(s.total)}</span>
        <span class="block text-[13px] text-stone num">${p.stops.length} ${p.stops.length === 1 ? 'stop' : 'stops'}</span>
      </button>`;
    }).join('');
  }

  const legRow = (l, from, to) => `<p class="py-3 text-[13px] pl-[124px] sm:pl-[224px]"><a class="link text-stone num" target="_blank" rel="noopener" title="Live time in Google Maps" href="${esc(directions([from, to]))}">${span(l.min)} ${l.walk ? 'walk' : 'drive'}, ${km(l.km)}</a></p>`;

  function choiceList(list, base) {
    if (!list.length) return `<p class="py-4 text-stone text-[14px]">Nothing else is open and close enough at this time.</p>`;
    return `<ul class="border-y border-line my-3">${list.map((o, i) => {
      const extra = Math.round(o.extra);
      return `<li class="${i ? 'border-t border-line' : ''}"><button data-choose="${i}" class="w-full text-left py-2.5 flex items-center gap-4 transition-colors duration-150 hover:bg-surface">
        ${photo(o.place, '!w-[72px] shrink-0')}
        <span class="min-w-0 flex-1"><span class="block font-medium leading-5">${esc(o.place.name)}</span>
          <span class="block text-[13px] text-stone">${esc(o.place.tag)}, ${span(o.leg.min)} away${status[o.place.id] === 'want' ? ', Nak Pergi' : ''}${o.low ? ', cheap order' : ''}</span></span>
        <span class="text-right text-[13px] shrink-0 num">${base === 'add' ? (extra > 0 ? '+RM' + extra : 'Free') : extra > 0 ? '+RM' + extra : extra < 0 ? '\u2212RM' + -extra : 'Same price'}${o.over ? '<span class="block text-matcha">Over budget</span>' : ''}</span>
      </button></li>`; }).join('')}</ul>`;
  }

  let choices = [];
  const slot = () => open === 'add' ? current().stops.length : typeof open === 'string' ? +open.slice(4) : open;
  function renderPlan(t) {
    const plan = current(), s = plan && Planner.schedule(t, plan.stops, byId);
    const empty = !plan || (!plan.stops.length && open !== 'add');
    $('aside').hidden = empty;
    if (empty) {
      const [head, body] = !plan ? ['That is a short trip.', 'Leave at least three hours between setting off and getting home.']
        : ['Nothing fits this trip.', t.budget ? `RM${t.budget} for ${t.people} may be too tight once petrol and toll are paid. Try a higher budget or a closer area.` : 'Try a longer day, a different food setting, or untick the rainy day box.'];
      $('tabs').hidden = true;
      $('plan').innerHTML = `<p class="font-serif text-[28px] leading-tight">${head}</p><p class="mt-2 text-stone max-w-[46ch]">${body}</p><button data-undo class="btn mt-6" ${undo ? '' : 'hidden'}>Undo</button>`;
      return s ?? null;
    }
    if (open !== null) choices = Planner.options(t, all(), byId, plan.stops, slot(), typeof open === 'string');

    const spare = t.end - s.finish, names = s.items.map(i => query(i.place));
    const rows = s.items.map((it, i) => {
      const p = it.place, wait = it.start - it.arrive, gap = it.stop.gap, food = p.kinds.includes('eat') || p.kinds.includes('sweet');
      const low = Planner.hasLow(p, it.stop.role), cheap = low && it.stop.low, other = low && rm(Planner.priceOf(p, it.stop.role, !cheap) * t.people / 2);
      return `<li>
        ${gap ? `<div class="pt-3 pl-[124px] sm:pl-[224px]"><p class="text-[14px]">${span(gap * 60)} free. <button data-fill="${i}" aria-expanded="${open === 'fill' + i}" class="link min-h-9 font-medium">${open === 'fill' + i ? 'Never mind' : 'Add a stop here'}</button></p></div>${open === 'fill' + i ? choiceList(choices, 'add') : ''}` : ''}
        ${legRow(it.leg, i ? names[i - 1] : homeQuery(), names[i])}
        <div class="grid grid-cols-[108px_minmax(0,1fr)] sm:grid-cols-[200px_minmax(0,1fr)] gap-4 sm:gap-6">
          <button data-open="${esc(p.id)}" tabindex="-1" aria-hidden="true" class="relative self-start">${photo(p)}<span class="pin absolute left-2 top-2">${i + 1}</span></button>
          <div>
            <p class="text-[13px] text-stone num">${clock(it.start)} to ${clock(it.leave)}</p>
            <h3 class="font-serif text-[24px] sm:text-[28px] leading-[1.1] break-words"><button data-open="${esc(p.id)}" class="text-left underline decoration-transparent decoration-1 underline-offset-4 hover:decoration-ink transition-colors duration-150">${esc(p.name)}</button></h3>
            <p class="mt-1 text-[14px]"><span class="num">${it.cost ? rm(it.cost) : 'Free'}</span><span class="text-stone">, ${esc(p.tag)}</span>${food ? ` <span class="${p.diet === 'none' ? 'text-stone' : 'text-matcha'} whitespace-nowrap">${esc(p.badge || BADGE[p.diet])}</span>` : ''}</p>
            ${low ? `<p class="text-[14px] text-stone max-w-[52ch]">${cheap ? `<span class="text-ink">Order:</span> ${esc(p.low[1])}` : esc(p.costNote)}</p>` : ''}
            ${it.warn ? `<p class="text-[14px] font-medium text-matcha">${it.warn}${wait > 0.5 && it.warn.includes('early') ? `, by ${span(Math.round(wait * 12) * 5)}` : ''}</p>` : ''}
            <p class="flex flex-wrap gap-x-5 text-[14px]">${low ? `<button data-order="${i}" aria-label="${cheap ? 'Normal' : 'Cheaper'} order at ${esc(p.name)}, ${other}" class="link min-h-11 font-medium num">${cheap ? 'Normal' : 'Cheaper'}, ${other === 'RM0' ? 'free' : other}</button>` : ''}<button data-swap="${i}" aria-expanded="${open === i}" class="link min-h-11 font-medium">${open === i ? 'Keep this one' : 'Swap'}</button>
              <button data-remove="${i}" class="link min-h-11 text-stone" aria-label="Remove ${esc(p.name)}">Remove</button></p>
          </div>
        </div>
        ${open === i ? choiceList(choices) : ''}</li>`;
    }).join('');

    $('plan').innerHTML = `
      <p class="font-medium">Leave ${esc(fromName())} at <span class="num">${clock(t.start)}</span></p>
      <ol>${rows}</ol>
      <p class="pl-[124px] sm:pl-[224px]"><button data-add aria-expanded="${open === 'add'}" class="link min-h-11 text-[14px] font-medium">${open === 'add' ? 'Never mind' : 'Add a stop'}</button></p>
      ${open === 'add' ? choiceList(choices, 'add') : ''}
      ${s.home && names.length ? legRow(s.home, names.at(-1), homeQuery()) : ''}
      <p class="font-medium">Home at <span class="num">${clock(s.finish)}</span><span class="font-normal ${s.late ? 'text-matcha' : 'text-stone'}">${s.late ? `, ${span(Math.max(5, Math.round(-spare * 12) * 5))} late. Remove or swap a stop.` : spare >= 0.25 ? `, ${span(Math.round(spare * 12) * 5)} to spare` : ''}</span></p>
      <p class="flex gap-6 mt-4 text-[14px]"><button data-shuffle class="link min-h-11">Try other places</button><button data-undo class="link min-h-11" ${undo ? '' : 'hidden'}>Undo</button></p>`;

    const line = (a, b) => `<div class="flex justify-between gap-6 py-1"><dt class="text-stone">${a}</dt><dd class="num">${b}</dd></div>`;
    $('side').innerHTML = `
      <dl class="mt-6 text-[15px]">
        ${line('Food and activities', rm(s.spend))}
        ${line(`Petrol, ${km(s.km)}`, rm(s.petrol))}
        ${line('Toll, estimated', rm(s.toll))}
        <div class="flex justify-between items-baseline gap-6 pt-3 mt-2 border-t border-line"><dt class="font-medium">Total for ${t.people}</dt><dd class="font-serif text-[32px] leading-none num">${rm(s.total)}</dd></div>
      </dl>
      ${t.budget ? `<p class="text-[14px] text-matcha text-right">${s.total > t.budget ? `RM${Math.ceil(s.total - t.budget)} over your RM${t.budget} budget. Swap or remove a stop.` : `RM${Math.floor(t.budget - s.total)} left from your RM${t.budget} budget.`}</p>` : ''}
      <div class="mt-5 grid gap-2">
        <a class="btn-solid inline-flex items-center justify-center" target="_blank" rel="noopener" href="${esc(directions([homeQuery(), ...names, homeQuery()]))}">Open route in Google Maps</a>
        <button data-copy class="btn">Copy plan</button>
      </div>
      <p id="copied" role="status" class="text-[14px] text-matcha mt-2"></p>`;
    return s;
  }

  /* The plan as plain text, for WhatsApp */
  function asText() {
    const t = forPlanner(), s = Planner.schedule(t, current().stops, byId);
    return [`${fromName()} to ${REGIONS[trip.to].name}, ${longDate(trip.date)}`, '',
      `${clock(t.start)}  Leave ${fromName()}`,
      ...s.items.map(i => `${clock(i.start)}  ${i.place.name}, ${i.place.where || REGIONS[i.place.region].name} (${i.cost ? rm(i.cost) : 'free'}, ${span(i.leg.min)} ${i.leg.walk ? 'walk' : 'drive'})${i.stop.low && Planner.hasLow(i.place, i.stop.role) ? `\n      Order: ${i.place.low[1]}` : ''}`),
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
    const pts = items.map(i => [i.place.lat, i.place.lng]), home = [t.from.lat, t.from.lng], near = Planner.crow(t.from, t.to) < 12;
    line(pts, { opacity: 0.45 });
    if (near) L.marker(home, { icon: icon('A', true), title: fromName(), alt: 'Start: ' + fromName() }).addTo(layer);
    items.forEach((it, i) => L.marker(pts[i], { icon: icon(i + 1), title: it.place.name, alt: `Stop ${i + 1}: ${it.place.name}`, zIndexOffset: 100 })
      .on('click', () => openDetail(it.place.id)).addTo(layer));
    map.invalidateSize({ animate: false });
    map.fitBounds(L.latLngBounds([...pts, ...(near ? [home] : []), ...(pts.length ? [] : [[t.to.lat, t.to.lng]])]), { padding: [32, 32], maxZoom: 15, animate: false });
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
    const list = all().filter(p => (view === 'all' || status[p.id] === view) && (region === 'all' || p.region === region) && (kind === 'all' || p.kinds.includes(kind)) && PRICE_OK[price](p));
    const row = (key, name, opts, on) => `<div role="group" aria-label="${name}" class="no-bar flex gap-6 overflow-x-auto border-b border-line">${Object.entries({ all: { Area: 'All areas', Type: 'Everything', Price: 'Any price' }[name], ...opts }).map(([k, v]) =>
      `<button class="tab" data-${key}="${k}" aria-pressed="${on === k}">${esc(v)}</button>`).join('')}</div>`;
    const scroll = [...document.querySelectorAll('#filters .no-bar')].map(e => e.scrollLeft);
    $('filters').innerHTML = row('region', 'Area', Object.fromEntries(Object.entries(REGIONS).map(([k, r]) => [k, r.name])), region) + row('kind', 'Type', KINDS, kind) + row('price', 'Price', PRICES, price);
    document.querySelectorAll('#filters .no-bar').forEach((e, i) => e.scrollLeft = scroll[i] || 0);
    $('count').textContent = list.length ? `${list.length} ${list.length === 1 ? 'place' : 'places'}${view === 'want' ? ', suggested first in your plans' : view === 'been' ? ', left out of new plans' : ''}`
      : view === 'want' ? 'Nothing here yet. Save a place with its bookmark and plans will suggest it first.' : view === 'been' ? 'Nothing here yet. Mark a place as Dah Pergi and plans will leave it out.' : 'Nothing matches these filters.';
    $('grid').hidden = !list.length;
    $('grid').innerHTML = list.map(p => `
      <li data-open="${esc(p.id)}" class="group cursor-pointer min-w-0">
        ${photo(p)}
        <div class="flex items-start justify-between gap-1 pt-3">
          <h2 class="font-serif text-[21px] sm:text-[25px] leading-[1.1] break-words min-w-0"><button data-open="${esc(p.id)}" class="text-left underline decoration-transparent decoration-1 underline-offset-4 group-hover:decoration-ink transition-colors duration-150">${esc(p.name)}</button></h2>${saveButton(p)}</div>
        <p class="mt-1 text-[14px]"><span class="num">${priceText(p)}</span><span class="text-stone">, ${esc(p.tag)}</span></p>
        ${p.diet === 'none' ? '' : `<p class="text-[13px] text-matcha">${esc(BADGE[p.diet])}</p>`}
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
        ${PHOTOS[p.id] ? `<figure class="-mx-5 sm:-mx-8">${photo(p)}<figcaption class="px-5 sm:px-8 pt-2 text-[12px] text-stone">${PHOTOS[p.id].note ? esc(PHOTOS[p.id].note) + ' ' : ''}Photo: <a class="link" target="_blank" rel="noopener" href="${esc(PHOTOS[p.id].page)}">${esc(PHOTOS[p.id].by)}</a>, ${esc(PHOTOS[p.id].licence)}</figcaption></figure>` : ''}
        <h2 id="detailTitle" class="font-serif text-[40px] leading-[1.02] mt-6 break-words">${esc(p.name)}</h2>
        <p class="mt-2 text-stone">${esc(p.where || REGIONS[p.region].name)}</p>
        ${p.vibe ? `<p class="mt-4 text-[17px]">${esc(p.vibe)}</p>` : ''}
        <div class="flex flex-wrap gap-2 my-6">
          <button data-set="want" aria-pressed="${st === 'want'}" class="chip !min-h-11">Nak Pergi</button>
          <button data-set="been" aria-pressed="${st === 'been'}" class="chip !min-h-11">Dah Pergi</button>
        </div>
        ${block('Cost for two', `<p class="num">${p.cost ? rm(p.cost) : 'Free'}${p.visit === 0 ? ', or free just to walk around' : ''}</p>${p.costNote ? `<p class="text-stone">${esc(p.costNote)}</p>` : ''}`)}
        ${block('Cheap order', p.low ? `<p>${esc(p.low[1])}</p><p class="text-stone">${p.low[0] ? `About <span class="num">${rm(p.low[0])}</span> for two` : 'Free'}. ${esc(p.low[2] || 'Our estimate')}.</p>` : '')}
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
    if (d.price) return redraw(b, () => { price = d.price; render(); });
    if (d.kind) return redraw(b, () => { kind = d.kind; render(); });
    if (d.swap) return redraw(b, () => { open = open === +d.swap ? null : +d.swap; render(); });
    if (d.order) return redraw(b, () => change(Planner.reorder(plan.stops, +d.order)));
    if ('add' in d) return redraw(b, () => { open = open === 'add' ? null : 'add'; render(); });
    if (d.fill) return redraw(b, () => { open = open === 'fill' + d.fill ? null : 'fill' + d.fill; render(); });
    if (d.choose) { const i = slot(); change(choices[+d.choose].stops); return document.querySelector(`[data-swap="${i}"]`)?.focus({ preventScroll: true }); }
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
    $('t-date').min = firstDay; $('t-date').value = trip.date;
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
  /* The rest of the settings stay folded, summed up in one line */
  function sumUp() {
    const bits = [trip.people === 1 ? '1 person' : trip.people + ' people', trip.diet === 'all' ? 'any food' : DIET_FILTER[trip.diet], trip.rain && 'rainy day'].filter(Boolean);
    $('moreBtn').textContent = $('more').hidden ? bits.join(', ') + '. Change' : 'Done';
    $('moreBtn').setAttribute('aria-expanded', !$('more').hidden);
  }
  $('moreBtn').onclick = () => { $('more').hidden = !$('more').hidden; sumUp(); };
  /* Open the calendar from anywhere on the field, not only its small icon */
  $('t-date').addEventListener('click', e => { try { e.currentTarget.showPicker(); } catch {} });
  $('trip').addEventListener('change', e => { queueMicrotask(sumUp);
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
    if (key === 'date' && !goodDate(el.value)) { el.value = trip.date; return note('Choose today or a later date.'); }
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
    $('drawer').close(); view = editing ? view : 'want'; region = kind = price = 'all'; render();
    if (!kept) $('count').textContent = 'Added for now, but this browser is blocking storage, so it will be gone on reload.';
  });
  $('addBtn').onclick = () => openForm();

  /* ---------- Start: reuse the last plan if it is still valid ---------- */
  fillTrip(); sumUp(); startMap();
  if (goodDate(saved.date) && Array.isArray(saved.plans) && saved.plans.length && saved.plans.every(p => Planner.STYLES[p.id] && p.stops?.every(s => byId(s.id)))) {
    plans = saved.plans; active = plans.some(p => p.id === saved.active) ? saved.active : plans[0].id; render();
  } else replan();
}
