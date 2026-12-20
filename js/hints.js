// Explained hints, sudoku.com style: find the easiest next step and walk the player through it
// in a few short pages instead of just filling in a number. Pure logic (no DOM), runs in Node.
//
// findHint(values, solution, sel) -> {
//   title, pages: [{ text, key, area, outline, target, ghost, cands, elim }], action
// }
//   key: cells shown green (the "reason" cells), area: cells tinted blue, outline: cells framed,
//   target: the cell being solved, ghost: {cell, d} shown faintly, cands: [[cell, mask]] pencil marks
//   to draw, elim: [[cell, mask]] pencil marks being crossed out.
//   action: { place: {cell, d} } or { erase: cell }
import { ROW, COL, BOX, UNITS, PEERS, LogicBoard, popcount, maskDigits, lowDigit } from './engine.js';

const KIND = (u) => (u < 9 ? 'row' : u < 18 ? 'column' : 'block');
const unitOf = (kind, i) => (kind === 'row' ? ROW[i] : kind === 'column' ? 9 + COL[i] : 18 + BOX[i]);
const g = (s) => `<g>${s}</g>`;      // green "these cells"
const u = (s) => `<u>${s}</u>`;      // blue "this block"
const list = (ds) => (ds.length < 2 ? `${ds[0]}` : `${ds.slice(0, -1).join(', ')} and ${ds[ds.length - 1]}`);
const uniq = (a) => [...new Set(a)];
const BOX_FIRST = (a, b) => (b.u >= 18) - (a.u >= 18);

function page(p) {
  return { text: '', key: [], area: [], outline: [], target: -1, ghost: null, cands: [], elim: [], ...p };
}

// ---------- singles ----------
function findSingles(lb, known) {
  const free = [], hidden = [], naked = [];
  for (let unit = 0; unit < 27; unit++) {
    const empties = UNITS[unit].filter((i) => !lb.g[i]);
    if (empties.length === 1) free.push({ u: unit, cell: empties[0] });
  }
  for (let unit = 0; unit < 27; unit++) {
    for (let d = 1; d <= 9; d++) {
      const b = 1 << d;
      const where = UNITS[unit].filter((i) => lb.cand[i] & b);
      if (where.length === 1 && !UNITS[unit].some((i) => lb.g[i] === d)) hidden.push({ u: unit, cell: where[0], d });
    }
  }
  for (let i = 0; i < 81; i++) if (!lb.g[i] && popcount(lb.cand[i]) === 1) naked.push({ cell: i, d: lowDigit(lb.cand[i]) });
  free.sort(BOX_FIRST);
  return { free, hidden, naked };
}

// Smallest set of placed digits d that rule d out of every other empty cell in the unit.
function blockersFor(known, unit, target, d) {
  const others = UNITS[unit].filter((i) => !known[i] && i !== target);
  const left = new Set(others);
  const chosen = [];
  while (left.size) {
    let best = -1, bestCover = [];
    for (let p = 0; p < 81; p++) {
      if (known[p] !== d) continue;
      const cover = [...left].filter((e) => PEERS[e].includes(p));
      if (cover.length > bestCover.length) { best = p; bestCover = cover; }
    }
    if (best < 0) return null; // not explainable from placed digits alone
    chosen.push({ cell: best, covers: bestCover });
    bestCover.forEach((e) => left.delete(e));
  }
  // The line (row/column/block) each blocker uses to reach the cells it rules out.
  const lines = [];
  for (const { cell: p, covers } of chosen) {
    for (const e of covers) {
      if (ROW[p] === ROW[e]) lines.push(ROW[p]);
      else if (COL[p] === COL[e]) lines.push(9 + COL[p]);
      else lines.push(18 + BOX[p]);
    }
  }
  return { cells: chosen.map((c) => c.cell), lines: uniq(lines) };
}

function explainFree(s, d) {
  const cells = UNITS[s.u];
  const missing = d;
  return {
    title: 'Last Free Cell',
    pages: [
      page({ text: `Look at ${u(`this ${KIND(s.u)}`)}. Only one cell in it is still empty.`, area: cells, outline: cells, target: s.cell }),
      page({ text: `The only number ${KIND(s.u) === 'block' ? 'this block' : `this ${KIND(s.u)}`} is missing is ${missing}, so this cell must be ${missing}.`, area: cells, outline: cells, target: s.cell, ghost: { cell: s.cell, d: missing } }),
    ],
    action: { place: { cell: s.cell, d: missing } },
  };
}

function explainHidden(known, s) {
  const bl = blockersFor(known, s.u, s.cell, s.d);
  if (!bl) return null;
  const lineCells = uniq(bl.lines.flatMap((l) => UNITS[l]));
  const unitCells = UNITS[s.u];
  const where = KIND(s.u) === 'block' ? 'this block' : `this ${KIND(s.u)}`;
  return {
    title: 'Last Remaining Cell',
    pages: [
      page({ text: `Pay attention to ${g('these cells')} and the highlighted areas.`, key: bl.cells, area: lineCells }),
      page({ text: `In ${u(where)}, there is only one cell left that can contain ${s.d}.`, key: bl.cells, area: uniq([...lineCells, ...unitCells]), outline: unitCells, target: s.cell }),
      page({ text: `Since it is the only possible option, this cell must be ${s.d}.`, key: bl.cells, area: uniq([...lineCells, ...unitCells]), outline: unitCells, target: s.cell, ghost: { cell: s.cell, d: s.d } }),
    ],
    action: { place: { cell: s.cell, d: s.d } },
  };
}

function explainNaked(known, s) {
  const peers = PEERS[s.cell];
  const key = [];
  const used = [];
  for (let d = 1; d <= 9; d++) {
    if (d === s.d) continue;
    const p = peers.find((x) => known[x] === d);
    if (p === undefined) return null;
    key.push(p); used.push(d);
  }
  const area = [...peers];
  return {
    title: 'Last Possible Number',
    pages: [
      page({ text: `Look at ${u('this cell')} and its row, column and block.`, area, target: s.cell }),
      page({ text: `${g(`The numbers ${list(used)}`)} are already in its row, column or block.`, key, area, target: s.cell }),
      page({ text: `${s.d} is the only number left, so this cell must be ${s.d}.`, key, area, target: s.cell, ghost: { cell: s.cell, d: s.d } }),
    ],
    action: { place: { cell: s.cell, d: s.d } },
  };
}

// The easiest single that can be explained from placed digits alone.
function basicHint(known, solution, sel) {
  const lb = new LogicBoard(known);
  const { free, hidden, naked } = findSingles(lb, known);
  const tries = [];
  for (const s of free) tries.push(() => explainFree(s, solution[s.cell]));
  const hid = hidden.map((s) => ({ s, bl: blockersFor(known, s.u, s.cell, s.d) })).filter((x) => x.bl)
    .sort((a, b) => BOX_FIRST(a.s, b.s) || a.bl.cells.length - b.bl.cells.length);
  for (const { s } of hid) tries.push(() => explainHidden(known, s));
  for (const s of naked) tries.push(() => explainNaked(known, s));
  // Prefer a step for the cell the player has selected.
  if (sel >= 0 && !known[sel]) {
    const mine = [
      ...free.filter((s) => s.cell === sel).map((s) => () => explainFree(s, solution[s.cell])),
      ...hid.filter(({ s }) => s.cell === sel).map(({ s }) => () => explainHidden(known, s)),
      ...naked.filter((s) => s.cell === sel).map((s) => () => explainNaked(known, s)),
    ];
    for (const f of mine) { const h = f(); if (h) return h; }
  }
  for (const f of tries) { const h = f(); if (h) return h; }
  return null;
}

// ---------- advanced: eliminate candidates until a single appears ----------
const TECH_NAME = {
  pointing: 'Pointing', claiming: 'Box/Line Reduction',
  naked: ['', '', 'Naked Pair', 'Naked Triple', 'Naked Quad'],
  hidden: ['', '', 'Hidden Pair', 'Hidden Triple', 'Hidden Quad'],
  fish: ['', '', 'X-Wing', 'Swordfish'], xywing: 'XY-Wing', xyzwing: 'XYZ-Wing',
};
const techName = (info) => { const n = TECH_NAME[info.tech]; return Array.isArray(n) ? n[info.n] : n; };

function describeStep(info, elims, candsBefore) {
  const elimMap = new Map();
  for (const [i, bits] of elims) elimMap.set(i, (elimMap.get(i) || 0) | bits);
  const elim = [...elimMap];
  const elimCells = elim.map(([i]) => i);
  const removed = uniq(elim.flatMap(([, m]) => maskDigits(m))).sort();
  const show = (cells) => uniq([...cells, ...elimCells]).map((i) => [i, candsBefore[i]]);
  const base = { elim };
  let text, key = [], area = [], outline = [];
  switch (info.tech) {
    case 'pointing': {
      const line = KIND(info.line);
      key = info.cells; outline = UNITS[info.box]; area = UNITS[info.line];
      text = `In ${u('this block')}, ${info.d} can only go in ${g('these cells')}, and they're all in one ${line}. So ${info.d} can't go anywhere else in that ${line}.`;
      break;
    }
    case 'claiming': {
      const line = KIND(info.line);
      key = info.cells; outline = UNITS[info.line]; area = UNITS[info.box];
      text = `In ${u(`this ${line}`)}, ${info.d} can only go in ${g('these cells')}, and they're all in one block. So ${info.d} can't go anywhere else in that block.`;
      break;
    }
    case 'naked': {
      const ds = maskDigits(info.digits);
      key = info.cells; outline = UNITS[info.unit]; area = UNITS[info.unit];
      text = `${g(`These ${info.n} cells`)} can only hold ${list(ds)} between them. So no other cell in ${u(`this ${KIND(info.unit)}`)} can be ${list(ds).replace(' and ', ' or ')}.`;
      break;
    }
    case 'hidden': {
      const ds = maskDigits(info.digits);
      key = info.cells; outline = UNITS[info.unit]; area = UNITS[info.unit];
      text = `In ${u(`this ${KIND(info.unit)}`)}, ${list(ds)} can only go in ${g(`these ${info.n} cells`)}. So those cells can't hold any other number.`;
      break;
    }
    case 'fish': {
      const bk = KIND(info.bases[0]), ck = KIND(info.covers[0]);
      key = info.cells; outline = info.bases.flatMap((x) => UNITS[x]); area = info.covers.flatMap((x) => UNITS[x]);
      text = `In ${u(`these ${info.n} ${bk}s`)}, ${info.d} can only go in ${g('these cells')}, which sit in just ${info.n} ${ck}s. Whichever way it works out, those ${ck}s get their ${info.d} here, so ${info.d} can't go anywhere else in them.`;
      break;
    }
    case 'xywing':
    case 'xyzwing': {
      key = [info.pivot, ...info.wings];
      text = `Look at ${g('these three cells')}. However the middle one is filled, one of the two outer cells must be ${info.d}. So any cell that sees both outer cells can't be ${info.d}.`;
      break;
    }
    default: text = 'Some numbers can be ruled out here.';
  }
  return page({
    ...base, text: `${text} The crossed-out ${removed.length === 1 ? removed[0] : 'numbers'} can go.`,
    key, area, outline, cands: show(key),
  });
}

function advancedHint(known, solution, sel) {
  const lb = new LogicBoard(known);
  const pages = [];
  const names = [];
  for (let k = 0; k < 6; k++) {
    const { hidden, naked } = findSingles(lb, known);
    const pickSingle = () => {
      const all = [
        ...hidden.sort(BOX_FIRST).map((s) => ({ ...s, how: 'hidden' })),
        ...naked.map((s) => ({ ...s, how: 'naked' })),
      ];
      return all.find((s) => s.cell === sel) || all[0];
    };
    const s = k > 0 ? pickSingle() : null;
    if (s) {
      const cands = lb.cand;
      if (s.how === 'hidden') {
        const unitCells = UNITS[s.u];
        const where = KIND(s.u) === 'block' ? 'this block' : `this ${KIND(s.u)}`;
        const shown = unitCells.filter((i) => !lb.g[i]).map((i) => [i, cands[i]]);
        pages.push(page({ text: `Now ${s.d} can only go in one cell of ${u(where)}.`, outline: unitCells, area: unitCells, target: s.cell, cands: shown }));
      } else {
        pages.push(page({ text: `Now ${u('this cell')} has only one possible number left: ${s.d}.`, area: PEERS[s.cell], target: s.cell, cands: [[s.cell, cands[s.cell]]] }));
      }
      pages.push(page({ text: `So this cell must be ${s.d}.`, target: s.cell, ghost: { cell: s.cell, d: s.d } }));
      return { title: uniq(names).join(' + '), pages, action: { place: { cell: s.cell, d: s.d } } };
    }
    const before = Int32Array.from(lb.cand);
    lb.trace = []; lb.info = null;
    if (!lb.stepElim() || !lb.info) break;
    names.push(techName(lb.info));
    pages.push(describeStep(lb.info, lb.trace, before));
  }
  return null;
}

// ---------- entry point ----------
export function findHint(values, solution, sel = -1) {
  // 1. A wrong number on the board comes first: everything else builds on it.
  const wrongs = [];
  for (let i = 0; i < 81; i++) if (values[i] && values[i] !== solution[i]) wrongs.push(i);
  if (wrongs.length) {
    const cell = wrongs.includes(sel) ? sel : wrongs[0];
    return {
      title: 'Incorrect Number',
      pages: [page({ text: `This ${values[cell]} doesn't belong here. Remove it, then look again at its row, column and block.`, target: cell, area: PEERS[cell] })],
      action: { erase: cell },
      wrong: true,
    };
  }
  const known = values.map((v, i) => (v === solution[i] ? v : 0));
  if (known.every((v) => v)) return null;
  const h = basicHint(known, solution, sel) || advancedHint(known, solution, sel);
  if (h) return h;
  // 3. Nothing our solver can explain (very hard puzzles): just reveal one cell.
  const lb = new LogicBoard(known);
  let cell = sel >= 0 && !known[sel] ? sel : -1;
  if (cell < 0) {
    let best = 99;
    for (let i = 0; i < 81; i++) if (!known[i] && popcount(lb.cand[i]) < best) { best = popcount(lb.cand[i]); cell = i; }
  }
  return {
    title: 'Tough Spot',
    pages: [page({ text: `This position needs trial and error, so there's no neat explanation. The answer for this cell is ${solution[cell]}.`, target: cell, ghost: { cell, d: solution[cell] }, cands: [[cell, lb.cand[cell]]] })],
    action: { place: { cell, d: solution[cell] } },
  };
}
