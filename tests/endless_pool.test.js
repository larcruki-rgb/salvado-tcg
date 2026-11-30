// 無限ボスラッシュの抽選枠(2026-11-30): 弱枠にゼラチネ / 中枠にオリオン＋聖剣、ジョー＋ブラックヴォルテックス号(1セット) を追加
// 実行: node tests/endless_pool.test.js
const path = require('path'); const ROOT = path.join(__dirname, '..');
const GameState = require(path.join(ROOT, 'server/GameState.js'));
const AIPlayer = require(path.join(ROOT, 'server/AIPlayer.js'));
const { generateEndlessStage } = require(path.join(ROOT, 'server/GameRoom.js'));
const { CARD_DB, makeCard } = require(path.join(ROOT, 'shared/cards.js'));
let fails = 0; const _log = console.log; const ok = (c, l) => { _log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; };
console.log = () => {};
const ids = f => f.map(e => typeof e === 'string' ? e : e.id);
const N = 3000;

// ジョーと号は必ず隣り合って一緒に出る・片方だけは出ない
const pairOk = f => { const a = ids(f); const j = a.indexOf('captain_joe'), v = a.indexOf('black_vortex');
  return (j < 0 && v < 0) || (j >= 0 && v === j + 1 && a.filter(x => x === 'captain_joe').length === 1); };

{ let seenZ = false, bad = 0;
  for (let i = 0; i < N; i++) { const f = generateEndlessStage(0).cpu.field; if (ids(f).includes('zeratine')) seenZ = true; if (f.length !== 3 || f.some(e => e && e.set)) bad++; }
  ok(seenZ && bad === 0, 'E1) WAVE1: 3体のまま・ゼラチネが出ることがある'); }

{ let seenSet = false, seenOrion = false, bad = 0, sizes = {};
  for (let i = 0; i < N; i++) { const f = generateEndlessStage(1).cpu.field; const a = ids(f);
    sizes[f.length] = 1;
    if (a.includes('captain_joe')) seenSet = true;
    const o = f.find(e => e && e.id === 'orion'); if (o) { seenOrion = true; if (!(o.enchantments || []).includes('holy_sword')) bad++; }
    if (!pairOk(f) || f.some(e => e && e.set) || (f.length !== (a.includes('captain_joe') ? 4 : 3))) bad++; }
  ok(seenSet && seenOrion && bad === 0 && sizes[3] && sizes[4], 'E2) WAVE2: セットは1枠(当たると4体)・オリオンは聖剣付き・ジョーと号は一緒'); }

{ let bad = 0;
  for (let st = 3; st <= 12; st++) for (let i = 0; i < 400; i++) { const f = generateEndlessStage(st).cpu.field; const a = ids(f);
    if (!pairOk(f) || f.some(e => e && e.set) || new Set(a).size !== a.length) bad++; }
  ok(bad === 0, 'E3) WAVE4以降: セットは割れない・同じカードが2体出ない'); }

// オリオン＋聖剣を最初の盤面に置いた時、普通に付けた時と同じ能力になる
function bossWith(field) {
  const gs = new GameState('ai'); gs.toast = () => {}; gs.log = () => {};
  gs.initBossRush([{ id: 'kaera', count: 60 }], 1, 2000, null, null, { name: 'テスト', cpu: { life: 1000, mana: 7, field } });
  return gs;
}
{ const gs = bossWith([{ id: 'orion', enchantments: ['holy_sword'] }]); const o = gs.G.players[1].field[0];
  ok(['haste', 'vigilance', 'activated_holy_sword'].every(a => o.abilities.includes(a)) && gs.getP(o, 1) === 400 && gs.getT(o, 1) === 400,
    'E4) 盤面のオリオン＋聖剣: 400/400・俊足・油断しない・破壊能力'); }

// CPU(ボス)が盤面のオリオンの聖剣を使う
{ const gs = bossWith([{ id: 'orion', enchantments: ['holy_sword'] }]);
  const me = gs.G.players[1], opp = gs.G.players[0];
  me.hand = []; opp.field = []; const ark = makeCard(CARD_DB.find(c => c.id === 'ark')); ark.summonSick = false; opp.field.push(ark);
  gs.G.cp = 1; gs.G.phase = 'main'; gs.G.turn = 2; gs.G.manaPlaced = true;
  const sent = []; const ai = new AIPlayer({ seat: 1, on() {}, emit(ev, d) { if (ev === 'action') sent.push(d); } }, gs);
  ai.doMainPhase();
  ok(sent.some(x => x.type === 'activateAbility' && x.aid === 'activated_holy_sword'), 'E5) ボスのオリオンが相手のアークに聖剣を使う (' + sent.map(x => x.type + (x.aid ? ':' + x.aid : '')).join(',') + ')'); }

// ジョー＋号のセットを置いた時、号の魔物強化とジョーの最初の一手が動く
{ const gs = bossWith(['captain_joe', 'black_vortex']); const me = gs.G.players[1]; me.hand = [];
  gs.G.cp = 1; gs.G.phase = 'main'; gs.G.turn = 2; gs.G.manaPlaced = true;
  const sent = []; const ai = new AIPlayer({ seat: 1, on() {}, emit(ev, d) { if (ev === 'action') sent.push(d); } }, gs);
  ai.doMainPhase();
  ok(sent[0] && sent[0].aid === 'activated_joe_shark', 'E6) ボスのジョー: 最初の一手でサメを出す (' + sent.map(x => x.type + (x.aid ? ':' + x.aid : '')).join(',') + ')'); }

// ゼラチネは、一緒に出るオリオン・ジョー・号を食べない(トークンは今までどおり食べる)
{ const pick = (field, tok) => { const gs = bossWith(field); const me = gs.G.players[1]; me.hand = [];
    if (tok) { const c = makeCard(require(path.join(ROOT, 'shared/cards.js')).TOKEN_SHARK); me.field.push(c); }
    const ai = new AIPlayer({ seat: 1, on() {}, emit() {} }, gs); const i = ai.pickZeratineFood(me.field.find(f => f.id === 'zeratine'), false); return i < 0 ? null : me.field[i].id; };
  ok(pick(['zeratine', { id: 'orion', enchantments: ['holy_sword'] }, 'captain_joe', 'black_vortex', 'tomo']) === null, 'E7) オリオン・ジョー・号は食べない');
  ok(pick(['zeratine', 'captain_joe', 'black_vortex'], true) === 'token_shark', 'E8) サメは食べる');
  ok(pick(['zeratine', 'kaera', 'captain_joe']) === 'kaera', 'E9) ほかの弱いキャラは今までどおり食べる'); }

// WAVE クリア時: ゴミ箱のカードが山札全体に混ざる(上に固まらない)・枚数は変わらない
{ const GameRoom = require(path.join(ROOT, 'server/GameRoom.js')); const EventEmitter = require('events');
  const sum = []; let sizeOk = true;
  for (let n = 0; n < 200; n++) { const room = new GameRoom('t' + n); room.isBossRush = true; room.isEndless = true; room.bossRushStage = 0;
    const s = new EventEmitter(); room.join(s, 'P', null, null); room.joinAI(null); const P = room.game.G.players[0];
    const mk = (id, k) => Array.from({ length: k }, () => makeCard(CARD_DB.find(c => c.id === id)));
    P.deck = mk('kaera', 20); P.grave = mk('tomo', 20); room.game.emit('gameOver', { winner: 0, loser: 1, reason: 'life' });
    const d = room._pendingBossRush.deck; if (d.length !== 40) sizeOk = false; sum.push(d.slice(20).filter(c => c.id === 'tomo').length); room.ai.stop(); clearTimeout(room._pendingBossRushTimer); }
  const avg = sum.reduce((a, b) => a + b, 0) / sum.length;
  ok(sizeOk && avg > 9 && avg < 11, 'E10) WAVE クリア時、ゴミ箱は山札全体に混ざる(上半分の20枚に平均 ' + avg.toFixed(1) + ' 枚)'); }

// ボスの山札: 公開中は全カード入り、公開前のグループは入らない。既定の山札(ほかのCPU戦)は変わらない
{ const Release = require(path.join(ROOT, 'server/release.js')); const { buildDeck } = require(path.join(ROOT, 'shared/cards.js'));
  const orig = Release.isGroupOpen; const deckOf = () => generateEndlessStage(8).cpu.deck; const sum = d => d.reduce((s, x) => s + x.count, 0);
  Release.isGroupOpen = () => true; const all = deckOf();
  ok(CARD_DB.every(c => all.some(x => x.id === c.id && x.count >= 1)) && all.find(x => x.id === 'daisuke_dare').count === 2 && all.find(x => x.id === 'captain_joe').count === 1, 'E11) 公開中: 全カード入り(' + sum(all) + '枚)・ダイスケ2枚');
  Release.isGroupOpen = g => g !== 'maou13'; const part = deckOf();
  ok(!part.some(x => ['orion', 'captain_joe', 'menhera'].includes(x.id)) && part.some(x => x.id === 'daisuke_dare'), 'E12) 公開前のグループのカードは入らない');
  Release.isGroupOpen = () => true;
  const gs = new GameState('d'); gs.toast = () => {}; gs.log = () => {}; gs.initBossRush([{ id: 'kaera', count: 60 }], 8, 2000, null, null, generateEndlessStage(8));
  const P = gs.G.players[1]; const n = P.deck.length + P.hand.length;
  ok(n === sum(all) && [...P.deck, ...P.hand].some(c => c.id === 'daisuke_dare') && buildDeck(null).length === 98, 'E13) 実際の山札+手札が ' + n + ' 枚・既定の山札は98枚のまま');
  Release.isGroupOpen = orig; }

// WAVE20 から、ランダム枠の1体にだけレナ/アルミホイル/寄生体が1枚足される(極枠・WAVE19以前は変わらない)
{ const BASE = { yuri: 'smasher', orion: 'holy_sword' }; const extra = f => f.slice(1).map(e => { const o = typeof e === 'string' ? { id: e, enchantments: [] } : e; const b = BASE[o.id] ? [BASE[o.id]] : []; return (o.enchantments || []).filter((x, i) => !(b[i] === x)); });
  let bad19 = 0, bad20 = 0; const seen = {}, who = new Set(); const EX = { maoria: 'parasite', tomo: 'alminium', ark: 'rena' }; let exBad = 0;
  for (let i = 0; i < 4000; i++) {
    const a = generateEndlessStage(18).cpu.field; if (extra(a).some(x => x.length)) bad19++;
    for (const st of [19, 28]) { const f = generateEndlessStage(st).cpu.field, x = extra(f); if (x.reduce((s, y) => s + y.length, 0) !== 1) bad20++; x.forEach((y, k) => y.forEach(e => { seen[e] = (seen[e] || 0) + 1; who.add(ids(f)[k + 1]); })); if (f[0].enchantments.length !== 1 || f[0].enchantments[0] !== EX[f[0].id]) exBad++; if (!pairOk(f)) bad20++; } }
  const n = Object.values(seen).reduce((a, b) => a + b, 0);
  ok(bad19 === 0, 'E14) WAVE19 までは足されない');
  ok(bad20 === 0 && exBad === 0 && ['rena', 'alminium', 'parasite'].every(e => Math.abs(seen[e] / n - 1 / 3) < 0.03) && Object.keys(seen).length === 3, 'E15) WAVE20 から、極枠以外のちょうど1体に1枚・3種が等確率 ' + JSON.stringify(seen));
  ok(!who.has('black_vortex') && who.has('yuri') && who.has('orion') && who.has('captain_joe'), 'E16) ブラックヴォルテックス号には付かない。ユリ・オリオン(元のエンチャントは残る)・ジョーには付く');
  const src = JSON.stringify(generateEndlessStage(1).cpu.field); ok(!/rena|alminium|parasite/.test(src), 'E17) 抽選の元の一覧は書き換わっていない'); }
// 足したレナで実際に飛ぶ
{ const gs = bossWith([{ id: 'azusa', enchantments: ['rena'] }, { id: 'asaki', enchantments: ['parasite'] }]); const [a, b] = gs.G.players[1].field;
  ok(a.abilities.includes('flying') && gs.getP(b, 1) === 600, 'E18) 盤面のレナは飛行、寄生体は+200'); }

// WAVE30 から2体(別々のキャラに1枚ずつ)
{ const BASE = { yuri: 1, orion: 1 }; let bad = 0; for (let i = 0; i < 4000; i++) for (const st of [29, 60]) { const f = generateEndlessStage(st).cpu.field.slice(1).map(e => typeof e === 'string' ? { id: e } : e);
    const n = f.map(e => (e.enchantments || []).length - (BASE[e.id] || 0)); if (n.reduce((a, b) => a + b, 0) !== 2 || n.some(x => x > 1) || f.some((e, k) => e.id === 'black_vortex' && n[k])) bad++; }
  ok(bad === 0, 'E19) WAVE30 から、別々の2体に1枚ずつ(号には付かない)'); }

_log('RESULT: ' + (fails ? 'FAIL (' + fails + ')' : 'PASS')); process.exit(fails ? 1 : 0);
