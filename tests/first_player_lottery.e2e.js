// 先行の抽選を、本物のサーバーと2本の接続で通しで確かめる。ローカルサーバー起動後に:
//   SIO_CLIENT=<socket.io-clientのパス> PORT=<ポート> node tests/first_player_lottery.e2e.js
// 見ること: クイックマッチで「待っていた側」が毎回先行にならない / 先行・後攻の知らせが正しい人に届く /
//           先行の最初の番は引かない(7枚)・後攻は引く(8枚) / 後攻が先に動こうとしても通らない
const { io } = require(process.env.SIO_CLIENT || 'socket.io-client');
const B = 'http://localhost:' + (process.env.PORT || 3200);
const deck = JSON.parse(require('fs').readFileSync(__dirname + '/deck60.json', 'utf8'));
const ROUNDS = parseInt(process.env.ROUNDS || '14', 10);
let fails = 0; const ok = (c, l) => { console.log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await sleep(40); } return false; };
const conn = (dk) => new Promise(res => {
  const s = io(B, { transports: ['websocket'], forceNew: true, auth: { deviceKey: dk } });
  s.joined = []; s.toasts = []; s.screens = []; s.state = null; s.errors = [];
  s.on('joined', d => s.joined.push(d)); s.on('toast', d => s.toasts.push(d.msg)); s.on('turnScreen', d => s.screens.push(d));
  s.on('stateUpdate', d => { s.state = d; }); s.on('error', d => s.errors.push(d && d.msg));
  s.on('connect', () => res(s));
});
const FIRST = '抽選の結果、あなたが先行です', SECOND = '抽選の結果、あなたは後攻です';

(async () => {
  let waiterFirst = 0, joinerFirst = 0, started = 0, toastOk = true, drawOk = true, guardOk = true, turnOk = true, detail = [];
  for (let r = 0; r < ROUNDS; r++) {
    const a = await conn('dk_lot_e2e_a_' + r), b = await conn('dk_lot_e2e_b_' + r);
    a.emit('quickMatch', { name: 'まつひと', deck });          // a が先に入って待つ(今までは必ず先行だった側)
    await until(() => a.joined.length > 0, 3000);
    b.emit('quickMatch', { name: 'あとのひと', deck });
    const go = await until(() => a.screens.length > 0 && b.screens.length > 0 && a.toasts.concat(b.toasts).some(m => m.indexOf('抽選の結果') === 0), 5000);
    if (!go) { detail.push('回' + r + ': 対戦が始まらない a=' + JSON.stringify(a.errors) + ' b=' + JSON.stringify(b.errors)); a.disconnect(); b.disconnect(); continue; }
    started++;
    const aFirst = a.screens[0].isYourTurn === true, f = aFirst ? a : b, s = aFirst ? b : a;
    if (aFirst) waiterFirst++; else joinerFirst++;
    if (a.screens[0].isYourTurn === b.screens[0].isYourTurn) { turnOk = false; detail.push('回' + r + ': 両方とも同じ手番表示'); }
    if (!(f.toasts.includes(FIRST) && !f.toasts.includes(SECOND) && s.toasts.includes(SECOND) && !s.toasts.includes(FIRST))) { toastOk = false; detail.push('回' + r + ': 知らせが違う f=' + JSON.stringify(f.toasts) + ' s=' + JSON.stringify(s.toasts)); }
    // 後攻が先に始めようとしても通らない
    s.emit('action', { type: 'startTurn' }); await sleep(250);
    if (!(f.state === null || f.state.phase === 'start')) { guardOk = false; detail.push('回' + r + ': 後攻の startTurn で進んだ'); }
    // 先行: 開始 → 引かない(7枚)
    f.emit('action', { type: 'startTurn' });
    await until(() => f.state && f.state.phase !== 'start', 3000);
    if (!(f.state && f.state.isMyTurn && f.state.me.hand.length === 7 && f.state.turn === 1)) { drawOk = false; detail.push('回' + r + ': 先行の最初の番 hand=' + (f.state && f.state.me.hand.length) + ' turn=' + (f.state && f.state.turn)); }
    // 先行: 終了 → 後攻の番(ターン1のまま) → 引く(8枚)
    const n = s.screens.length;
    f.emit('action', { type: 'endTurn' });
    await until(() => s.screens.length > n, 3000);
    const sc = s.screens[s.screens.length - 1];
    if (!(sc && sc.isYourTurn === true && sc.turn === 1)) { turnOk = false; detail.push('回' + r + ': 後攻の番の画面 ' + JSON.stringify(sc)); }
    s.emit('action', { type: 'startTurn' });
    await until(() => s.state && s.state.isMyTurn && s.state.phase !== 'start', 3000);
    if (!(s.state && s.state.isMyTurn && s.state.me.hand.length === 8)) { drawOk = false; detail.push('回' + r + ': 後攻の最初の番 hand=' + (s.state && s.state.me.hand.length)); }
    // 後攻: 終了 → 先行の番に戻ってターン2
    const m = f.screens.length;
    s.emit('action', { type: 'endTurn' });
    await until(() => f.screens.length > m, 3000);
    const fc = f.screens[f.screens.length - 1];
    if (!(fc && fc.isYourTurn === true && fc.turn === 2)) { turnOk = false; detail.push('回' + r + ': 先行に戻った画面 ' + JSON.stringify(fc)); }
    a.emit('action', { type: 'surrender' }); await sleep(200);
    a.disconnect(); b.disconnect(); await sleep(150);
  }
  ok(started === ROUNDS, '1) ' + ROUNDS + '回とも対戦が始まる: ' + started);
  ok(waiterFirst > 0 && joinerFirst > 0, '2) 待っていた側が先行=' + waiterFirst + '回 / あとから来た側が先行=' + joinerFirst + '回(どちらも出る)');
  ok(toastOk, '3) 「あなたが先行です」「あなたは後攻です」が、それぞれ正しい人にだけ届く');
  ok(guardOk, '4) 後攻が先に番を始めようとしても通らない');
  ok(drawOk, '5) 先行の最初の番は引かない(7枚)、後攻は最初の番から引く(8枚)');
  ok(turnOk, '6) ターン数: 後攻の最初の番は1のまま、先行に戻ると2');
  detail.slice(0, 12).forEach(d => console.log('  ' + d));
  console.log('RESULT: ' + (fails ? 'FAIL' : 'PASS'));
  process.exit(fails ? 1 : 0);
})();
