// 先行・後攻を対戦の記録に残す(2026-11-30 オーナー「先行か後攻かで勝敗を見る」)。実行: node tests/first_player_record.test.js
// 確かめること: 対人戦の記録(match_history.detail)に first(その人が先行だったか)が入る / 決着でも切断でも入る / 集計(tallyFirstPlayer)の数え方
const path = require('path');
const ROOT = path.join(__dirname, '..');
// 外(スプレッドシート・DB)には書かない: GameRoom を読み込む前に、記録の関数を受け皿に差し替える
const Ranking = require(path.join(ROOT, 'server/Ranking.js'));
Ranking.recordMatch = () => {}; Ranking.recordEndless = () => {};
const db = require(path.join(ROOT, 'server/db.js'));
const rows = [];
db.recordMatch = (pid, mode, result, detail) => { rows.push({ pid, mode, result, detail: detail ? JSON.parse(JSON.stringify(detail)) : null }); return Promise.resolve(); };
const GameRoom = require(path.join(ROOT, 'server/GameRoom.js'));
const Room = GameRoom.GameRoom || GameRoom;
let fails = 0; const realLog = console.log; const ok = (c, l) => { realLog((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; };
console.log = () => {}; // 部屋の動作ログは出さない
const sock = () => ({ sent: [], emit(ev, d) { this.sent.push([ev, d]); }, on() {}, join() {}, leave() {}, id: 'x' + Math.random() });
const stop = room => { if (room._turnTimer) clearTimeout(room._turnTimer); try { room._clearTurnTimer(); room._clearAckTimeout(); room._clearAllPromptTimeouts(); } catch (e) {} };
function pvp(n) { const room = new Room('rec' + n); const a = sock(), b = sock(); room.join(a, 'A', null, 'pidA'); room.join(b, 'B', null, 'pidB'); return { room, a, b }; }

// A) 決着(降参): 勝った側・負けた側の両方に first が入り、先行だった席と合っている。先行が勝つ場合・後攻が勝つ場合の両方
{ let seen = { firstWin: 0, secondWin: 0 }, bad = [];
  for (let n = 0; n < 40; n++) {
    rows.length = 0; const { room } = pvp(n); const fp = room.game.G.firstPlayer; const loserSeat = n % 2;
    room.game.surrender(loserSeat);
    const w = rows.find(r => r.result === 'win'), l = rows.find(r => r.result === 'lose');
    if (!w || !l || rows.length !== 2) { bad.push('回' + n + ': 行数 ' + rows.length); stop(room); continue; }
    const winnerSeat = 1 - loserSeat;
    if (w.mode !== 'ranked' || w.pid !== (winnerSeat === 0 ? 'pidA' : 'pidB') || w.detail.first !== (winnerSeat === fp) || l.detail.first !== (loserSeat === fp)) bad.push('回' + n + ': ' + JSON.stringify(rows));
    if (w.detail.first === l.detail.first) bad.push('回' + n + ': 両方とも同じ first');
    if (w.detail.reason !== 'surrender' || 'firstSeat' in w.detail) bad.push('回' + n + ': detail の形 ' + JSON.stringify(w.detail));
    if (w.detail.first) seen.firstWin++; else seen.secondWin++;
    stop(room);
  }
  ok(bad.length === 0, 'A1) 降参で決着: 勝ち・負けの2行に first が入り、先行だった席と合う' + (bad.length ? ' / ' + bad.slice(0, 3).join(' | ') : ''));
  ok(seen.firstWin > 0 && seen.secondWin > 0, 'A2) 先行が勝った記録・後攻が勝った記録の両方ができる: ' + JSON.stringify(seen)); }

// B) 切断: 抜けた側が負け。こちらにも first が入る
{ let bad = [];
  for (let n = 0; n < 20; n++) {
    rows.length = 0; const { room, a, b } = pvp('d' + n); const fp = room.game.G.firstPlayer; const leaver = n % 2;
    room.leave(leaver === 0 ? a : b);
    const w = rows.find(r => r.result === 'win'), l = rows.find(r => r.result === 'lose');
    if (!w || !l || rows.length !== 2 || w.detail.reason !== 'disconnect' || l.detail.first !== (leaver === fp) || w.detail.first !== ((1 - leaver) === fp)) bad.push('回' + n + ': ' + JSON.stringify(rows));
    stop(room);
  }
  ok(bad.length === 0, 'B1) 切断で決着: 抜けた側=負け・残った側=勝ち の2行に first が入る' + (bad.length ? ' / ' + bad.slice(0, 2).join(' | ') : '')); }

// C) CPU戦の記録には first を入れない(対人戦だけを数えるため)
{ rows.length = 0; const room = new Room('cpu1'); const s = sock(); room.join(s, 'P', null, 'pidP'); room.joinAI(null);
  room.game.surrender(0);
  const r = rows[0];
  ok(rows.length === 1 && r.mode === 'cpu' && (!r.detail || !('first' in r.detail)), 'C1) CPU戦の記録は今までどおり(first なし): ' + JSON.stringify(rows));
  if (room.ai && room.ai.stop) room.ai.stop(); stop(room); }

// D) 集計
{ const J = o => JSON.stringify(o);
  const data = [
    { result: 'win', detail: J({ reason: 'life', turn: 6, opp: 'x', first: true }) }, { result: 'lose', detail: J({ reason: 'life', turn: 6, opp: 'y', first: false }) },
    { result: 'win', detail: J({ reason: 'life', turn: 8, opp: 'x', first: true }) }, { result: 'lose', detail: J({ reason: 'life', turn: 8, opp: 'y', first: false }) },
    { result: 'win', detail: J({ reason: 'surrender', turn: 4, opp: 'x', first: false }) }, { result: 'lose', detail: J({ reason: 'surrender', turn: 4, opp: 'y', first: true }) },
    { result: 'win', detail: J({ reason: 'disconnect', turn: 2, opp: 'x', first: false }) }, // 負けた側の行が無い試合(相手が未登録など)
    { result: 'win', detail: J({ reason: 'life', turn: 5, opp: '"first":の人' }) },           // 抽選より前の記録(first なし)は数えない
    { result: 'win', detail: '壊れた文字列 "first":' }, { result: 'win', detail: null },
  ];
  const t = db.tallyFirstPlayer(data);
  ok(t.games === 4 && t.firstWins === 2 && t.secondWins === 2 && t.firstWinRate === 50, 'D1) 試合数は勝った側の行で数える: ' + J({ games: t.games, f: t.firstWins, s: t.secondWins, rate: t.firstWinRate }));
  ok(t.reasons.life.firstWins === 2 && t.reasons.life.secondWins === 0 && t.reasons.surrender.secondWins === 1 && t.reasons.disconnect.secondWins === 1, 'D2) 終わり方ごとの内訳: ' + J(t.reasons));
  ok(t.loseRows.first === 1 && t.loseRows.second === 2, 'D3) 負けた側の行(突き合わせ用): ' + J(t.loseRows));
  ok(t.turns.n === 4 && t.turns.avg === 5, 'D4) 平均ターン数: ' + J(t.turns));
  const e = db.tallyFirstPlayer([]);
  ok(e.games === 0 && e.firstWinRate === null && e.turns.avg === null, 'D5) 記録が無い時は 0 試合・勝率なし'); }

console.log = realLog;
console.log('RESULT: ' + (fails ? 'FAIL' : 'PASS'));
setTimeout(() => process.exit(fails ? 1 : 0), 50);
