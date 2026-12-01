// 観戦(100秒おくれ・両者の手札を見せる): おくれる前に手札が漏れない・流れるのは写した時の盤面・スイッチで手札を抜ける。実行: node tests/spectate_delay.test.js
// おくらせない設定(WATCH_DELAY_MS=0)の時の決まりは tests/spectate.test.js が見ている
delete process.env.WATCH_DELAY_MS;
const path = require('path'); const ROOT = path.join(__dirname, '..'); const EventEmitter = require('events'); const fs = require('fs');
const Spectate = require(path.join(ROOT, 'server/spectate.js')); const GameRoom = require(path.join(ROOT, 'server/GameRoom.js')); const db = require(path.join(ROOT, 'server/db.js'));
const { STARTER_DECKS } = require(path.join(ROOT, 'shared/cards.js'));
let fails = 0; const _log = console.log; const ok = (c, l) => { _log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; }; console.log = () => {};
const wait = ms => new Promise(r => setTimeout(r, ms));
db.recordMatch = async () => {};
try { require(path.join(ROOT, 'server/Ranking.js')); } catch (e) {}
const sock = (specName) => { const s = new EventEmitter(); s.got = []; const e = s.emit.bind(s); s.emit = (ev, d) => { s.got.push([ev, d]); return e(ev, d); }; s.specName = specName === true; s.on('resolveResults', () => {}); return s; };
const evs = (s, ev) => s.got.filter(g => g[0] === ev).map(g => g[1]);
const pvp = (n0, n1) => { const room = new GameRoom('sd' + Math.random()); const a = sock(), b = sock(); room.join(a, n0 || 'たろう', STARTER_DECKS.fantasy, 'u_a'); room.join(b, n1 || 'はなこ', STARTER_DECKS.lovecome, 'u_b'); return { room, a, b, gs: room.game }; };
const stop = x => { try { x.room._clearTurnTimer(); x.room._clearAckTimeout(); x.room._clearAllPromptTimeouts(); if (x.room._watchT) clearTimeout(x.room._watchT); } catch (e) {} };
const uids = h => h.map(c => c.uid).join();
const hasCard = (txt, c) => txt.indexOf('"uid":' + JSON.stringify(c.uid) + ',') >= 0 || txt.indexOf('"uid":' + JSON.stringify(c.uid) + '}') >= 0;
const GAME_EVS = ['stateUpdate', 'turnScreen', 'toast', 'resolveResults', 'chainDeclare', 'summonVoice', 'lifeChange', 'turnTimer', 'gameOver', 'log'];
const gameEvs = s => s.got.filter(g => GAME_EVS.includes(g[0]));
// にせの時計(待たせておいた物は、時計を進めてから _watchFlush で流す)
let T = 5000000; Spectate._setClock(() => T);
// 手札のスイッチ: 起動して設定を読めるまでは閉じている。読めたら入る。管理者が変えた後は、遅れて届いた起動時の読み出しで上書きされない
const sw = (() => { const p = require.resolve(path.join(ROOT, 'server/spectate.js')); const keep = require.cache[p]; delete require.cache[p]; const F = require(p); require.cache[p] = keep;
  const a = F.handsOn(); F.initHandsOn(undefined); const b = F.handsOn(); F.initHandsOn(true); const c = F.handsOn(); F.setHandsOn(false); F.initHandsOn(true); const d = F.handsOn();
  const G = (() => { delete require.cache[p]; const m = require(p); require.cache[p] = keep; return m; })(); G.setHandsOn(false); G.initHandsOn(true); const e = G.handsOn();
  return { a, b, c, d, e }; })();
Spectate.initHandsOn(true); // サーバーは起動時に設定を読んで入れる(既定は「見せる」)

(async () => {
  { const x = pvp('たろう', 'はなこ'); const P0 = x.gs.G.players[0], P1 = x.gs.G.players[1]; await wait(30);
    ok(Spectate.DELAY_DEFAULT_MS === 100000 && Spectate.delayMs() === 100000 && x.room._watchDelayMs() === 100000 && x.room._watchOpen() === true && Spectate.handsOn() === true, 'D1) 既定は100秒おくれ・手札を見せる');
    const hand0 = uids(P0.hand), hand1 = uids(P1.hand); const first = P0.hand.concat(P1.hand);
    const w = sock(); const added = x.room.addWatcher(w); const j = evs(w, 'joined')[0], ww = evs(w, 'watchWait')[0];
    ok(added && j && j.spectator === true && j.watchDelay === 100 && j.openHands === true && j.roomId === null && ww && ww.sec >= 1 && ww.sec <= 100 && ww.delay === 100, 'D2) 始まって間もない対戦を見始めると、「あと何秒で映るか」だけが届く(あと ' + (ww && ww.sec) + ' 秒)');
    ok(gameEvs(w).length === 0 && first.length > 0 && first.every(c => !hasCard(JSON.stringify(w.got), c)), 'D3) その時点では盤面も手札も届かない(今の盤面は送らない)');
    // 50秒後に番を進める(先の人が番を終え、後の人が番を始めて1枚引く)
    T += 50000;
    const cp = x.gs.G.cp, cur = cp === 0 ? x.a : x.b, nxt = cp === 0 ? x.b : x.a;
    x.room.handleAction(cur, 'startTurn', {}); await wait(50); x.room.handleAction(cur, 'endTurn', {}); await wait(100); x.room.handleAction(nxt, 'startTurn', {}); await wait(50);
    const known = (hand0 + ',' + hand1).split(','); const drawn = P0.hand.concat(P1.hand).filter(c => known.indexOf(String(c.uid)) < 0);
    T += 49999; x.room._watchFlush();
    ok(gameEvs(w).length === 0, 'D4) 99.999秒たっても、まだ何も流れない');
    T += 1; x.room._watchFlush();
    const st = evs(w, 'stateUpdate'); const s1 = st[st.length - 1];
    ok(st.length >= 1 && s1.openHands === true && s1.spectator === true && s1.isMyTurn === false && uids(s1.me.hand) === hand0 && uids(s1.opp.hand) === hand1 && s1.me.handCount === s1.me.hand.length && s1.opp.handCount === s1.opp.hand.length && s1.logs.length === 0,
      'D5) 100秒で最初の盤面が流れる。両者の手札が入っている(手前 ' + (s1 && s1.me.hand.length) + '枚 / 奥 ' + (s1 && s1.opp.hand && s1.opp.hand.length) + '枚)');
    ok(x.gs.G.cp !== cp && s1.cp === cp && drawn.length >= 1 && drawn.every(c => !hasCard(JSON.stringify(w.got), c)) && !evs(w, 'turnScreen').some(d => d.currentPlayer !== cp),
      'D6) 流れるのは100秒前に写した盤面。その後に進んだ番・引いたカードは、まだ届かない(引いた ' + drawn.length + '枚)');
    // 途中から見始めた人: 今ではなく「観戦者に見えている所」から
    const w2 = sock(); x.room.addWatcher(w2); const j2 = evs(w2, 'joined')[0], st2 = evs(w2, 'stateUpdate');
    ok(j2.turn === s1.turn && j2.currentPlayer === s1.cp && st2.length === 1 && uids(st2[0].me.hand) === hand0 && uids(st2[0].opp.hand) === hand1 && st2[0].cp === cp && evs(w2, 'watchWait').length === 0 && drawn.every(c => !hasCard(JSON.stringify(w2.got), c)),
      'D7) 途中から見始めた人には、今の盤面ではなく、観戦者に見えている所の盤面が届く');
    ok(evs(w2, 'turnTimer').length === 0 && evs(w, 'turnTimer').length >= 1, 'D8) 途中から見始めた人には、残り時間を送らない(今の残り時間も、止まっていた分を引いた不正確な残りも出さない。次の番から出る)');
    // すぐ届く物: 見ている人の数・名前の出し方
    const c2 = (evs(w, 'watchInfo').pop() || {}).count;
    x.room.showName[1] = true; x.room.pushWatchNames(); const nm = (evs(w, 'specNames').pop() || {}).names;
    ok(c2 === 2 && nm && nm.join('/') === 'プレイヤーA/はなこ', 'D9) 見ている人の数と、名前の出し方の変更は、おくらせずにすぐ届く');
    // 名前入りのログ・手札の名前が入る知らせ・対戦のログ
    const nLog = evs(w, 'log').length;
    x.room._logNamed(1, ' は時間切れで割り込みしませんでした'); x.gs.emit('log', 'NARI:ないしょのカード→手札'); x.gs.emit('toast', { msg: 'ないしょのカードは出せません', type: 'info', secret: true });
    const logNow = evs(w, 'log').length;
    T += 50000; x.room._watchFlush(); // ここで、50秒後に進めた分(番の交代・引いた後の盤面)が流れる
    const s2 = evs(w, 'stateUpdate').pop(), ts = evs(w, 'turnScreen');
    ok(s2.cp !== cp && ts.some(d => d.currentPlayer !== cp && d.isYourTurn === false) && drawn.every(c => hasCard(JSON.stringify(s2), c)), 'D10) 進めてから100秒たつと、番の交代と、引いた後の手札が流れる');
    T += 100000; x.room._watchFlush();
    const lw = evs(w, 'log'); const all = JSON.stringify(w.got);
    ok(logNow === nLog && lw.length === nLog + 1 && lw[lw.length - 1] === 'はなこ は時間切れで割り込みしませんでした' && all.indexOf('ないしょ') < 0 && !w.got.some(g => g[0] === 'prompt' || g[0] === 'peekHand'),
      'D11) 名前入りのログも100秒おくれ。対戦のログ・手札の名前が入る知らせ・質問は、手札を見せていても届かない');
    const seq = x.room._watchQ.map(q => q.at); ok(seq.every((v, i) => i === 0 || v >= seq[i - 1]), 'D12) 待たせている物は、写した順に並んでいる');
    // 終わっても、結果は100秒後
    x.room.handleAction(x.a, 'surrender', {}); await wait(100);
    const live = Spectate.liveList(new Map([['r', x.room]]));
    ok(evs(x.b, 'gameOver').length === 1 && evs(w, 'gameOver').length === 0 && x.room.state === 'finished' && Spectate.watchable(x.room) === false && Spectate.joinable(x.room) === true && Spectate.watchTail(x.room) === true && live.count === 1,
      'D13) 対戦が終わっても、観戦者にはまだ結果が届かない。一覧にも載ったまま(すぐ消えると、終わった事が先に分かる)');
    const w3 = sock(); const in3 = x.room.addWatcher(w3);
    T += 100000; x.room._watchFlush();
    const go = evs(w, 'gameOver')[0];
    ok(in3 && go && go.spectator === true && go.winner === 1 && go.loser === 0 && evs(w3, 'gameOver').length === 1 && Spectate.joinable(x.room) === false && Spectate.watchTail(x.room) === false && x.room._watchQ.length === 0 && Spectate.liveList(new Map([['r', x.room]])).count === 0, 'D14) 100秒後に結果が届く。流し終えたら、一覧から外れ、もう入れない');
    { const js = fs.readFileSync(path.join(ROOT, 'server/index.js'), 'utf8');
      const guarded = (js.match(/if \(!Spectate\.watchTail\(room\)\) rooms\.delete\(/g) || []).length, sweep = /if \(Spectate\.watchTail\(room\)\) continue;[^\n]*\n\s*let humans/.test(js);
      const iSave = js.indexOf("await Settings.set('lobby_flags', next)"), iSet = js.indexOf('Spectate.setHandsOn(next.watchHands)');
      ok(guarded === 3 && sweep, 'D24) 流し終えていない対戦の部屋は、2人が抜けても消さない(抜けた時の3か所と定期掃除)');
      ok(iSave > 0 && iSet > iSave && js.indexOf('Spectate.setHandsOn(b.watchHands)') < 0, 'D25) 手札のスイッチは、検証と保存が済んでからメモリに入れる');
      const bj = fs.readFileSync(path.join(ROOT, 'server/board.js'), 'utf8');
      ok(sw.a === false && sw.b === false && sw.c === true && sw.d === false && sw.e === false, 'D26) 手札のスイッチは、設定を読めるまで閉じている。管理者が閉じた後は、遅れて届いた起動時の読み出しで開かない');
      ok((js.match(/Spectate\.setHandsOn\(/g) || []).length === 1 && (js.match(/Spectate\.initHandsOn\(/g) || []).length === 1 && bj.indexOf('setHandsOn') < 0, 'D27) メモリのスイッチを変えるのは、管理用の変更と起動時の読み出しの2か所だけ(ロビーの取得・観戦の開始では入れ直さない)');
      // 起動時の読み出しは、読めなかった時に既定値(見せる)でごまかさない
      const Settings = require(path.join(ROOT, 'server/settings.js')); const og = db.getSetting; let threw = false;
      db.getSetting = async () => { throw new Error('db down'); }; try { await Settings.getStrict('lobby_flags'); } catch (e) { threw = true; }
      const soft = await Settings.get('lobby_flags_test_' + Date.now(), { watchHands: true }); // ふつうの読み方は、読めないと既定値を返す
      db.getSetting = async () => JSON.stringify({ watchHands: false }); const v = await Settings.getStrict('lobby_flags'); db.getSetting = async () => null; const v0 = await Settings.getStrict('lobby_flags'); db.getSetting = og;
      ok(threw && soft.watchHands === true && v.watchHands === false && v0 === undefined && js.indexOf("Settings.getStrict('lobby_flags').then(f => Spectate.initHandsOn(!(f && f.watchHands === false)))") > 0 && js.indexOf('Lobby.getFlags().then(f => Spectate.initHandsOn') < 0,
        'D28) 起動時にDBを読めなかったら、手札のスイッチは閉じたまま読み直す(既定値の「見せる」で開かない)');
      const h = js.slice(js.indexOf("app.post('/api/app/lobby-flags'"), js.indexOf("await Settings.set('lobby_flags', next)"));
      ok(/let _lobbyFlagsQueue = Promise\.resolve\(\);\napp\.post\('\/api\/app\/lobby-flags', \(req, res\) => \{ _lobbyFlagsQueue = _lobbyFlagsQueue\.then\(\(\) => updateLobbyFlags\(req, res\)\)/.test(js) && (js.match(/updateLobbyFlags\(/g) || []).length === 2,
        'D30) 管理用の設定変更は1つずつ順番に行う(2つ重なっても、先に読んだ古い値で上書きしない)');
      ok(h.indexOf("const stored = await Settings.getStrict('lobby_flags'); const cur = Object.assign({}, Lobby.DEFAULT_FLAGS, stored || {});") > 0 && h.indexOf('Lobby.getFlags()') < 0,
        'D29) 管理用の設定変更は、元の設定を読めなかったら何も保存しない(ほかの項目を変えただけで、閉じた手札のスイッチが既定値に戻らない)'); }
    stop(x); }

  // ロビーのスイッチ watchHands を閉じる → その時から、流れる盤面は手札なし
  { const y = pvp(); const P0 = y.gs.G.players[0], P1 = y.gs.G.players[1]; await wait(30); const w = sock(); y.room.addWatcher(w);
    const both = P0.hand.concat(P1.hand), n0 = P0.hand.length, n1 = P1.hand.length;
    const inQueue = both.every(c => y.room._watchQ.some(q => q.j && hasCard(q.j, c)));
    Spectate.setHandsOn(false);
    T += 100000; y.room._watchFlush();
    const s = evs(w, 'stateUpdate').pop(); const wl = sock(); y.room.addWatcher(wl); const jl = evs(wl, 'joined')[0], sl = evs(wl, 'stateUpdate')[0];
    const txt = JSON.stringify(w.got) + JSON.stringify(wl.got); const lv = Spectate.liveList(new Map([['r', y.room]]));
    ok(inQueue && s && s.openHands === false && s.me.hand.length === 0 && s.opp.hand === undefined && s.me.handCount === n0 && s.opp.handCount === n1 && both.every(c => !hasCard(txt, c)) && jl.openHands === false && sl.me.hand.length === 0 && sl.opp.hand === undefined && lv.open === false && lv.delay === 100,
      'D15) スイッチを閉じると、もう写してあった盤面も手札を抜いて流れる(枚数だけ ' + (s && s.me.handCount) + ' / ' + (s && s.opp.handCount) + ')。途中から来た人にも手札は届かない');
    Spectate.setHandsOn(true);
    const cur = y.gs.G.cp === 0 ? y.a : y.b; y.room.handleAction(cur, 'startTurn', {}); await wait(50);
    T += 100000; y.room._watchFlush(); const s2 = evs(w, 'stateUpdate').pop(); const lv2 = Spectate.liveList(new Map([['r', y.room]]));
    ok(s2.openHands === true && s2.me.hand.length === P0.hand.length && s2.opp.hand.length === P1.hand.length && lv2.open === true && lv2.count === 1, 'D16) スイッチを開け直すと、また手札つきで流れる');
    Spectate.setHandsOn('x'); const d1 = Spectate.handsOn(); Spectate.setHandsOn(undefined); const d2 = Spectate.handsOn(); Spectate.setHandsOn(false); const d3 = Spectate.handsOn(); Spectate.setHandsOn(undefined); const d4 = Spectate.handsOn(); Spectate.setHandsOn(true);
    ok(d1 === true && d2 === true && d3 === false && d4 === false, 'D17) スイッチは、はっきり true/false が来た時だけ変わる(設定を読めなかった時に、閉じてあったスイッチが開かない)');
    // 名前入りのログ: 写した後に名前を伏せ直したら、後から流れるログにも名前は出ない
    y.room.showName[1] = true; y.room._logNamed(1, ' は時間切れ(操作なし)。次も操作がなければ敗北'); y.room.showName[1] = false;
    const lst = Spectate.liveList(new Map([['r', y.room]])).list[0]; const liveTurn = y.gs.G.turn;
    T += 100000; y.room._watchFlush(); const lg = evs(w, 'log').pop();
    ok(lg === 'プレイヤーB は時間切れ(操作なし)。次も操作がなければ敗北' && JSON.stringify(w.got).indexOf('はなこ') < 0, 'D22) 名前入りのログの名前は、流す時の設定で決まる(伏せ直した人の名前は出ない: ' + lg + ')');
    ok(lst && lst.turn === (y.room._watchTurn || 1) && lst.turn <= liveTurn, 'D23) 一覧の「Nターン目」は、観戦者に見えている所のターン(' + (lst && lst.turn) + ')');
    stop(y); }

  // おくれが短い設定(30秒未満)では、手札を写さない
  { process.env.WATCH_DELAY_MS = '5000'; const z = pvp(); const P0 = z.gs.G.players[0], P1 = z.gs.G.players[1]; await wait(30); const w = sock(); z.room.addWatcher(w);
    const both = P0.hand.concat(P1.hand); const qtxt = z.room._watchQ.map(q => q.j || '').join('\n');
    T += 5000; z.room._watchFlush(); const s = evs(w, 'stateUpdate').pop(), j = evs(w, 'joined')[0];
    ok(z.room._watchOpen() === false && both.length > 0 && both.every(c => !hasCard(qtxt, c)) && s && s.openHands === false && s.me.hand.length === 0 && s.opp.hand === undefined && s.me.handCount === P0.hand.length && j.watchDelay === 5 && j.openHands === false,
      'D18) おくれが30秒より短い設定では、手札を写しもしない(5秒おくれで、枚数だけの盤面が流れる)');
    process.env.WATCH_DELAY_MS = '0'; const z0 = Spectate.delayMs(); process.env.WATCH_DELAY_MS = 'abc'; const z1 = Spectate.delayMs(); process.env.WATCH_DELAY_MS = '99999999'; const z2 = Spectate.delayMs(); delete process.env.WATCH_DELAY_MS;
    ok(z0 === 0 && z1 === 0 && z2 === 600000 && Spectate.delayMs() === 100000, 'D19) おくれの設定: 0・数字でない物は「おくらせない(手札も見せない)」、上限は10分');
    stop(z); }

  // 1人用の対戦は写さない / 待たせる量の上限
  { const ai = new GameRoom('aiD'); ai.join(sock(), 'P', STARTER_DECKS.fantasy, 'u_c'); ai.joinAI(null); await wait(60);
    ok(!ai._watchQ || ai._watchQ.length === 0, 'D20) CPU戦など1人用の対戦は、観戦用に写さない');
    if (ai.ai) ai.ai.stop(); stop({ room: ai });
    const v = pvp(); await wait(30); const w = sock(); v.room.addWatcher(w);
    v.room._toWatchers('gameOver', { winner: 0, loser: 1, spectator: true });
    for (let i = 0; i < Spectate.QUEUE_MAX + 400; i++) v.room._toWatchers('toast', { msg: 'x' + i });
    const q = v.room._watchQ;
    ok(q.length <= Spectate.QUEUE_MAX && q.some(x => x.ev === 'gameOver') && q[q.length - 1].j.indexOf('x' + (Spectate.QUEUE_MAX + 399)) >= 0 && gameEvs(w).length === 0 && v.room._watchBytes === q.reduce((n, x) => n + (x.j ? x.j.length : 0), 0),
      'D21) 待たせる量が上限を超えたら古い物から捨てる(早く流すことはしない・結果は捨てない。残り ' + q.length + ' 個)');
    stop(v); }

  // 画面側: 手札が見える対戦では表向きのまま・奥の人の手札は上の列に絵で並ぶ
  { const src = fs.readFileSync(path.join(ROOT, 'client/spectate.js'), 'utf8'), src2 = fs.readFileSync(path.join(ROOT, 'client/opp_hand_display.js'), 'utf8');
    const el = {}; const made = []; const handlers = {}; const ls = {};
    const mkEl = () => { const e = { hidden: false, innerHTML: '', textContent: '', checked: false, style: {}, children: [], cls: [], querySelectorAll: () => [], querySelector: () => null, appendChild() {}, getBoundingClientRect: () => ({ width: 20 }) };
      e.classList = { add: c => { if (!e.cls.includes(c)) e.cls.push(c); }, remove: c => { e.cls = e.cls.filter(x => x !== c); }, toggle() {}, contains: c => e.cls.includes(c) }; made.push(e); return e; };
    ['lobbyWatch', 'lobbyWatchList', 'lobbyWatchCount', 'lobbyWatchNote', 'specNameChk', 'gameScreen', 'myHand', 'myHandMobile', 'specPill', 'oppInfo'].forEach(k => { el[k] = mkEl(); });
    const env = { window: { addEventListener() {} }, document: { readyState: 'complete', getElementById: k => el[k] || null, querySelector: () => null, createElement: mkEl, addEventListener() {}, body: { className: '', classList: { contains: () => false } } },
      localStorage: { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); } }, MutationObserver: function () { this.observe = () => {}; },
      socket: { on: (e, f) => { handlers[e] = f; }, emit() {} }, _sockAuth: {}, _playerNames: ['たろう', '<b>はなこ</b>'], showModal() {}, closeModal() {}, showScreen() {}, _assignNyanko() {}, location: { reload() {} },
      renderCard: (c, zone, i, isOpp) => '[' + zone + ':' + c.name + ':' + (isOpp ? 'opp' : 'me') + ']', cardArt: c => c.art, setTimeout: () => 0, setInterval: () => 0, clearInterval() {} };
    new Function('env', 'with (env) {' + src + '\n' + src2 + '}')(env); const S = env.window.Spectate, O = env.window.OppHandDisplay; const box = made[made.length - 1]; // 上の小さい列(opp_hand_display.js が作る)
    env.window._isSpectator = true;
    S.renderLive({ count: 1, list: [], delay: 100, open: true }, true); const note1 = el.lobbyWatchNote.textContent;
    S.renderLive({ count: 1, list: [], delay: 100, open: false }, true); const note2 = el.lobbyWatchNote.textContent;
    S.renderLive({ count: 1, list: [] }, true); const note3 = el.lobbyWatchNote.textContent;
    ok(note1 === '手札も見える・100秒おくれ' && note2 === '見るだけ・100秒おくれ' && note3 === '見るだけ・手札は見えません', 'C1) ロビーの説明は、サーバーの設定に合わせて変わる(' + note1 + ' / ' + note2 + ' / ' + note3 + ')');
    S.onJoined({ watchDelay: 100, openHands: true });
    handlers.watchWait({ sec: 42, delay: 100 }); const waitEl = made[made.length - 1];
    ok(/あと <i>4[12]<\/i> 秒/.test(waitEl.innerHTML) && waitEl.innerHTML.indexOf('100秒おくれ') >= 0 && el.specPill.innerHTML.indexOf('100秒おくれ') >= 0, 'C2) まだ映っていない間は「あと何秒」を出す。観戦中の札に「100秒おくれ」と出る');
    el.myHand.innerHTML = 'FACEUP'; el.myHandMobile.innerHTML = 'FACEUP';
    S.afterRender({ openHands: true, cp: 0, me: { hand: [{ uid: 1, name: 'カエラ' }], handCount: 1 }, opp: { handCount: 2, hand: [{ uid: 7, id: 'kaera', name: 'カエラ', art: 'img/ka"e)ra.jpg' }, { uid: 8, id: 'membership', name: '<i>メン</i>' }] } });
    const open = box.innerHTML;
    ok(el.myHand.innerHTML === 'FACEUP' && el.myHandMobile.innerHTML === 'FACEUP' && env.window._specOppHand.length === 2, 'C3) 手札が見える対戦では、手前の手札を裏向きに描き直さない');
    ok((open.match(/opp-hand-open/g) || []).length === 2 && open.indexOf('url(&quot;img/kaera.jpg&quot;)') >= 0 && open.indexOf('no-art') >= 0 && open.indexOf('<i>') < 0 && open.indexOf('&lt;i') >= 0 && box.cls.includes('spec-open'),
      'C4) 奥の人の手札は、上の列に絵を表向きで並べる(絵の無いカードは名前の頭・記号は文字にする)');
    S.toggleOppHand(); const panel = made[made.length - 1];
    ok(panel.id === 'specOppPanel' && panel.innerHTML.indexOf('の手札(2)') >= 0 && panel.innerHTML.indexOf('[hand:カエラ:opp]') >= 0 && panel.innerHTML.indexOf('<b>はなこ') < 0 && panel.innerHTML.indexOf('&lt;b&gt;') >= 0, 'C5) 上の列をタップすると、奥の人の手札が大きく開く(名前の記号は文字にする)');
    // 手札が届かない対戦(スイッチが閉じている)では、今までどおり裏向き
    S.afterRender({ openHands: false, cp: 0, me: { hand: [], handCount: 4 }, opp: { handCount: 3 } }); el.oppInfo.textContent = 'ゴミ箱0 デッキ40 手札3'; O.update();
    ok((el.myHand.innerHTML.match(/spec-back/g) || []).length === 4 && env.window._specOppHand === null && (box.innerHTML.match(/opp-hand-card/g) || []).length === 3 && box.innerHTML.indexOf('opp-hand-open') < 0 && !box.cls.includes('spec-open'),
      'C6) 手札が届かない対戦では、手前も奥も裏向きで枚数だけ出す');
    // 同じ枚数のまま、表向き→ふつうの対戦に移った時も、裏向きに戻る
    S.afterRender({ openHands: true, cp: 0, me: { hand: [], handCount: 0 }, opp: { handCount: 3, hand: [{ uid: 1, name: 'a', art: 'a.jpg' }, { uid: 2, name: 'b', art: 'b.jpg' }, { uid: 3, name: 'c', art: 'c.jpg' }] } });
    const before = box.innerHTML.indexOf('opp-hand-open') >= 0; env.window._isSpectator = false; S.cleanup();
    ok(before && box.innerHTML.indexOf('opp-hand-open') < 0 && (box.innerHTML.match(/opp-hand-card/g) || []).length === 3 && env.window._specOppHand === null, 'C7) 観戦をやめてふつうの対戦に移ると、奥の手札は裏向きに戻る(枚数が同じでも)'); }

  _log('RESULT: ' + (fails ? 'FAIL (' + fails + ')' : 'PASS')); process.exit(fails ? 1 : 0);
})();
