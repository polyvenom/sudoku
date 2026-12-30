// Buraco (fechado or aberto): rules + bots. Pure (no DOM); shared by js/buraco.js and tools/buraco-sim.mjs.
// The whole match is one plain JSON object, so it can be saved after every move and resumed.
//
// Cards are numbers: 0-103 = two 52-card decks (suit * 13 + rank - 1), 104-107 = jokers (curingão).
// Players: 4p = 0 human, 1 opponent, 2 partner, 3 opponent. 2p = 0 human, 1 opponent. Team = p % 2.
import { mulberry32 } from './engine.js';

export const TARGET = 3000;
export const HAND = 11;
export const SUITS = ['♠', '♥', '♣', '♦'];
export const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const rank = (c) => (c >= 104 ? 0 : (c % 13) + 1);
export const suit = (c) => (c >= 104 ? 4 : Math.floor((c % 52) / 13));
export const isWild = (c) => c >= 104 || c % 13 === 1;          // 2s and jokers
export const points = (c) => { const r = rank(c); return r === 0 ? 20 : r === 1 ? 15 : r === 2 || r >= 8 ? 10 : 5; };
export const label = (c) => (c >= 104 ? '★' : RANKS[rank(c)] + SUITS[suit(c)]);
export const sum = (cards) => cards.reduce((t, c) => t + points(c), 0);

export const DEFAULT_OPTS = { players: 4, sets: true, jokers: true, cleanOut: true, open: false };
// open = buraco aberto: the whole lixo is visible and may be taken without using its top card.

// ---------- melds ----------
// Best reading of a group of cards as one meld (clean first), or null.
// Always re-read from scratch when cards are added, so the wild card moves by itself when needed.
export function arrange(ids, sets) {
  if (ids.length < 3) return null;
  const wilds = ids.filter(isWild);
  if (wilds.length > 2) return null;
  for (const w of [null, ...wilds]) {
    const rest = w === null ? ids : ids.filter((c) => c !== w);
    const s = suit(rest[0]);
    if (s === 4 || rest.some((c) => suit(c) !== s)) continue;
    const aces = rest.filter((c) => rank(c) === 1);
    if (aces.length > 2) continue;
    const others = rest.filter((c) => rank(c) !== 1).map((c) => [rank(c), c]);
    for (const acePos of aces.length === 2 ? [[1, 14]] : aces.length ? [[14], [1]] : [[]]) {
      const at = [...others, ...aces.map((c, i) => [acePos[i], c])].sort((a, b) => a[0] - b[0]);
      if (at.some((x, i) => i && x[0] === at[i - 1][0])) continue;
      const lo = at[0][0], hi = at[at.length - 1][0];
      const gaps = hi - lo + 1 - at.length;
      if (w === null ? gaps !== 0 : gaps > 1) continue;
      if (w !== null) {
        let pos;
        if (gaps === 1) { pos = lo; while (at.some((x) => x[0] === pos)) pos++; }
        else if (hi < 14) pos = hi + 1;
        else if (lo > 1) pos = lo - 1;
        else continue;
        at.push([pos, w]);
        at.sort((a, b) => a[0] - b[0]);
      }
      return { type: 'seq', clean: w === null, wild: w, cards: at.map((x) => x[1]) };
    }
  }
  if (sets && wilds.length <= 1) {
    const rest = ids.filter((c) => !isWild(c));
    if (rest.length >= 2 && rest.every((c) => rank(c) === rank(rest[0]))) {
      return { type: 'set', clean: !wilds.length, wild: wilds.length ? wilds[0] : null, cards: [...rest, ...wilds] };
    }
  }
  return null;
}
export function canastra(m) { // bonus points, 0 when it is not a canastra yet
  const n = m.cards.length;
  if (n < 7) return 0;
  if (!m.clean) return 100;
  if (m.type === 'seq' && n >= 14) return 1000;
  if (m.type === 'seq' && n === 13) return 500;
  return 200;
}

// ---------- match ----------
export function newMatch(opts, seed) {
  const m = { v: 1, opts: { ...DEFAULT_OPTS, ...opts }, scores: [0, 0], round: 0, starter: seed % (opts.players || 4), over: false };
  startRound(m, seed);
  return m;
}
export function startRound(m, seed) {
  const rng = mulberry32(seed >>> 0);
  const deck = Array.from({ length: m.opts.jokers ? 108 : 104 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const n = m.opts.players;
  m.round++;
  if (m.round > 1) m.starter = (m.starter + 1) % n;
  m.seed = seed >>> 0;
  m.hands = Array.from({ length: n }, () => deck.splice(0, HAND));
  m.mortos = [deck.splice(0, HAND), deck.splice(0, HAND)];
  m.stock = deck;
  m.lixo = [];
  m.melds = [[], []];
  m.took = [false, false];                 // team took its morto
  m.fresh = Array(n).fill(false);          // took the morto with a discard and has not played it yet
  m.held = null;                           // aberto: a one-card lixo just taken cannot be discarded back this turn
  m.turn = m.starter;
  m.phase = 'draw';                        // draw | play | end
  m.result = null;
  m.logged = false;                        // the UI has recorded this hand's result
}
export const teamOf = (p) => p % 2;
export const hasOutCanastra = (m, melds) => melds.some((x) => x.cards.length >= 7 && (x.clean || !m.opts.cleanOut));
// May team t's hand become empty? (it takes the morto, or goes out)
export function canEmpty(m, t, melds = m.melds[t]) {
  return m.took[t] ? hasOutCanastra(m, melds) : m.mortos.length > 0;
}
const without = (hand, ids) => hand.filter((c) => !ids.includes(c));

// After a play the player must still be able to finish the turn with a discard.
const leaveOk = (m, t, melds, left) => left >= 2 || canEmpty(m, t, melds);

function tryMeld(m, idx, ids) { // -> the team's melds after the play, or null
  const t = teamOf(m.turn);
  if (idx === null) {
    const x = arrange(ids, m.opts.sets);
    return x && [...m.melds[t], x];
  }
  const old = m.melds[t][idx];
  if (!old || !ids.length) return null;
  const x = arrange([...old.cards, ...ids], m.opts.sets);
  return x && x.type === old.type ? m.melds[t].map((y, i) => (i === idx ? x : y)) : null;
}
// Reason a play is not allowed, or null. idx = own meld to add to, null = new meld.
export function whyNot(m, idx, ids) {
  if (m.phase !== 'play') return 'phase';
  const hand = m.hands[m.turn];
  if (!ids.length || ids.some((c) => !hand.includes(c))) return 'cards';
  const melds = tryMeld(m, idx, ids);
  if (!melds) return 'meld';
  const left = without(hand, ids);
  if (left.length === 1 && left[0] === m.held) return 'held';
  return leaveOk(m, teamOf(m.turn), melds, left.length) ? null : 'empty';
}
// Taking the lixo. Aberto: the whole pile goes to the hand, nothing has to be used. Fechado: its top card must be used at once, in a new meld with 2+ cards from the hand,
// or on one of the team's melds (a wild top card only in a new meld).
export function whyNotLixo(m, idx, ids) {
  if (m.phase !== 'draw') return 'phase';
  if (!m.lixo.length) return 'empty-lixo';
  if (m.opts.open) return idx === null && !ids.length ? null : 'phase';
  const top = m.lixo[m.lixo.length - 1];
  if (idx !== null && isWild(top)) return 'wild';
  const melds = tryMeld(m, idx, [...ids, top]);
  if (!melds) return 'meld';
  const left = m.hands[m.turn].length - ids.length + m.lixo.length - 1;
  return leaveOk(m, teamOf(m.turn), melds, left) ? null : 'empty';
}
export function lixoOptions(m) {
  const out = [];
  if (m.phase !== 'draw' || !m.lixo.length) return out;
  if (m.opts.open) return [{ idx: null, ids: [], meld: null }];
  const t = teamOf(m.turn), hand = m.hands[m.turn], top = m.lixo[m.lixo.length - 1];
  m.melds[t].forEach((x, i) => { if (!whyNotLixo(m, i, [])) out.push({ idx: i, ids: [], meld: tryMeld(m, i, [top])[i] }); });
  const seen = new Set();
  for (let a = 0; a < hand.length; a++) for (let b = a + 1; b < hand.length; b++) {
    const ids = [hand[a], hand[b]];
    if (whyNotLixo(m, null, ids)) continue;
    const key = ids.map((c) => (c >= 104 ? 104 : c % 52)).sort((x, y) => x - y).join();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ idx: null, ids, meld: arrange([...ids, top], m.opts.sets) });
  }
  return out;
}

// ---------- moves (each returns an event {k, p, ...}, or null when not allowed) ----------
export function draw(m) {
  if (m.phase !== 'draw' || !m.stock.length) return null;
  const c = m.stock.pop();
  m.fresh[m.turn] = false;
  m.hands[m.turn].push(c);
  m.phase = 'play';
  return { k: 'draw', p: m.turn, cards: [c] };
}
export function takeLixo(m, idx, ids) {
  if (whyNotLixo(m, idx, ids)) return null;
  const p = m.turn, t = teamOf(p), top = m.lixo[m.lixo.length - 1];
  if (m.opts.open) {
    const all = m.lixo;
    m.held = all.length === 1 ? top : null;
    m.hands[p] = [...m.hands[p], ...all];
    m.lixo = [];
    m.fresh[p] = false;
    m.phase = 'play';
    return { k: 'lixo', p, top, cards: all, used: [], idx: null };
  }
  m.melds[t] = tryMeld(m, idx, [...ids, top]);
  const got = m.lixo.slice(0, -1);
  m.hands[p] = [...without(m.hands[p], ids), ...got];
  m.lixo = [];
  m.fresh[p] = false;
  m.phase = 'play';
  const ev = { k: 'lixo', p, top, cards: got, used: [...ids, top], idx: idx === null ? m.melds[t].length - 1 : idx };
  return checkEmpty(m, ev);
}
export function meld(m, idx, ids) {
  if (whyNot(m, idx, ids)) return null;
  const p = m.turn, t = teamOf(p);
  const before = idx === null ? 0 : canastra(m.melds[t][idx]);
  m.melds[t] = tryMeld(m, idx, ids);
  m.hands[p] = without(m.hands[p], ids);
  const i = idx === null ? m.melds[t].length - 1 : idx;
  return checkEmpty(m, { k: idx === null ? 'meld' : 'add', p, used: ids, idx: i, canastra: before ? 0 : canastra(m.melds[t][i]) });
}
export function canDiscard(m) { return m.phase === 'play' && (m.hands[m.turn].length > 1 || canEmpty(m, teamOf(m.turn))); }
export function discard(m, c) {
  const p = m.turn;
  if (!canDiscard(m) || !m.hands[p].includes(c) || c === m.held) return null;
  m.held = null;
  m.hands[p] = without(m.hands[p], [c]);
  m.lixo.push(c);
  const ev = checkEmpty(m, { k: 'discard', p, cards: [c] });
  if (m.phase === 'end') return ev;
  if (ev.morto) m.fresh[p] = true;
  m.turn = (p + 1) % m.opts.players;
  m.phase = 'draw';
  if (!m.stock.length) {
    if (m.mortos.length) { m.stock = m.mortos.pop(); ev.refill = true; }
    else endRound(m, null);
  }
  return ev;
}
function checkEmpty(m, ev) {
  const p = m.turn, t = teamOf(p);
  if (m.hands[p].length) return ev;
  if (!m.took[t]) { m.hands[p] = m.mortos.pop(); m.took[t] = true; ev.morto = true; }
  else { ev.out = true; endRound(m, p); }
  return ev;
}
function endRound(m, out) {
  m.phase = 'end';
  const teams = [0, 1].map((t) => {
    const r = { cards: 0, canastras: 0, out: out !== null && teamOf(out) === t ? 100 : 0, hand: 0, morto: 0 };
    for (const x of m.melds[t]) { r.cards += sum(x.cards); r.canastras += canastra(x); }
    m.hands.forEach((h, p) => { if (teamOf(p) === t) r.hand -= m.fresh[p] ? 100 : sum(h); });
    if (!m.took[t] && m.took[1 - t]) r.morto = -100;
    r.total = r.cards + r.canastras + r.out + r.hand + r.morto;
    return r;
  });
  m.scores = m.scores.map((s, t) => s + teams[t].total);
  m.result = { out, teams };
  if (Math.max(...m.scores) >= TARGET && m.scores[0] !== m.scores[1]) m.over = true;
}

// ---------- bots ----------
// A bot only looks at its own hand, the table, the top of the lixo and how many cards others hold.
const cleanAfter = (m, x, c) => { const y = arrange([...x.cards, c], m.opts.sets); return y && y.type === x.type ? y : null; };
const fitsAny = (m, t, c) => m.melds[t].some((x) => cleanAfter(m, x, c));

function newMelds(m, hand, useWild) { // melds that can be made from a hand
  const out = [];
  const nat = hand.filter((c) => rank(c) !== 0);
  for (let s = 0; s < 4; s++) {
    const at = {};
    for (const c of nat) if (suit(c) === s) { (at[rank(c)] ||= []).push(c); }
    if (at[1]) at[14] = [at[1][at[1].length - 1]];
    for (let lo = 1; lo <= 12; lo++) {
      if (!at[lo] || at[lo - 1]) continue;
      const run = [];
      for (let r = lo; r <= 14 && at[r]; r++) if (!run.includes(at[r][0])) run.push(at[r][0]);
      if (run.length >= 3) out.push(run);
    }
    if (useWild) {
      for (const w of hand.filter(isWild)) for (let lo = 1; lo <= 13; lo++) for (const d of [1, 2]) {
        const a = at[lo] && at[lo][0], b = at[lo + d] && at[lo + d][0];
        if (a !== undefined && b !== undefined && a !== b && a !== w && b !== w && !isWild(a) && !isWild(b)) out.push([a, b, w]);
      }
    }
  }
  if (m.opts.sets) {
    const by = {};
    for (const c of hand) if (!isWild(c)) (by[rank(c)] ||= []).push(c);
    for (const g of Object.values(by)) {
      if (g.length >= 3) out.push(g);
      else if (useWild && g.length === 2) { const w = hand.find(isWild); if (w !== undefined) out.push([...g, w]); }
    }
  }
  return out;
}

function wantsOut(m) {
  const p = m.turn, n = m.opts.players;
  if (n === 2) return true;
  const mate = m.hands[(p + 2) % 4].length;
  const threat = Math.min(m.hands[(p + 1) % 4].length, m.hands[(p + 3) % 4].length);
  return mate <= 7 || threat <= 4 || m.stock.length < 16;
}

// Can the whole hand be played (all cards, or all but the discard)? Returns the first play of the plan.
function emptyPlan(m) {
  const t = teamOf(m.turn);
  if (m.hands[m.turn].length > 9) return null;
  let budget = 400;
  const go = (hand, melds, first) => {
    if (hand.length <= 1 && first) return canEmpty(m, t, melds) ? first : null;
    if (budget-- < 0) return null;
    for (const ids of newMelds(m, hand, true)) {
      const x = arrange(ids, m.opts.sets);
      const r = x && go(without(hand, ids), [...melds, x], first || { idx: null, ids });
      if (r) return r;
    }
    for (const c of hand) for (let i = 0; i < melds.length; i++) {
      const y = cleanAfter(m, melds[i], c);
      if (!y) continue;
      // keep clean canastras clean, and the clean runs that may become the one needed to go out
      if (melds[i].clean && !y.clean && melds[i].cards.length >= (hasOutCanastra(m, melds) ? 7 : 4)) continue;
      const r = go(without(hand, [c]), melds.map((z, j) => (j === i ? y : z)), first || { idx: i, ids: [c] });
      if (r) return r;
    }
    return null;
  };
  return go(m.hands[m.turn], m.melds[t], null);
}

function choosePlay(m) {
  const p = m.turn, t = teamOf(p), hand = m.hands[p], melds = m.melds[t];
  const goingOut = m.took[t];
  if (!goingOut || wantsOut(m)) {
    const plan = canEmptyLater(m, t) && emptyPlan(m);
    if (plan && !whyNot(m, plan.idx, plan.ids)) return plan;
  }
  // Holding back for the partner: keep enough cards so the hand does not run out by accident.
  const ok = (idx, ids) => !whyNot(m, idx, ids) && (!goingOut || wantsOut(m) || hand.length - ids.length >= 2);
  // 1. natural cards onto the team's melds (longest first), never dirtying a clean one
  const order = melds.map((x, i) => i).sort((a, b) => melds[b].cards.length - melds[a].cards.length);
  for (const i of order) for (const c of hand) {
    const y = cleanAfter(m, melds[i], c);
    if (y && (y.clean || !isWild(c)) && y.clean === melds[i].clean && ok(i, [c])) return { idx: i, ids: [c] };
  }
  // 2. new clean melds, sequences before sets
  for (const ids of newMelds(m, hand, false).sort((a, b) => b.length - a.length)) {
    const x = arrange(ids, m.opts.sets);
    if (!x || !x.clean) continue;
    // a loose set breaks up sequences: only when none of its cards has a neighbour in hand
    if (x.type === 'set' && hand.length > 5 && ids.length < 4 && ids.filter((c) => neighbours(hand, c) > 0).length > 1) continue;
    if (ok(null, ids)) return { idx: null, ids };
  }
  // 3. a wild card that completes a canastra
  const late = m.stock.length < 14;
  const hasClean = melds.some((x) => x.clean && x.cards.length >= 7);
  const wild = hand.find(isWild);
  if (wild !== undefined) {
    for (const i of order) {
      const x = melds[i];
      if (x.cards.length === 6 && (hasClean || late || x.type === 'set') && ok(i, [wild])) return { idx: i, ids: [wild] };
    }
    // 4. open with a wild when short of melds or the stock is running out
    if (late || hand.filter(isWild).length >= 2) {
      for (const ids of newMelds(m, hand, true)) if (ids.some(isWild) && ok(null, ids)) return { idx: null, ids };
    }
  }
  return null;
}
const canEmptyLater = (m, t) => (m.took[t] ? true : m.mortos.length > 0);

function neighbours(hand, c) {
  const r = rank(c), s = suit(c);
  let n = 0;
  for (const o of hand) {
    if (o === c || isWild(o) || suit(o) !== s) continue;
    const d = Math.min(Math.abs(rank(o) - r), r === 1 ? 14 - rank(o) : 99, rank(o) === 1 ? 14 - r : 99);
    if (d === 1) n += 2; else if (d === 2) n += 1;
  }
  return n;
}
function chooseDiscard(m) {
  const p = m.turn, t = teamOf(p), hand = m.hands[p];
  let best = hand.find((c) => c !== m.held), bestCost = Infinity;
  for (const c of hand) {
    if (c === m.held) continue;
    let cost = neighbours(hand, c) * 3;
    if (isWild(c)) cost += 60;
    if (m.opts.sets && !isWild(c)) cost += (hand.filter((o) => o !== c && rank(o) === rank(c)).length) * 3;
    if (fitsAny(m, 1 - t, c)) cost += 9 + Math.min(12, m.lixo.length); // hands the lixo to the opponents
    if (fitsAny(m, t, c) && !isWild(c)) cost += 4;
    if (m.lixo.some((o) => o < 104 && o % 52 === c % 52)) cost -= 1;
    cost -= points(c) / 10;
    if (cost < bestCost) { bestCost = cost; best = c; }
  }
  return best;
}
function chooseLixoOpen(m) { // worth it when enough of the pile can be used
  const t = teamOf(m.turn), n = m.lixo.length;
  if (!n) return null;
  const all = [...m.hands[m.turn], ...m.lixo];
  const runs = newMelds(m, all, false);
  let v = 0;
  for (const c of m.lixo) {
    if (isWild(c)) v += 6;
    else if (m.melds[t].some((x) => { const y = cleanAfter(m, x, c); return y && y.clean === x.clean; })) v += 5;
    else if (runs.some((r) => r.includes(c))) v += 4;
    else v -= 0.5;
  }
  const late = m.stock.length < 8 || m.hands[m.turn].length <= 3; // loose cards cost points / keep it from the morto
  return v >= (late ? 8 : 4) ? { idx: null, ids: [] } : null;
}
function chooseLixo(m) {
  if (m.opts.open) return chooseLixoOpen(m);
  const t = teamOf(m.turn), n = m.lixo.length;
  let best = null, bestV = 0;
  for (const o of lixoOptions(m)) {
    let v = n * 1.2;
    if (o.idx !== null) v += o.meld.clean || !m.melds[t][o.idx].clean ? 6 : -6;
    else if (o.meld.clean) v += o.meld.type === 'seq' ? 6 : 2;
    else v += o.meld.type === 'seq' ? -4 : -7;
    if (m.hands[m.turn].length <= 3 && n > 4) v -= 5;   // close to the morto / going out
    if (v > bestV) { bestV = v; best = o; }
  }
  return best;
}
// One bot move (the UI calls this step by step so every move can be seen).
export function botStep(m) {
  if (m.phase === 'draw') {
    const o = chooseLixo(m);
    return (o && takeLixo(m, o.idx, o.ids)) || draw(m);
  }
  const play = choosePlay(m);
  return (play && meld(m, play.idx, play.ids)) || discard(m, chooseDiscard(m));
}
