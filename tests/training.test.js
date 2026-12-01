// トレーニングモード: 盤面の検証・開始・動かない相手・戦績に残らない。実行: node tests/training.test.js
const path = require('path'); const ROOT = path.join(__dirname, '..'); const EventEmitter = require('events');
const Training = require(path.join(ROOT, 'server/training.js')); const GameRoom = require(path.join(ROOT, 'server/GameRoom.js')); const Release = require(path.join(ROOT, 'server/release.js')); const db = require(path.join(ROOT, 'server/db.js'));
const { STARTER_DECKS } = require(path.join(ROOT, 'shared/cards.js'));
let fails = 0; const _log = console.log; const ok = (c, l) => { _log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; }; console.log = () => {};
const wait = ms => new Promise(r => setTimeout(r, ms));
{ const s = Training.cleanSetup({ opp: 'x', me: { life: 1e9, mana: -5, field: ['tomo', 'tomo', 'kaera', 'kaera', 'super_chat', 'zzz', 5], hand: Array(99).fill('kaera'), grave: 'x', evil: 1 }, op: null });
  ok(s.opp === 'dummy' && s.me.life === 9900 && s.me.mana === 0 && s.me.field.map(f => f.id).join() === 'tomo,kaera,kaera' && s.me.hand.length === 15 && s.me.grave.length === 0 && s.op.life === 2000 && !('evil' in s.me), 'T1) 壊れた盤面は直す(上限・同名の主人公ヒロイン・キャラ以外・知らないカード)'); }
{ const s = Training.cleanSetup({ me: { hand: ['zeratine'] }, op: { field: ['captain_joe'] } });
  const g = Release.isGroupOpen, v = Release.cardVisibleTo; Release.cardVisibleTo = () => true;
  const a = Training.lockedNames('u_x', s, null), b = Training.lockedNames('u_x', s, new Set(['zeratine', 'captain_joe']));
  Release.cardVisibleTo = c => c.id !== 'captain_joe'; const c = Training.lockedNames('u_x', s, new Set(['zeratine', 'captain_joe'])); Release.cardVisibleTo = v;
  ok(a.length === 2 && b.length === 0 && c.length === 1, 'T2) 未解除・未公開のカードは相手側も含めて置けない(' + a.join() + ' / ' + c.join() + ')'); }
{ const s = Training.cleanSetup({ me: { field: [{ id: 'kaera', en: ['holy_sword', 'rena', 'kaera', 'zzz', 7] }, { id: 'tomo', en: ['holy_sword', ...Array(50).fill('parasite')] }, { en: [] }, null, 5] } });
  ok(s.me.field.length === 2 && s.me.field[0].en.join() === 'rena' && s.me.field[1].en.length === 20 && Training.setupCards(s).includes('parasite'), 'T11) エンチャントの検証(エンチャント以外・知らないカード・勇者以外の聖剣は捨てる・1体20枚まで・解除の確認の対象に入る)'); }
{ const v = Release.cardVisibleTo; Release.cardVisibleTo = () => true; const s = Training.cleanSetup({ op: { field: [{ id: 'tomo', en: ['holy_sword'] }] } });
  ok(Training.lockedNames('u_x', s, null).join() === '勇者の聖剣', 'T12) 未解除のエンチャントは付けられない'); Release.cardVisibleTo = v; }
(async () => {
  const rec = []; db.recordMatch = async (...a) => { rec.push(a); };
  const mk = (setup) => { const room = new GameRoom('tr' + Math.random()); room.isTraining = true; room.trainingSetup = Training.cleanSetup(setup); const s = new EventEmitter(); const ev = []; ['turnScreen', 'prompt', 'gameOver', 'resolveResults'].forEach(e => s.on(e, d => { ev.push([e, d]); if (e === 'resolveResults') setTimeout(() => room.handleAction(s, 'ackResolve', {}), 20); })); room.join(s, 'P', STARTER_DECKS.fantasy, 'u_test'); room.joinAI(null); return { room, s, ev, gs: room.game, act: (t, d) => room.handleAction(s, t, d || {}) }; };
  { const x = mk({ opp: 'dummy', me: { life: 1500, mana: 8, field: ['tomo'], hand: ['super_chat'], grave: ['izuna'] }, op: { life: 900, mana: 3, field: ['daria', 'kaera'], hand: ['douga_sakujo'], grave: ['tomo'] } });
    const [a, b] = x.gs.G.players;
    ok(a.life === 1500 && a.mana.length === 8 && a.field[0].id === 'tomo' && !a.field[0].summonSick && a.hand.length === 1 && a.grave[0].id === 'izuna' && a.deck.length === 60 && b.life === 900 && b.field.length === 2 && b.hand[0].id === 'douga_sakujo' && b.grave.length === 1, 'T3) 指定した盤面で始まる(山札は自分のデッキ60枚)');
    x.act('startTurn'); x.act('playCard', { idx: 0 }); await wait(700);
    ok(a.hand.length === 0, 'T4) 手札のカードを使える');
    const pr = x.gs.pendingPrompt[0]; if (pr) x.act('promptResponse', { targetIdx: 0, data: { targetIdx: 0 } }); await wait(1800);
    x.act('startCombat'); x.act('toggleAttacker', { fi: 0 }); x.act('confirmAttack'); await wait(1800);
    ok(b.life <= 0 && x.ev.some(e => e[0] === 'gameOver' && e[1].youWin), 'T5) 動かない相手はブロックも割り込みもしない(動画削除を持たせても通る) LP' + b.life); x.room.ai.stop(); }
  { const x = mk({ opp: 'dummy', me: { field: [{ id: 'tomo', en: ['rena', 'holy_sword', 'parasite'] }, { id: 'yuri', en: ['smasher', 'ki_no_sei'] }, { id: 'kaera', en: ['alminium', 'healthy_sleep'] }] } });
    const [t, y, k] = x.gs.G.players[0].field, P = c => x.gs.getP(c, 0), T = c => x.gs.getT(c, 0);
    ok(t.abilities.includes('flying') && t.abilities.includes('activated_holy_sword') && P(t) === 1300 && T(t) === 1300 && y.abilities.includes('flying') && y.abilities.includes('haste') && P(y) === 600 && T(k) === 400 && x.gs.hasSubtype(t, '魔王'), 'T13) 付けたエンチャントの能力・数値が、普通に付けた時と同じ(トモ ' + P(t) + '/' + T(t) + ' ユリ ' + P(y) + ')');
    x.gs._executeDestroy(y, 0); ok(x.gs.G.players[0].grave.map(c => c.id).sort().join() === 'ki_no_sei,smasher,yuri', 'T14) 壊れたらエンチャントもゴミ箱へ'); x.room.ai.stop(); }
  { const x = mk({ opp: 'dummy', me: { field: ['tomo'] }, op: { field: ['tomo', 'ark'], hand: ['kaera'], mana: 10 } });
    x.act('startTurn'); await wait(100); x.act('endTurn'); await wait(4500);
    ok(x.gs.G.cp === 0 && x.gs.G.turn === 2 && x.gs.G.players[0].life === 2000 && x.gs.G.players[1].field.length === 2, 'T6) 番を渡すと、何もせずに返ってくる(ターン ' + x.gs.G.turn + ')'); x.room.ai.stop(); }
  { const x = mk({ opp: 'cpu', me: {}, op: { field: ['iron_boss'] } }); x.s.on('prompt', p => setTimeout(() => x.act('promptResponse', p.type === 'block' ? { assignments: {} } : { action: 'pass' }), 50)); x.act('startTurn'); await wait(100); x.act('endTurn'); for (let i = 0; i < 24 && x.gs.G.players[0].life === 2000; i++) await wait(500);
    ok(x.room.ai.constructor.name === 'AIPlayer' && x.gs.G.players[0].life < 2000, 'T7) CPUを選ぶと攻撃してくる(LP' + x.gs.G.players[0].life + ')'); x.room.ai.stop(); }
  { const x = mk({ opp: 'dummy' }); x.act('startTurn'); x.act('surrender'); await wait(300); ok(x.ev.some(e => e[0] === 'gameOver'), 'T8) 降参で終われる'); x.room.ai.stop(); }
  { const x = mk({ opp: 'dummy' }); x.room._promptTimers = null; x.gs.pendingPrompt[0] = { type: 'chain', data: {} }; x.room._armPromptTimeout(0); ok(!x.room._promptTimers || !x.room._promptTimers[0], 'T9) 質問に時間制限がかからない'); x.room.ai.stop(); }
  ok(rec.length === 0, 'T10) 戦績に残らない(' + rec.length + '件)');
  _log('RESULT: ' + (fails ? 'FAIL (' + fails + ')' : 'PASS')); process.exit(fails ? 1 : 0);
})();
