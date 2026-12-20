// Kitchen: conveyor-belt diner game.
// Tap a lane: its top dish slides onto the looping belt (one dish per tap).
// Customers around the belt grab the dish they ordered as it passes.
// Serve every customer to clear the level. Overfill the belt, or jam it with
// food nobody wants, and the level is lost.
// Art: Glitch (Tiny Speck), released CC0 / public domain. See assets/kitchen/CREDITS.md.
import { DISHES, CUSTOMERS, CUSTOMER_SCALE, levelParams, buildLevel } from './kitchen-core.js';
import { mulberry32 } from './engine.js';
import * as diag from './diag.js';

const VISIBLE = 5;          // dishes shown per lane (fading toward the back)
let ITEM = 40;              // belt item size (px), scaled to slot spacing
const PLATES = ['#e8604c', '#3f8fd8', '#f0b429', '#4fb06d', '#a46ad8'];
const img = (name) => `assets/kitchen/${name}.webp`;
const dishImg = (d) => `<img class="dish" src="${img(d)}" alt="" draggable="false">`;

const $ = (id) => document.getElementById(id);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

let deps = null;
let data = null;
let S = null;               // running level state
let raf = 0;

// ---------- persistence ----------
function loadData() {
  try { return { level: 1, cleared: 0, ...JSON.parse(localStorage.getItem(deps.keyFor('kitchen')) || '{}') }; } catch { return { level: 1, cleared: 0 }; }
}
const saveData = () => { localStorage.setItem(deps.keyFor('kitchen'), JSON.stringify(data)); deps.markDirty(); };

// Decode every image up front and keep them referenced, so iOS keeps the decoded copies and
// new <img> elements paint at once instead of flashing blank while they decode.
const warm = [];
function preload() {
  for (const n of [...DISHES, ...CUSTOMERS, 'chef', 'sign-open', 'plant', 'stool']) {
    const i = new Image();
    i.src = img(n);
    if (i.decode) i.decode().catch(() => {});
    warm.push(i);
  }
}

// ---------- geometry ----------
function computeGeometry() {
  const R = $('restaurant').getBoundingClientRect();
  const w = R.width, h = R.height;
  const seatH = Math.round(Math.min(78, h * 0.21));
  const track = Math.round(Math.min(52, Math.max(40, w * 0.12)));
  const belt = { left: 6, top: seatH, right: w - 6, bottom: h - seatH };
  const x0 = belt.left + track / 2, x1 = belt.right - track / 2, y0 = belt.top + track / 2, y1 = belt.bottom - track / 2;
  const r = Math.min(52, (y1 - y0) / 2 - 1, (x1 - x0) / 2 - 1);
  const top = x1 - x0 - 2 * r, side = y1 - y0 - 2 * r, arc = (Math.PI * r) / 2;
  // clockwise from the start of the top straight (same start + direction as an SVG <rect>)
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
  return { w, h, P, pointAt, seats, entryS, entry: { x: ex, y: ey }, seatH, track, rect: { x0, y0, x1, y1, r }, belt };
}

// Conveyor drawn as SVG: a thick track along the same rounded rectangle the dishes follow,
// with plate dividers (dashes) that move in step with the dishes.
function drawBelt() {
  const g = S.geo;
  const { x0, y0, x1, y1, r } = g.rect;
  const spacing = g.P / S.p.capacity;
  const b = g.belt;
  const loop = `x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="${r}"`;
  const ix = b.left + g.track + 2, iy = b.top + g.track + 2, iw = b.right - b.left - 2 * g.track - 4, ih = b.bottom - b.top - 2 * g.track - 4;
  $('belt').innerHTML = `
    <svg width="${g.w}" height="${g.h}" viewBox="0 0 ${g.w} ${g.h}">
      <defs>
        <linearGradient id="kg-rail" x1="0" y1="${b.top}" x2="0" y2="${b.bottom}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#b9c0c8"/><stop offset="1" stop-color="#7d858f"/></linearGradient>
        <linearGradient id="kg-track" x1="0" y1="${b.top}" x2="0" y2="${b.bottom}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#f7f8fa"/><stop offset=".5" stop-color="#e6e9ed"/><stop offset="1" stop-color="#d3d8de"/></linearGradient>
        <linearGradient id="kg-wood" x1="0" y1="${iy}" x2="0" y2="${iy + ih}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#d79a5f"/><stop offset="1" stop-color="#b47643"/></linearGradient>
        <filter id="kf-shadow" x="-10%" y="-10%" width="120%" height="130%"><feGaussianBlur stdDeviation="5"/></filter>
      </defs>
      <rect ${loop} class="belt-shadow" stroke-width="${g.track + 10}" transform="translate(0 6)" filter="url(#kf-shadow)"/>
      <rect class="counter" x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="${Math.max(6, r - g.track / 2)}" fill="url(#kg-wood)"/>
      <rect class="counter-hi" x="${ix + 6}" y="${iy + 5}" width="${Math.max(0, iw - 12)}" height="${Math.max(0, ih * 0.35)}" rx="${Math.max(4, r - g.track / 2 - 4)}"/>
      <rect ${loop} fill="none" stroke="url(#kg-rail)" stroke-width="${g.track + 10}"/>
      <rect ${loop} fill="none" stroke="url(#kg-track)" stroke-width="${g.track}"/>
      <rect id="belt-dash" class="dash" ${loop} stroke-width="${g.track - 4}" stroke-dasharray="1.5 ${spacing - 1.5}"/>
      <rect ${loop} class="lip" stroke-width="${g.track}" />
    </svg>`;
  S.dash = $('belt-dash');
  const chef = $('chef');
  const innerH = b.bottom - b.top - 2 * g.track;
  chef.style.height = `${Math.max(50, innerH * 0.95)}px`;
}

// ---------- UI ----------
export function init(d) {
  deps = d;
  data = loadData();
  preload();
  $('km-play').addEventListener('click', () => start(data.level));
  $('kp-back').addEventListener('click', async () => {
    if (!S || S.over) { showMenu(); return; }
    S.paused = true;
    const ok = await deps.confirmBox('Leave this level?', 'Progress in this level will be lost.', 'Leave');
    if (ok) { logEnd('left'); showMenu(); } else if (S) { S.paused = false; S.last = performance.now(); }
  });
  $('kp-report').addEventListener('click', report);
  $('lanes').addEventListener('pointerdown', (e) => {
    const lane = e.target.closest('[data-lane]');
    if (!lane) { if (S && !S.over) S.taps.push([ms(), -1, String(e.target.className || e.target.id || e.target.tagName).slice(0, 20)]); return; }
    e.preventDefault();
    tapLane(Number(lane.dataset.lane));
  });
  document.addEventListener('visibilitychange', () => {
    if (S) { S.last = performance.now(); diag.log('k_vis', { hidden: document.hidden, ms: ms() }); }
  });
  window.addEventListener('resize', () => {
    if (S && !S.over) {
      S.geo = computeGeometry(); sizeItems(); drawBelt(); placeSeats();
      diag.log('k_resize', { ms: ms(), w: innerWidth, h: innerHeight, rw: Math.round(S.geo.w), rh: Math.round(S.geo.h) });
    }
  });
}

// ---------- diagnostics (see diag.js) ----------
const ms = () => (S ? Math.round(performance.now() - S.t0) : 0);
const laneLens = () => S.lanes.map((l) => l.length);
const rectOf = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; };

// Compares what the game thinks is on screen with what the page actually shows.
function screenIssues() {
  const issues = [];
  const box = $('lanes');
  const kids = box.children;
  const lr = box.getBoundingClientRect();
  if (kids.length !== 5) issues.push(`lane buttons ${kids.length}/5`);
  if (lr.height < 40) issues.push(`lanes area height ${Math.round(lr.height)}`);
  S.lanes.forEach((lane, i) => {
    const el = kids[i];
    if (!el) return;
    const imgs = el.querySelectorAll('.li img');
    const want = Math.min(VISIBLE, lane.length);
    if (imgs.length !== want) issues.push(`lane${i} shows ${imgs.length}/${want}`);
    const r = el.getBoundingClientRect();
    if (want && r.height < 30) issues.push(`lane${i} height ${Math.round(r.height)}`);
    const top = imgs[0];
    if (!top) return;
    if (top.complete && !top.naturalWidth) issues.push(`lane${i} image failed ${top.src.split('/').pop()}`);
    const cs = getComputedStyle(top);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.05) issues.push(`lane${i} top hidden`);
    const tr = top.getBoundingClientRect();
    if (tr.width < 4 || tr.height < 4) issues.push(`lane${i} top size ${Math.round(tr.width)}x${Math.round(tr.height)}`);
    if (tr.bottom < lr.top || tr.top > lr.bottom || tr.right < lr.left || tr.left > lr.right) issues.push(`lane${i} top off-screen`);
  });
  const beltModel = S.slots.filter(Boolean).length;
  const beltDom = $('restaurant').querySelectorAll('.kitem').length;
  if (beltDom < beltModel) issues.push(`belt shows ${beltDom}/${beltModel}`);
  return issues;
}

function snapshot() {
  return {
    L: S.L, ms: ms(), lanes: laneLens(), used: used(), queue: S.queue.length, served: S.served,
    belt: S.slots.map((s) => (s ? s.type.slice(0, 3) : '')).join(','),
    seats: S.seats.map((s) => (s.state === 'active' ? `${s.order.slice(0, 3)}x${s.left}` : s.state)),
    tops: S.lanes.map((l) => l.slice(0, VISIBLE).map((t) => t.slice(0, 3)).join('/')),
    rects: { lanes: rectOf($('lanes')), rest: rectOf($('restaurant')), vw: innerWidth, vh: innerHeight },
  };
}

function healthCheck() {
  const issues = screenIssues();
  const key = issues.join('; ');
  if (key !== S.lastIssue) {
    if (key) diag.log('k_anomaly', { issues, ...snapshot() });
    else if (S.lastIssue) diag.log('k_anomaly_gone', { ms: ms() });
    S.lastIssue = key;
  }
}

function logEnd(result, reason = '') {
  if (!S || S.ended) return;
  S.ended = true;
  diag.log('k_end', { result, reason, ...snapshot(), goal: S.goal, seed: S.seed, blanks: S.blanks || 0, taps: S.taps });
  diag.flush(`kitchen-${result}`);
}

async function report() {
  const btn = $('kp-report');
  diag.log('k_report', S && !S.over ? { ...snapshot(), issues: screenIssues(), seed: S.seed, taps: S.taps } : { menu: true });
  btn.classList.add('sent');
  const ok = await diag.flush('report');
  deps.toast(ok ? 'Sent to the home server. Thanks!' : 'Saved. It will send when online.', 2200);
  setTimeout(() => btn.classList.remove('sent'), 1500);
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
  $('km-dishes').innerHTML = DISHES.map((d, i) => `<span class="${i < p.types ? '' : 'locked'}"><img src="${img(d)}" alt=""></span>`).join('');
}

function stop() {
  if (S && !S.over) logEnd('abandoned');
  cancelAnimationFrame(raf);
  raf = 0;
  if (S) { S.over = true; }
  S = null;
  const r = $('restaurant');
  if (r) r.querySelectorAll('.kitem, .seat, .kfly, .spark, .plus-one').forEach((e) => e.remove());
}

function start(L) {
  stop();
  deps.closeOverlays();
  // Seeded so a reported level can be rebuilt exactly (seed + taps are in the log).
  const seed = crypto.getRandomValues(new Uint32Array(1))[0] >>> 0;
  const { p, orders, lanes } = buildLevel(L, mulberry32(seed));
  document.body.classList.add('in-game');
  $('kitchen-menu').classList.add('hidden');
  $('kitchen-play').classList.remove('hidden');
  S = {
    L, p, orders, lanes, nextOrder: 0, served: 0, goal: orders.length,
    slots: new Array(p.capacity).fill(null), offset: 0, queue: [], // queue: dishes waiting at the belt entry {type, el, ready}
    seats: [], over: false, paused: false, last: performance.now(), pending: 0,
    faces: [], seed, t0: performance.now(), taps: [], nextCheck: 0, nextSnap: 15000, lastIssue: '', ended: false,
  };
  S.geo = computeGeometry();
  sizeItems();
  drawBelt();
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
  diag.log('k_start', {
    L, seed, p: { types: p.types, customers: p.customers, order: [p.minOrder, p.maxOrder], chunk: p.chunkMax, cap: p.capacity, loop: p.loopSecs, noise: p.noise },
    lanes: laneLens(), rects: { lanes: rectOf($('lanes')), rest: rectOf($('restaurant')), vw: innerWidth, vh: innerHeight },
  });
  raf = requestAnimationFrame(tick);
}

function sizeItems() {
  ITEM = Math.max(22, Math.min(46, Math.floor((S.geo.P / S.p.capacity) * 0.8)));
  $('restaurant').style.setProperty('--kitem', `${ITEM}px`);
  $('restaurant').style.setProperty('--seath', `${S.geo.seatH}px`);
}

function placeSeats() {
  S.seats.forEach((seat, i) => {
    const g = S.geo.seats[i];
    Object.assign(seat, { x: g.x, y: g.y, s: g.s });
    seat.el.style.left = `${g.x}px`;
    seat.el.style.top = `${g.y}px`;
  });
}

// A different critter each time, never two of the same at the table.
function nextFace() {
  const seated = new Set(S.seats.map((s) => s.face));
  const pool = CUSTOMERS.filter((c) => !seated.has(c));
  return pick(pool.length ? pool : CUSTOMERS);
}

function seatNext(seat) {
  if (!S) return;
  S.pending = Math.max(0, S.pending - 1);
  if (S.nextOrder >= S.orders.length) { seat.state = 'empty'; seat.face = null; seat.el.innerHTML = ''; return; }
  const o = S.orders[S.nextOrder++];
  seat.order = o.type;
  seat.left = o.count;
  seat.state = 'active';
  seat.face = nextFace();
  seat.el.innerHTML = `<div class="critter">${seat.pos === 'bottom' ? `<img class="stool" src="${img('stool')}" alt="">` : ''}<img class="face" style="--s:${CUSTOMER_SCALE[seat.face] || 1}" src="${img(seat.face)}" alt="" draggable="false"></div><div class="order">${dishImg(o.type)}<b class="badge">${o.count}</b></div>`;
  seat.el.classList.remove('leaving');
  seat.el.classList.add('arrive');
  setTimeout(() => seat.el.classList.remove('arrive'), 400);
}

const laneItem = (t, k) => `<span class="li${k === 0 ? ' top' : ''}" style="--k:${k}">${dishImg(t)}</span>`;

// Full build, once per level.
function renderLanes() {
  const box = $('lanes');
  box.innerHTML = S.lanes.map((lane, i) => `<button class="lane" data-lane="${i}">${lane.slice(0, VISIBLE).map(laneItem).join('')}<small class="more"></small></button>`).join('');
  S.lanes.forEach((_, i) => laneMeta(i));
}

// After a tap: drop only the top dish and add the newly visible one at the back.
// The other images stay in the page untouched (rebuilding all 25 on every tap made
// iOS Safari repaint them blank while decoding, so the lanes flickered empty).
function shiftLane(i) {
  const el = $('lanes').children[i];
  const items = el.querySelectorAll('.li');
  if (items[0]) items[0].remove();
  const lane = S.lanes[i];
  if (lane.length >= VISIBLE) el.querySelector('.more').insertAdjacentHTML('beforebegin', laneItem(lane[VISIBLE - 1], VISIBLE - 1));
  el.querySelectorAll('.li').forEach((li, k) => { li.style.setProperty('--k', k); li.classList.toggle('top', k === 0); });
  laneMeta(i);
  checkBlank(i);
}

function laneMeta(i) {
  const el = $('lanes').children[i];
  const n = S.lanes[i].length;
  el.classList.toggle('empty', !n);
  const more = el.querySelector('.more');
  more.textContent = n > VISIBLE ? `+${n - VISIBLE}` : '';
  more.style.display = n > VISIBLE ? '' : 'none';
}

// Diagnostics: a lane image that still isn't decoded shortly after a tap shows as a blank slot.
function checkBlank(i) {
  const s = S;
  setTimeout(() => {
    if (!S || S !== s || S.over) return;
    const el = $('lanes').children[i];
    const bad = [...el.querySelectorAll('.li img')].filter((im) => !im.complete || !im.naturalWidth).length;
    if (bad) { S.blanks = (S.blanks || 0) + 1; if (S.blanks <= 20) diag.log('k_blank', { ms: ms(), lane: i, bad }); }
  }, 150);
}

const used = () => S.slots.reduce((n, s) => n + (s ? 1 : 0), 0) + S.queue.length;

// Where the q-th waiting dish sits: a short line just under the belt entry, fanning out left/right.
function parkPos(q) {
  const g = S.geo;
  const side = q === 0 ? 0 : (q % 2 ? 1 : -1) * Math.min(3, Math.ceil(q / 2));
  return { x: g.entry.x + side * ITEM * 0.72 - ITEM / 2, y: g.entry.y + g.track * 0.5 + ITEM * 0.12 - ITEM / 2 + (q > 6 ? 4 : 0) };
}
function layoutQueue() {
  S.queue.forEach((q, i) => {
    if (!q.ready) return; // still flying in; it settles into place when it lands
    const p = parkPos(i);
    q.el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    q.el.style.zIndex = String(10 - Math.min(i, 9));
  });
}

function renderHud() {
  const u = used();
  const cap = S.p.capacity;
  $('kp-served').textContent = `${S.served}/${S.goal}`;
  $('cap-text').textContent = u >= cap ? `FULL ${u}/${cap}` : `${u}/${cap}`;
  const f = u / cap;
  $('cap-fill').style.width = `${f * 100}%`;
  $('cap-fill').classList.toggle('warn', f >= 0.6);
  $('cap-fill').classList.toggle('danger', f >= 0.85);
  $('kitchen-play').classList.toggle('belt-full', u >= cap);
  $('kitchen-play').classList.toggle('belt-danger', f >= 0.85);
}

function tapLane(i) {
  if (!S || S.over || S.paused) return;
  const lane = S.lanes[i];
  if (!lane.length) { S.taps.push([ms(), i, 'empty']); return; }
  S.taps.push([ms(), i]);
  if (used() >= S.p.capacity) { overflow(i); return; }
  const laneEl = $('lanes').children[i];
  laneEl.classList.remove('press'); void laneEl.offsetWidth; laneEl.classList.add('press');
  const src = (laneEl.querySelector('.li') || laneEl).getBoundingClientRect();
  const R = $('restaurant').getBoundingClientRect();
  const type = lane.shift();
  const fly = document.createElement('div');
  fly.className = 'kfly';
  fly.innerHTML = dishImg(type);
  const sx = src.left - R.left + src.width / 2 - ITEM / 2;
  const sy = src.top - R.top + src.height / 2 - ITEM / 2;
  fly.style.transform = `translate(${sx}px, ${sy}px)`;
  $('restaurant').appendChild(fly);
  const q = { type, el: fly, ready: false };
  S.queue.push(q);
  const target = parkPos(S.queue.length - 1);
  requestAnimationFrame(() => {
    fly.style.transition = 'transform .3s cubic-bezier(.3,.7,.4,1)';
    fly.style.transform = `translate(${target.x}px, ${target.y}px)`;
  });
  setTimeout(() => {
    if (!S || !fly.isConnected) return;
    q.ready = true;
    fly.style.transition = 'transform .22s ease';
    fly.classList.add('waiting');
    layoutQueue();
  }, 320);
  shiftLane(i);
  renderHud();
}

// The waiting dish itself slides onto the plate (same element, so it never disappears).
function boardItem(q, k) {
  const el = q.el;
  el.className = 'kitem boarding';
  el.style.zIndex = '';
  el.style.setProperty('--plate', PLATES[k % PLATES.length]);
  el.style.transition = 'transform .14s ease-out';
  el.innerHTML = `<div class="pop settle">${dishImg(q.type)}</div>`;
  setTimeout(() => { el.style.transition = ''; el.classList.remove('boarding'); }, 150);
  return { type: q.type, el };
}

function take(seat, item) {
  seat.left--;
  const b = seat.el.querySelector('.order .badge');
  if (b) { b.textContent = seat.left; b.classList.remove('tick'); void b.offsetWidth; b.classList.add('tick'); }
  seat.el.classList.remove('munch'); void seat.el.offsetWidth; seat.el.classList.add('munch');
  const el = item.el;
  el.style.transition = 'transform .22s ease, opacity .22s ease';
  el.style.transform = `translate(${seat.x - ITEM / 2}px, ${seat.y + S.geo.seatH / 2 - ITEM / 2}px) scale(.4)`;
  el.style.opacity = '0';
  setTimeout(() => el.remove(), 240);
  if (seat.left <= 0) {
    seat.state = 'leaving';
    S.served++;
    S.pending++;
    seat.el.querySelector('.order').innerHTML = '<span class="happy">♥</span>';
    seat.el.classList.add('cheer');
    burst(seat.x, seat.y + S.geo.seatH / 2);
    setTimeout(() => { if (S) seat.el.classList.add('leaving'); }, 550);
    setTimeout(() => seatNext(seat), 900);
    if (S.served >= S.goal) setTimeout(win, 700);
  }
}

// Sparkles + "+1" when an order is complete.
function burst(x, y) {
  const host = $('restaurant');
  const plus = document.createElement('div');
  plus.className = 'plus-one';
  plus.textContent = '+1';
  plus.style.left = `${x}px`; plus.style.top = `${y}px`;
  host.appendChild(plus);
  setTimeout(() => plus.remove(), 900);
  for (let k = 0; k < 8; k++) {
    const s = document.createElement('div');
    s.className = 'spark';
    const a = (Math.PI * 2 * k) / 8 + Math.random() * 0.4;
    const d = 26 + Math.random() * 18;
    s.style.left = `${x}px`; s.style.top = `${y}px`;
    s.style.setProperty('--dx', `${Math.cos(a) * d}px`);
    s.style.setProperty('--dy', `${Math.sin(a) * d}px`);
    s.style.background = PLATES[k % PLATES.length];
    host.appendChild(s);
    setTimeout(() => s.remove(), 650);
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
  if (S.dash) S.dash.style.strokeDashoffset = `${-(S.offset + spacing / 2)}`;
  const crossed = (s0, target) => {
    const tt = target < s0 ? target + g.P : target;
    return tt > s0 && tt <= s0 + step;
  };
  for (let k = 0; k < S.slots.length; k++) {
    const s0 = (k * spacing + prev) % g.P;
    if (!S.slots[k] && S.queue.length && S.queue[0].ready && crossed(s0, g.entryS)) {
      S.slots[k] = boardItem(S.queue.shift(), k);
      layoutQueue();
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
  const now = ms();
  if (now >= S.nextCheck) { S.nextCheck = now + 1000; healthCheck(); }
  if (now >= S.nextSnap) { S.nextSnap = now + 15000; diag.log('k_snap', snapshot()); }
}

function checkJam() {
  if (S.over || S.pending || S.queue.some((q) => !q.ready)) return;
  const wanted = new Set(S.seats.filter((s) => s.state === 'active' && s.left > 0).map((s) => s.order));
  if (!wanted.size) return;
  if (S.slots.some((s) => s && wanted.has(s.type)) || S.queue.some((q) => wanted.has(q.type))) return;
  if (used() < S.p.capacity && S.lanes.some((l) => l.length)) return;
  lose('Belt jammed!', 'The belt is full of food nobody at the counter wants.');
}

function overflow(i) {
  const el = $('lanes').children[i];
  el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
  lose('Belt overflowed!', `The belt only holds ${S.p.capacity} dishes. Watch the bar and wait for customers to clear space.`);
}

function modal(icon, title, sub, primary, onPrimary, secondary, onSecondary) {
  $('mk-emoji').innerHTML = icon;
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
  logEnd('win');
  S.over = true;
  const L = S.L;
  if (data.level <= L) data.level = L + 1;
  data.cleared = Math.max(data.cleared || 0, L);
  saveData();
  const nextP = levelParams(L + 1);
  const newDish = nextP.types > S.p.types ? DISHES[nextP.types - 1] : null;
  const sub = `All ${S.goal} customers served.${newDish ? ' New dish on the menu next level:' : ''}`;
  modal(`<img class="mk-img" src="${img(pick(CUSTOMERS))}" alt="">`, `Level ${L} cleared!`, sub, `Play level ${L + 1}`, () => start(L + 1), 'Kitchen menu', showMenu);
  if (newDish) $('mk-sub').insertAdjacentHTML('beforeend', ` <img class="mk-dish" src="${img(newDish)}" alt="">`);
}

function lose(title, sub) {
  if (!S || S.over) return;
  logEnd('lose', title);
  S.over = true;
  deps.haptic();
  const L = S.L;
  modal(`<img class="mk-img sad" src="${img('chef')}" alt="">`, title, sub, 'Try again', () => start(L), 'Kitchen menu', showMenu);
}

// test hook
export const _debug = { get state() { return S; } };
window.__kitchen = _debug;
