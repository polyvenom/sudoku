import {
  generate, DIFFICULTIES, diffById, hashString, ROW, COL, BOX, PEERS, UNITS, LogicBoard,
} from './engine.js';
import { APP_VERSION, DEV } from './config.js';
import * as P from './profiles.js';
import * as Kitchen from './kitchen.js';
import * as Kitchen2 from './kitchen2.js';
import * as Buraco from './buraco.js';
import { findHint } from './hints.js';
import * as diag from './diag.js';

// ---------------- Storage ----------------
const KEYS = { settings: P.keyFor('settings'), game: P.keyFor('game'), daily: P.keyFor('daily'), stats: P.keyFor('stats') };
const load = (k, fallback) => {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
};
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); P.markDirty(); } catch (e) { console.warn(e); } };
const clearGameSlot = () => store(KEYS.game, { status: 'none', updatedAt: Date.now() });

const DEFAULT_SETTINGS = {
  theme: 'auto', mistakeLimit: true, autoCheck: true, highlightDup: true, highlightArea: true,
  highlightSame: true, autoRemoveNotes: true, showTimer: true, hideDone: true, haptics: true,
};
const settings = { ...DEFAULT_SETTINGS, ...load(KEYS.settings, {}) };
let daily = load(KEYS.daily, {});
let stats = load(KEYS.stats, {});
const MAX_MISTAKES = 3;
const TARGET_SECS = { easy: 480, medium: 720, hard: 1080, expert: 1500, master: 2100, extreme: 2700 };

function statFor(id) {
  if (!stats[id]) stats[id] = { started: 0, won: 0, noMistake: 0, bestTime: 0, totalTime: 0, cur: 0, best: 0, bestScore: 0 };
  return stats[id];
}
const saveStats = () => store(KEYS.stats, stats);
const saveDaily = () => store(KEYS.daily, daily);
const saveSettings = () => store(KEYS.settings, settings);

// ---------------- Helpers ----------------
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => dateStr(new Date());
const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function fmtTime(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}
const fmtDateLong = (s) => { const d = parseDate(s); return `${MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}`; };
const DAILY_DIFF = 'medium'; // every day (Thais)
// What to show for a date: a solved day keeps the difficulty it was solved at.
const dailyDiffShown = (s) => diffById((daily[s] && daily[s].done && daily[s].diff) || DAILY_DIFF).name;
// An unfinished daily from before a schedule change (e.g. a Hard started before v20 made
// every daily Medium) is dropped, so that day restarts at its current difficulty.
const dailyGame = (date) => { const r = daily[date]; return r && !r.done && r.game && r.game.diff === DAILY_DIFF ? r.game : null; };
const randomSeed = () => (crypto.getRandomValues(new Uint32Array(1))[0]) >>> 0;

function toast(msg, ms = 1800) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}
function haptic() {
  if (!settings.haptics) return;
  if (navigator.vibrate) { navigator.vibrate(40); return; }
  // iOS 18+: toggling a native switch input produces a haptic tick.
  try { $('haptic-switch').parentElement.click(); } catch { /* ignore */ }
}
function applyTheme() {
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

// ---------------- Modals / sheets ----------------
function openSheet(id) {
  $('backdrop').classList.remove('hidden');
  $(id).classList.remove('hidden');
}
function closeOverlays() {
  document.querySelectorAll('.sheet, .modal').forEach((e) => e.classList.add('hidden'));
  $('backdrop').classList.add('hidden');
}
function openModal(id) {
  closeOverlays();
  $('backdrop').classList.remove('hidden');
  $(id).classList.remove('hidden');
}
function confirmBox(title, sub, yes) {
  return new Promise((resolve) => {
    $('confirm-title').textContent = title;
    $('confirm-sub').textContent = sub;
    $('confirm-yes').textContent = yes;
    openModal('modal-confirm');
    const done = (v) => { closeOverlays(); $('confirm-yes').onclick = $('confirm-no').onclick = null; resolve(v); };
    $('confirm-yes').onclick = () => done(true);
    $('confirm-no').onclick = () => done(false);
  });
}
async function withLoading(fn) {
  $('loading').classList.remove('hidden');
  await new Promise((r) => setTimeout(r, 40));
  try { return fn(); } finally { $('loading').classList.add('hidden'); }
}

// ---------------- Navigation ----------------
let currentTab = 'home';
function showTab(tab) {
  currentTab = tab;
  document.body.classList.remove('in-game');
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('hidden', s.dataset.tab !== tab));
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  if (tab === 'home') renderHome();
  if (tab === 'daily') renderDaily();
  if (tab === 'stats') renderStats();
  if (tab === 'kitchen') Kitchen.showMenu();
  if (tab === 'kitchen2') Kitchen2.showMenu();
  if (tab === 'buraco') Buraco.showMenu();
}
function showGameScreen() {
  document.body.classList.add('in-game');
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('hidden', s.id !== 'screen-game'));
}

// ---------------- Game state ----------------
let G = null;          // current game
let sel = -1;          // selected cell
let notesMode = false;
let paused = false;
let lastTick = 0;

function makeGame({ puzzle, solution, diff, seed, kind, date }) {
  return {
    kind, date: date || null, diff, seed,
    puzzle: puzzle.slice(), solution: solution.slice(),
    values: puzzle.slice(), notes: new Array(81).fill(0),
    mistakes: 0, elapsed: 0, score: 0, hints: 0,
    history: [], status: 'playing', lastWrong: -1,
  };
}
function saveGame() {
  if (!G) return;
  G.updatedAt = Date.now();
  if (G.kind === 'daily') {
    daily[G.date] = { ...(daily[G.date] || {}), game: G.status === 'won' ? undefined : G };
    saveDaily();
  } else if (G.status === 'won') {
    clearGameSlot();
  } else {
    store(KEYS.game, G);
  }
}
const savedClassic = () => { const g = load(KEYS.game, null); return g && (g.status === 'playing' || g.status === 'lost') ? g : null; };

function abandonClassic() {
  const g = savedClassic();
  if (!g) return;
  const moved = g.values.some((v, i) => v && !g.puzzle[i]);
  if (moved || g.status === 'lost') { statFor(g.diff).cur = 0; saveStats(); }
  clearGameSlot();
}

async function newClassic(diffId) {
  closeOverlays();
  const existing = savedClassic();
  if (existing && existing.status === 'playing' && existing.values.some((v, i) => v && !existing.puzzle[i])) {
    const ok = await confirmBox('Start a new game?', 'Your current game will be lost.', 'New Game');
    if (!ok) return;
  }
  abandonClassic();
  const res = await withLoading(() => generate(diffId, randomSeed()));
  G = makeGame({ ...res, diff: diffId, kind: 'classic' });
  statFor(diffId).started++;
  saveStats();
  saveGame();
  enterGame();
}

async function playDaily(date) {
  const rec = daily[date];
  if (rec && rec.done) { toast('Already completed ✓'); return; }
  if (dailyGame(date)) { G = dailyGame(date); enterGame(); return; }
  if (rec && rec.game) delete rec.game; // stale (old schedule): start over
  const diff = DAILY_DIFF;
  const res = await withLoading(() => generate(diff, hashString(`daily:${date}`)));
  G = makeGame({ ...res, diff, kind: 'daily', date });
  daily[date] = { ...(daily[date] || {}), started: true };
  saveGame();
  enterGame();
}

function enterGame() {
  if (hintView) closeHint();
  sel = -1;
  notesMode = false;
  paused = false;
  showGameScreen();
  buildBoard();
  render();
  lastTick = performance.now();
  if (G.status === 'lost') openLose();
}

function openLose() {
  $('modal-lose').querySelector('[data-action="lose-new"]').classList.toggle('hidden', G.kind === 'daily');
  openModal('modal-lose');
}

function leaveGame() {
  if (hintView) closeHint();
  if (G) saveGame();
  G = null;
  showTab(currentTab === 'daily' ? 'daily' : 'home');
}

// ---------------- Timer ----------------
setInterval(() => {
  const now = performance.now();
  const dt = now - lastTick;
  lastTick = now;
  if (!G || paused || G.status !== 'playing' || document.hidden || !document.body.classList.contains('in-game')) return;
  G.elapsed += dt;
  $('info-time').textContent = settings.showTimer ? fmtTime(G.elapsed) : '––:––';
  if (Math.floor(G.elapsed / 5000) !== Math.floor((G.elapsed - dt) / 5000)) saveGame();
}, 250);

document.addEventListener('visibilitychange', () => {
  if (document.hidden && G) {
    saveGame();
    if (G.status === 'playing') { paused = true; render(); }
  }
  lastTick = performance.now();
});
window.addEventListener('pagehide', () => saveGame());

function setPaused(p) {
  if (!G || G.status !== 'playing') return;
  if (hintView) closeHint();
  paused = p;
  lastTick = performance.now();
  render();
}

// ---------------- Board rendering ----------------
let cellEls = [];
let cellContent = [];
let numEls = [];

function buildBoard() {
  const board = $('board');
  board.innerHTML = '';
  cellEls = [];
  cellContent = new Array(81).fill(null);
  for (let i = 0; i < 81; i++) {
    const el = document.createElement('div');
    el.dataset.i = i;
    board.appendChild(el);
    cellEls.push(el);
  }
  const pad9 = $('numpad');
  pad9.innerHTML = '';
  numEls = [];
  for (let d = 1; d <= 9; d++) {
    const b = document.createElement('button');
    b.className = 'num';
    b.dataset.d = d;
    b.innerHTML = `<b>${d}</b><small></small>`;
    pad9.appendChild(b);
    numEls.push(b);
  }
}

const isLocked = (i) => !!G.puzzle[i] || (settings.autoCheck && G.values[i] === G.solution[i]);
const isWrong = (i) => G.values[i] && G.values[i] !== G.solution[i];

function render() {
  if (!G) return;
  const diff = diffById(G.diff);
  $('game-title').textContent = G.kind === 'daily' ? `Daily · ${fmtDateLong(G.date)}` : 'Sudoku';
  $('info-diff').textContent = diff.name;
  const mi = $('info-mistakes');
  mi.textContent = !settings.autoCheck ? '–' : settings.mistakeLimit ? `${G.mistakes}/${MAX_MISTAKES}` : `${G.mistakes}`;
  mi.parentElement.classList.toggle('lost-life', G.mistakes > 0 && settings.autoCheck);
  $('info-score').textContent = G.score.toLocaleString();
  $('info-time').textContent = settings.showTimer ? fmtTime(G.elapsed) : '––:––';
  $('pause-icon').classList.toggle('play', paused);
  $('pause-overlay').classList.toggle('hidden', !paused);
  $('tool-notes').classList.toggle('on', notesMode);
  $('notes-pill').textContent = notesMode ? 'ON' : 'OFF';
  $('numpad').classList.toggle('notes-mode', notesMode);

  const v = G.values;
  const sv = sel >= 0 ? v[sel] : 0;
  // Duplicate detection
  const dup = new Uint8Array(81);
  if (settings.highlightDup) {
    for (let i = 0; i < 81; i++) {
      if (!v[i]) continue;
      for (const p of PEERS[i]) if (v[p] === v[i]) { dup[i] = 1; break; }
    }
  }
  for (let i = 0; i < 81; i++) {
    const el = cellEls[i];
    const cls = ['cell', `r${ROW[i]}`, `c${COL[i]}`];
    const look = hintView ? hintCellLook(i) : null;
    if (look) cls.push(...look.cls);
    else if (sel >= 0 && !paused) {
      if (i === sel) cls.push('sel');
      else if (settings.highlightSame && sv && v[i] === sv) cls.push('same');
      else if (settings.highlightArea && (ROW[i] === ROW[sel] || COL[i] === COL[sel] || BOX[i] === BOX[sel])) cls.push('area');
    }
    if (v[i] && !G.puzzle[i]) cls.push(settings.autoCheck && isWrong(i) ? 'wrong' : 'user');
    if (!look && dup[i] && sv && v[i] === sv) cls.push('conflict');
    const prevFlash = el.classList.contains('flash') ? ' flash' : '';
    const prevHint = el.classList.contains('hinted') ? ' hinted' : '';
    el.className = cls.join(' ') + prevFlash + prevHint;

    let content;
    if (look && look.content) content = look.content;
    else if (v[i]) content = `<span class="v">${v[i]}</span>`;
    else if (G.notes[i]) {
      let h = '<div class="notes">';
      for (let d = 1; d <= 9; d++) {
        const on = G.notes[i] & (1 << d);
        const hl = on && settings.highlightSame && sv === d ? ' class="hl"' : '';
        h += `<span${hl}>${on ? d : ''}</span>`;
      }
      content = h + '</div>';
    } else content = '';
    if (cellContent[i] !== content) { el.innerHTML = content; cellContent[i] = content; }
  }
  // numpad
  const counts = new Array(10).fill(0);
  for (let i = 0; i < 81; i++) if (v[i] && v[i] === G.solution[i]) counts[v[i]]++;
  for (let d = 1; d <= 9; d++) {
    const left = 9 - counts[d];
    numEls[d - 1].classList.toggle('done', settings.hideDone && left === 0 && !notesMode);
    numEls[d - 1].querySelector('small').textContent = left > 0 ? left : '';
  }
}

function flashCells(cells) {
  for (const i of cells) {
    const el = cellEls[i];
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 650);
  }
}

// ---------------- Moves ----------------
function pushHistory() {
  G.history.push({ v: G.values.join(''), n: G.notes.slice() });
  if (G.history.length > 150) G.history.shift();
}

function removeNotesAround(i, d) {
  if (!settings.autoRemoveNotes) return;
  const b = ~(1 << d);
  for (const p of PEERS[i]) G.notes[p] &= b;
}

function afterCorrect(i) {
  const diff = diffById(G.diff);
  removeNotesAround(i, G.values[i]);
  const completed = [];
  for (const u of [ROW[i], 9 + COL[i], 18 + BOX[i]]) {
    if (UNITS[u].every((c) => G.values[c] === G.solution[c])) completed.push(...UNITS[u]);
  }
  if (completed.length) flashCells(new Set(completed));
  checkWin(diff);
}

function enterDigit(d) {
  if (!G || G.status !== 'playing' || paused || sel < 0 || hintView) return;
  const i = sel;
  if (isLocked(i)) return;
  if (notesMode) {
    if (G.values[i]) return;
    pushHistory();
    G.notes[i] ^= 1 << d;
    saveGame(); render();
    return;
  }
  if (G.values[i] === d) return;
  pushHistory();
  G.values[i] = d;
  G.notes[i] = 0;
  if (d === G.solution[i]) {
    G.score += 10 * diffById(G.diff).mult;
    afterCorrect(i);
  } else if (settings.autoCheck) {
    G.mistakes++;
    G.lastWrong = i;
    haptic();
    if (settings.mistakeLimit && G.mistakes >= MAX_MISTAKES) {
      G.status = 'lost';
      saveGame(); render();
      setTimeout(openLose, 350);
      return;
    }
  } else if (G.values.every((x) => x)) {
    toast('Not quite — something is wrong');
  }
  saveGame(); render();
}

function erase() {
  if (!G || G.status !== 'playing' || paused || sel < 0 || hintView) return;
  if (isLocked(sel) || (!G.values[sel] && !G.notes[sel])) return;
  pushHistory();
  G.values[sel] = 0;
  G.notes[sel] = 0;
  saveGame(); render();
}

function undo() {
  if (!G || G.status !== 'playing' || paused || hintView) return;
  const h = G.history.pop();
  if (!h) { toast('Nothing to undo'); return; }
  G.values = h.v.split('').map(Number);
  G.notes = h.n;
  saveGame(); render();
}

// ---------------- Hints (explained, sudoku.com style) ----------------
// A hint opens a small panel over the controls and walks through the reasoning page by page;
// the number only goes in when the player taps Done.
let hintView = null; // { h, page }

function hint() {
  if (!G || G.status !== 'playing' || paused) return;
  if (hintView) { closeHint(); return; }
  const h = findHint(G.values, G.solution, sel);
  if (!h) return;
  diag.log('hint', { title: h.title, diff: G.diff, pages: h.pages.length });
  hintView = { h, page: 0 };
  $('screen-game').classList.add('hint-open');
  $('hint-sheet').classList.remove('hidden');
  renderHint();
}
function closeHint() {
  hintView = null;
  $('screen-game').classList.remove('hint-open');
  $('hint-sheet').classList.add('hidden');
  render();
}
function hintPage(delta) {
  if (!hintView) return;
  const n = hintView.h.pages.length;
  const next = hintView.page + delta;
  if (next >= n) { applyHint(); return; }
  hintView.page = Math.max(0, next);
  renderHint();
}
function applyHint() {
  const { h } = hintView;
  closeHint();
  if (!G || G.status !== 'playing') return;
  pushHistory();
  if (h.action.erase !== undefined) {
    const i = h.action.erase;
    G.values[i] = 0;
    sel = i;
  } else {
    const { cell, d } = h.action.place;
    G.values[cell] = d;
    G.notes[cell] = 0;
    G.hints++;
    sel = cell;
    const el = cellEls[cell];
    el.classList.remove('hinted'); void el.offsetWidth; el.classList.add('hinted');
    setTimeout(() => el.classList.remove('hinted'), 950);
    afterCorrect(cell);
  }
  saveGame(); render();
}
function renderHint() {
  const { h, page } = hintView;
  const p = h.pages[page];
  const last = page === h.pages.length - 1;
  $('hint-title').textContent = h.title;
  // Page text is built by hints.js from digits only; <g>/<u> mark the green/blue phrases.
  $('hint-text').innerHTML = p.text.replace(/<g>/g, '<span class="hk">').replace(/<u>/g, '<span class="hu">').replace(/<\/[gu]>/g, '</span>');
  $('hint-dots').innerHTML = h.pages.length > 1 ? h.pages.map((_, k) => `<i class="${k === page ? 'on' : ''}"></i>`).join('') : '';
  $('hint-prev').classList.toggle('invisible', page === 0);
  const nx = $('hint-next');
  nx.classList.toggle('done', last);
  nx.innerHTML = last ? (h.action.erase !== undefined ? 'Remove it' : 'Done') : '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  render();
}

// Per-cell look while a hint page is showing.
function hintCellLook(i) {
  const p = hintView.h.pages[hintView.page];
  if (!p._sets) {
    p._sets = {
      key: new Set(p.key), area: new Set(p.area), outline: new Set(p.outline),
      cands: new Map(p.cands), elim: new Map(p.elim),
    };
  }
  const S = p._sets;
  const cls = ['hint-dim'];
  if (S.area.has(i)) cls.push('h-area');
  if (S.key.has(i)) cls.push('h-key');
  if (i === p.target) cls.push('h-target');
  if (S.outline.has(i)) {
    const r = ROW[i], c = COL[i];
    if (r === 0 || !S.outline.has(i - 9)) cls.push('ol-t');
    if (r === 8 || !S.outline.has(i + 9)) cls.push('ol-b');
    if (c === 0 || !S.outline.has(i - 1)) cls.push('ol-l');
    if (c === 8 || !S.outline.has(i + 1)) cls.push('ol-r');
  }
  let content = null;
  if (p.ghost && p.ghost.cell === i) content = `<span class="v ghost">${p.ghost.d}</span>`;
  else if (!G.values[i] && (S.cands.has(i) || S.elim.has(i))) {
    const m = S.cands.get(i) || 0, x = S.elim.get(i) || 0;
    let h = '<div class="notes">';
    for (let d = 1; d <= 9; d++) {
      const b = 1 << d;
      h += x & b ? `<span class="x">${d}</span>` : `<span>${m & b ? d : ''}</span>`;
    }
    content = h + '</div>';
  }
  return { cls, content };
}

// ---------------- Win / lose ----------------
function checkWin(diff) {
  if (!G.values.every((v, i) => v === G.solution[i])) return;
  G.status = 'won';
  const secs = G.elapsed / 1000;
  const bonus = Math.max(0, Math.round((TARGET_SECS[G.diff] - secs) * diff.mult));
  G.score += bonus + (G.mistakes === 0 ? 100 * diff.mult : 0);
  const time = Math.round(G.elapsed);
  let newBestTime = false, newBestScore = false;

  if (G.kind === 'classic') {
    const s = statFor(G.diff);
    s.won++;
    s.totalTime += time;
    if (!s.bestTime || time < s.bestTime) { s.bestTime = time; newBestTime = true; }
    if (G.score > s.bestScore) { s.bestScore = G.score; newBestScore = s.won > 1; }
    if (G.mistakes === 0) s.noMistake++;
    s.cur++;
    s.best = Math.max(s.best, s.cur);
    if (s.won === 1) newBestTime = false;
    saveStats();
  } else {
    daily[G.date] = { done: true, started: true, time, mistakes: G.mistakes, score: G.score, diff: G.diff };
    saveDaily();
  }
  saveGame();
  render();

  const stat = (label, val, isNew) => `<div class="win-stat"><small>${label}</small><b>${val}</b>${isNew ? '<span class="new">NEW BEST</span>' : ''}</div>`;
  $('win-sub').textContent = G.kind === 'daily' ? `Daily challenge · ${fmtDateLong(G.date)} · ${diff.name}` : `${diff.name} puzzle solved`;
  $('win-burst').textContent = G.kind === 'daily' ? '🏅' : '🎉';
  $('win-stats').innerHTML = stat('Time', fmtTime(time), newBestTime) + stat('Mistakes', G.mistakes, false) + stat('Score', G.score.toLocaleString(), newBestScore);
  $('modal-win').querySelector('[data-action="win-new"]').textContent = G.kind === 'daily' ? 'Back to calendar' : 'New Game';
  setTimeout(() => { openModal('modal-win'); confetti(); }, 650);
}

function confetti() {
  const colors = ['#0e7c6b', '#e1a22a', '#d1433b', '#3cc2a7', '#6b8cff'];
  for (let k = 0; k < 60; k++) {
    const c = document.createElement('div');
    c.className = 'confetti';
    c.style.left = `${Math.random() * 100}vw`;
    c.style.background = colors[k % colors.length];
    c.style.animationDuration = `${1.6 + Math.random() * 1.6}s`;
    c.style.animationDelay = `${Math.random() * 0.4}s`;
    $('app').appendChild(c);
    setTimeout(() => c.remove(), 3800);
  }
}

function secondChance() {
  closeOverlays();
  G.status = 'playing';
  G.mistakes = MAX_MISTAKES - 1;
  if (G.lastWrong >= 0 && isWrong(G.lastWrong)) { G.values[G.lastWrong] = 0; sel = G.lastWrong; }
  lastTick = performance.now();
  saveGame(); render();
}
function restartSame() {
  closeOverlays();
  if (G.kind === 'classic') { statFor(G.diff).cur = 0; statFor(G.diff).started++; saveStats(); }
  Object.assign(G, { values: G.puzzle.slice(), notes: new Array(81).fill(0), mistakes: 0, elapsed: 0, score: 0, hints: 0, history: [], status: 'playing', lastWrong: -1 });
  sel = -1; paused = false; lastTick = performance.now();
  saveGame(); render();
}

// ---------------- Home ----------------
function dailyStreak() {
  let n = 0;
  const d = new Date();
  if (!(daily[dateStr(d)] && daily[dateStr(d)].done)) d.setDate(d.getDate() - 1);
  while (daily[dateStr(d)] && daily[dateStr(d)].done) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function renderHome() {
  const t = todayStr();
  const rec = daily[t] || {};
  $('home-daily-date').textContent = fmtDateLong(t);
  $('home-daily-diff').textContent = dailyDiffShown(t);
  const streak = dailyStreak();
  $('home-daily-streak').textContent = streak ? `🔥 ${streak} day${streak > 1 ? 's' : ''} in a row` : '';
  $('home-daily-badge').textContent = rec.done ? '✅' : '';
  $('home-daily-btn').textContent = rec.done ? `Solved in ${fmtTime(rec.time)}` : dailyGame(t) ? 'Continue' : 'Play';
  const won = DIFFICULTIES.reduce((a, d) => a + statFor(d.id).won, 0);
  const solvedDaily = Object.values(daily).filter((r) => r.done).length;
  $('home-summary').innerHTML = `<div><b>${won}</b><small>Games won</small></div><div><b>${solvedDaily}</b><small>Dailies</small></div><div><b>${streak}</b><small>Day streak</small></div>`;
  const g = savedClassic();
  const cont = $('btn-continue');
  cont.classList.toggle('hidden', !g);
  if (g) $('continue-meta').textContent = `${diffById(g.diff).name} · ${fmtTime(g.elapsed)}`;
}

// ---------------- Daily calendar ----------------
let calY, calM, calSel;
function renderDaily() {
  const today = new Date();
  if (calY === undefined) { calY = today.getFullYear(); calM = today.getMonth(); calSel = todayStr(); }
  $('month-label').textContent = `${MONTHS[calM]} ${calY}`;
  const first = new Date(calY, calM, 1);
  const daysIn = new Date(calY, calM + 1, 0).getDate();
  const grid = $('cal-grid');
  grid.innerHTML = '';
  for (let k = 0; k < first.getDay(); k++) grid.appendChild(document.createElement('span'));
  let done = 0, avail = 0;
  const tStr = todayStr();
  for (let d = 1; d <= daysIn; d++) {
    const ds = `${calY}-${pad(calM + 1)}-${pad(d)}`;
    const b = document.createElement('button');
    b.className = 'day';
    b.textContent = d;
    b.dataset.date = ds;
    const rec = daily[ds];
    if (ds > tStr) b.classList.add('future'); else avail++;
    if (rec && rec.done) { b.classList.add('done'); done++; }
    else if (dailyGame(ds)) b.classList.add('started');
    if (ds === tStr) b.classList.add('today');
    if (ds === calSel) b.classList.add('selected');
    grid.appendChild(b);
  }
  $('month-progress').textContent = `${done} / ${daysIn} solved`;
  const isFutureMonth = calY > today.getFullYear() || (calY === today.getFullYear() && calM >= today.getMonth());
  document.querySelector('[data-action="month-next"]').style.visibility = isFutureMonth ? 'hidden' : 'visible';

  const info = $('cal-selected-info');
  const btn = $('cal-play');
  if (calSel && calSel.startsWith(`${calY}-${pad(calM + 1)}`)) {
    const rec = daily[calSel] || {};
    const dn = dailyDiffShown(calSel);
    info.textContent = rec.done
      ? `${fmtDateLong(calSel)} · ${dn} · solved in ${fmtTime(rec.time)}`
      : `${fmtDateLong(calSel)} · ${dn}`;
    btn.textContent = rec.done ? 'Completed ✓' : dailyGame(calSel) ? 'Continue' : 'Play';
    btn.disabled = !!rec.done;
    btn.style.opacity = rec.done ? 0.5 : 1;
    btn.classList.remove('hidden');
  } else {
    info.textContent = 'Pick a day';
    btn.classList.add('hidden');
  }
  renderTrophies();
}
function renderTrophies() {
  const row = $('trophy-row');
  row.innerHTML = '';
  const today = new Date();
  const dates = Object.keys(daily).filter((k) => daily[k].done).sort();
  let y = today.getFullYear(), m = today.getMonth();
  const firstPlayed = dates.length ? parseDate(dates[0]) : today;
  const months = [];
  while (y > firstPlayed.getFullYear() || (y === firstPlayed.getFullYear() && m >= firstPlayed.getMonth())) {
    months.push([y, m]);
    if (--m < 0) { m = 11; y--; }
    if (months.length >= 24) break;
  }
  for (const [yy, mm] of months) {
    const daysIn = new Date(yy, mm + 1, 0).getDate();
    let c = 0;
    for (let d = 1; d <= daysIn; d++) { const r = daily[`${yy}-${pad(mm + 1)}-${pad(d)}`]; if (r && r.done) c++; }
    const el = document.createElement('div');
    el.className = `trophy${c === daysIn ? ' won' : ''}`;
    const label = MONTHS[mm].slice(0, 3) + (yy !== today.getFullYear() ? ` '${String(yy).slice(2)}` : '');
    el.innerHTML = `<div class="cup">🏆</div><span>${label}</span><span>${c}/${daysIn}</span>`;
    row.appendChild(el);
  }
}

// ---------------- Stats ----------------
let statsTab = 'easy';
function renderStats() {
  const chips = $('stats-chips');
  chips.innerHTML = [...DIFFICULTIES.map((d) => [d.id, d.name]), ['daily', 'Daily']]
    .map(([id, name]) => `<button class="chip${id === statsTab ? ' active' : ''}" data-stats="${id}">${name}</button>`).join('');
  const body = $('stats-body');
  const row = (k, v) => `<div class="stat-row"><span>${k}</span><b>${v}</b></div>`;
  const group = (title, rows) => `<div class="stat-group"><h3>${title}</h3><div class="stat-card">${rows.join('')}</div></div>`;
  if (statsTab === 'daily') {
    const recs = Object.values(daily).filter((r) => r.done);
    const best = recs.reduce((a, r) => (a === null || r.time < a ? r.time : a), null);
    let longest = 0, run = 0, prev = null;
    for (const k of Object.keys(daily).filter((k) => daily[k].done).sort()) {
      const d = parseDate(k);
      run = prev && (d - prev) / 86400000 === 1 ? run + 1 : 1;
      longest = Math.max(longest, run);
      prev = d;
    }
    body.innerHTML =
      group('Challenges', [row('Solved', recs.length), row('Without mistakes', recs.filter((r) => !r.mistakes).length)]) +
      group('Streaks', [row('Current streak', `${dailyStreak()} days`), row('Longest streak', `${longest} days`)]) +
      group('Time', [row('Fastest', best ? fmtTime(best) : '–'), row('Average', recs.length ? fmtTime(recs.reduce((a, r) => a + r.time, 0) / recs.length) : '–')]);
    return;
  }
  const s = statFor(statsTab);
  body.innerHTML =
    group('Games', [
      row('Games started', s.started), row('Games won', s.won),
      row('Win rate', s.started ? `${Math.round((100 * s.won) / s.started)}%` : '–'),
      row('Wins with no mistakes', s.noMistake),
    ]) +
    group('Time', [row('Best time', s.bestTime ? fmtTime(s.bestTime) : '–'), row('Average time', s.won ? fmtTime(s.totalTime / s.won) : '–')]) +
    group('Streaks', [row('Current win streak', s.cur), row('Best win streak', s.best)]) +
    group('Score', [row('Best score', s.bestScore ? s.bestScore.toLocaleString() : '–')]) +
    `<button class="stats-reset" data-action="reset-stats">Reset ${diffById(statsTab).name} statistics</button>`;
}

// ---------------- Settings ----------------
const SETTING_ROWS = [
  ['mistakeLimit', 'Mistake limit', 'Game ends after 3 mistakes'],
  ['autoCheck', 'Auto-check mistakes', 'Wrong numbers turn red right away'],
  ['highlightDup', 'Highlight duplicates', 'Show clashing numbers in a row, column or box'],
  ['highlightArea', 'Highlight areas', 'Shade the row, column and box of the selected cell'],
  ['highlightSame', 'Highlight identical numbers', null],
  ['autoRemoveNotes', 'Auto-remove notes', 'Clear notes when a number is placed'],
  ['hideDone', 'Hide used numbers', 'Hide a number once all 9 are placed'],
  ['showTimer', 'Show timer', null],
  ['haptics', 'Vibrate on mistakes', null],
];
function renderSettings() {
  const list = $('settings-list');
  const theme = `<div class="setting"><div>Appearance</div><div class="seg">${['auto', 'light', 'dark']
    .map((t) => `<button data-theme-opt="${t}" class="${settings.theme === t ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div>`;
  list.innerHTML = theme + SETTING_ROWS.map(([k, label, desc]) =>
    `<div class="setting" data-setting="${k}"><div>${label}${desc ? `<div class="desc">${desc}</div>` : ''}</div><div class="toggle${settings[k] ? ' on' : ''}"></div></div>`).join('');
}

async function exportData() {
  const data = {};
  for (const n of P.DATA_KEYS) data[n] = localStorage.getItem(P.keyFor(n));
  const who = P.active();
  const blob = new Blob([JSON.stringify({ app: 'sudoku', v: 2, at: new Date().toISOString(), profile: who && who.name, data })], { type: 'application/json' });
  const file = new File([blob], `sudoku-${(who ? who.name : 'backup').replace(/\W+/g, '-')}-${todayStr()}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Sudoku backup' }); } catch { /* cancelled */ }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
$('import-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const obj = JSON.parse(await f.text());
    if (obj.app !== 'sudoku' || !obj.data) throw new Error('bad file');
    const ok = await confirmBox('Restore backup?', `This replaces ${P.active() ? P.active().name + "'s" : 'all'} progress and stats.`, 'Restore');
    if (!ok) return;
    for (const [k, v] of Object.entries(obj.data)) {
      const name = k.split('.').pop();
      if (!P.DATA_KEYS.includes(name)) continue;
      if (v === null) localStorage.removeItem(P.keyFor(name)); else localStorage.setItem(P.keyFor(name), v);
    }
    P.markDirty();
    await P.push();
    location.reload();
  } catch { toast('That file is not a Sudoku backup'); }
  e.target.value = '';
});

// ---------------- Profiles ----------------
let pickedAvatar = P.AVATARS[0];
function renderAvatarPicker(containerId) {
  $(containerId).innerHTML = P.AVATARS.map((a) => `<button class="av${a === pickedAvatar ? ' on' : ''}" data-avatar="${a}" data-picker="${containerId}">${a}</button>`).join('');
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const SYNC_TEXT = {
  synced: '✓ Saved to the home server', syncing: 'Saving…', pending: 'Saving…', idle: '',
  offline: 'Offline. Progress is kept on this phone and will save when you are back online.',
  signedout: 'Signed out on the server. Sign in again to keep saving.',
};
function renderProfiles() {
  const me = P.active();
  $('profile-list').innerHTML = P.profiles.map((p) => {
    const cur = me && p.id === me.id;
    return `<div class="profile-row${cur ? ' current' : ''}" data-profile="${p.id}">
      <span class="pav">${p.avatar}</span><span class="pname">${esc(p.name)}</span>
      ${cur ? '<span class="pbadge">Playing</span>' : '<span class="pswitch">Switch</span>'}
    </div>`;
  }).join('');
  $('profile-sync').textContent = SYNC_TEXT[P.getStatus()] || '';
}
function renderProfileButton() {
  const me = P.active();
  $('profile-btn').innerHTML = `<span>${me ? me.avatar : '👤'}</span><i class="sync-dot"></i>`;
}
let welcomeMode = 'signin';
function showWelcome(cancelable = false) {
  pickedAvatar = P.AVATARS[0];
  renderAvatarPicker('welcome-avatars');
  setWelcomeMode(P.profiles.length ? 'signin' : welcomeMode);
  $('welcome-cancel').classList.toggle('hidden', !cancelable);
  $('welcome-name').value = '';
  $('welcome-pin').value = '';
  $('welcome-error').textContent = '';
  openModal('modal-welcome');
}
function setWelcomeMode(m) {
  welcomeMode = m;
  document.querySelectorAll('[data-wmode]').forEach((b) => b.classList.toggle('on', b.dataset.wmode === m));
  $('welcome-avatars').classList.toggle('hidden', m !== 'new');
  $('welcome-go').textContent = m === 'new' ? 'Create player' : 'Sign in';
  $('welcome-pin').placeholder = m === 'new' ? 'Choose a 4-digit PIN' : '4-digit PIN';
  $('welcome-error').textContent = '';
}
async function welcomeGo() {
  const name = $('welcome-name').value.trim();
  const pin = $('welcome-pin').value.trim();
  const err = $('welcome-error');
  if (!name) { err.textContent = 'Type your name.'; return; }
  if (!/^\d{4}$/.test(pin)) { err.textContent = 'PIN must be 4 digits.'; return; }
  $('welcome-go').disabled = true;
  err.textContent = '';
  const e = welcomeMode === 'new' ? await P.register(name, pin, pickedAvatar) : await P.login(name, pin);
  $('welcome-go').disabled = false;
  if (e) { err.textContent = e; return; }
  location.reload();
}
P.onStatus((s) => {
  document.body.dataset.sync = s;
  if (!$('sheet-profiles').classList.contains('hidden')) $('profile-sync').textContent = SYNC_TEXT[s] || '';
  if (s === 'signedout' && P.active()) toast('Please sign in again to keep saving', 3000);
});
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !P.active() || document.body.classList.contains('in-game')) return;
  if (await P.pull()) location.reload();
});

// ---------------- Events ----------------
const actions = {
  'open-settings': () => { renderSettings(); openSheet('sheet-settings'); },
  'close-sheet': () => { closeOverlays(); if (G) render(); },
  'new-game': () => {
    $('diff-list').innerHTML = DIFFICULTIES.map((d) => {
      const s = statFor(d.id);
      return `<button class="diff-btn" data-diff="${d.id}"><span>${d.name}</span><small>${s.won ? `Best ${fmtTime(s.bestTime)}` : ''}</small></button>`;
    }).join('');
    openSheet('sheet-new');
  },
  continue: () => { G = savedClassic(); if (G) enterGame(); },
  'play-today': () => playDaily(todayStr()),
  'play-selected-day': () => calSel && playDaily(calSel),
  'month-prev': () => { if (--calM < 0) { calM = 11; calY--; } renderDaily(); },
  'month-next': () => { if (++calM > 11) { calM = 0; calY++; } renderDaily(); },
  'leave-game': () => leaveGame(),
  'toggle-pause': () => setPaused(!paused),
  undo, erase, hint,
  notes: () => { if (hintView) return; notesMode = !notesMode; render(); },
  'hint-prev': () => hintPage(-1),
  'hint-next': () => hintPage(1),
  'hint-close': () => closeHint(),
  'win-new': () => { closeOverlays(); const kind = G.kind; const d = G.diff; G = null; if (kind === 'daily') showTab('daily'); else newClassic(d); },
  'win-home': () => { closeOverlays(); G = null; showTab('home'); },
  'second-chance': secondChance,
  'restart-same': restartSame,
  'lose-new': () => {
    closeOverlays();
    statFor(G.diff).cur = 0; saveStats();
    clearGameSlot();
    G = null;
    showTab('home');
    actions['new-game']();
  },
  'reset-stats': async () => {
    const ok = await confirmBox(`Reset ${diffById(statsTab).name} stats?`, 'This cannot be undone.', 'Reset');
    if (ok) { delete stats[statsTab]; saveStats(); renderStats(); }
  },
  'export-data': exportData,
  'open-profiles': () => { if (!P.active()) { showWelcome(false); return; } renderProfiles(); openSheet('sheet-profiles'); },
  'profile-add': () => { closeOverlays(); showWelcome(true); },
  'welcome-go': welcomeGo,
  'welcome-cancel': () => closeOverlays(),
  'profile-rename': async () => {
    const name = prompt('New name', P.active().name);
    if (!name || !name.trim()) return;
    const e = await P.rename(name.trim());
    if (e) toast(e, 2500); else { renderProfiles(); renderProfileButton(); }
  },
  'profile-pin': async () => {
    const cur = prompt('Current PIN');
    if (!cur) return;
    const pin = prompt('New 4-digit PIN');
    if (!pin) return;
    if (!/^\d{4}$/.test(pin)) { toast('PIN must be 4 digits'); return; }
    const e = await P.changePin(cur, pin);
    toast(e || 'PIN changed', 2500);
  },
  'profile-signout': async () => {
    const me = P.active();
    const ok = await confirmBox(`Sign out ${me.name}?`, 'Progress stays saved on the home server. Sign in again any time with the name and PIN.', 'Sign out');
    if (!ok) return;
    saveGame();
    const e = await P.signOut(me.id);
    if (e) toast(e, 3500);
  },
  'import-data': () => $('import-file').click(),
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-avatar], [data-wmode], [data-profile], [data-action], [data-tab-link], [data-tab], [data-diff], [data-date], [data-stats], [data-setting], [data-theme-opt]');
  if (!t) return;
  if (t.dataset.avatar) { pickedAvatar = t.dataset.avatar; renderAvatarPicker(t.dataset.picker); return; }
  if (t.dataset.wmode) { setWelcomeMode(t.dataset.wmode); return; }
  if (t.dataset.profile) {
    const me = P.active();
    if (!me || t.dataset.profile !== me.id) { saveGame(); P.switchTo(t.dataset.profile); }
    return;
  }
  if (t.dataset.action && actions[t.dataset.action]) { actions[t.dataset.action](); return; }
  if (t.dataset.diff) { newClassic(t.dataset.diff); return; }
  if (t.dataset.tabLink) { showTab(t.dataset.tabLink); return; }
  if (t.dataset.tab && t.closest('.tabbar')) { showTab(t.dataset.tab); return; }
  if (t.dataset.date) { calSel = t.dataset.date; renderDaily(); return; }
  if (t.dataset.stats) { statsTab = t.dataset.stats; renderStats(); return; }
  if (t.dataset.setting) {
    const k = t.dataset.setting;
    settings[k] = !settings[k];
    saveSettings(); renderSettings();
    if (G) render();
    return;
  }
  if (t.dataset.themeOpt) { settings.theme = t.dataset.themeOpt; saveSettings(); applyTheme(); renderSettings(); }
});
$('backdrop').addEventListener('click', () => {
  if (!$('modal-welcome').classList.contains('hidden') || !$('modal-kitchen').classList.contains('hidden') || !$('modal-buraco').classList.contains('hidden') || !$('modal-lose').classList.contains('hidden') || !$('modal-win').classList.contains('hidden') || !$('modal-confirm').classList.contains('hidden')) return;
  closeOverlays();
  if (G) render();
});

// Board + numpad: pointerdown for snappy response
$('board').addEventListener('pointerdown', (e) => {
  const c = e.target.closest('[data-i]');
  if (!c || !G) return;
  e.preventDefault();
  if (hintView) return;
  if (paused) { setPaused(false); return; }
  sel = Number(c.dataset.i);
  render();
});
$('numpad').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('[data-d]');
  if (!b) return;
  e.preventDefault();
  enterDigit(Number(b.dataset.d));
});

document.addEventListener('keydown', (e) => {
  if (!G || !document.body.classList.contains('in-game')) return;
  if (e.key >= '1' && e.key <= '9') enterDigit(Number(e.key));
  else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') erase();
  else if (e.key === 'n' || e.key === 'N') actions.notes();
  else if ((e.key === 'z' || e.key === 'Z') && (e.metaKey || e.ctrlKey)) undo();
  else if (e.key.startsWith('Arrow')) {
    if (sel < 0) sel = 40;
    const r = ROW[sel], c = COL[sel];
    if (e.key === 'ArrowUp') sel = ((r + 8) % 9) * 9 + c;
    if (e.key === 'ArrowDown') sel = ((r + 1) % 9) * 9 + c;
    if (e.key === 'ArrowLeft') sel = r * 9 + ((c + 8) % 9);
    if (e.key === 'ArrowRight') sel = r * 9 + ((c + 1) % 9);
    render();
    e.preventDefault();
  }
});
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

// ---------------- Boot ----------------
applyTheme();
$('app-version').textContent = APP_VERSION + (DEV ? ' DEV' : '');
if (DEV) { document.title = 'Sudoku DEV'; document.body.classList.add('dev'); }
renderProfileButton();
Kitchen.init({ keyFor: P.keyFor, markDirty: P.markDirty, openModal, closeOverlays, toast, confirmBox, haptic, leave: () => showTab('kitchen') });
Kitchen2.init({ keyFor: P.keyFor, markDirty: P.markDirty, openModal, closeOverlays, toast, confirmBox, haptic, home: () => showTab('home') });
Buraco.init({ keyFor: P.keyFor, markDirty: P.markDirty, openModal, closeOverlays, toast, haptic, home: () => showTab('home') });
showTab('home');
if (!P.active()) showWelcome(false);
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // Check for a new version on every open; switch to it straight away unless mid-game.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    reg.update();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    if (document.body.classList.contains('in-game')) toast('Update ready. It will apply next time you open the app.', 3000);
    else location.reload();
  });
}
window.__sudoku = { get game() { return G; } }; // for automated tests
