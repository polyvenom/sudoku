// Merge two copies of a player's save data (one from this device, one from the server)
// so playing on two devices never loses progress. Values are raw JSON strings per key.

const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const str = (v) => (v === null || v === undefined ? null : JSON.stringify(v));
const stamp = (g) => (g && g.updatedAt) || 0;

function mergeDailyRec(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.done && b.done) return (a.time || Infinity) <= (b.time || Infinity) ? a : b;
  if (a.done) return a;
  if (b.done) return b;
  return stamp(a.game) >= stamp(b.game) ? a : b;
}

function mergeStats(a, b) {
  const out = { ...a };
  for (const [id, s] of Object.entries(b || {})) {
    const t = out[id];
    if (!t) { out[id] = s; continue; }
    const m = {};
    for (const k of new Set([...Object.keys(t), ...Object.keys(s)])) {
      if (k === 'bestTime') m[k] = [t[k], s[k]].filter((x) => x > 0).reduce((x, y) => Math.min(x, y), Infinity);
      else m[k] = Math.max(t[k] || 0, s[k] || 0);
      if (m[k] === Infinity) m[k] = 0;
    }
    out[id] = m;
  }
  return out;
}

export function mergeData(local, remote) {
  const out = {};
  // settings: this device's choice wins, unless it has none yet
  out.settings = local.settings ?? remote.settings ?? null;
  // current classic game: most recently touched copy
  const lg = parse(local.game), rg = parse(remote.game);
  out.game = str(stamp(lg) >= stamp(rg) ? (lg || rg) : rg);
  // daily: per date
  const ld = parse(local.daily) || {}, rd = parse(remote.daily) || {};
  const daily = {};
  for (const d of new Set([...Object.keys(ld), ...Object.keys(rd)])) daily[d] = mergeDailyRec(ld[d], rd[d]);
  out.daily = str(daily);
  // stats: keep the best of both
  out.stats = str(mergeStats(parse(local.stats) || {}, parse(remote.stats) || {}));
  // kitchen: furthest progress
  const lk = parse(local.kitchen) || {}, rk = parse(remote.kitchen) || {};
  out.kitchen = str({ ...rk, ...lk, level: Math.max(lk.level || 1, rk.level || 1), cleared: Math.max(lk.cleared || 0, rk.cleared || 0) });
  // kitchen 2: furthest level, best stars per level, most decor per venue
  const l2 = parse(local.kitchen2) || {}, r2 = parse(remote.kitchen2) || {};
  const best = (a = {}, b = {}) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = Math.max(o[k] || 0, v || 0); return o; };
  out.kitchen2 = str({ ...r2, ...l2, level: Math.max(l2.level || 1, r2.level || 1), cleared: Math.max(l2.cleared || 0, r2.cleared || 0), stars: best(l2.stars, r2.stars), decor: best(l2.decor, r2.decor) });
  // buraco: most recently played match, most games counted
  const lb = parse(local.buraco), rb = parse(remote.buraco);
  const nb = stamp(lb) >= stamp(rb) ? (lb || rb) : rb;
  out.buraco = str(nb && { ...nb, stats: best((lb || {}).stats, (rb || {}).stats) });
  for (const k of Object.keys(out)) if (out[k] === 'null' || out[k] === '{}') out[k] = local[k] ?? remote[k] ?? null;
  return out;
}
