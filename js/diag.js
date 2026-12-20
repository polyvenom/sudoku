// Diagnostics: a short log of recent game events, kept on this phone and sent to the home save
// server (POST /api/log) so bugs can be looked into without needing a description.
// Records game events, screen size and errors only. Nothing is sent for guests.
import { API_BASE, APP_VERSION, PREFIX } from './config.js';
import * as P from './profiles.js';

const KEY = `${PREFIX}.diag`;
const MAX_EVENTS = 1500;      // unsent events kept on the phone (oldest dropped first)
const SEND_EVERY = 60 * 1000;

let pending = [];
try { pending = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { pending = []; }
let saveTimer = 0;
let sending = false;

function persist() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  try { localStorage.setItem(KEY, JSON.stringify(pending)); } catch { pending.splice(0, pending.length >> 1); }
}

export function log(e, data = {}) {
  pending.push({ t: Date.now(), e, ...data });
  if (pending.length > MAX_EVENTS) pending.splice(0, pending.length - MAX_EVENTS);
  if (!saveTimer) saveTimer = setTimeout(persist, 2000);
}

export async function flush(reason = 'auto') {
  const me = P.active();
  if (!me || sending || !pending.length) return false;
  sending = true;
  const batch = pending.slice();
  const body = JSON.stringify({ app: APP_VERSION, reason, events: batch });
  try {
    const res = await fetch(`${API_BASE}/api/log`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${me.token}` },
      body,
      keepalive: body.length < 60000, // lets a send finish while the app is being closed
    });
    if (res.ok) { pending.splice(0, batch.length); persist(); return true; }
    return false;
  } catch { return false; } finally { sending = false; }
}

// ---------- always on ----------
log('session', {
  app: APP_VERSION, ua: navigator.userAgent.slice(0, 160),
  w: innerWidth, h: innerHeight, dpr: devicePixelRatio,
  standalone: !!(navigator.standalone || matchMedia('(display-mode: standalone)').matches),
});
window.addEventListener('error', (ev) => {
  const t = ev.target;
  if (t && t !== window && t.tagName) log('resource_error', { tag: t.tagName, src: String(t.src || t.href || '').slice(-120) });
  else log('js_error', { msg: String(ev.message).slice(0, 300), src: String(ev.filename || '').slice(-80), line: ev.lineno, col: ev.colno, stack: ev.error && ev.error.stack ? String(ev.error.stack).slice(0, 1200) : '' });
}, true);
window.addEventListener('unhandledrejection', (ev) => {
  const r = ev.reason;
  log('js_error', { msg: `unhandled: ${String(r && r.message ? r.message : r).slice(0, 300)}`, stack: r && r.stack ? String(r.stack).slice(0, 1200) : '' });
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { persist(); flush('hidden'); }
});
window.addEventListener('pagehide', persist);
setInterval(() => flush('auto'), SEND_EVERY);
