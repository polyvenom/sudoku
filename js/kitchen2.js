// Kitchen 2: the conveyor-belt diner from Kitchen 1, moved into a city that rotates forever.
// Same core loop (tap a lane -> its top dish rides the belt -> customers grab what they ordered),
// plus: venues that rotate every 5 levels, seasons, twists, customer patience (walk-outs), stars,
// and decor that builds up in each venue every time its boss shift is cleared.
// Level design lives in kitchen2-core.js (shared with tools/kitchen2-sim.mjs).
// Kitchen 1 (kitchen.js) is untouched; Kitchen 2 has its own screen, save key and log events (k2_*).
import { VENUES, CHEF, TWISTS, LEVELS_PER_VENUE, levelInfo, levelParams, buildLevel, patienceFor, starsFor, dishesFor } from './kitchen2-core.js';
import { mulberry32 } from './engine.js';
import * as diag from './diag.js';

const VISIBLE = 5;
let ITEM = 40;
const PLATES = ['#e8604c', '#3f8fd8', '#f0b429', '#4fb06d', '#a46ad8'];
const A = 'assets/kitchen2';
const food = (d) => `${A}/food/${d}.png`;
const charUrl = (c) => `${A}/chars/${c}.webp`;
const decorUrl = (d) => `${A}/decor/${d}.webp`;
const dishImg = (d) => `<img class="dish px" src="${food(d)}" alt="" draggable="false">`;
const FRAME_AR = 68 / 110;      // character frame width / height (tools/k2-assets.mjs)
const BASE_DECOR = 2;           // decor pieces every venue starts with
const ARRIVE_MS = 650;

const $ = (id) => document.getElementById(id);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

let deps = null;
let data = null;
let S = null;
let raf = 0;

// ---------- persistence ----------
function loadData() {
  const blank = { level: 1, cleared: 0, stars: {}, decor: {} };
  try { const d = JSON.parse(localStorage.getItem(deps.keyFor('kitchen2')) || '{}'); return { ...blank, ...d, stars: d.stars || {}, decor: d.decor || {} }; } catch { return blank; }
}
const saveData = () => { localStorage.setItem(deps.keyFor('kitchen2'), JSON.stringify(data)); deps.markDirty(); };
const totalStars = () => Object.values(data.stars).reduce((a, b) => a + b, 0);
const decorCount = (V) => Math.min(V.decor.length, BASE_DECOR + (data.decor[V.id] || 0));

const warm = [];
function preload(urls) {
  for (const u of urls) {
    const i = new Image();
    i.src = u;
    if (i.decode) i.decode().catch(() => {});
    warm.push(i);
  }
  if (warm.length > 400) warm.splice(0, warm.length - 400);
}
function preloadVenue(V, kinds) {
  preload([...kinds.map(food), ...V.crowd.map(charUrl), charUrl(V.boss.face), charUrl(CHEF), ...V.decor.map((d) => decorUrl(d[1])), `${A}/floor/${V.floor}.webp`]);
}

// ---------- geometry (same belt as Kitchen 1) ----------
function computeGeometry() {
  const R = $('k2-restaurant').getBoundingClientRect();
  const w = R.width, h = R.height;
  const seatH = Math.round(Math.min(84, h * 0.22));
  const track = Math.round(Math.min(52, Math.max(40, w * 0.12)));
  const belt = { left: 6, top: seatH, right: w - 6, bottom: h - seatH };
  const x0 = belt.left + track / 2, x1 = belt.right - track / 2, y0 = belt.top + track / 2, y1 = belt.bottom - track / 2;
  const r = Math.min(52, (y1 - y0) / 2 - 1, (x1 - x0) / 2 - 1);
  const top = x1 - x0 - 2 * r, side = y1 - y0 - 2 * r, arc = (Math.PI * r) / 2;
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
    { x: seatX[0], y: 0, s: sTopAt(seatX[0]), pos: 'top', side: 'l' },
    { x: seatX[1], y: 0, s: sTopAt(seatX[1]), pos: 'top', side: 'r' },
    { x: seatX[1], y: h - seatH, s: sBottomAt(seatX[1]), pos: 'bottom', side: 'r' },
    { x: seatX[0], y: h - seatH, s: sBottomAt(seatX[0]), pos: 'bottom', side: 'l' },
  ];
  const entryS = sBottomAt(w / 2);
  const [ex, ey] = pointAt(entryS);
  const inner = { x: belt.left + track + 2, y: belt.top + track + 2, w: belt.right - belt.left - 2 * track - 4, h: belt.bottom - belt.top - 2 * track - 4 };
  return { w, h, P, pointAt, seats, entryS, entry: { x: ex, y: ey }, seatH, track, rect: { x0, y0, x1, y1, r }, belt, inner };
}

function drawBelt() {
  const g = S.geo;
  const { x0, y0, x1, y1, r } = g.rect;
  const spacing = g.P / S.p.capacity;
  const b = g.belt, I = g.inner;
  const loop = `x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="${r}"`;
  $('k2-belt').innerHTML = `
    <svg width="${g.w}" height="${g.h}" viewBox="0 0 ${g.w} ${g.h}">
      <defs>
        <linearGradient id="k2g-rail" x1="0" y1="${b.top}" x2="0" y2="${b.bottom}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#b9c0c8"/><stop offset="1" stop-color="#7d858f"/></linearGradient>
        <linearGradient id="k2g-track" x1="0" y1="${b.top}" x2="0" y2="${b.bottom}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#f7f8fa"/><stop offset=".5" stop-color="#e6e9ed"/><stop offset="1" stop-color="#d3d8de"/></linearGradient>
        <filter id="k2f-shadow" x="-10%" y="-10%" width="120%" height="130%"><feGaussianBlur stdDeviation="5"/></filter>
      </defs>
      <rect ${loop} class="belt-shadow" stroke-width="${g.track + 10}" transform="translate(0 6)" filter="url(#k2f-shadow)"/>
      <rect class="k2-counter" x="${I.x}" y="${I.y}" width="${I.w}" height="${I.h}" rx="${Math.max(6, r - g.track / 2)}"/>
      <rect class="counter-hi" x="${I.x + 6}" y="${I.y + 5}" width="${Math.max(0, I.w - 12)}" height="${Math.max(0, I.h * 0.35)}" rx="${Math.max(4, r - g.track / 2 - 4)}"/>
      <rect ${loop} fill="none" stroke="url(#k2g-rail)" stroke-width="${g.track + 10}"/>
      <rect ${loop} fill="none" stroke="url(#k2g-track)" stroke-width="${g.track}"/>
      <rect id="k2-belt-dash" class="dash" ${loop} stroke-width="${g.track - 4}" stroke-dasharray="1.5 ${spacing - 1.5}"/>
    </svg>`;
  S.dash = $('k2-belt-dash');
  const chef = $('k2-chef');
  const ch = Math.max(56, I.h * 0.98);
  chef.style.height = `${ch}px`;
  chef.style.width = `${ch * FRAME_AR}px`;
  placeDecor();
}

// Venue look: floor, wall colour, and the decor unlocked so far.
function dressVenue(V) {
  const R = $('k2-restaurant');
  R.dataset.venue = V.id;
  const deco = $('k2-decor');
  deco.innerHTML = V.decor.slice(0, decorCount(V)).map(([slot, id]) => `<img class="k2-deco ${slot}" data-slot="${slot}" src="${decorUrl(id)}" alt="">`).join('');
}
function placeDecor() {
  const I = S.geo.inner;
  for (const el of $('k2-decor').querySelectorAll('.cl, .cr')) {
    const hgt = Math.min(I.h * 0.46, 64);
    el.style.height = `${hgt}px`;
    el.style.top = `${I.y + I.h * 0.5 - hgt / 2}px`;
    el.style.left = `${I.x + (el.dataset.slot === 'cl' ? I.w * 0.17 : I.w * 0.83)}px`;
  }
}

// ---------- UI ----------
export function init(d) {
  deps = d;
  data = loadData();
  preload([charUrl(CHEF)]);
  $('k2m-play').addEventListener('click', () => start(data.level));
  $('k2m-back').addEventListener('click', () => deps.home());
  $('k2p-back').addEventListener('click', async () => {
    if (!S || S.over) { showMenu(); return; }
    S.paused = true;
    const ok = await deps.confirmBox('Leave this level?', 'Progress in this level will be lost.', 'Leave');
    if (ok) { logEnd('left'); showMenu(); } else if (S) { S.paused = false; S.last = performance.now(); }
  });
  $('k2p-report').addEventListener('click', report);
  $('k2-lanes').addEventListener('pointerdown', (e) => {
    const lane = e.target.closest('[data-lane]');
    if (!lane) { if (S && !S.over) S.taps.push([ms(), -1, String(e.target.className || e.target.id || e.target.tagName).slice(0, 20)]); return; }
    e.preventDefault();
    tapLane(Number(lane.dataset.lane));
  });
  document.addEventListener('visibilitychange', () => {
    if (S) { S.last = performance.now(); diag.log('k2_vis', { hidden: document.hidden, ms: ms() }); }
  });
  window.addEventListener('resize', () => {
    if (S && !S.over) { S.geo = computeGeometry(); sizeItems(); drawBelt(); placeSeats(); }
  });
}

// Reload saved progress (after a sync pull or a profile switch).
export function reload() { if (deps) data = loadData(); }

// ---------- diagnostics ----------
const ms = () => (S ? Math.round(performance.now() - S.t0) : 0);
const laneLens = () => S.lanes.map((l) => l.length);
const rectOf = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; };
function seatHidden(seat) {
  if (seat.anim && seat.anim.playState === 'running') return false;   // mid walk-in
  const r = seat.el.getBoundingClientRect(), R = $('k2-restaurant').getBoundingClientRect();
  return Number(getComputedStyle(seat.el).opacity) < 0.5 || r.width < 2 || r.right < R.left || r.left > R.right;
}
function snapshot() {
  return {
    L: S.L, ms: ms(), lanes: laneLens(), used: used(), queue: S.queue.length, served: S.served, walkouts: S.walkouts,
    belt: S.slots.map((s) => (s ? s.type.slice(0, 4) : '')).join(','),
    // "!hid" = the model says a customer is waiting but the screen shows nothing there
    seats: S.seats.map((s) => (s.state === 'active' ? `${s.order.slice(0, 4)}x${s.left}@${Math.round((100 * s.waited) / s.limit)}%${seatHidden(s) ? '!hid' : ''}` : s.state)),
    rects: { lanes: rectOf($('k2-lanes')), rest: rectOf($('k2-restaurant')), vw: innerWidth, vh: innerHeight },
  };
}
function logEnd(result, reason = '') {
  if (!S || S.ended) return;
  S.ended = true;
  diag.log('k2_end', { result, reason, ...snapshot(), goal: S.goal, seed: S.seed, taps: S.taps });
  diag.flush(`kitchen2-${result}`);
}
async function report() {
  const btn = $('k2p-report');
  diag.log('k2_report', S && !S.over ? { ...snapshot(), seed: S.seed, taps: S.taps } : { menu: true });
  btn.classList.add('sent');
  const ok = await diag.flush('report');
  deps.toast(ok ? 'Sent to the home server. Thanks!' : 'Saved. It will send when online.', 2200);
  setTimeout(() => btn.classList.remove('sent'), 1500);
}

const starRow = (n, of = 3) => `${'★'.repeat(n)}<i>${'★'.repeat(Math.max(0, of - n))}</i>`;

export function showMenu() {
  stop();
  document.body.classList.remove('in-game');
  $('k2-menu').classList.remove('hidden');
  $('k2-play').classList.add('hidden');
  const L = data.level;
  const info = levelInfo(L);
  const p = levelParams(L);
  const V = info.V;
  $('k2m-level').textContent = `Level ${L}`;
  $('k2m-venue').textContent = `Season ${info.season} · ${V.name}`;
  $('k2m-shift').innerHTML = info.boss
    ? `<b>Boss shift:</b> ${V.boss.name}`
    : `${V.title} · shift ${info.shift} of ${LEVELS_PER_VENUE}`;
  $('k2m-twists').innerHTML = p.twists.map((t) => `<span title="${TWISTS[t].text}">${TWISTS[t].icon} ${TWISTS[t].name}</span>`).join('') || '<span class="calm">☀️ A calm day</span>';
  $('k2m-twist-text').textContent = p.twists.map((t) => TWISTS[t].text).join(' ');
  const kinds = dishesFor(p);
  $('k2m-dishes').innerHTML = kinds.map((d) => `<span><img class="px" src="${food(d)}" alt=""></span>`).join('');
  $('k2m-route').innerHTML = VENUES.map((v, i) => `<div class="${i === info.venue ? 'on' : ''}"><b>${v.name}</b><small>${decorCount(v)}/${v.decor.length} decor</small></div>`).join('');
  const best = data.stars[L] || 0;
  $('k2m-stars').innerHTML = `${totalStars()} ★ earned${best ? ` · best here ${starRow(best)}` : ''}`;
  $('k2m-chef').style.backgroundImage = `url(${charUrl(CHEF)})`;
  preloadVenue(V, kinds);
}

function stop() {
  if (S && !S.over) logEnd('abandoned');
  cancelAnimationFrame(raf);
  raf = 0;
  if (S) S.over = true;
  S = null;
  const r = $('k2-restaurant');
  if (r) r.querySelectorAll('.kitem, .seat, .kfly, .spark, .plus-one').forEach((e) => e.remove());
}

function start(L) {
  stop();
  deps.closeOverlays();
  const seed = crypto.getRandomValues(new Uint32Array(1))[0] >>> 0;
  const { p, orders, lanes, kinds } = buildLevel(L, mulberry32(seed));
  const info = levelInfo(L);
  document.body.classList.add('in-game');
  $('k2-menu').classList.add('hidden');
  $('k2-play').classList.remove('hidden');
  S = {
    L, p, info, V: info.V, orders, lanes, kinds, nextOrder: 0, served: 0, walkouts: 0, goal: orders.length,
    slots: new Array(p.capacity).fill(null), offset: 0, queue: [],
    seats: [], over: false, paused: false, last: performance.now(), pending: 0,
    seed, t0: performance.now(), taps: [], nextSnap: 15000, ended: false,
  };
  dressVenue(S.V);
  $('k2-chef').style.backgroundImage = `url(${charUrl(CHEF)})`;
  S.geo = computeGeometry();
  sizeItems();
  drawBelt();
  for (let i = 0; i < 4; i++) {
    const seat = { ...S.geo.seats[i], el: document.createElement('div'), order: null, left: 0, state: 'empty', waited: 0, limit: 1 };
    seat.el.className = `seat k2s ${seat.pos} ${seat.side}`;
    $('k2-restaurant').appendChild(seat.el);
    S.seats.push(seat);
  }
  placeSeats();
  S.seats.forEach((seat, i) => setTimeout(() => seatNext(seat), 150 + i * 220));
  S.pending = 4;
  $('k2p-level').textContent = info.boss ? `Boss · L${L}` : `Level ${L}`;
  $('k2p-venue').textContent = `${S.V.name} · ${info.boss ? S.V.boss.name : `shift ${info.shift}/${LEVELS_PER_VENUE}`}${p.twists.length ? ` · ${p.twists.map((t) => TWISTS[t].icon).join('')}` : ''}`;
  renderLanes();
  renderHud();
  diag.log('k2_start', {
    L, seed, season: info.season, venue: S.V.id, twists: p.twists,
    p: { types: p.types, customers: p.customers, order: [p.minOrder, p.maxOrder], chunk: p.chunkMax, cap: p.capacity, loop: p.loopSecs, noise: p.noise, patience: p.patience },
    lanes: laneLens(), rects: { lanes: rectOf($('k2-lanes')), rest: rectOf($('k2-restaurant')), vw: innerWidth, vh: innerHeight },
  });
  raf = requestAnimationFrame(tick);
}

function sizeItems() {
  ITEM = Math.max(22, Math.min(46, Math.floor((S.geo.P / S.p.capacity) * 0.8)));
  const R = $('k2-restaurant');
  R.style.setProperty('--kitem', `${ITEM}px`);
  R.style.setProperty('--seath', `${S.geo.seatH}px`);
}

function placeSeats() {
  S.seats.forEach((seat, i) => {
    const g = S.geo.seats[i];
    Object.assign(seat, { x: g.x, y: g.y, s: g.s });
    seat.el.style.left = `${g.x}px`;
    seat.el.style.top = `${g.y}px`;
  });
}

function nextFace(boss) {
  if (boss) return S.V.boss.face;
  const seated = new Set(S.seats.map((s) => s.face));
  const pool = S.V.crowd.filter((c) => !seated.has(c));
  return pick(pool.length ? pool : S.V.crowd);
}

// Walk a customer in from (or out to) their side of the counter.
function walk(seat, dir) {
  const who = seat.el.querySelector('.who');
  if (!who) return;
  const outward = seat.side === 'l' ? -1 : 1;
  const dist = 70;
  const from = dir === 'in' ? outward * dist : 0, to = dir === 'in' ? 0 : outward * dist;
  // the sprite strip faces right; flip it when walking left
  const facingLeft = dir === 'in' ? outward > 0 : outward < 0;
  who.classList.add('walking');
  who.classList.toggle('flip', facingLeft);
  // One animation per seat. The walk-out holds its end state (hidden) until the next walk-in,
  // which must cancel it: iOS Safari doesn't reliably drop a replaced 'forwards' animation, so
  // a leftover walk-out re-hid the new customer the moment their walk-in ended (v16 bug).
  stopWalk(seat);
  seat.anim = seat.el.animate(
    [{ transform: `translateX(calc(-50% + ${from}px))`, opacity: dir === 'in' ? 0 : 1 }, { transform: `translateX(calc(-50% + ${to}px))`, opacity: dir === 'in' ? 1 : 0 }],
    { duration: ARRIVE_MS, easing: dir === 'in' ? 'ease-out' : 'ease-in', fill: dir === 'in' ? 'backwards' : 'forwards' },
  );
  if (dir === 'in') seat.anim.onfinish = () => who.classList.remove('walking', 'flip');
}
function stopWalk(seat) {
  for (const a of seat.el.getAnimations ? seat.el.getAnimations() : []) a.cancel();
  if (seat.anim) seat.anim.cancel();
  seat.anim = null;
}

function seatNext(seat) {
  if (!S || S.over || S.walkouts >= S.p.strikes) return;
  S.pending = Math.max(0, S.pending - 1);
  if (S.nextOrder >= S.orders.length) { stopWalk(seat); seat.state = 'empty'; seat.face = null; seat.el.innerHTML = ''; return; }
  const o = S.orders[S.nextOrder++];
  seat.order = o.type;
  seat.left = o.count;
  seat.state = 'active';
  seat.boss = !!o.boss;
  seat.face = nextFace(o.boss);
  seat.waited = 0;
  seat.limit = patienceFor(o.count, S.p) * (o.boss ? 1.15 : 1);
  seat.mood = '';
  const h = S.geo.seatH - 4;
  seat.el.classList.toggle('boss', seat.boss);
  seat.el.classList.remove('cross', 'angry', 'cheer');
  seat.el.innerHTML = `<div class="who" style="background-image:url(${charUrl(seat.face)});height:${h}px;width:${Math.round(h * FRAME_AR)}px"></div>`
    + `<div class="order">${dishImg(o.type)}<b class="badge">${o.count}</b><span class="pbar"><i></i></span>${seat.boss ? '<em class="crown">👑</em>' : ''}</div><span class="emote"></span>`;
  seat.bar = seat.el.querySelector('.pbar i');
  walk(seat, 'in');
}

const laneItem = (t, k) => `<span class="li${k === 0 ? ' top' : ''}" style="--k:${k}">${dishImg(t)}</span>`;
function renderLanes() {
  const box = $('k2-lanes');
  box.innerHTML = S.lanes.map((lane, i) => `<button class="lane" data-lane="${i}">${lane.slice(0, VISIBLE).map(laneItem).join('')}<small class="more"></small></button>`).join('');
  S.lanes.forEach((_, i) => laneMeta(i));
}
function shiftLane(i) {
  const el = $('k2-lanes').children[i];
  const items = el.querySelectorAll('.li');
  if (items[0]) items[0].remove();
  const lane = S.lanes[i];
  if (lane.length >= VISIBLE) el.querySelector('.more').insertAdjacentHTML('beforebegin', laneItem(lane[VISIBLE - 1], VISIBLE - 1));
  el.querySelectorAll('.li').forEach((li, k) => { li.style.setProperty('--k', k); li.classList.toggle('top', k === 0); });
  laneMeta(i);
}
function laneMeta(i) {
  const el = $('k2-lanes').children[i];
  const n = S.lanes[i].length;
  el.classList.toggle('empty', !n);
  const more = el.querySelector('.more');
  more.textContent = n > VISIBLE ? `+${n - VISIBLE}` : '';
  more.style.display = n > VISIBLE ? '' : 'none';
}

const used = () => S.slots.reduce((n, s) => n + (s ? 1 : 0), 0) + S.queue.length;

function parkPos(q) {
  const g = S.geo;
  const side = q === 0 ? 0 : (q % 2 ? 1 : -1) * Math.min(3, Math.ceil(q / 2));
  return { x: g.entry.x + side * ITEM * 0.72 - ITEM / 2, y: g.entry.y + g.track * 0.5 + ITEM * 0.12 - ITEM / 2 + (q > 6 ? 4 : 0) };
}
function layoutQueue() {
  S.queue.forEach((q, i) => {
    if (!q.ready) return;
    const p = parkPos(i);
    q.el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    q.el.style.zIndex = String(10 - Math.min(i, 9));
  });
}

function renderHud() {
  const u = used();
  const cap = S.p.capacity;
  $('k2p-served').textContent = `${S.served}/${S.goal}`;
  $('k2p-stars').innerHTML = starRow(starsFor(S.walkouts, S.p));
  $('k2-cap-text').textContent = u >= cap ? `FULL ${u}/${cap}` : `${u}/${cap}`;
  const f = u / cap;
  $('k2-cap-fill').style.width = `${f * 100}%`;
  $('k2-cap-fill').classList.toggle('warn', f >= 0.6);
  $('k2-cap-fill').classList.toggle('danger', f >= 0.85);
  $('k2-play').classList.toggle('belt-full', u >= cap);
  $('k2-play').classList.toggle('belt-danger', f >= 0.85);
}

function tapLane(i) {
  if (!S || S.over || S.paused) return;
  const lane = S.lanes[i];
  if (!lane.length) { S.taps.push([ms(), i, 'empty']); return; }
  S.taps.push([ms(), i]);
  if (used() >= S.p.capacity) { overflow(i); return; }
  const laneEl = $('k2-lanes').children[i];
  laneEl.classList.remove('press'); void laneEl.offsetWidth; laneEl.classList.add('press');
  const src = (laneEl.querySelector('.li') || laneEl).getBoundingClientRect();
  const R = $('k2-restaurant').getBoundingClientRect();
  const type = lane.shift();
  const fly = document.createElement('div');
  fly.className = 'kfly';
  fly.innerHTML = dishImg(type);
  const sx = src.left - R.left + src.width / 2 - ITEM / 2;
  const sy = src.top - R.top + src.height / 2 - ITEM / 2;
  fly.style.transform = `translate(${sx}px, ${sy}px)`;
  $('k2-restaurant').appendChild(fly);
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

function emote(seat, text) {
  const e = seat.el.querySelector('.emote');
  if (!e) return;
  e.textContent = text;
  e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop');
}

function take(seat, item) {
  seat.left--;
  // a little patience back for every dish that arrives
  seat.waited = Math.max(0, seat.waited - seat.limit * 0.08);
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
    seat.el.classList.remove('cross', 'angry');
    seat.el.classList.add('cheer');
    burst(seat.x, seat.y + S.geo.seatH / 2);
    setTimeout(() => { if (S) walk(seat, 'out'); }, 450);
    setTimeout(() => seatNext(seat), 450 + ARRIVE_MS);
    if (S.served + S.walkouts >= S.goal) setTimeout(win, 700);
  }
}

// Out of patience: the customer leaves and the next one in line takes over what's left of the order.
function walkOut(seat) {
  seat.state = 'leaving';
  S.walkouts++;
  S.orders.splice(S.nextOrder, 0, { type: seat.order, count: seat.left });
  S.goal++;
  S.pending++;
  deps.haptic();
  diag.log('k2_walkout', { ms: ms(), order: seat.order, left: seat.left, boss: seat.boss, n: S.walkouts, hid: seatHidden(seat) });
  seat.el.classList.add('angry');
  seat.el.querySelector('.order').innerHTML = '<span class="huff">💢</span>';
  renderHud();
  const host = $('k2-restaurant');
  host.classList.remove('strike'); void host.offsetWidth; host.classList.add('strike');
  setTimeout(() => { if (S) walk(seat, 'out'); }, 500);
  setTimeout(() => seatNext(seat), 500 + ARRIVE_MS);
  if (S.walkouts >= S.p.strikes) setTimeout(() => lose('Too many walk-outs!', `${S.p.strikes} customers got tired of waiting. Watch the patience bars and serve the reddest one first.`), 600);
}

function burst(x, y) {
  const host = $('k2-restaurant');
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
  // patience
  for (const seat of S.seats) {
    if (seat.state !== 'active' || S.walkouts >= S.p.strikes) continue;
    seat.waited += dt;
    const left = 1 - seat.waited / seat.limit;
    if (seat.bar) { seat.bar.style.width = `${Math.max(0, left) * 100}%`; }
    const mood = left < 0.3 ? 'angry' : left < 0.55 ? 'cross' : '';
    if (mood !== seat.mood) {
      seat.mood = mood;
      seat.el.classList.toggle('cross', mood === 'cross');
      seat.el.classList.toggle('angry', mood === 'angry');
      if (mood === 'angry') emote(seat, '😤');
    }
    if (left <= 0) walkOut(seat);
  }
  renderHud();
  checkJam();
  const now = ms();
  if (now >= S.nextSnap) { S.nextSnap = now + 15000; diag.log('k2_snap', snapshot()); }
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
  const el = $('k2-lanes').children[i];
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

const sprite = (c, cls = '') => `<span class="k2-sprite ${cls}" style="background-image:url(${charUrl(c)})"></span>`;

function win() {
  if (!S || S.over) return;
  logEnd('win');
  S.over = true;
  const { L, V, info } = S;
  const stars = starsFor(S.walkouts, S.p);
  if (data.level <= L) data.level = L + 1;
  data.cleared = Math.max(data.cleared || 0, L);
  data.stars[L] = Math.max(data.stars[L] || 0, stars);
  let newDecor = null;
  if (info.boss) {
    const before = decorCount(V);
    data.decor[V.id] = (data.decor[V.id] || 0) + 1;
    if (decorCount(V) > before) newDecor = V.decor[before][1];
  }
  saveData();
  const next = levelInfo(L + 1);
  const moving = next.venue !== info.venue;
  const sub = `All customers served${S.walkouts ? ` · ${S.walkouts} walk-out${S.walkouts > 1 ? 's' : ''}` : ' · nobody walked out'}.`
    + (newDecor ? ` New decor for the ${V.name}:` : '')
    + (moving ? ` Next stop: ${next.V.name}${next.season > info.season ? ` (season ${next.season})` : ''}.` : '');
  modal(`<div class="mk-stars">${starRow(stars)}</div>${sprite(info.boss ? V.boss.face : pick(V.crowd), 'mk')}`, `Level ${L} cleared!`, sub, `Play level ${L + 1}`, () => start(L + 1), 'Kitchen 2 menu', showMenu);
  if (newDecor) $('mk-sub').insertAdjacentHTML('beforeend', ` <img class="mk-dish" src="${decorUrl(newDecor)}" alt="">`);
}

function lose(title, sub) {
  if (!S || S.over) return;
  logEnd('lose', title);
  S.over = true;
  deps.haptic();
  const L = S.L;
  modal(sprite(CHEF, 'mk sad'), title, sub, 'Try again', () => start(L), 'Kitchen 2 menu', showMenu);
}

export const _debug = { get state() { return S; }, get data() { return data; } };
window.__kitchen2 = _debug;
