// Sudoku engine: seeded RNG, solver, generator, technique-based grader.
// Pure module: runs in browser (main thread or worker) and in Node for tests.

// ---------- RNG ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

// ---------- Geometry ----------
export const ROW = new Uint8Array(81);
export const COL = new Uint8Array(81);
export const BOX = new Uint8Array(81);
export const UNITS = []; // 27 units: rows 0-8, cols 9-17, boxes 18-26
export const PEERS = []; // 20 peers per cell
const IS_PEER = new Uint8Array(81 * 81);

for (let i = 0; i < 81; i++) {
  ROW[i] = (i / 9) | 0;
  COL[i] = i % 9;
  BOX[i] = ((ROW[i] / 3) | 0) * 3 + ((COL[i] / 3) | 0);
}
for (let u = 0; u < 27; u++) UNITS.push([]);
for (let i = 0; i < 81; i++) {
  UNITS[ROW[i]].push(i);
  UNITS[9 + COL[i]].push(i);
  UNITS[18 + BOX[i]].push(i);
}
for (let i = 0; i < 81; i++) {
  const p = [];
  for (let j = 0; j < 81; j++) {
    if (i !== j && (ROW[i] === ROW[j] || COL[i] === COL[j] || BOX[i] === BOX[j])) {
      p.push(j);
      IS_PEER[i * 81 + j] = 1;
    }
  }
  PEERS.push(p);
}
export const isPeer = (a, b) => IS_PEER[a * 81 + b] === 1;

// ---------- Bit helpers (digit d -> bit 1<<d, d in 1..9) ----------
const ALL = 0x3fe;
export function popcount(m) {
  let c = 0;
  while (m) { m &= m - 1; c++; }
  return c;
}
export const lowDigit = (m) => 31 - Math.clz32(m & -m);
export function maskDigits(m) {
  const out = [];
  for (let d = 1; d <= 9; d++) if (m & (1 << d)) out.push(d);
  return out;
}

// ---------- Solver ----------
// Counts solutions up to `limit`. Optionally returns first solution.
export function solve(grid, limit = 2, rng = null) {
  const g = Array.from(grid);
  const rows = new Int32Array(9), cols = new Int32Array(9), boxes = new Int32Array(9);
  for (let i = 0; i < 81; i++) {
    const d = g[i];
    if (!d) continue;
    const b = 1 << d;
    if ((rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]) & b) return { count: 0, solution: null };
    rows[ROW[i]] |= b; cols[COL[i]] |= b; boxes[BOX[i]] |= b;
  }
  let count = 0;
  let solution = null;
  const order = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  function rec() {
    let best = -1, bestMask = 0, bestCount = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const m = ALL & ~(rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]);
      const c = popcount(m);
      if (c === 0) return;
      if (c < bestCount) { best = i; bestMask = m; bestCount = c; if (c === 1) break; }
    }
    if (best === -1) {
      count++;
      if (!solution) solution = g.slice();
      return;
    }
    const r = ROW[best], c = COL[best], bx = BOX[best];
    const digits = rng ? shuffle(order.slice(), rng) : order;
    for (const d of digits) {
      const b = 1 << d;
      if (!(bestMask & b)) continue;
      g[best] = d; rows[r] |= b; cols[c] |= b; boxes[bx] |= b;
      rec();
      g[best] = 0; rows[r] &= ~b; cols[c] &= ~b; boxes[bx] &= ~b;
      if (count >= limit) return;
    }
  }
  rec();
  return { count, solution };
}

export function generateSolution(rng) {
  return solve(new Array(81).fill(0), 1, rng).solution;
}

// Remove clues in random order while keeping a unique solution.
export function minimalPuzzle(solution, rng) {
  const p = solution.slice();
  const order = shuffle([...Array(81).keys()], rng);
  for (const i of order) {
    const keep = p[i];
    p[i] = 0;
    if (solve(p, 2).count !== 1) p[i] = keep;
  }
  return p;
}

// ---------- Logical grader ----------
// Levels: 1 singles, 2 locked candidates, 3 pairs/triples,
// 4 X-wing / XY-wing, 5 swordfish / XYZ-wing / quads, 6 beyond.
function* combos(arr, k, start = 0, acc = []) {
  if (acc.length === k) { yield acc.slice(); return; }
  for (let i = start; i < arr.length; i++) {
    acc.push(arr[i]);
    yield* combos(arr, k, i + 1, acc);
    acc.pop();
  }
}

export class LogicBoard {
  constructor(puzzle) {
    this.g = Array.from(puzzle);
    this.cand = new Int32Array(81);
    for (let i = 0; i < 81; i++) {
      if (this.g[i]) continue;
      let m = ALL;
      for (const p of PEERS[i]) if (this.g[p]) m &= ~(1 << this.g[p]);
      this.cand[i] = m;
    }
  }
  solved() { for (let i = 0; i < 81; i++) if (!this.g[i]) return false; return true; }
  place(i, d) {
    this.g[i] = d; this.cand[i] = 0;
    const b = ~(1 << d);
    for (const p of PEERS[i]) this.cand[p] &= b;
  }
  // For hints: set `trace = []` to record every elimination as [cell, removedBits];
  // each technique also leaves a description of what it found in `info`.
  elim(i, bits) {
    if (this.g[i] || !(this.cand[i] & bits)) return false;
    if (this.trace) this.trace.push([i, this.cand[i] & bits]);
    this.cand[i] &= ~bits;
    return true;
  }

  nakedSingle() {
    for (let i = 0; i < 81; i++) {
      if (!this.g[i] && popcount(this.cand[i]) === 1) {
        return { tech: 'naked single', cell: i, digit: lowDigit(this.cand[i]) };
      }
    }
    return null;
  }
  hiddenSingle() {
    for (let u = 0; u < 27; u++) {
      for (let d = 1; d <= 9; d++) {
        const b = 1 << d;
        let where = -1, n = 0;
        for (const i of UNITS[u]) if (this.cand[i] & b) { where = i; n++; if (n > 1) break; }
        if (n === 1) return { tech: 'hidden single', cell: where, digit: d, unit: u };
      }
    }
    return null;
  }
  lockedCandidates() {
    let changed = false;
    // pointing: box -> line
    for (let bx = 0; bx < 9; bx++) {
      const unit = UNITS[18 + bx];
      for (let d = 1; d <= 9; d++) {
        const b = 1 << d;
        const cells = unit.filter((i) => this.cand[i] & b);
        if (cells.length < 2) continue;
        const r = ROW[cells[0]], c = COL[cells[0]];
        let line = -1;
        if (cells.every((i) => ROW[i] === r)) {
          line = r;
          for (const i of UNITS[r]) if (BOX[i] !== bx && this.elim(i, b)) changed = true;
        } else if (cells.every((i) => COL[i] === c)) {
          line = 9 + c;
          for (const i of UNITS[9 + c]) if (BOX[i] !== bx && this.elim(i, b)) changed = true;
        }
        if (changed) { this.info = { tech: 'pointing', d, cells, box: 18 + bx, line }; return true; }
      }
    }
    // claiming: line -> box
    for (let u = 0; u < 18; u++) {
      for (let d = 1; d <= 9; d++) {
        const b = 1 << d;
        const cells = UNITS[u].filter((i) => this.cand[i] & b);
        if (cells.length < 2) continue;
        const bx = BOX[cells[0]];
        if (cells.every((i) => BOX[i] === bx)) {
          for (const i of UNITS[18 + bx]) if (!UNITS[u].includes(i) && this.elim(i, b)) changed = true;
        }
        if (changed) { this.info = { tech: 'claiming', d, cells, box: 18 + bx, line: u }; return true; }
      }
    }
    return false;
  }
  nakedSubset(n) {
    for (let u = 0; u < 27; u++) {
      const empties = UNITS[u].filter((i) => !this.g[i]);
      const small = empties.filter((i) => { const c = popcount(this.cand[i]); return c >= 2 && c <= n; });
      if (small.length < n || empties.length <= n) continue;
      for (const set of combos(small, n)) {
        let union = 0;
        for (const i of set) union |= this.cand[i];
        if (popcount(union) !== n) continue;
        let changed = false;
        for (const i of empties) if (!set.includes(i) && this.elim(i, union)) changed = true;
        if (changed) { this.info = { tech: 'naked', n, cells: set, digits: union, unit: u }; return true; }
      }
    }
    return false;
  }
  hiddenSubset(n) {
    for (let u = 0; u < 27; u++) {
      const unit = UNITS[u];
      const digits = [];
      const pos = {};
      for (let d = 1; d <= 9; d++) {
        const b = 1 << d;
        const cells = unit.filter((i) => this.cand[i] & b);
        if (cells.length >= 2 && cells.length <= n) { digits.push(d); pos[d] = cells; }
      }
      if (digits.length < n) continue;
      for (const set of combos(digits, n)) {
        const cells = new Set();
        let keep = 0;
        for (const d of set) { keep |= 1 << d; for (const i of pos[d]) cells.add(i); }
        if (cells.size !== n) continue;
        let changed = false;
        for (const i of cells) {
          const extra = this.cand[i] & ~keep;
          if (extra && this.elim(i, extra)) changed = true;
        }
        if (changed) { this.info = { tech: 'hidden', n, cells: [...cells], digits: keep, unit: u }; return true; }
      }
    }
    return false;
  }
  fish(n) {
    for (let d = 1; d <= 9; d++) {
      const b = 1 << d;
      for (const byRow of [true, false]) {
        const bases = [];
        for (let k = 0; k < 9; k++) {
          const unit = UNITS[byRow ? k : 9 + k];
          let covers = 0, cnt = 0;
          for (const i of unit) if (this.cand[i] & b) { covers |= 1 << (byRow ? COL[i] : ROW[i]); cnt++; }
          if (cnt >= 2 && cnt <= n) bases.push({ k, covers });
        }
        if (bases.length < n) continue;
        for (const set of combos(bases, n)) {
          let cover = 0;
          for (const s of set) cover |= s.covers;
          if (popcount(cover) !== n) continue;
          const baseLines = set.map((s) => s.k);
          let changed = false;
          for (let x = 0; x < 9; x++) {
            if (!(cover & (1 << x))) continue;
            for (const i of UNITS[byRow ? 9 + x : x]) {
              const line = byRow ? ROW[i] : COL[i];
              if (!baseLines.includes(line) && this.elim(i, b)) changed = true;
            }
          }
          if (changed) {
            const bases = baseLines.map((k) => (byRow ? k : 9 + k));
            const cells = bases.flatMap((u) => UNITS[u].filter((i) => this.cand[i] & b));
            const covers = [];
            for (let x = 0; x < 9; x++) if (cover & (1 << x)) covers.push(byRow ? 9 + x : x);
            this.info = { tech: 'fish', n, d, bases, covers, cells };
            return true;
          }
        }
      }
    }
    return false;
  }
  xyWing() {
    for (let p = 0; p < 81; p++) {
      if (popcount(this.cand[p]) !== 2) continue;
      const pm = this.cand[p];
      const wings = PEERS[p].filter((i) => {
        const m = this.cand[i];
        return popcount(m) === 2 && m !== pm && popcount(m & pm) === 1;
      });
      for (let a = 0; a < wings.length; a++) {
        for (let b2 = a + 1; b2 < wings.length; b2++) {
          const w1 = wings[a], w2 = wings[b2];
          const m1 = this.cand[w1], m2 = this.cand[w2];
          const zm = m1 & m2 & ~pm;
          if (popcount(zm) !== 1) continue;
          if (((m1 | m2) & pm) !== pm) continue;
          let changed = false;
          for (const i of PEERS[w1]) if (i !== p && isPeer(i, w2) && this.elim(i, zm)) changed = true;
          if (changed) { this.info = { tech: 'xywing', pivot: p, wings: [w1, w2], d: lowDigit(zm) }; return true; }
        }
      }
    }
    return false;
  }
  xyzWing() {
    for (let p = 0; p < 81; p++) {
      if (popcount(this.cand[p]) !== 3) continue;
      const pm = this.cand[p];
      const wings = PEERS[p].filter((i) => popcount(this.cand[i]) === 2 && (this.cand[i] & pm) === this.cand[i]);
      for (let a = 0; a < wings.length; a++) {
        for (let b2 = a + 1; b2 < wings.length; b2++) {
          const w1 = wings[a], w2 = wings[b2];
          const zm = this.cand[w1] & this.cand[w2];
          if (popcount(zm) !== 1 || (this.cand[w1] | this.cand[w2]) !== pm) continue;
          let changed = false;
          for (const i of PEERS[p]) if (i !== w1 && i !== w2 && isPeer(i, w1) && isPeer(i, w2) && this.elim(i, zm)) changed = true;
          if (changed) { this.info = { tech: 'xyzwing', pivot: p, wings: [w1, w2], d: lowDigit(zm) }; return true; }
        }
      }
    }
    return false;
  }

  // One logical step. Returns level used or 0 if stuck.
  step() {
    const s = this.nakedSingle() || this.hiddenSingle();
    if (s) { this.place(s.cell, s.digit); return 1; }
    return this.stepElim();
  }
  // One elimination technique (no placing). Returns level used or 0 if none applies.
  stepElim() {
    if (this.lockedCandidates()) return 2;
    if (this.nakedSubset(2) || this.hiddenSubset(2) || this.nakedSubset(3) || this.hiddenSubset(3)) return 3;
    if (this.fish(2) || this.xyWing()) return 4;
    if (this.fish(3) || this.xyzWing() || this.nakedSubset(4) || this.hiddenSubset(4)) return 5;
    return 0;
  }
}

export function grade(puzzle) {
  const b = new LogicBoard(puzzle);
  let level = 1;
  let steps = 0;
  while (!b.solved()) {
    const l = b.step();
    if (!l) return { level: 6, steps };
    if (l > level) level = l;
    steps++;
  }
  return { level, steps };
}

// ---------- Difficulty targeting ----------
export const DIFFICULTIES = [
  { id: 'easy', name: 'Easy', min: 1, max: 1, clues: 40, mult: 1 },
  { id: 'medium', name: 'Medium', min: 1, max: 1, clues: 33, mult: 2 },
  { id: 'hard', name: 'Hard', min: 2, max: 3, clues: 28, mult: 3 },
  { id: 'expert', name: 'Expert', min: 3, max: 3, clues: 27, mult: 4 },
  { id: 'master', name: 'Master', min: 4, max: 5, clues: 26, mult: 5 },
  { id: 'extreme', name: 'Extreme', min: 6, max: 6, clues: 26, mult: 6 },
];
export const diffById = (id) => DIFFICULTIES.find((d) => d.id === id);

const countClues = (p) => p.reduce((n, v) => n + (v ? 1 : 0), 0);

export function generate(diffId, seed, maxTries = 400) {
  const diff = diffById(diffId);
  const rng = mulberry32(seed);
  let fallback = null;
  for (let t = 0; t < maxTries; t++) {
    const solution = generateSolution(rng);
    const puzzle = minimalPuzzle(solution, rng);
    const { level } = grade(puzzle);
    if (!fallback || Math.abs(level - diff.min) < Math.abs(fallback.level - diff.min)) {
      fallback = { puzzle, solution, level };
    }
    if (level < diff.min || level > diff.max) continue;
    // Add clues back toward target count without dropping below min level.
    if (diff.clues) {
      const empties = shuffle([...Array(81).keys()].filter((i) => !puzzle[i]), rng);
      for (const i of empties) {
        if (countClues(puzzle) >= diff.clues) break;
        puzzle[i] = solution[i];
        if (diff.min > 1 && grade(puzzle).level < diff.min) puzzle[i] = 0;
      }
    }
    return { puzzle, solution, level: grade(puzzle).level, diff: diffId, seed };
  }
  return { ...fallback, diff: diffId, seed };
}
