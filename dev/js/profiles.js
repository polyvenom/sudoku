// Player accounts + cloud sync.
// Each signed-in player keeps a local cache (sdk.<id>.<name>) so the app works offline;
// changes are pushed to the save server and merged with other devices.
import { API_BASE, PREFIX, DEV } from './config.js';
import { mergeData } from './merge.js';

const SESSIONS_KEY = `${PREFIX}.sessions`;
const ACTIVE_KEY = `${PREFIX}.active`;
export const DATA_KEYS = ['settings', 'game', 'daily', 'stats', 'kitchen', 'kitchen2', 'buraco'];
// Keys an older save server drops: never wipe the local copy just because the server has none.
const KEEP_LOCAL = ['kitchen2', 'buraco'];
export const AVATARS = ['🌸', '🦊', '🐱', '🐼', '🦉', '🐢', '🌻', '🍓', '⭐', '🐝', '🐬', '🍀'];

const read = (k, fb) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export let profiles = read(SESSIONS_KEY, []); // [{id, name, avatar, token}]
let activeId = localStorage.getItem(ACTIVE_KEY);
if (!profiles.length) activeId = null;
else if (!profiles.some((p) => p.id === activeId)) { activeId = profiles[0].id; localStorage.setItem(ACTIVE_KEY, activeId); }

export const active = () => profiles.find((p) => p.id === activeId) || null;
export const keyFor = (name) => `${PREFIX}.${activeId || 'guest'}.${name}`;
const metaKey = (id) => `${PREFIX}.${id}.meta`;
const getMeta = () => read(metaKey(activeId), { rev: 0, dirty: 0 });
const setMeta = (m) => write(metaKey(activeId), m);
const saveSessions = () => write(SESSIONS_KEY, profiles);

function localData(id = activeId) {
  const out = {};
  for (const n of DATA_KEYS) { const v = localStorage.getItem(`${PREFIX}.${id}.${n}`); if (v !== null) out[n] = v; }
  return out;
}
function writeLocal(data, id = activeId) {
  for (const n of DATA_KEYS) {
    const v = data[n];
    if ((v === null || v === undefined) && KEEP_LOCAL.includes(n)) continue;
    if (v === null || v === undefined) localStorage.removeItem(`${PREFIX}.${id}.${n}`);
    else localStorage.setItem(`${PREFIX}.${id}.${n}`, v);
  }
}

// ---------- status ----------
let status = 'idle'; // idle | syncing | synced | pending | offline | signedout
const listeners = new Set();
export const onStatus = (fn) => { listeners.add(fn); fn(status); };
function setStatus(s) { status = s; listeners.forEach((fn) => fn(s)); }
export const getStatus = () => status;

// ---------- api ----------
async function api(method, path, body, token, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(API_BASE + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
      keepalive: method === 'PUT',
    });
    let json = {};
    try { json = await res.json(); } catch { /* empty */ }
    return { status: res.status, json };
  } catch {
    return { status: 0, json: { error: "Can't reach the save server. Check your internet and try again." } };
  } finally { clearTimeout(timer); }
}

// ---------- sync ----------
let pushTimer = null;
let pushing = false;

// Called by the app whenever it saves something.
export function markDirty() {
  if (!active()) return;
  const m = getMeta();
  m.dirty = (m.dirty || 0) + 1;
  setMeta(m);
  setStatus('pending');
  clearTimeout(pushTimer);
  pushTimer = setTimeout(push, 2000);
}

function signedOut() {
  setStatus('signedout');
}

export async function push() {
  const me = active();
  if (!me || pushing) return;
  const m = getMeta();
  if (!m.dirty) { setStatus('synced'); return; }
  pushing = true;
  setStatus('syncing');
  try {
    const dirtyAtStart = m.dirty;
    let r = await api('PUT', '/api/data', { baseRev: m.rev, data: localData() }, me.token);
    if (r.status === 409) {
      // someone else (another device) saved first: merge and retry once
      const merged = mergeData(localData(), r.json.data || {});
      writeLocal(merged);
      r = await api('PUT', '/api/data', { baseRev: r.json.rev, data: merged }, me.token);
    }
    if (r.status === 200) {
      const now = getMeta();
      now.rev = r.json.rev;
      now.dirty = Math.max(0, (now.dirty || 0) - dirtyAtStart);
      setMeta(now);
      setStatus(now.dirty ? 'pending' : 'synced');
      if (now.dirty) { clearTimeout(pushTimer); pushTimer = setTimeout(push, 1000); }
    } else if (r.status === 401) signedOut();
    else setStatus('offline');
  } finally { pushing = false; }
}

// Pull the latest from the server. Returns true if local data changed.
export async function pull(timeoutMs = 5000) {
  const me = active();
  if (!me) return false;
  setStatus('syncing');
  const r = await api('GET', '/api/me', undefined, me.token, timeoutMs);
  if (r.status === 401) { signedOut(); return false; }
  if (r.status !== 200) { setStatus(getMeta().dirty ? 'pending' : 'offline'); return false; }
  const m = getMeta();
  const { rev, data, user } = r.json;
  if (user && (user.name !== me.name || user.avatar !== me.avatar)) { me.name = user.name; me.avatar = user.avatar; saveSessions(); }
  let changed = false;
  if (m.dirty) {
    const merged = mergeData(localData(), data || {});
    writeLocal(merged);
    setMeta({ rev, dirty: m.dirty });
    changed = true;
    await push();
  } else if (rev !== m.rev) {
    writeLocal(data || {});
    setMeta({ rev, dirty: 0 });
    changed = true;
    setStatus('synced');
  } else setStatus('synced');
  return changed;
}

// ---------- accounts ----------
function addSession(user, token, rev, data) {
  profiles = profiles.filter((p) => p.id !== user.id);
  profiles.push({ id: user.id, name: user.name, avatar: user.avatar, token });
  saveSessions();
  activeId = user.id;
  localStorage.setItem(ACTIVE_KEY, user.id);
  writeLocal(data || {});
  setMeta({ rev, dirty: 0 });
}

export async function register(name, pin, avatar) {
  // Bring along any progress made on this device before accounts existed.
  const legacy = legacyData();
  const r = await api('POST', '/api/register', { name, pin, avatar, data: legacy || undefined });
  if (r.status !== 201) return r.json.error || 'Something went wrong.';
  addSession(r.json.user, r.json.token, r.json.rev, r.json.data);
  if (legacy) clearLegacy();
  return null;
}

export async function login(name, pin) {
  const r = await api('POST', '/api/login', { name, pin });
  if (r.status !== 200) return r.json.error || 'Something went wrong.';
  addSession(r.json.user, r.json.token, r.json.rev, r.json.data);
  return null;
}

export async function rename(name) {
  const me = active();
  const r = await api('PATCH', '/api/me', { name }, me.token);
  if (r.status !== 200) return r.json.error || 'Something went wrong.';
  me.name = r.json.user.name; saveSessions();
  return null;
}

export async function changePin(currentPin, pin) {
  const me = active();
  const r = await api('PATCH', '/api/me', { currentPin, pin }, me.token);
  return r.status === 200 ? null : (r.json.error || 'Something went wrong.');
}

export async function signOut(id) {
  const p = profiles.find((x) => x.id === id);
  if (!p) return null;
  if (id === activeId) {
    await push();
    if (getMeta().dirty) return 'Some progress has not reached the save server yet. Connect to the internet and try again.';
  }
  await api('POST', '/api/logout', {}, p.token, 3000);
  // Buraco stays on this phone: the save server may not store it yet, and signing back in finds it again.
  for (const n of [...DATA_KEYS, 'meta']) if (n !== 'buraco') localStorage.removeItem(`${PREFIX}.${id}.${n}`);
  profiles = profiles.filter((x) => x.id !== id);
  saveSessions();
  if (id === activeId) {
    if (profiles.length) localStorage.setItem(ACTIVE_KEY, profiles[0].id); else localStorage.removeItem(ACTIVE_KEY);
    location.reload();
  }
  return null;
}

export function switchTo(id) {
  localStorage.setItem(ACTIVE_KEY, id);
  location.reload();
}

// Data saved on this device by the earlier, local-only version.
function legacyData() {
  if (DEV) return null; // never pull the live site's old data into dev
  const old = read('sdk.profiles', []);
  const prefix = old.length ? `sdk.${old[0].id}.` : 'sdk.';
  const out = {};
  for (const n of DATA_KEYS) { const v = localStorage.getItem(prefix + n); if (v !== null) out[n] = v; }
  return Object.keys(out).length ? out : null;
}
function clearLegacy() {
  if (DEV) return;
  const old = read('sdk.profiles', []);
  for (const p of old) for (const n of DATA_KEYS) localStorage.removeItem(`sdk.${p.id}.${n}`);
  for (const n of DATA_KEYS) localStorage.removeItem(`sdk.${n}`);
  localStorage.removeItem('sdk.profiles');
}

// Keep in sync while the app is open.
window.addEventListener('online', () => push());
document.addEventListener('visibilitychange', () => { if (document.hidden) push(); });
