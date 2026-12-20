// Kitchen 2 level design: pure logic shared by the game (js/kitchen2.js) and the simulator (tools/kitchen2-sim.mjs).
//
// Levels never run out. Five venues rotate forever, five levels each (4 shifts + 1 boss shift):
//   L1-5 Parking lot, L6-10 Park, L11-15 School, L16-20 Cafe, L21-25 Restaurant, L26 Parking lot again ...
// One full rotation = a season. Each season starts a little harder than the last, menus grow
// (lookalike dishes join from season 2) and more twists stack, so level 60 is not level 16.
// Customers have patience: a customer who waits too long walks out (a strike) and the next one
// in line takes over the order. Too many strikes loses the level; fewer strikes = more stars.

// Food ids: plain names = 32 px dishes (Ghostpixxells pack), 'p-' = 16 px foods (lookalikes). Both CC0.
export const VENUES = [
  {
    id: 'lot', name: 'Parking Lot', title: 'Food truck day', floor: 'asphalt', boss: { face: 'courier_m_a', name: 'Delivery rush' },
    menu: ['burger', 'hotdog', 'frenchfries', 'taco', 'popcorn', 'burrito', 'nacho', 'potatochips', 'hotdog_sauce', 'sandwich'],
    extra: ['p-burger', 'p-hotdog', 'p-taco', 'p-french_fries', 'p-popcorn', 'p-burrito', 'p-churro', 'p-pretzel', 'p-onionrings', 'p-corn'],
    crowd: ['office_m_a', 'office_m_b', 'office_f_a', 'office_f_b', 'casual_m_a', 'casual_m_b', 'casual_f_c', 'courier_m_b', 'courier_m_c', 'guard_m_a', 'stocker_m_a', 'cashier_f_a'],
    decor: [['tc', 'awning'], ['bl', 'cone'], ['cr', 'griddle'], ['br', 'tree_planter'], ['cl', 'fryer'], ['tl', 'floodlight'], ['tr', 'ev_charger']],
  },
  {
    id: 'park', name: 'City Park', title: 'Picnic stand', floor: 'grass', boss: { face: 'elder_f_a', name: 'Family picnic' },
    menu: ['sandwich', 'icecream', 'cookies', 'waffle', 'giantgummybear', 'eggsalad', 'gingerbreadman', 'jelly', 'popcorn', 'strawberrycake'],
    extra: ['p-sandwich', 'p-icecream_vanilla', 'p-cookie', 'p-waffle', 'p-icecream_chocolate', 'p-icecream_mint', 'p-gingerbread_man', 'p-jello', 'p-watermelon_slice', 'p-popsicle'],
    crowd: ['casual_m_a', 'casual_m_c', 'casual_f_a', 'casual_f_b', 'child_m_a', 'child_m_b', 'child_f_a', 'child_f_b', 'elder_m_a', 'elder_m_b', 'elder_f_b', 'teen_m_a', 'teen_f_a'],
    decor: [['tc', 'lamp_park'], ['bl', 'flower_bed_round'], ['cr', 'bread_basket'], ['br', 'bin_wood'], ['cl', 'snack_bowls'], ['tl', 'tree_cherry'], ['tr', 'tree_birch']],
  },
  {
    id: 'school', name: 'School', title: 'Cafeteria contract', floor: 'cafeteria', boss: { face: 'office_m_c', name: 'The principal' },
    menu: ['pizza', 'macncheese', 'frenchfries', 'spaghetti', 'cookies', 'meatball', 'sandwich', 'pudding', 'hotdog', 'potatochips'],
    extra: ['p-pizza_cheese_slice', 'p-macaroni', 'p-french_fries', 'p-pizza_pepperoni_slice', 'p-cookie', 'p-chicken_nuggets', 'p-sandwich', 'p-flan', 'p-pizza_vegetable_slice', 'p-fish_sticks'],
    crowd: ['child_m_a', 'child_m_b', 'child_f_a', 'child_f_b', 'teen_m_a', 'teen_m_b', 'teen_f_a', 'teen_f_b', 'office_f_c', 'office_m_b', 'cleaner_f_a'],
    decor: [['tc', 'menu_board_school'], ['bl', 'milk_crate'], ['cr', 'food_warmer'], ['br', 'recycling'], ['cl', 'tray_stack'], ['tl', 'school_plant'], ['tr', 'school_clock']],
  },
  {
    id: 'cafe', name: 'Corner Cafe', title: 'Your own cafe', floor: 'cafe', boss: { face: 'promoter_f_a', name: 'Food blogger' },
    menu: ['donut', 'bagel', 'cheesecake', 'pancakes', 'chocolatecake', 'eggtart', 'strawberrycake', 'lemonpie', 'apple_pie', 'cookies'],
    extra: ['p-doughnut_chocolate', 'p-bagel', 'p-cake_slice_plain', 'p-pancakes', 'p-cake_slice_chocolate', 'p-doughnut_pink', 'p-cupcake_vanilla', 'p-muffin_plain', 'p-croissant', 'p-cupcake_chocolate'],
    crowd: ['office_f_a', 'office_f_b', 'office_f_c', 'office_m_c', 'casual_f_a', 'casual_f_b', 'casual_f_c', 'elder_f_a', 'elder_m_b', 'teen_f_b', 'promoter_f_b', 'baker_f_b'],
    decor: [['tc', 'hanging_plant'], ['bl', 'menu_easel'], ['cr', 'espresso'], ['br', 'lamp_rattan'], ['cl', 'cake_case'], ['tl', 'string_lights'], ['tr', 'takeaway_cups']],
  },
  {
    id: 'restaurant', name: 'Restaurant', title: 'Fine dining', floor: 'wood', boss: { face: 'manager_m_a', name: 'The critic' },
    menu: ['steak', 'salmon', 'ramen', 'roastedchicken', 'sushi', 'spaghetti', 'curry', 'dumplings', 'garlicbread', 'omlet'],
    extra: ['p-steak_grilled', 'p-fish_fillet', 'p-soup_miso', 'p-chicken_drumstick_cooked', 'p-sushi_roll', 'p-sushi_nigiri', 'p-dumpling', 'p-unagi', 'p-shrimp_fried', 'p-sushi_inari'],
    crowd: ['office_m_a', 'office_m_c', 'office_f_a', 'office_f_c', 'elder_m_a', 'elder_f_a', 'elder_f_b', 'manager_m_b', 'promoter_f_b', 'bartender_m_a', 'casual_m_b'],
    decor: [['tc', 'glass_rack'], ['bl', 'host_stand'], ['cr', 'pizza_oven'], ['br', 'coat_stand'], ['cl', 'pans'], ['tl', 'wine_rack'], ['tr', 'candle']],
  },
];
export const CHEF = 'chef_m_a';
export const LEVELS_PER_VENUE = 5;
export const SEASON_LEN = VENUES.length * LEVELS_PER_VENUE;

// Twists: one is announced on the level card; several can stack in later seasons.
export const TWISTS = {
  rush: { name: 'Lunch rush', icon: '⏩', text: 'The belt runs faster.' },
  groups: { name: 'Big groups', icon: '👨‍👩‍👧', text: 'Fewer customers, bigger orders.' },
  tight: { name: 'Small counter', icon: '📦', text: 'The belt holds fewer dishes.' },
  hurry: { name: 'In a hurry', icon: '⏱️', text: 'Customers have less patience.' },
  lookalike: { name: 'Lookalikes', icon: '🔍', text: 'Some dishes look very alike.' },
};
const TWIST_IDS = Object.keys(TWISTS);

export function levelInfo(L) {
  const i = Math.max(0, L - 1);
  const venue = Math.floor(i / LEVELS_PER_VENUE) % VENUES.length;
  return { season: Math.floor(i / SEASON_LEN) + 1, venue, V: VENUES[venue], shift: (i % LEVELS_PER_VENUE) + 1, boss: i % LEVELS_PER_VENUE === LEVELS_PER_VENUE - 1 };
}

// Small deterministic hash so a level's twists are fixed (shown before playing, same on every device).
function hash(n) { let x = (n * 2654435761) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; return x >>> 0; }

export function twistsFor(L) {
  const { season, shift, boss } = levelInfo(L);
  let n;
  if (season === 1) n = shift <= 2 ? 0 : 1;
  else if (season === 2) n = boss ? 2 : 1;
  else n = boss ? 2 : shift === 1 ? 1 : 1 + (hash(L) % 2);
  const out = [];
  let h = hash(L * 7 + 3);
  while (out.length < n) {
    const t = TWIST_IDS[h % TWIST_IDS.length];
    if (!out.includes(t)) out.push(t);
    h = hash(h + 1);
  }
  return out;
}

// Difficulty: a sawtooth. Easier at the start of each venue, peak at the boss, and every season
// starts a step higher. `k` is on the same scale as Kitchen 1's level number, capped at 11.5 (patience
// makes every level harder than Kitchen 1's); past that, variety (twists, lookalikes, menus) keeps changing.
export function levelParams(L, tune = {}) {
  const { season, venue, shift, boss, V } = levelInfo(L);
  const k = Math.min(11.5, 2 + (season - 1) * 3.5 + venue * 1.1 + (shift - 1) * 0.5);
  const twists = twistsFor(L);
  const maxOrder = Math.min(8, 3 + Math.floor(k / 3));
  let extras = Math.min(V.extra.length, Math.max(0, season - 1) * 2);
  if (twists.includes('lookalike')) extras = Math.min(V.extra.length, extras + 2);
  const base = Math.min(V.menu.length, 4 + Math.floor(k / 2));
  const p = {
    k, season, venue, shift, boss, twists,
    base, extras, types: Math.min(12, base + extras),
    customers: Math.min(34, 8 + Math.round(1.6 * k)) + (boss ? 4 : 0),
    minOrder: Math.min(maxOrder, 3 + Math.floor(k / 6)),
    maxOrder,
    chunkMin: 1,
    chunkMax: k <= 2 ? 4 : k <= 6 ? 3 : 2,
    capacity: Math.max(15, 17 - Math.floor(k / 5)),
    loopSecs: Math.max(7.5, 11 - k * 0.2),
    noise: Math.min(5, 3 + k / 3),
    patience: 1,               // multiplier on patienceFor()
    strikes: 3,                // walk-outs that lose the level
  };
  if (twists.includes('rush')) { p.loopSecs = Math.max(6.5, p.loopSecs * 0.85); p.patience *= 0.9; }
  if (twists.includes('groups')) { p.maxOrder = Math.min(9, p.maxOrder + 2); p.minOrder = Math.min(p.maxOrder, p.minOrder + 1); p.customers = Math.round(p.customers * 0.75); }
  if (twists.includes('tight')) p.capacity = Math.max(13, p.capacity - 2);
  if (twists.includes('hurry')) p.patience *= 0.85;
  return { ...p, ...(typeof tune === 'function' ? tune(L, p) : tune) };
}

// Seconds a customer will wait for an order of `count` dishes (tuned with tools/kitchen2-sim.mjs).
export const PATIENCE = { base: 10, perDish: 1.4, perLap: 1.3 };
export function patienceFor(count, p, P = PATIENCE) {
  return (P.base + count * P.perDish * (p.loopSecs / 8) + P.perLap * p.loopSecs) * p.patience;
}

// Stars from walk-outs. 0 stars = lost.
export function starsFor(walkouts, p) {
  if (walkouts >= p.strikes) return 0;
  return Math.max(1, 3 - walkouts);
}

// The dishes in play: the venue's base menu, plus lookalikes (16 px versions) in later seasons.
export function dishesFor(p) {
  const V = VENUES[p.venue];
  return [...V.menu.slice(0, p.base), ...V.extra.slice(0, p.extras)].slice(0, p.types);
}

export function buildLevel(L, rng = Math.random, tune = {}) {
  const rand = (a, b) => a + Math.floor(rng() * (b - a + 1));
  const p = levelParams(L, tune);
  const kinds = dishesFor(p);
  const orders = [];
  for (let i = 0; i < p.customers; i++) {
    let type;
    do { type = kinds[Math.floor(rng() * kinds.length)]; } while (orders.length && type === orders[orders.length - 1].type && kinds.length > 1);
    orders.push({ type, count: rand(p.minOrder, p.maxOrder) });
  }
  if (p.boss) {
    // The boss turns up about two-thirds in with one big order.
    const at = Math.round(p.customers * 0.65);
    const type = kinds[Math.floor(rng() * kinds.length)];
    orders.splice(at, 0, { type, count: Math.min(16, 10 + Math.floor(p.k / 2)), boss: true });
  }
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
  return { p, orders, lanes, kinds };
}

// Every image the game may use, for the asset build and the preloader.
export function allDishes() { return [...new Set(VENUES.flatMap((v) => [...v.menu, ...v.extra]))]; }
export function allFaces() { return [...new Set([CHEF, ...VENUES.flatMap((v) => [...v.crowd, v.boss.face])])]; }
export function allDecor() { return [...new Set(VENUES.flatMap((v) => v.decor.map((d) => d[1])))]; }
