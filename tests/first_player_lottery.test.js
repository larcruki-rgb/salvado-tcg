// 先行の抽選(2026-11-30 オーナー決定): 対人戦は先行を五分五分で決める。
// 以前は「部屋に先に入った人(席0)が必ず先行」で、クイックマッチは待っていた側が毎回先行だった。
// 確かめること: 先行がどちらの席でも「先行の最初の番だけ引かない」「ターン数は先行の番に戻った時に進む」/ CPU戦・指定なしは今までどおり席0が先行
const path = require('path');
const ROOT = path.join(__dirname, '..');
const GameState = require(path.join(ROOT, 'server/GameState.js'));
let fails = 0; const ok = (c, l) => { console.log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; };

function fresh(opts) {
  const gs = new GameState('t'); const screens = []; gs.on('turnScreen', d => screens.push(d)); gs.log = () => {};
  gs.init(null, opts);
  return { gs, screens, P: gs.G.players };
}
// 1ターン分: 手番の人が開始→終了
function playTurn(gs) { const p = gs.G.cp; gs.startTurn(p); gs.endTurn(p); return p; }

// A) 指定なし(CPU戦など): 席0が先行。今までどおり
{ const { gs, screens, P } = fresh();
  ok(gs.G.cp === 0 && gs.G.firstPlayer === 0, 'A1) 指定なしは席0が先行');
  ok(screens.length === 1 && screens[0].player === 0 && screens[0].turn === 1, 'A2) 最初の画面は席0・ターン1');
  gs.startTurn(0);
  ok(P[0].hand.length === 7, 'A3) 先行(席0)の最初の番は引かない(手札7枚のまま)');
  gs.endTurn(0);
  ok(gs.G.cp === 1 && gs.G.turn === 1, 'A4) 後攻(席1)の番。ターン数は1のまま');
  gs.startTurn(1);
  ok(P[1].hand.length === 8, 'A5) 後攻(席1)は最初の番から引く(8枚)');
  gs.endTurn(1);
  ok(gs.G.cp === 0 && gs.G.turn === 2, 'A6) 先行の番に戻るとターン2');
  gs.startTurn(0);
  ok(P[0].hand.length === 8, 'A7) 先行も2ターン目からは引く'); }

// B) 席1が先行(抽選で席1になった時)
{ const { gs, screens, P } = fresh({ firstPlayer: 1 });
  ok(gs.G.cp === 1 && gs.G.firstPlayer === 1, 'B1) 席1が先行');
  ok(screens.length === 1 && screens[0].player === 1 && screens[0].turn === 1, 'B2) 最初の画面は席1・ターン1');
  gs.startTurn(0);
  ok(gs.G.phase === 'start' && P[0].hand.length === 7, 'B3) 後攻(席0)が先に始めようとしても通らない');
  gs.startTurn(1);
  ok(P[1].hand.length === 7, 'B4) 先行(席1)の最初の番は引かない(手札7枚のまま)');
  gs.endTurn(1);
  ok(gs.G.cp === 0 && gs.G.turn === 1, 'B5) 後攻(席0)の番。ターン数は1のまま');
  gs.startTurn(0);
  ok(P[0].hand.length === 8, 'B6) 後攻(席0)は最初の番から引く(8枚)');
  gs.endTurn(0);
  ok(gs.G.cp === 1 && gs.G.turn === 2, 'B7) 先行(席1)の番に戻るとターン2');
  gs.startTurn(1);
  ok(P[1].hand.length === 8, 'B8) 先行(席1)も2ターン目からは引く');
  gs.endTurn(1);
  ok(gs.G.cp === 0 && gs.G.turn === 2, 'B9) 後攻の2回目の番もターン2のまま');
  gs.startTurn(0); gs.endTurn(0);
  ok(gs.G.cp === 1 && gs.G.turn === 3, 'B10) もう一巡でターン3'); }

// C) 抽選: 乱数が 0.5 未満なら席0、以上なら席1
{ const orig = Math.random;
  try {
    // 乱数を1つの値に固定して init する(山札のシャッフルも同じ値になるが、席の決まり方には関係ない)
    const pick = v => { Math.random = () => v; const gs = new GameState('t'); gs.log = () => {}; gs.init(null, { randomFirst: true }); return gs.G; };
    const a = pick(0.1), b = pick(0.9), c = pick(0.4999), d = pick(0.5);
    ok(a.cp === 0 && a.firstPlayer === 0, 'C1) 乱数0.1 → 席0が先行');
    ok(b.cp === 1 && b.firstPlayer === 1, 'C2) 乱数0.9 → 席1が先行');
    ok(c.firstPlayer === 0 && d.firstPlayer === 1, 'C3) 境目は0.5(未満=席0、以上=席1)');
  } finally { Math.random = orig; }
  // 実際の乱数で200回。どちらの席も出る(片寄りが極端でない)
  let n1 = 0; for (let i = 0; i < 200; i++) { const gs = new GameState('t'); gs.log = () => {}; gs.init(null, { randomFirst: true }); if (gs.G.firstPlayer === 1) n1++; if (gs.G.cp !== gs.G.firstPlayer) { n1 = -999; break; } }
  ok(n1 >= 60 && n1 <= 140, 'C4) 200回の抽選で席1が先行になった回数が60〜140の間: ' + n1); }

// D) randomFirst が false の時は抽選しない(CPU戦)
{ const orig = Math.random; let all0 = true;
  for (let i = 0; i < 30; i++) { const gs = new GameState('t'); gs.log = () => {}; gs.init(null, { randomFirst: false }); if (gs.G.cp !== 0 || gs.G.firstPlayer !== 0) all0 = false; }
  Math.random = orig;
  ok(all0, 'D1) randomFirst:false は30回とも席0が先行'); }

// E) 部屋の側: 対人戦は抽選して各自に「先行/後攻」を知らせる。CPU戦は抽選しない
{ const GameRoom = require(path.join(ROOT, 'server/GameRoom.js'));
  const Room = GameRoom.GameRoom || GameRoom;
  const sock = () => { const s = { sent: [], emit(ev, d) { this.sent.push([ev, d]); }, on() {}, join() {}, leave() {}, id: 'x' + Math.random() }; return s; };
  let seen = { 0: 0, 1: 0 }, msgOk = true, screenOk = true;
  const realLog = console.log; console.log = () => {}; // 部屋の動作ログ([TIMER] など)は出さない
  for (let i = 0; i < 40; i++) {
    const room = new Room('R' + i); const a = sock(), b = sock();
    room.join(a, 'A'); room.join(b, 'B');
    const first = room.game.G.firstPlayer; seen[first]++;
    const ta = a.sent.filter(x => x[0] === 'toast').map(x => x[1].msg), tb = b.sent.filter(x => x[0] === 'toast').map(x => x[1].msg);
    const want = i2 => (i2 === first ? '抽選の結果、あなたが先行です' : '抽選の結果、あなたは後攻です');
    if (!ta.includes(want(0)) || !tb.includes(want(1)) || ta.includes(want(1)) || tb.includes(want(0))) msgOk = false;
    const sa = a.sent.filter(x => x[0] === 'turnScreen')[0], sb = b.sent.filter(x => x[0] === 'turnScreen')[0];
    if (!sa || !sb || sa[1].isYourTurn !== (first === 0) || sb[1].isYourTurn !== (first === 1) || sa[1].turn !== 1) screenOk = false;
    if (room._turnTimer) clearTimeout(room._turnTimer);
    if (typeof room.destroy === 'function') { try { room.destroy(); } catch (e) {} }
  }
  console.log = realLog;
  ok(seen[0] > 0 && seen[1] > 0, 'E1) 対人の部屋40回で、席0先行・席1先行の両方が出る: ' + JSON.stringify(seen));
  ok(msgOk, 'E2) 先行の人に「あなたが先行です」、後攻の人に「あなたは後攻です」が届く');
  ok(screenOk, 'E3) 最初のターン画面は、先行の人だけ「自分の番」'); }

console.log('RESULT: ' + (fails ? 'FAIL' : 'PASS'));
setTimeout(() => process.exit(fails ? 1 : 0), 50);
