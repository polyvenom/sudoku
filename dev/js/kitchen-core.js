// Kitchen level design: pure logic shared by the game and the balance simulator (tools/kitchen-sim.mjs).

// Introduced in this order: the first ones are the easiest to tell apart at a glance,
// later ones share colours (taco/waffle/pie/burger/nachos) so higher levels need a sharper eye.
export const DISHES = ['popcorn', 'snocone', 'egg', 'apple', 'broccoli', 'mangosteen', 'cherry', 'taco', 'waffle', 'pie', 'burger', 'nachos'];
export const CUSTOMERS = ['chick', 'piglet', 'squid', 'crab', 'frog', 'yogafrog', 'caterpillar', 'croc', 'explorer', 'kitty', 'sloth'];
// Per-character scale so every critter reads as the same size (measured from each image's painted area).
export const CUSTOMER_SCALE = { chick: 0.9, piglet: 0.99, squid: 0.96, crab: 1.08, frog: 1.04, yogafrog: 0.84, caterpillar: 1.1, croc: 1.09, explorer: 1.06, kitty: 0.86, sloth: 1.0 };

// Tuned with tools/kitchen-sim.mjs: random tapping always loses; a thoughtful player wins
// ~100% to L10, ~85% at L13-17, ~75% beyond.
export function levelParams(L, tune = {}) {
  const maxOrder = Math.min(8, 3 + Math.floor(L / 3));
  return {
    types: Math.min(DISHES.length, 5 + L),            // L1: 6 dishes ... L7+: all 12
    customers: Math.min(52, 10 + 3 * L),
    minOrder: Math.min(maxOrder, 3 + Math.floor(L / 6)),
    maxOrder,
    chunkMin: 1,
    chunkMax: L <= 2 ? 4 : L <= 6 ? 3 : 2,             // shorter runs later = more digging
    capacity: Math.max(15, 17 - Math.floor(L / 5)),    // belt slots: L1 17 ... L10+ 15. Overfilling loses.
    loopSecs: Math.max(7.5, 11 - L * 0.2),             // seconds per lap
    noise: Math.min(5, 3 + L / 3),                     // how far food sits from when it's needed
    ...(typeof tune === 'function' ? tune(L) : tune),
  };
}

export function buildLevel(L, rng = Math.random, tune = {}) {
  const rand = (a, b) => a + Math.floor(rng() * (b - a + 1));
  const p = levelParams(L, tune);
  const kinds = DISHES.slice(0, p.types);
  const orders = [];
  for (let i = 0; i < p.customers; i++) {
    // avoid the same dish twice in a row so the table stays varied
    let type;
    do { type = kinds[Math.floor(rng() * kinds.length)]; } while (orders.length && type === orders[orders.length - 1].type && kinds.length > 1);
    orders.push({ type, count: rand(p.minOrder, p.maxOrder) });
  }
  // Split each order's food into chunks, ordered roughly by when it's needed (with noise),
  // then deal them into lanes so food for early customers sits near the top.
  const chunks = [];
  orders.forEach((o, idx) => {
    let n = o.count;
    while (n > 0) {
      const c = Math.min(n, rand(p.chunkMin, p.chunkMax));
      chunks.push({ type: o.type, c, t: idx + (rng() * 2 - 1) * p.noise });
      n -= c;
    }
  });
  chunks.sort((a, b) => a.t - b.t);
  const lanes = [[], [], [], [], []];
  for (const ch of chunks) {
    const order = lanes.map((l, i) => [l.length + rng() * 4, i]).sort((a, b) => a[0] - b[0]);
    const lane = lanes[order[rand(0, 1)][1]];
    for (let k = 0; k < ch.c; k++) lane.push(ch.type);
  }
  return { p, orders, lanes };
}
