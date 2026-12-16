// Kitchen: conveyor-belt order game.
// Tap a lane: its top run of matching food slides onto the looping belt.
// Customers around the belt grab the food they ordered as it passes.
// Serve every customer to clear the level. Jam the belt and the level is lost.

const FOODS = ['🍣', '🍙', '🍤', '🍥', '🥟', '🍡', '🍘', '🍱'];
const FACES = ['👩', '👨', '👵', '👴', '👧', '🧑', '👩‍🦰', '🧔', '👱‍♀️', '👨‍🦱', '👩‍🦱', '🧓', '🧕', '👦'];
const VISIBLE = 8;          // items shown per lane
let ITEM = 30;              // belt item size (px), scaled to slot spacing

const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

let deps = null;
let data = null;
let S = null;               // running level state
let raf = 0;

// ---------- persistence ----------
function loadData() {
  try { return { level: 1, cleared: 0, ...JSON.parse(localStorage.getItem(deps.keyFor('kitchen')) || '{}') }; } catch { return { level: 1, cleared: 0 }; }
}
const saveData = () => { localStorage.setItem(deps.keyFor('kitchen'), JSON.stringify(data)); deps.markDirty(); };

// ---------- level design ----------
export function levelParams(L) {
  const maxOrder = Math.min(8, 4 + Math.floor(L / 2));
  return {
    types: Math.min(FOODS.length, 3 + Math.ceil(L / 2)),
    customers: Math.min(52, 8 + 4 * L),
    minOrder: Math.min(maxOrder, 3 + Math.floor(L / 4)),
    maxOrder,
    chunkMin: L <= 2 ? 3 : L <= 6 ? 2 : 1,
    chunkMax: L <= 2 ? 6 : 4,
    capacity: L <= 4 ? 50 : L <= 10 ? 45 : 40,
    loopSecs: Math.max(9, 15 - L * 0.4),
    noise: Math.min(6, 2 + Math.floor(L / 2)),
  };
}

export function buildLevel(L) {
  const p = levelParams(L);
  const kinds = shuffle(FOODS.slice()).slice(0, p.types);
  const orders = [];
  for (let i = 0; i < p.customers; i++) orders.push({ type: pick(kinds), count: rand(p.minOrder, p.maxOrder) });
  // Split each order's food into chunks, ordered roughly by when it is needed (with noise),
  // then deal them into lanes so food for early customers sits near the top.
  const chunks = [];
  orders.forEach((o, idx) => {
    let n = o.count;
    while (n > 0) {
      const c = Math.min(n, rand(p.chunkMin, p.chunkMax));
      chunks.push({ type: o.type, c, t: idx + (Math.random() * 2 - 1) * p.noise });
      n -= c;
    }
  });
  chunks.sort((a, b) => a.t - b.t);
  const lanes = [[], [], [], [], []];
  for (const ch of chunks) {
    const order = lanes.map((l, i) => [l.length + Math.random() * 4, i]).sort((a, b) => a[0] - b[0]);
    const lane = lanes[order[rand(0, 1)][1]];
    for (let k = 0; k < ch.c; k++) lane.push(ch.type);
  }
  return { p, orders, lanes };
}

const runLength = (lane) => { let n = 0; while (n < lane.length && lane[n] === lane[0]) n++; return n; };

// ---------- geometry ----------
function computeGeometry() {
  const R = $('restaurant').getBoundingClientRect();
  const w = R.width, h = R.height;
  const seatH = 62;
  const track = 40;
  const belt = { left: 6, top: seatH, right: w - 6, bottom: h - seatH };
  const el = $('belt');
  Object.assign(el.style, { left: `${belt.left}px`, top: `${belt.top}px`, width: `${belt.right - belt.left}px`, height: `${belt.bottom - belt.top}px`, borderWidth: `${track}px` });
  const x0 = belt.left + track / 2, x1 = belt.right - track / 2, y0 = belt.top + track / 2, y1 = belt.bottom - track / 2;
  const r = Math.min(46, (y1 - y0) / 2 - 1, (x1 - x0) / 2 - 1);
  const top = x1 - x0 - 2 * r, side = y1 - y0 - 2 * r, arc = (Math.PI * r) / 2;
  // clockwise from the start of the top straight
  const segs = [
    { len: top, f: (t) => [x0 + r + t, y0] },
    { len: arc, f: (t) => { const a = -Math.PI / 2 + t / r; return [x1 - r + r * Math.cos(a), y0 + r + r * Math.sin(a)]; } },
    { len: side, f: (t) => [x1, y0 + r + t] },
    { len: arc, f: (t) => { const a = t / r; return [x1 - r + r * Math.cos(a), y1 - r + r * Math.sin(a)]; } },
    { len: top, f: (t) => [x1 - r - t, y1] },
    { len: arc, f: (t) => { const a = Math.PI / 2 + t / r; return [x0 + r + r * Math.cos(a), y1 - r + r * Math.sin(a)]; } },
    { len: side, f: (t) => [x0, y1 - r - t] },
    { len: arc, f: (t) => { const a = Math.PI + t / r; return [x0 + r + r * Math.cos(a), y0 + r + r * Math.sin(a)]; } },
  ];
  const P = segs.reduce((a, s) => a + s.len, 0);
  const pointAt = (s) => {
    s = ((s % P) + P) % P;
    for (const seg of segs) { if (s <= seg.len) return seg.f(s); s -= seg.len; }
    return segs[0].f(0);
  };
  const bottomStart = top + arc + side + arc;
  const sTopAt = (x) => x - (x0 + r);
  const sBottomAt = (x) => bottomStart + (x1 - r - x);
  const seatX = [w * 0.27, w * 0.73];
  const seats = [
    { x: seatX[0], y: 0, s: sTopAt(seatX[0]), pos: 'top' },
    { x: seatX[1], y: 0, s: sTopAt(seatX[1]), pos: 'top' },
    { x: seatX[1], y: h - seatH, s: sBottomAt(seatX[1]), pos: 'bottom' },
    { x: seatX[0], y: h - seatH, s: sBottomAt(seatX[0]), pos: 'bottom' },
  ];
  const entryS = sBottomAt(w / 2);
  const [ex, ey] = pointAt(entryS);
  return { w, h, P, pointAt, seats, entryS, entry: { x: ex, y: ey }, seatH };
}

// ---------- UI ----------
export function init(d) {
  deps = d;
  data = loadData();
  $('km-play').addEventListener('click', () => start(data.level));
  $('kp-back').addEventListener('click', async () => {
    if (!S || S.over) { showMenu(); return; }
    S.paused = true;
    const ok = await deps.confirmBox('Leave this level?', 'Progress in this level will be lost.', 'Leave');
    if (ok) showMenu(); else if (S) { S.paused = false; S.last = performance.now(); }
  });
  $('lanes').addEventListener('pointerdown', (e) => {
    const lane = e.target.closest('[data-lane]');
    if (!lane) return;
    e.preventDefault();
    tapLane(Number(lane.dataset.lane));
  });
  document.addEventListener('visibilitychange', () => { if (S) S.last = performance.now(); });
  window.addEventListener('resize', () => { if (S && !S.over) { S.geo = computeGeometry(); sizeItems(); placeSeats(); } });
}

export function showMenu() {
  stop();
  document.body.classList.remove('in-game');
  $('kitchen-menu').classList.remove('hidden');
  $('kitchen-play').classList.add('hidden');
  const p = levelParams(data.level);
  $('km-level').textContent = `Level ${data.level}`;
  $('km-info').textContent = `${p.customers} customers · ${p.types} dishes · belt holds ${p.capacity}`;
  $('km-cleared').textContent = data.cleared ? `${data.cleared} level${data.cleared > 1 ? 's' : ''} cleared` : '';
}

function stop() {
  cancelAnimationFrame(raf);
  raf = 0;
  if (S) { S.over = true; }
  S = null;
  const r = $('restaurant');
  if (r) r.querySelectorAll('.kitem, .seat, .kfly').forEach((e) => e.remove());
  document.querySelectorAll('.kfly').forEach((e) => e.remove());
}

function start(L) {
  stop();
  deps.closeOverlays();
  const { p, orders, lanes } = buildLevel(L);
  document.body.classList.add('in-game');
  $('kitchen-menu').classList.add('hidden');
  $('kitchen-play').classList.remove('hidden');
  S = {
    L, p, orders, lanes, nextOrder: 0, served: 0, goal: orders.length,
    slots: new Array(p.capacity).fill(null), offset: 0, queue: [], flying: 0,
    seats: [], over: false, paused: false, last: performance.now(), pending: 0,
  };
  S.geo = computeGeometry();
  sizeItems();
  for (let i = 0; i < 4; i++) {
    const seat = { ...S.geo.seats[i], el: document.createElement('div'), order: null, left: 0, state: 'empty' };
    seat.el.className = `seat ${seat.pos}`;
    $('restaurant').appendChild(seat.el);
    S.seats.push(seat);
  }
  placeSeats();
  S.seats.forEach((seat, i) => setTimeout(() => seatNext(seat), 150 + i * 150));
  S.pending = 4;
  $('kp-level').textContent = `Level ${L}`;
  renderLanes();
  renderHud();
  raf = requestAnimationFrame(tick);
}

function sizeItems() {
  ITEM = Math.max(18, Math.min(30, Math.floor((S.geo.P / S.p.capacity) * 1.12)));
  $('restaurant').style.setProperty('--kitem', `${ITEM}px`);
}

function placeSeats() {
  S.seats.forEach((seat, i) => {
    const g = S.geo.seats[i];
    Object.assign(seat, { x: g.x, y: g.y, s: g.s });
    seat.el.style.left = `${g.x}px`;
    seat.el.style.top = `${g.y}px`;
  });
}

function seatNext(seat) {
  if (!S) return;
  S.pending = Math.max(0, S.pending - 1);
  if (S.nextOrder >= S.orders.length) { seat.state = 'empty'; seat.el.innerHTML = ''; return; }
  const o = S.orders[S.nextOrder++];
  seat.order = o.type;
  seat.left = o.count;
  seat.state = 'active';
  seat.el.innerHTML = `<div class="face">${pick(FACES)}</div><div class="bubble"><span class="bf">${o.type}</span><b>${o.count}</b></div>`;
  seat.el.classList.remove('leaving');
  seat.el.classList.add('arrive');
  setTimeout(() => seat.el.classList.remove('arrive'), 400);
}

function renderLanes() {
  const box = $('lanes');
  box.innerHTML = S.lanes.map((lane, i) => {
    const run = runLength(lane);
    const items = lane.slice(0, VISIBLE).map((t, k) => `<span class="li${k < run ? ' run' : ''}">${t}</span>`).join('');
    return `<button class="lane" data-lane="${i}">${items}<small>${lane.length > VISIBLE ? `+${lane.length - VISIBLE}` : ''}</small></button>`;
  }).join('');
}

const used = () => S.slots.reduce((n, s) => n + (s ? 1 : 0), 0) + S.queue.length + S.flying;

function renderHud() {
  const u = used();
  $('kp-served').textContent = `${S.served}/${S.goal}`;
  $('cap-text').textContent = `${u}/${S.p.capacity}`;
  const f = u / S.p.capacity;
  $('cap-fill').style.width = `${f * 100}%`;
  $('cap-fill').classList.toggle('warn', f >= 0.7);
  $('cap-fill').classList.toggle('danger', f >= 0.9);
}

function tapLane(i) {
  if (!S || S.over || S.paused) return;
  const lane = S.lanes[i];
  if (!lane.length) return;
  const run = runLength(lane);
  if (used() + run > S.p.capacity) {
    const el = $('lanes').children[i];
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
    deps.toast('Not enough room on the belt');
    deps.haptic();
    return;
  }
  const laneEl = $('lanes').children[i];
  const spans = [...laneEl.querySelectorAll('.li')].slice(0, run);
  const R = $('restaurant').getBoundingClientRect();
  const types = lane.splice(0, run);
  S.flying += run;
  types.forEach((type, k) => {
    const src = (spans[k] || laneEl).getBoundingClientRect();
    const fly = document.createElement('span');
    fly.className = 'kfly';
    fly.textContent = type;
    fly.style.left = `${src.left - R.left + src.width / 2 - ITEM / 2}px`;
    fly.style.top = `${src.top - R.top + src.height / 2 - ITEM / 2}px`;
    $('restaurant').appendChild(fly);
    const dx = S.geo.entry.x - ITEM / 2 - parseFloat(fly.style.left);
    const dy = S.geo.entry.y - ITEM / 2 - parseFloat(fly.style.top);
    setTimeout(() => {
      fly.style.transition = 'transform .32s cubic-bezier(.3,.7,.4,1)';
      fly.style.transform = `translate(${dx}px, ${dy}px) scale(.9)`;
    }, 16 + k * 70);
    setTimeout(() => {
      fly.remove();
      if (!S) return;
      S.flying--;
      S.queue.push(type);
    }, 16 + k * 70 + 340);
  });
  renderLanes();
  renderHud();
}

function makeItem(type) {
  const el = document.createElement('span');
  el.className = 'kitem';
  el.textContent = type;
  $('restaurant').appendChild(el);
  return { type, el };
}

function take(seat, item) {
  seat.left--;
  const b = seat.el.querySelector('.bubble b');
  if (b) b.textContent = seat.left;
  seat.el.classList.remove('munch'); void seat.el.offsetWidth; seat.el.classList.add('munch');
  const el = item.el;
  el.style.transition = 'transform .22s ease, opacity .22s ease';
  el.style.transform = `translate(${seat.x - ITEM / 2}px, ${seat.y + (seat.pos === 'top' ? 14 : 26)}px) scale(.5)`;
  el.style.opacity = '0';
  setTimeout(() => el.remove(), 240);
  if (seat.left <= 0) {
    seat.state = 'leaving';
    S.served++;
    S.pending++;
    seat.el.querySelector('.bubble').innerHTML = '<span class="bf">😋</span>';
    setTimeout(() => { if (S) seat.el.classList.add('leaving'); }, 450);
    setTimeout(() => seatNext(seat), 900);
    if (S.served >= S.goal) setTimeout(win, 700);
  }
}

function tick(t) {
  if (!S) return;
  raf = requestAnimationFrame(tick);
  const dt = Math.min(0.05, (t - S.last) / 1000);
  S.last = t;
  if (S.paused || S.over || document.hidden) return;
  const g = S.geo;
  const speed = g.P / S.p.loopSecs;
  const step = speed * dt;
  const spacing = g.P / S.p.capacity;
  const prev = S.offset;
  S.offset = (S.offset + step) % g.P;
  const crossed = (s0, target) => {
    const tt = target < s0 ? target + g.P : target;
    return tt > s0 && tt <= s0 + step;
  };
  for (let k = 0; k < S.slots.length; k++) {
    const s0 = (k * spacing + prev) % g.P;
    if (!S.slots[k] && S.queue.length && crossed(s0, g.entryS)) {
      S.slots[k] = makeItem(S.queue.shift());
    }
    const item = S.slots[k];
    if (!item) continue;
    for (const seat of S.seats) {
      if (seat.state === 'active' && seat.order === item.type && seat.left > 0 && crossed(s0, seat.s)) {
        S.slots[k] = null;
        take(seat, item);
        break;
      }
    }
    if (S.slots[k]) {
      const [x, y] = g.pointAt(k * spacing + S.offset);
      item.el.style.transform = `translate(${x - ITEM / 2}px, ${y - ITEM / 2}px)`;
    }
  }
  renderHud();
  checkJam();
}

function checkJam() {
  if (S.over || S.pending || S.flying) return;
  const wanted = new Set(S.seats.filter((s) => s.state === 'active' && s.left > 0).map((s) => s.order));
  if (!wanted.size) return;
  if (S.slots.some((s) => s && wanted.has(s.type)) || S.queue.some((t) => wanted.has(t))) return;
  const u = used();
  if (S.lanes.some((l) => l.length && u + runLength(l) <= S.p.capacity)) return;
  lose();
}

function modal(emoji, title, sub, primary, onPrimary, secondary, onSecondary) {
  $('mk-emoji').textContent = emoji;
  $('mk-title').textContent = title;
  $('mk-sub').textContent = sub;
  $('mk-primary').textContent = primary;
  $('mk-secondary').textContent = secondary;
  $('mk-primary').onclick = () => { deps.closeOverlays(); onPrimary(); };
  $('mk-secondary').onclick = () => { deps.closeOverlays(); onSecondary(); };
  deps.openModal('modal-kitchen');
}

function win() {
  if (!S || S.over) return;
  S.over = true;
  const L = S.L;
  if (data.level <= L) data.level = L + 1;
  data.cleared = Math.max(data.cleared || 0, L);
  saveData();
  modal('🎉', `Level ${L} cleared!`, `All ${S.goal} customers served.`, `Play level ${L + 1}`, () => start(L + 1), 'Kitchen menu', showMenu);
}

function lose() {
  S.over = true;
  deps.haptic();
  const L = S.L;
  modal('😵', 'Belt jammed!', 'Nobody wants what is on the belt, and there is no room for more.', 'Try again', () => start(L), 'Kitchen menu', showMenu);
}

// test hook
export const _debug = { get state() { return S; } };
window.__kitchen = _debug;
