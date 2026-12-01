// 観戦を、本物のサーバーと接続で通しで確かめる。ローカルサーバー(BOARD_ADMIN_TOKEN=testadmin)起動後に:
//   SIO_CLIENT=<socket.io-clientのパス> PORT=<ポート> node tests/spectate.e2e.js
// 見ること: スイッチが閉じている間は使えない / 一覧に出る / 手札と名前が届かない / 操作が通らない / 対戦中の人は観戦に移れない / 終わりが届く
const { io } = require(process.env.SIO_CLIENT || 'socket.io-client');
const B = 'http://localhost:' + (process.env.PORT || 3200), ADMIN = process.env.ADMIN_TOKEN || 'testadmin';
const deck = JSON.parse(require('fs').readFileSync(__dirname + '/deck60.json', 'utf8'));
let fails = 0; const ok = (c, l) => { console.log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await sleep(40); } return false; };
const conn = (dk, auth) => new Promise(res => {
  const s = io(B, { transports: ['websocket'], forceNew: true, auth: Object.assign({ deviceKey: dk }, auth || {}) });
  s.got = []; s.state = null; s.states = [];
  ['joined', 'waiting', 'turnScreen', 'gameOver', 'spectateFailed', 'specNames', 'watchInfo', 'opponentLeft', 'prompt', 'peekHand', 'error', 'log'].forEach(e => s.on(e, d => s.got.push([e, d])));
  s.on('stateUpdate', d => { s.state = d; s.states.push(d); });
  s.on('resolveResults', () => s.emit('action', { type: 'ackResolve' }));
  s.on('connect', () => res(s));
});
const evs = (s, e) => s.got.filter(g => g[0] === e).map(g => g[1]);
const flag = on => fetch(B + '/api/app/lobby-flags', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': ADMIN }, body: JSON.stringify({ newUi167: on }) }).then(r => r.json());
const lobby = () => fetch(B + '/board/lobby').then(r => r.json());

(async () => {
  const run = Date.now().toString(36);
  // 1) スイッチが閉じている間
  await flag(false);
  const a = await conn('dk_sp_a_' + run, { specName: true }), b = await conn('dk_sp_b_' + run), w = await conn('dk_sp_w_' + run);
  a.emit('quickMatch', { name: 'たろう', deck }); await until(() => evs(a, 'waiting').length > 0, 3000); // 先に入って待つ側には joined は来ない(waiting だけ)
  b.emit('quickMatch', { name: 'はなこ', deck });
  const started = await until(() => evs(a, 'turnScreen').length > 0 && evs(b, 'turnScreen').length > 0, 5000);
  ok(started, '1) 対人戦が始まる');
  const L0 = await lobby();
  w.emit('spectate', { id: 'whatever' }); await until(() => evs(w, 'spectateFailed').length > 0, 2000);
  ok(L0.live === undefined && evs(w, 'spectateFailed').length === 1 && evs(w, 'joined').length === 0, '2) スイッチが閉じている間は、一覧も出ず、観戦も始められない');

  // 2) 開ける → 一覧
  await flag(true);
  const L1 = await lobby(); const item = L1.live && L1.live.list && L1.live.list[0];
  const bSeat = evs(b, 'joined')[0].seat, aSeat = 1 - bSeat; const want = []; want[aSeat] = 'たろう'; want[bSeat] = bSeat === 0 ? 'プレイヤーA' : 'プレイヤーB';
  ok(L1.live && L1.live.count === 1 && item && item.a === want[0] && item.b === want[1] && JSON.stringify(L1.live).indexOf('はなこ') < 0 && /^[0-9a-f]{16}$/.test(item.id), '3) いま対戦中の一覧に出る。名前は出す設定の人だけ(' + (item && item.a) + ' vs ' + (item && item.b) + ')');

  // 3) 観戦を始める
  w.emit('spectate', { id: item.id }); await until(() => evs(w, 'joined').length > 0 && w.state, 3000);
  const j = evs(w, 'joined')[0] || {};
  ok(j.spectator === true && j.names && j.names.join('/') === want.join('/') && w.state && w.state.spectator === true && w.state.me.hand.length === 0 && w.state.me.handCount === 7 && w.state.opp.handCount === 7, '4) 観戦が始まる。手札は枚数だけ(' + (w.state && w.state.me.handCount) + '/' + (w.state && w.state.opp.handCount) + ')・名前は ' + (j.names || []).join(' / '));
  const L2 = await lobby(); ok(L2.live.list[0].watchers === 1 && (evs(w, 'watchInfo').pop() || {}).count === 1, '5) 見ている人の数が一覧と画面に出る');

  // 4) 番を進める / 観戦者の操作は通らない
  const first = evs(a, 'turnScreen')[0].isYourTurn ? a : b, second = first === a ? b : a;
  first.emit('action', { type: 'startTurn' }); await until(() => first.state && first.state.phase !== 'start', 3000);
  w.emit('action', { type: 'surrender' }); w.emit('action', { type: 'endTurn' }); await sleep(400);
  ok(evs(a, 'gameOver').length === 0 && evs(b, 'gameOver').length === 0 && first.state.isMyTurn === true && first.state.turn === 1, '6) 観戦者が降参・ターン終了を送っても、対戦は何も変わらない');
  const nScreens = evs(w, 'turnScreen').length;
  first.emit('action', { type: 'endTurn' }); await until(() => evs(w, 'turnScreen').length > nScreens, 3000);
  second.emit('action', { type: 'startTurn' }); await until(() => second.state && second.state.isMyTurn && second.state.phase !== 'start', 3000);
  await sleep(200);
  const wt = JSON.stringify(w.got) + JSON.stringify(w.states);
  ok(evs(w, 'turnScreen').length > nScreens && evs(w, 'turnScreen').every(d => d.isYourTurn === false) && w.states.length >= 3 && w.states.every(s => s.me.hand.length === 0 && s.spectator === true) && evs(w, 'prompt').length === 0 && evs(w, 'peekHand').length === 0, '7) 番の知らせと盤面が届き続ける。手札は一度も届かない(盤面 ' + w.states.length + '回)');
  ok(wt.indexOf('はなこ') < 0, '8) 名前を出していない人の名前は、観戦者にどこからも届かない');

  // 5) 途中で名前を出す設定に
  b.emit('specPref', { showName: true }); await until(() => evs(w, 'specNames').length > 0, 2000);
  const both = []; both[aSeat] = 'たろう'; both[bSeat] = 'はなこ';
  ok(((evs(w, 'specNames').pop() || {}).names || []).join('/') === both.join('/'), '9) 対戦中に「名前を出す」にすると、観戦者の表示が変わる');

  // 6) 対戦している本人は観戦に移れない(移ると今の対戦を捨てることになる)
  a.emit('spectate', { id: item.id }); await until(() => evs(a, 'spectateFailed').length > 0, 2000); await sleep(300);
  ok(evs(a, 'spectateFailed').length === 1 && evs(b, 'opponentLeft').length === 0 && evs(b, 'gameOver').length === 0, '10) 対戦中の人は観戦を始められず、対戦も続く');

  // 7) 観戦をやめる → 数が減る。別の人が入る → 終わりが届く
  w.disconnect(); await sleep(400);
  const L3 = await lobby(); const w2 = await conn('dk_sp_w2_' + run);
  w2.emit('spectate', { id: item.id }); await until(() => evs(w2, 'joined').length > 0, 3000);
  ok(L3.live.list[0].watchers === 0 && (evs(w2, 'joined')[0] || {}).spectator === true, '11) 観戦をやめると数が減る。途中からでも入れる');
  a.emit('action', { type: 'surrender' }); await until(() => evs(w2, 'gameOver').length > 0, 3000);
  const go = evs(w2, 'gameOver')[0] || {};
  const L4 = await lobby();
  ok(go.spectator === true && go.winner === bSeat && go.reason === 'surrender' && L4.live.count === 0, '12) 対戦が終わると結果が届き、一覧から消える');
  const w3 = await conn('dk_sp_w3_' + run); w3.emit('spectate', { id: item.id }); await until(() => evs(w3, 'spectateFailed').length > 0, 2000);
  ok(evs(w3, 'spectateFailed').length === 1 && evs(w3, 'joined').length === 0, '13) 終わった対戦は観戦できない');

  // 8) 観戦している人が別の対戦を始めると、観戦は外れる
  const c = await conn('dk_sp_c_' + run), d = await conn('dk_sp_d_' + run), w4 = await conn('dk_sp_w4_' + run);
  c.emit('quickMatch', { name: 'C', deck }); await until(() => evs(c, 'waiting').length > 0, 3000); d.emit('quickMatch', { name: 'D', deck });
  await until(() => evs(c, 'turnScreen').length > 0, 5000);
  const L5 = await lobby(); const id2 = L5.live.list[0].id;
  w4.emit('spectate', { id: id2 }); await until(() => evs(w4, 'joined').length > 0, 3000);
  w4.emit('aiMatch', { name: 'W', deck }); await until(() => evs(w4, 'joined').length > 1, 4000); await sleep(300);
  const L6 = await lobby(); const n4 = w4.states.length;
  (evs(c, 'turnScreen')[0].isYourTurn ? c : d).emit('action', { type: 'startTurn' }); await sleep(500);
  ok(L6.live.list[0].watchers === 0 && (evs(w4, 'joined')[1] || {}).spectator !== true && w4.states.slice(n4).every(s => !s.spectator), '14) 観戦中にCPU対戦を始めると観戦は外れ、前の対戦の盤面はもう届かない');

  await flag(false);
  [a, b, w2, w3, c, d, w4].forEach(s => { try { s.disconnect(); } catch (e) {} });
  console.log('RESULT: ' + (fails ? 'FAIL (' + fails + ')' : 'PASS')); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL 例外: ' + (e && e.stack || e)); flag(false).finally(() => process.exit(1)); });
