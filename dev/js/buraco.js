// Buraco: screens, touch and bot pacing. All rules live in buraco-core.js. Texts in Portuguese (for Thais).
// Everything runs on the phone; the match is saved after every move (key 'buraco'), log events are br_*.
import * as B from './buraco-core.js';
import * as diag from './diag.js';

const $ = (id) => document.getElementById(id);
const BOT_MS = 850;
const NAMES = { 4: ['Você', 'Caio', 'Bia', 'Léo'], 2: ['Você', 'Caio'] };
const fmt = (n) => n.toLocaleString('pt-BR');

let deps = null;
let data = null;      // { opts, sort, match, stats, updatedAt }
let M = null;         // = data.match
let sel = new Set();  // selected cards in the hand
let fresh = new Set();// cards to highlight (just drawn / just played)
let msg = '';
let timer = 0;
let open = false;     // the table is on screen

function loadData() {
  let d = {};
  try { d = JSON.parse(localStorage.getItem(deps.keyFor('buraco')) || '{}') || {}; } catch { /* start clean */ }
  return { match: null, sort: 'suit', ...d, opts: { ...B.DEFAULT_OPTS, ...d.opts }, stats: { played: 0, won: 0, ...d.stats } };
}
function save() {
  data.match = M;
  data.updatedAt = Date.now();
  try { localStorage.setItem(deps.keyFor('buraco'), JSON.stringify(data)); deps.markDirty(); } catch (e) { console.warn(e); }
}
const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
const names = () => NAMES[M.opts.players];
const mine = () => M.turn === 0 && M.phase !== 'end';

// ---------- cards ----------
const red = (c) => (c >= 104 ? ' jk' : B.suit(c) % 2 ? ' red' : '');
const T = '\uFE0E'; // iOS: draw the suits as text, not as emoji
const spoken = (c) => (c >= 104 ? 'curingão' : B.label(c) + T);
function face(c, cls = '', attrs = '') {
  const j = c >= 104;
  return `<span class="bcard${red(c)}${cls}" ${attrs}><b>${j ? '★' : B.RANKS[B.rank(c)]}</b><i>${j ? '' : B.SUITS[B.suit(c)] + T}</i><u>${j ? '★' : B.SUITS[B.suit(c)] + T}</u></span>`;
}
const back = (cls = '') => `<span class="bcard bback${cls}"></span>`;
const strip = (cards) => `<span class="b-strip">${cards.map((c) => face(c, ' sm')).join('')}</span>`;

// ---------- menu ----------
const OPTS = [
  ['sets', 'Trincas', 'Permite jogos com cartas do mesmo valor (9-9-9)'],
  ['jokers', 'Curingões', 'Joga com os 4 curingões (★), além dos 2'],
  ['cleanOut', 'Bater só com canastra limpa', 'Desligado: canastra suja também serve'],
];
const inMatch = () => !!(M && !M.over);
export function showMenu() {
  stop();
  document.body.classList.remove('in-game');
  $('b-menu').classList.remove('hidden');
  $('b-play').classList.add('hidden');
  const o = data.opts, s = data.stats;
  $('bm-body').innerHTML = `
    <div class="bm-fan">${[0, 25, 37, 50].map((c) => face(c, ' lg')).join('')}</div>
    <p class="bm-sub">Buraco ${o.open ? 'aberto' : 'fechado'} até ${fmt(B.TARGET)} pontos</p>
    ${inMatch() ? `<button class="btn btn-primary" data-b="resume">Continuar<small>${M.opts.players === 4 ? 'Em dupla' : 'Mano a mano'} · ${M.opts.open ? 'Aberto' : 'Fechado'} · Nós ${fmt(M.scores[0])} × ${fmt(M.scores[1])} Eles</small></button>` : ''}
    <button class="btn ${inMatch() ? 'btn-secondary' : 'btn-primary'}" data-b="new">Nova partida</button>
    <div class="bm-players">${[[4, 'Em dupla', 'Você e Bia'], [2, 'Mano a mano', 'Você contra Caio']].map(([n, t, d]) => `<button data-bplayers="${n}" class="${o.players === n ? 'on' : ''}"><b>${t}</b><small>${d}</small></button>`).join('')}</div>
    <div class="bm-players">${[['', 'Fechado', 'Só a carta de cima do lixo'], ['1', 'Aberto', 'Lixo todo à vista']].map(([v, t, d]) => `<button data-bmode="${v}" aria-pressed="${!!v === !!o.open}" class="${!!v === !!o.open ? 'on' : ''}"><b>${t}</b><small>${d}</small></button>`).join('')}</div>
    <div class="settings-list">${OPTS.map(([k, t, d]) => `<div class="setting" data-bopt="${k}" role="switch" aria-checked="${o[k]}"><div>${t}<div class="desc">${d}</div></div><div class="toggle${o[k] ? ' on' : ''}"></div></div>`).join('')}</div>
    ${inMatch() ? '<p class="bm-note">As mudanças valem na próxima partida.</p>' : ''}
    <button class="btn btn-ghost" data-b="rules">Como jogar</button>
    ${s.played ? `<p class="bm-note">${s.won} ${s.won === 1 ? 'vitória' : 'vitórias'} em ${s.played} ${s.played === 1 ? 'partida' : 'partidas'}</p>` : ''}`;
}
function rules() {
  const o = data.opts;
  $('sheet-buraco').innerHTML = `<div class="sheet-handle"></div><h2>Como jogar</h2><div class="b-rules">
    <p><b>Objetivo.</b> Fazer canastras (7 cartas ou mais) e chegar a ${fmt(B.TARGET)} pontos.</p>
    <p><b>Sua vez.</b> Compre do monte ou do lixo, baixe jogos se quiser e descarte uma carta.</p>
    ${o.open ? '<p><b>Lixo aberto.</b> Todas as cartas do lixo ficam à vista. Na sua vez, você pode pegar o lixo inteiro sem precisar usar nenhuma carta na hora. Se ele tiver só uma carta, você não pode descartar essa mesma carta na mesma vez.</p>' : `<p><b>Lixo fechado.</b> Só a carta de cima aparece. Para pegar o lixo, ela precisa entrar na hora em um jogo da mesa ou em um jogo novo com pelo menos duas cartas da sua mão. O resto vai para a mão. Se a carta de cima for um curinga, só serve para jogo novo.</p>`}
    <p><b>Jogos.</b> Sequências do mesmo naipe${o.sets ? ' e trincas (cartas do mesmo valor)' : '; trincas estão desligadas'}. No máximo um curinga por jogo: o 2${o.jokers ? ' ou o ★' : ''}. O 2 do próprio naipe, no lugar dele, não suja.</p>
    <p><b>Morto.</b> Quem ficar sem cartas primeiro na dupla pega o morto.</p>
    <p><b>Bater.</b> Precisa ter pego o morto e ter uma canastra${o.cleanOut ? ' limpa' : ''}.</p>
    <table><tr><td>Canastra suja</td><td>100</td></tr><tr><td>Canastra limpa</td><td>200</td></tr><tr><td>Canastra de 13 cartas (limpa)</td><td>500</td></tr><tr><td>Canastra de Ás a Ás (limpa)</td><td>1.000</td></tr><tr><td>Bater</td><td>100</td></tr><tr><td>Não pegar o morto</td><td>−100</td></tr></table>
    <table>${o.jokers ? '<tr><td>★</td><td>20</td></tr>' : ''}<tr><td>Ás</td><td>15</td></tr><tr><td>2 e do 8 ao K</td><td>10</td></tr><tr><td>Do 3 ao 7</td><td>5</td></tr></table>
    <p>As cartas que sobram na mão são descontadas.</p></div><button class="btn btn-primary" data-b="close">Fechar</button>`;
  showSheet();
}
function showSheet() { deps.closeOverlays(); $('backdrop').classList.remove('hidden'); $('sheet-buraco').classList.remove('hidden'); $('sheet-buraco').scrollTop = 0; }

// ---------- table ----------
function newGame() {
  M = B.newMatch(data.opts, newSeed());
  save();
  diag.log('br_start', { opts: M.opts, seed: M.seed });
  enter();
}
function enter() {
  deps.closeOverlays();
  document.body.classList.add('in-game');
  $('b-menu').classList.add('hidden');
  $('b-play').classList.remove('hidden');
  open = true;
  sel.clear(); fresh.clear();
  msg = '';
  render();
  next();
}
function stop() { clearTimeout(timer); timer = 0; open = false; }

function next() { // whoever is up: wait for the player, or schedule the next bot move
  clearTimeout(timer);
  if (!open) return;
  if (M.phase === 'end') { timer = setTimeout(showResult, 700); return; }
  if (M.turn !== 0) timer = setTimeout(botMove, BOT_MS);
}
function botMove() {
  if (!open || M.phase === 'end' || M.turn === 0) return;
  const ev = B.botStep(M);
  if (!ev) { diag.log('br_stuck', { match: M }); return; }
  after(ev);
}
function after(ev) {
  if (!ev) return;
  sel.clear();
  fresh = new Set(ev.p === 0 && ev.k === 'draw' ? ev.cards : ev.k === 'lixo' ? [...ev.used, ...(ev.p === 0 ? ev.cards : [])] : ev.used || []);
  if (ev.p === 0 && ev.morto) M.hands[0].forEach((c) => fresh.add(c));
  msg = describe(ev);
  save();
  if (ev.k === 'discard' && ev.p === 0) fresh.clear();
  if (ev.morto || ev.canastra) deps.haptic();
  render();
  next();
}
function describe(ev) {
  const you = ev.p === 0, who = you ? 'Você' : names()[ev.p];
  const list = (cs) => cs.map(spoken).join(' ');
  let s = '';
  if (ev.k === 'draw') s = you ? `Você comprou ${spoken(ev.cards[0])}` : `${who} comprou do monte`;
  if (ev.k === 'lixo') s = M.opts.open ? `${who} pegou o lixo (${ev.cards.length} ${ev.cards.length === 1 ? 'carta' : 'cartas'})` : `${who} pegou o lixo com ${spoken(ev.top)}`;
  if (ev.k === 'meld') s = `${who} baixou ${list(ev.used)}`;
  if (ev.k === 'add') s = `${who} encaixou ${list(ev.used)}`;
  if (ev.k === 'discard') s = `${who} descartou ${list(ev.cards)}`;
  if (ev.canastra) s += ev.canastra === 100 ? ' · canastra suja!' : ' · canastra limpa!';
  if (ev.morto) s += ' · pegou o morto!';
  if (ev.out) s += ' · bateu!';
  if (ev.refill) s += ' · o morto virou monte';
  return s;
}

const sorted = () => {
  const h = [...M.hands[0]];
  const r = (c) => (B.rank(c) === 1 ? 14 : B.rank(c));
  const w = (c) => (c >= 104 ? 2 : B.isWild(c) ? 1 : 0);
  // suits alternate black / red; wild cards at the end
  if (data.sort === 'suit') return h.sort((a, b) => w(a) - w(b) || B.suit(a) - B.suit(b) || r(a) - r(b) || a - b);
  return h.sort((a, b) => w(a) - w(b) || r(a) - r(b) || B.suit(a) - B.suit(b) || a - b);
};

function meldHtml(x, i, own) {
  const n = x.cards.length, bonus = B.canastra(x);
  const ids = [...sel];
  const can = own && mine() && (M.phase === 'play' ? ids.length && !B.whyNot(M, i, ids) : !ids.length && !B.whyNotLixo(M, i, []));
  const badge = bonus ? `<em class="${x.clean ? 'limpa' : 'suja'}">${bonus > 200 ? fmt(bonus) : x.clean ? 'Limpa' : 'Suja'}</em>` : `<em>${n}</em>`;
  return `<button class="b-meld${can ? ' can' : ''}${bonus ? (x.clean ? ' cl' : ' cs') : ''}" data-meld="${own ? i : ''}" aria-label="${x.cards.map(spoken).join(' ')}">${x.cards.map((c) => face(c, ` sm${fresh.has(c) ? ' new' : ''}`)).join('')}${badge}</button>`;
}
const tablePts = (t) => M.melds[t].reduce((s, x) => s + B.sum(x.cards) + B.canastra(x), 0);

function render() {
  const n = M.opts.players, my = mine();
  $('b-score').innerHTML = `<span><small>Nós</small><b>${fmt(M.scores[0])}</b></span><span><small>Eles</small><b>${fmt(M.scores[1])}</b></span>`;
  $('b-players').innerHTML = names().map((nm, p) => `<div class="b-pl t${p % 2}${M.turn === p && M.phase !== 'end' ? ' on' : ''}"><span>${nm}</span><b>${M.hands[p].length}</b></div>`).join('');
  for (const [t, id, nm] of [[1, 'b-them', 'Eles'], [0, 'b-us', 'Nós']]) {
    $(`${id}-t`).innerHTML = `<b>${nm}</b><span>${fmt(tablePts(t))} na mesa</span><span class="${M.took[t] ? 'ok' : ''}">${M.took[t] ? '✓ pegou o morto' : 'sem morto'}</span>`;
    $(id).innerHTML = M.melds[t].map((x, i) => meldHtml(x, i, t === 0)).join('') || '<span class="b-empty">Nenhum jogo ainda</span>';
    const nw = $(id).querySelector('.new');
    if (nw) { const el = nw.closest('.b-meld'); const box = $(id); if (el.offsetTop + el.offsetHeight > box.scrollTop + box.clientHeight || el.offsetTop < box.scrollTop) box.scrollTop = el.offsetTop - 4; }
  }
  const top = M.lixo[M.lixo.length - 1];
  const drawing = my && M.phase === 'draw';
  $('b-center').innerHTML = `
    <button class="b-pile${drawing ? ' can' : ''}" id="b-stock" aria-label="Monte">${back()}<small>Monte · ${M.stock.length}</small></button>
    <button class="b-pile${drawing && M.lixo.length ? ' can' : ''}" id="b-lixo" aria-label="Lixo">${top === undefined ? '<span class="bcard bnone"></span>' : face(top, M.lixo.length > 1 ? ' stack' : '')}<small>Lixo · ${M.lixo.length}</small></button>
    <div class="b-pile b-mortos">${M.mortos.length ? M.mortos.map((_, i) => back(i ? ' off' : '')).join('') : '<span class="bcard bnone"></span>'}<small>Mortos · ${M.mortos.length}</small></div>${M.opts.open ? lixoRow(drawing) : ''}`;
  $('b-msg').innerHTML = `<span>${msg || '&nbsp;'}</span><b>${hint()}</b>`;
  const ids = [...sel];
  $('b-sort').textContent = data.sort === 'suit' ? 'Naipe ⇄' : 'Valor ⇄';
  $('b-meld').classList.toggle('on', my && M.phase === 'play' && ids.length >= 3 && !B.whyNot(M, null, ids));
  $('b-discard').classList.toggle('on', my && ids.length === 1 && B.canDiscard(M));
  renderHand();
  $('b-play').dataset.n = n;
}
function lixoRow(drawing) { // aberto: every card of the lixo, oldest first
  const n = M.lixo.length, W = $('b-center').clientWidth - 16, cw = 31;
  const step = n > 1 ? Math.min(cw + 3, (W - cw) / (n - 1)) : 0;
  return `<button class="b-open${drawing && n ? ' can' : ''}" id="b-open" aria-label="Cartas do lixo: ${M.lixo.map(spoken).join(' ')}"><span style="width:${n ? cw + step * (n - 1) : 0}px">${M.lixo.map((c, i) => face(c, ' sm', `style="left:${(i * step).toFixed(1)}px"`)).join('')}</span></button>`;
}
function hint() {
  if (M.phase === 'end') return 'Fim da mão';
  if (M.turn !== 0) return `Vez de ${names()[M.turn]}`;
  if (M.phase === 'draw') return 'Sua vez: compre do monte ou do lixo';
  if (!sel.size) return 'Escolha cartas para baixar ou descartar';
  return sel.size === 1 ? 'Descarte ou encaixe em um jogo' : 'Baixe ou encaixe em um jogo';
}
function renderHand() {
  const hand = sorted(), box = $('b-hand');
  const W = box.clientWidth - 12;
  const rows = Math.min(3, Math.ceil(hand.length / 12)) || 1;
  const per = Math.ceil(hand.length / rows);
  const cw = 50;
  const step = Math.min(cw + 4, per > 1 ? (W - cw) / (per - 1) : cw);
  box.dataset.rows = rows;
  const out = [];
  for (let r = 0; r < rows; r++) {
    const cards = hand.slice(r * per, (r + 1) * per);
    const w = cw + step * (cards.length - 1);
    out.push(`<div class="b-row" style="width:${w}px">${cards.map((c, i) => face(c, `${sel.has(c) ? ' sel' : ''}${fresh.has(c) ? ' new' : ''}`, `data-card="${c}" role="button" aria-label="${spoken(c)}" style="left:${(i * step).toFixed(1)}px"`)).join('')}</div>`);
  }
  box.innerHTML = out.join('');
}

// ---------- player's moves ----------
const WHY = {
  empty: () => (M.took[0] ? `Para bater falta uma canastra${M.opts.cleanOut ? ' limpa' : ''}. Fique com pelo menos 2 cartas.` : 'Não há mais morto. Fique com pelo menos 2 cartas.'),
  meld: () => 'Essas cartas não formam um jogo',
  wild: () => 'Curinga do lixo só serve para jogo novo',
  held: () => 'Era a única carta do lixo: descarte outra',
  phase: () => (M.turn !== 0 ? 'Espere a sua vez' : 'Primeiro compre do monte ou do lixo'),
};
const say = (why) => deps.toast((WHY[why] || WHY.meld)(), 2400);

function tapStock() {
  if (!mine()) return;
  if (M.phase !== 'draw') { deps.toast('Você já comprou. Agora descarte.'); return; }
  after(B.draw(M));
}
function tapLixo() {
  if (!mine()) return;
  if (M.phase === 'play') { if (sel.size === 1) doDiscard(); else deps.toast('Escolha uma carta para descartar'); return; }
  if (!M.lixo.length) { deps.toast('O lixo está vazio'); return; }
  const ids = [...sel];
  if (ids.length && !M.opts.open) {
    const why = B.whyNotLixo(M, null, ids);
    if (why) say(why); else after(B.takeLixo(M, null, ids));
    return;
  }
  const opts = B.lixoOptions(M);
  if (!opts.length) { deps.toast(`Você não tem jogo para o ${spoken(M.lixo[M.lixo.length - 1])}`, 2400); return; }
  picker = opts;
  if (M.opts.open) {
    const n = M.lixo.length;
    $('sheet-buraco').innerHTML = `<div class="sheet-handle"></div><h2>Pegar o lixo?</h2>
      <p class="sheet-sub">${n === 1 ? 'Esta carta vai para a sua mão.' : `As ${n} cartas vão para a sua mão.`}</p>
      <div class="b-all">${M.lixo.map((c) => face(c, ' sm')).join('')}</div>
      <button class="btn btn-primary" data-lixo="0">Pegar o lixo</button><button class="btn btn-ghost" data-b="close">Cancelar</button>`;
    showSheet();
    return;
  }
  $('sheet-buraco').innerHTML = `<div class="sheet-handle"></div><h2>Pegar o lixo (${M.lixo.length} ${M.lixo.length === 1 ? 'carta' : 'cartas'})</h2>
    <p class="sheet-sub">Onde entra ${spoken(M.lixo[M.lixo.length - 1])}?</p>
    <div class="b-opts">${opts.map((o, i) => `<button data-lixo="${i}"><small>${o.idx === null ? 'Jogo novo' : 'Encaixar na mesa'}${o.meld.clean ? '' : ' · com curinga'}</small>${strip(o.meld.cards)}</button>`).join('')}</div>
    <button class="btn btn-ghost" data-b="close">Cancelar</button>`;
  showSheet();
}
let picker = [];
function tapMeld(i) {
  if (!mine()) return;
  if (M.phase === 'draw') {
    if (sel.size || !M.lixo.length) { say('phase'); return; }
    const why = B.whyNotLixo(M, i, []);
    if (why) say('phase'); else tapLixo();
    return;
  }
  if (!sel.size) { deps.toast('Escolha as cartas da mão primeiro'); return; }
  const why = B.whyNot(M, i, [...sel]);
  if (why) say(why); else after(B.meld(M, i, [...sel]));
}
function doMeld() {
  if (!mine() || M.phase !== 'play') { say('phase'); return; }
  if (sel.size < 3) { deps.toast('Escolha 3 cartas ou mais'); return; }
  const why = B.whyNot(M, null, [...sel]);
  if (why) say(why); else after(B.meld(M, null, [...sel]));
}
function doDiscard() {
  if (!mine() || M.phase !== 'play') { say('phase'); return; }
  if (sel.size !== 1) { deps.toast('Escolha uma carta para descartar'); return; }
  if (!B.canDiscard(M)) { say('empty'); return; }
  if (sel.has(M.held)) { say('held'); return; }
  after(B.discard(M, [...sel][0]));
}

// ---------- end of a hand / match ----------
function showResult() {
  if (!open || M.phase !== 'end') return;
  const { out, teams } = M.result;
  const won = M.scores[0] > M.scores[1];
  const row = (t, k) => (teams[0][k] || teams[1][k] ? `<tr><td>${t}</td><td>${fmt(teams[0][k])}</td><td>${fmt(teams[1][k])}</td></tr>` : '');
  const how = out === null ? 'O monte acabou.' : out === 0 ? 'Você bateu!' : `${names()[out]} bateu.`;
  $('modal-buraco').innerHTML = `<div class="win-burst">${M.over ? (won ? '🏆' : '🃏') : teams[0].total >= teams[1].total ? '🎉' : '🃏'}</div>
    <h2>${M.over ? (won ? 'Vitória!' : 'Eles venceram') : 'Fim da mão'}</h2><p class="modal-sub">${how}</p>
    <table class="b-res"><tr><th></th><th>Nós</th><th>Eles</th></tr>
    ${row('Cartas na mesa', 'cards')}${row('Canastras', 'canastras')}${row('Batida', 'out')}${row('Cartas na mão', 'hand')}${row('Sem morto', 'morto')}
    <tr class="tot"><td>Nesta mão</td><td>${fmt(teams[0].total)}</td><td>${fmt(teams[1].total)}</td></tr>
    <tr class="tot"><td>Placar</td><td>${fmt(M.scores[0])}</td><td>${fmt(M.scores[1])}</td></tr></table>
    <button class="btn btn-primary" data-b="${M.over ? 'finish-new' : 'next-hand'}">${M.over ? 'Nova partida' : 'Próxima mão'}</button>
    <button class="btn btn-ghost" data-b="${M.over ? 'finish' : 'menu'}">${M.over ? 'Fechar' : 'Sair'}</button>`;
  if (!M.logged) {
    M.logged = true;
    if (M.over) { data.stats.played++; if (won) data.stats.won++; }
    save();
    diag.log('br_end', { round: M.round, seed: M.seed, opts: M.opts, out, teams, scores: M.scores, over: M.over });
    diag.flush('buraco');
  }
  deps.openModal('modal-buraco');
}
function askNew() {
  if (!inMatch()) { newGame(); return; }
  $('modal-buraco').innerHTML = `<h2>Começar outra?</h2><p class="modal-sub">A partida atual será perdida.</p>
    <button class="btn btn-primary" data-b="new-yes">Nova partida</button><button class="btn btn-ghost" data-b="close">Cancelar</button>`;
  deps.openModal('modal-buraco');
}
async function report() {
  diag.log('br_report', { match: M, vw: innerWidth, vh: innerHeight, msg });
  const ok = await diag.flush('report');
  deps.toast(ok ? 'Enviado. Obrigado!' : 'Salvo. Vai ser enviado quando o servidor voltar.', 2400);
}

const ACT = {
  new: askNew, 'new-yes': newGame, resume: enter, rules, close: () => deps.closeOverlays(),
  'next-hand': () => { B.startRound(M, newSeed()); save(); enter(); },
  'finish-new': newGame,
  finish: () => { deps.closeOverlays(); showMenu(); },
  menu: () => { deps.closeOverlays(); showMenu(); },
};

export function init(d) {
  deps = d;
  data = loadData();
  M = data.match;
  $('bm-back').addEventListener('click', () => deps.home());
  $('bp-back').addEventListener('click', showMenu);
  $('bp-report').addEventListener('click', report);
  for (const id of ['screen-buraco', 'modal-buraco', 'sheet-buraco']) $(id).addEventListener('click', (e) => {
    const t = e.target.closest('[data-b], [data-bopt], [data-bplayers], [data-bmode], [data-lixo]');
    if (!t) return;
    if (t.dataset.b) ACT[t.dataset.b]();
    else if (t.dataset.lixo) {
      const o = picker[Number(t.dataset.lixo)];
      deps.closeOverlays();
      if (mine() && M.phase === 'draw' && o) after(B.takeLixo(M, o.idx, o.ids));
    } else {
      if (t.dataset.bopt) data.opts[t.dataset.bopt] = !data.opts[t.dataset.bopt];
      else if (t.dataset.bmode !== undefined) data.opts.open = !!t.dataset.bmode;
      else data.opts.players = Number(t.dataset.bplayers);
      save(); const y = $('screen-buraco').scrollTop; showMenu(); $('screen-buraco').scrollTop = y;
    }
  });
  $('b-center').addEventListener('click', (e) => {
    if (e.target.closest('#b-stock')) tapStock();
    else if (e.target.closest('#b-lixo, #b-open')) tapLixo();
  });
  $('b-us').addEventListener('click', (e) => { const x = e.target.closest('[data-meld]'); if (x) tapMeld(Number(x.dataset.meld)); });
  $('b-meld').addEventListener('click', doMeld);
  $('b-discard').addEventListener('click', doDiscard);
  $('b-sort').addEventListener('click', () => { data.sort = data.sort === 'suit' ? 'rank' : 'suit'; save(); render(); });
  $('b-hand').addEventListener('click', (e) => {
    const c = e.target.closest('[data-card]');
    if (!c) return;
    const id = Number(c.dataset.card);
    if (sel.has(id)) sel.delete(id); else sel.add(id);
    fresh.clear();
    render();
  });
  window.addEventListener('resize', () => { if (open) render(); });
}
export const _debug = { get match() { return M; } };
