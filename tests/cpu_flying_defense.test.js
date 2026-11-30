// CPU: 飛行アタッカーで負ける時、マオリア/ルシアを飛ばしてブロックする(負けを防げる時だけ)。実行: node tests/cpu_flying_defense.test.js
const path = require('path'); const ROOT = path.join(__dirname, '..');
const GameState = require(path.join(ROOT, 'server/GameState.js')); const AIPlayer = require(path.join(ROOT, 'server/AIPlayer.js'));
const { CARD_DB, makeCard } = require(path.join(ROOT, 'shared/cards.js'));
let fails = 0; const _log = console.log; const ok = (c, l) => { _log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; }; console.log = () => {};
const mc = (id, fly) => { const c = makeCard(CARD_DB.find(x => x.id === id)); c.summonSick = false; if (fly) c.abilities.push('flying'); return c; };
// 席0が攻撃、CPU=席1。CPUの最初の返答と、最後まで進めた結果を返す
function run(o) {
  const gs = new GameState('fd'); gs.toast = () => {}; gs.log = () => {}; const [A, B] = gs.G.players;
  [A, B].forEach((p, i) => { p.mana = []; for (let k = 0; k < (i ? (o.mana === undefined ? 15 : o.mana) : 10); k++) { const m = mc('kaera'); m.manaTapped = false; p.mana.push(m); } p.hand = []; p.deck = []; p.field = []; p.life = 2000; });
  B.life = o.life || 1000; o.atk.forEach(([id, f]) => A.field.push(mc(id, f))); o.def.forEach(d => { const a = Array.isArray(d) ? d : [d], c = mc(a[0], a[1]); if (a[2]) c.tapped = true; B.field.push(c); });
  gs.G.cp = 0; gs.G.phase = 'main'; gs.G.turn = 3; gs.G.manaPlaced = true;
  let first = null, over = null; const ai = new AIPlayer({ seat: 1, on() {}, emit(e, d) { if (e === 'action') { if (!first && d.type === 'promptResponse' && cur !== 'block') first = d; if (d.type === 'promptResponse') q.push(() => gs.handlePromptResponse(1, d)); } } }, gs);
  let cur = null; const q = [];
  gs.on('gameOver', d => { over = d; });
  gs.on('prompt', ({ player, type, data }) => { q.push(() => { if (player === 1) { cur = type; ai.handlePrompt(type, data); } else gs.handlePromptResponse(0, { action: 'pass' }); }); });
  gs.on('resolveResults', () => { q.push(() => { gs.handleAckResolve(0); gs.handleAckResolve(1); }); });
  gs.startCombat(0); o.atk.forEach((_, i) => gs.toggleAttacker(0, i)); gs.confirmAttack(0);
  for (let n = 0; q.length && n < 60; n++) q.shift()();
  return { first: first && (first.aid || first.action), over, B, gs };
}
{ const r = run({ atk: [['tomo', true]], def: ['maoria'], life: 800 }); ok(r.first === 'activated_maoria_flying' && !r.over && r.B.life === 800, 'F1) マオリアを飛ばしてトモを止め、負けない (' + r.first + ' LP' + r.B.life + ')'); }
{ const r = run({ atk: [['tomo', true]], def: ['lucia'], life: 800 }); ok(r.first === 'activated_lucia_dragon' && !r.over && r.B.life === 800, 'F2) ルシアの竜化で止め、負けない (' + r.first + ' LP' + r.B.life + ')'); }
{ const r = run({ atk: [['tomo', true]], def: ['maoria', 'lucia'], life: 800 }); ok(r.first === 'activated_lucia_dragon', 'F3) どちらでも防げる時は応援の少ないルシア (' + r.first + ')'); }
{ const r = run({ atk: [['tomo', true]], def: ['maoria'], life: 1000 }); ok(r.first !== 'activated_maoria_flying', 'F4) 飛ばなくても負けない時は使わない (' + r.first + ')'); }
{ const r = run({ atk: [['tomo', true], ['maoria', true], ['ark', true]], def: ['lucia'], life: 900 }); ok(r.first !== 'activated_lucia_dragon' && !!r.over, 'F5) 飛んでも負ける時は使わない (' + r.first + ')'); }
{ const r = run({ atk: [['tomo', true]], def: ['maoria'], life: 800, mana: 3 }); ok(r.first !== 'activated_maoria_flying', 'F6) 応援が足りない時は使わない (' + r.first + ')'); }
{ const r = run({ atk: [['tomo', true]], def: [['maoria', false, true]], life: 800 }); ok(r.first !== 'activated_maoria_flying', 'F7) タップ済み(ブロックできない)なら使わない (' + r.first + ')'); }
{ const r = run({ atk: [['tomo', false]], def: ['maoria'], life: 800 }); ok(r.first !== 'activated_maoria_flying' && !r.over, 'F8) 地上の攻撃はふつうにブロックすれば足りるので使わない (' + r.first + ')'); }
_log('RESULT: ' + (fails ? 'FAIL (' + fails + ')' : 'PASS')); process.exit(fails ? 1 : 0);
