// 観戦: 手札が漏れない・名前を明かさない・操作が通らない・対象は対人戦だけ。実行: node tests/spectate.test.js
process.env.WATCH_DELAY_MS = '0'; // このテストは「おくらせない設定」の決まりを見る(すぐ届く・手札は伏せる)。既定の100秒おくれ・手札つきは tests/spectate_delay.test.js
const path = require('path'); const ROOT = path.join(__dirname, '..'); const EventEmitter = require('events'); const fs = require('fs');
const Spectate = require(path.join(ROOT, 'server/spectate.js')); const GameRoom = require(path.join(ROOT, 'server/GameRoom.js')); const db = require(path.join(ROOT, 'server/db.js'));
const { STARTER_DECKS } = require(path.join(ROOT, 'shared/cards.js'));
let fails = 0; const _log = console.log; const ok = (c, l) => { _log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; }; console.log = () => {};
const wait = ms => new Promise(r => setTimeout(r, ms));
db.recordMatch = async () => {};
try { require(path.join(ROOT, 'server/Ranking.js')); } catch (e) {}
// 受け取ったものを全部覚える接続
const sock = (specName) => { const s = new EventEmitter(); s.got = []; const e = s.emit.bind(s); s.emit = (ev, d) => { s.got.push([ev, d]); return e(ev, d); }; s.specName = specName === true; s.on('resolveResults', () => {}); return s; };
const evs = (s, ev) => s.got.filter(g => g[0] === ev).map(g => g[1]);
const pvp = (n0, n1, show0, show1) => { const room = new GameRoom('sp' + Math.random()); const a = sock(show0), b = sock(show1); room.join(a, n0 || 'たろう', STARTER_DECKS.fantasy, 'u_a'); room.join(b, n1 || 'はなこ', STARTER_DECKS.lovecome, 'u_b'); return { room, a, b, gs: room.game }; };
const stop = x => { try { x.room._clearTurnTimer(); x.room._clearAckTimeout(); x.room._clearAllPromptTimeouts(); } catch (e) {} };

(async () => {
  { const x = pvp(); const ai = new GameRoom('ai1'); ai.join(sock(), 'P', STARTER_DECKS.fantasy, 'u_c'); ai.joinAI(null);
    const tr = new GameRoom('tr1'); tr.isTraining = true; tr.trainingSetup = require(path.join(ROOT, 'server/training.js')).cleanSetup({}); tr.join(sock(), 'P', STARTER_DECKS.fantasy, 'u_d'); tr.joinAI(null);
    const waitRoom = new GameRoom('w1'); waitRoom.join(sock(), 'P', STARTER_DECKS.fantasy, 'u_e');
    ok(Spectate.watchable(x.room) && !Spectate.watchable(ai) && !Spectate.watchable(tr) && !Spectate.watchable(waitRoom) && !Spectate.watchable(null), 'S1) 見られるのは進行中の対人戦だけ(CPU戦・トレーニング・待機中は対象外)');
    ok(tr.addWatcher(sock()) === false && ai.addWatcher(sock()) === false, 'S2) 対象外の部屋には入れない');
    stop(x); if (ai.ai) ai.ai.stop(); if (tr.ai) tr.ai.stop(); }

  { const x = pvp('たろう', 'はなこ', false, false);
    const n1 = Spectate.names(x.room).join('/');
    x.room.showName = [true, false]; const n2 = Spectate.names(x.room).join('/');
    x.room.showName = [true, true]; x.room.names = ['ゲスト', 'はなこ']; const n3 = Spectate.names(x.room).join('/');
    ok(n1 === 'プレイヤーA/プレイヤーB' && n2 === 'たろう/プレイヤーB' && n3 === 'プレイヤーA/はなこ', 'S3) 名前は本人が出す設定の時だけ(' + n1 + ' → ' + n2 + ' → ' + n3 + ')');
    const y = pvp('たろう', 'はなこ', true, false); ok(y.room.showName[0] === true && y.room.showName[1] === false, 'S4) 席に着いた時の設定を覚える');
    stop(x); stop(y); }

  { const x = pvp('たろう', 'はなこ'); const w = sock();
    const added = x.room.addWatcher(w); const j = evs(w, 'joined')[0], st = evs(w, 'stateUpdate')[0];
    const P0 = x.gs.G.players[0], P1 = x.gs.G.players[1]; const txt = JSON.stringify(w.got);
    const leak = P0.hand.concat(P1.hand).filter(c => c.uid !== undefined && txt.indexOf('"uid":' + JSON.stringify(c.uid)) >= 0);
    ok(added && j && j.spectator === true && j.roomId === null && j.names.join('/') === 'プレイヤーA/プレイヤーB' && w.roomId === undefined && w.seat === undefined, 'S5) 観戦を始めると、席も部屋のIDも持たずに入る・名前は伏せてある');
    ok(st && st.spectator === true && st.isMyTurn === false && Array.isArray(st.me.hand) && st.me.hand.length === 0 && st.me.handCount === P0.hand.length && st.opp.handCount === P1.hand.length && st.opp.hand === undefined && P0.hand.length > 0, 'S6) 届く盤面は手札が枚数だけ(手前 ' + (st && st.me.handCount) + '枚 / 奥 ' + (st && st.opp.handCount) + '枚)');
    ok(leak.length === 0 && txt.indexOf('たろう') < 0 && txt.indexOf('はなこ') < 0, 'S7) 手札のカードも本当の名前も、観戦者に届いた物のどこにも無い');
    // 番を進める: 観戦者にも番の知らせと盤面が届く。質問(prompt)・手札を見る(peekHand)は届かない
    const cp = x.gs.G.cp, cur = cp === 0 ? x.a : x.b; const n0 = w.got.length;
    x.room.handleAction(cur, 'startTurn', {}); await wait(50);
    // 観戦者の操作は通らない
    const turnBefore = x.gs.G.turn, cpBefore = x.gs.G.cp, phaseBefore = x.gs.G.phase;
    x.room.handleAction(w, 'endTurn', {}); x.room.handleAction(w, 'surrender', {}); x.room.handleAction(w, 'startCombat', {}); await wait(50);
    ok(x.room.state === 'playing' && !x.gs._gameOver && x.gs.G.cp === cpBefore && x.gs.G.turn === turnBefore && x.gs.G.phase === phaseBefore, 'S8) 観戦者が操作を送っても何も起きない(降参・ターン終了・戦闘)');
    x.room.handleAction(cur, 'endTurn', {}); await wait(100);
    const after = w.got.slice(n0).map(g => g[0]);
    ok(after.includes('stateUpdate') && after.includes('turnScreen') && evs(w, 'turnScreen').every(d => d.isYourTurn === false) && !w.got.some(g => g[0] === 'prompt' || g[0] === 'peekHand'), 'S9) 番の知らせ・盤面は届く。質問と手札を見る物は届かない');
    ok(evs(w, 'stateUpdate').every(s => s.me.hand.length === 0 && s.spectator === true), 'S10) その後に届く盤面も全部、手札は抜いてある(' + evs(w, 'stateUpdate').length + '回)');
    // 名前入りのログ
    x.room._logNamed(1, ' は時間切れで割り込みしませんでした');
    const la = evs(x.a, 'log').pop(), lw = evs(w, 'log').pop();
    ok(la === 'はなこ は時間切れで割り込みしませんでした' && lw === 'プレイヤーB は時間切れで割り込みしませんでした', 'S11) 名前入りのログは、観戦者には呼び名で届く(' + lw + ')');
    // 名前を出す設定に変えた
    x.room.showName[1] = true; x.room.pushWatchNames();
    ok((evs(w, 'specNames').pop() || {}).names.join('/') === 'プレイヤーA/はなこ', 'S12) 対戦の途中で名前を出す設定にすると、観戦者の表示に届く');
    // 見ている人の数・やめる
    const w2 = sock(); x.room.addWatcher(w2); const c2 = (evs(w, 'watchInfo').pop() || {}).count; x.room.removeWatcher(w2); const c1 = (evs(w, 'watchInfo').pop() || {}).count;
    ok(c2 === 2 && c1 === 1 && w2.watchRoom === null && w.watchRoom === x.room, 'S13) 見ている人の数が届く・やめると減る(' + c2 + ' → ' + c1 + ')');
    // 降参で終わる → 観戦者にも結果
    x.room.handleAction(x.a, 'surrender', {}); await wait(100);
    const go = evs(w, 'gameOver')[0];
    ok(go && go.spectator === true && go.winner === 1 && go.loser === 0 && go.reason === 'surrender' && !Spectate.watchable(x.room), 'S14) 対戦が終わると結果が届く(勝ち=席' + (go && go.winner) + '・' + (go && go.reason) + ')。終わった対戦は一覧から外れる');
    stop(x); }

  { const x = pvp('<svg/onload=alert(1)>', 'はなこ', true, false); const w = sock(); x.room.addWatcher(w);
    x.gs.log('NARI:ないしょのカード→手札'); x.gs.emit('stateUpdate');
    const st = evs(w, 'stateUpdate').pop();
    ok(!JSON.stringify(w.got).includes('ないしょのカード') && st.logs.length === 0 && evs(x.a, 'log').includes('NARI:ないしょのカード→手札'), 'S25) 対戦のログ(手札に加えたカードの名前が入る物がある)は、観戦者に届かない。盤面に付く履歴も空');
    x.room._logNamed(0, ' は時間切れで割り込みしませんでした');
    const la = evs(x.b, 'log').pop(), lw = evs(w, 'log').pop();
    ok(la.indexOf('<svg') < 0 && lw.indexOf('<svg') < 0 && lw.indexOf('&lt;svg') === 0 && la.indexOf('&lt;svg') === 0, 'S26) 名前に記号が入っていても、ログの中では文字になる(対戦者にも観戦者にも)');
    // 出そうとして出せなかった手札のカード(名前入りの知らせ)は、対戦している2人には今までどおり届き、観戦者には届かない
    const nT = evs(w, 'toast').length; x.gs.toast('動画復元: ゴミ箱に出せる投稿キャラがいません', 'info', null, { secret: true }); x.gs.toast('ブロックなし', 'info');
    x.gs.emit('resolveResults', { results: [{ type: 'effect', desc: 'd', sub: [{ text: 'ひみつ', secret: true }, { text: 'おおやけ' }] }] });
    const wT = evs(w, 'toast').slice(nT).map(t => t.msg), aT = evs(x.a, 'toast').map(t => t.msg), wR = evs(w, 'resolveResults').pop(), aR = evs(x.a, 'resolveResults').pop();
    ok(wT.join() === 'ブロックなし' && aT.includes('動画復元: ゴミ箱に出せる投稿キャラがいません') && wR.results[0].sub.map(s => s.text).join() === 'おおやけ' && aR.results[0].sub.length === 2, 'S30) 手札に残っているカードの名前が入る知らせは、観戦者にだけ届かない');
    x.room._clearAckTimeout(); x.gs._awaitingAck = false;
    const src = fs.readFileSync(path.join(ROOT, 'server/GameState.js'), 'utf8');
    ok((src.match(/null, \{ only: playerIdx \}\)/g) || []).length === 4, 'S31) 手札のカードを出せなかった時の知らせ4か所は、本人にだけ届ける指定になっている');
    const dead = sock(); dead.connected = false; ok(x.room.addWatcher(dead) === false && !x.room.spectators.has(dead), 'S27) 切れた接続は観戦者に入れない');
    stop(x); }
  { const room = new GameRoom('sp_hold'); const old = sock(true), neu = sock(false), b = sock(false);
    room.join(old, 'たろう', STARTER_DECKS.fantasy, 'u_a'); room.sockets[0] = neu; neu.seat = 0; neu.roomId = room.roomId; // 待機中に、同じ人の接続が入れ替わった(募集を出したまま戻ってきた時)
    room.join(b, 'はなこ', STARTER_DECKS.lovecome, 'u_b');
    ok(room.state === 'playing' && room.showName[0] === false && Spectate.names(room)[0] === 'プレイヤーA', 'S28) 名前を出す設定は、始まる時に席にいる接続のもので決まる(古い接続の「出す」が残らない)');
    stop({ room }); }

  // 実際に「動画復元」をゴミ箱が空の時に出そうとする: 本人には知らせが届き、相手にも観戦者にもカードの名前が一切届かない(手札に残るため)
  { const { makeCard, CARD_DB } = require(path.join(ROOT, 'shared/cards.js')); const x = pvp(); const w = sock(); x.room.addWatcher(w);
    const cp = x.gs.G.cp, me = cp === 0 ? x.a : x.b, opp = cp === 0 ? x.b : x.a, P = x.gs.G.players[cp];
    x.room.handleAction(me, 'startTurn', {}); await wait(50);
    const fuku = makeCard(CARD_DB.find(c => c.id === 'douga_fukugen')), kawa = makeCard(CARD_DB.find(c => c.id === 'kawauso_kawaiso'));
    P.hand = [fuku, kawa]; P.grave = []; P.mana = []; for (let k = 0; k < 8; k++) { const m = makeCard(CARD_DB.find(c => c.id === 'kaera')); m.manaTapped = false; P.mana.push(m); }
    const n = [me.got.length, opp.got.length, w.got.length];
    x.room.handleAction(me, 'playCard', { idx: 0 }); x.room.handleAction(me, 'playCard', { idx: 1 }); await wait(100);
    const mine = me.got.slice(n[0]).filter(g => g[0] === 'toast').map(g => g[1].msg), oppTxt = JSON.stringify(opp.got.slice(n[1])), wTxt = JSON.stringify(w.got.slice(n[2]));
    ok(P.hand.length === 2 && mine.length === 2 && mine[0].indexOf(fuku.name) === 0 && mine[1].indexOf(kawa.name) === 0 && me.got.slice(n[0]).every(g => g[0] !== 'toast' || (g[1].only === undefined && g[1].secret === undefined)), 'S32) 出せなかった時: カードは手札に残り、本人には知らせが届く(' + mine.join(' / ') + ')');
    ok(oppTxt.indexOf(fuku.name) < 0 && oppTxt.indexOf(kawa.name) < 0 && wTxt.indexOf(fuku.name) < 0 && wTxt.indexOf(kawa.name) < 0 && opp.got.slice(n[1]).some(g => g[0] === 'stateUpdate'), 'S33) 相手にも観戦者にも、そのカードの名前はどこからも届かない(知らせ・ログ・盤面の履歴)');
    stop(x); }

  // 公開前のカードが入ったデッキの対戦は、観戦できない(先行テストの人どうしの対戦で、公開前のカードが見えてしまうため)。公開されたら見られる
  { const Release = require(path.join(ROOT, 'server/release.js')); const x = pvp();
    Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: false } });
    const before = Spectate.watchable(x.room);
    x.room.deckDefs[1] = x.room.deckDefs[1].concat([{ id: 'atria', count: 1 }]);
    const closed = Spectate.watchable(x.room), list = Spectate.liveList(new Map([[x.room.roomId, x.room]])).count, add = x.room.addWatcher(sock());
    Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: true } });
    const opened = Spectate.watchable(x.room);
    Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: false } });
    ok(before === true && closed === false && list === 0 && add === false && opened === true, 'S34) 公開前のカードが入ったデッキの対戦は一覧に出ず、観戦もできない。公開されたら見られる');
    // 公開中に見始めた後で、スイッチを閉じ直した: 次の知らせの時に観戦を終わらせる(盤面を送り続けない)
    Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: true } });
    const w = sock(); const joined = x.room.addWatcher(w); const n0 = evs(w, 'stateUpdate').length;
    Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: false } });
    x.gs.emit('stateUpdate'); x.gs.emit('toast', { msg: 'x' });
    ok(joined === true && evs(w, 'stateUpdate').length === n0 && evs(w, 'spectateFailed').length === 1 && evs(w, 'toast').length === 0 && x.room.spectators.size === 0 && w.watchRoom === null, 'S37) 見ている最中に公開を閉じ直したら、その対戦の観戦は終わる(その後の盤面は届かない)');
    stop(x); }
  // 掲示板のカード添付: 配布済みアプリ向けの「描かれた一覧から公開前のカードを外す」処理
  { const src = fs.readFileSync(path.join(ROOT, 'shared/cards.js'), 'utf8'); const removed = [];
    const cell = id => ({ getAttribute: () => id, parentNode: { removeChild: () => removed.push(id) } });
    const grid = { querySelectorAll: () => [cell('tomo'), cell('atria'), cell('steil'), cell('kaera')] };
    const env = { module: undefined, window: undefined, document: undefined, isHiddenNewCard: id => id === 'atria' || id === 'steil' };
    const fn = new Function('env', 'with (env) {' + src + '; return hideUnreleasedInBoardPicker; }')(env);
    const n = fn({ getElementById: id => (id === 'boardCardGrid' ? grid : null) }), none = fn({ getElementById: () => null });
    const bjs = fs.readFileSync(path.join(ROOT, 'client/board.js'), 'utf8'), sjs = fs.readFileSync(path.join(ROOT, 'server/board.js'), 'utf8');
    ok(n === 2 && removed.join() === 'atria,steil' && none === 0 && bjs.indexOf('isHiddenNewCard(c.id)') >= 0 && sjs.indexOf("!cardIsPublic(CARD_BY_ID.get(cardId))") >= 0 && sjs.indexOf("(c && cardIsPublic(c)) ?") >= 0, 'S35) 掲示板のカード添付: 公開前のカードは一覧から外れ(新旧どちらの画面でも)、サーバーも添付を断り、付いている投稿でも出さない');
    const Release = require(path.join(ROOT, 'server/release.js')); const { CARD_DB } = require(path.join(ROOT, 'shared/cards.js')); const at = CARD_DB.find(c => c.id === 'atria'), tomo = CARD_DB.find(c => c.id === 'tomo');
    Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: false }, preview: ['u_tester'] });
    const closed = [Release.cardVisibleTo(at, null), Release.cardVisibleTo(at, 'u_tester'), Release.cardVisibleTo(tomo, null)];
    Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: true } }); const open = Release.cardVisibleTo(at, null);
    Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: false } });
    ok(closed[0] === false && closed[2] === true && open === true, 'S36) 「全員に公開されているか」の判定: 閉じている間は不可(先行テストの人に見えていても=' + closed[1] + ')・ふつうのカードは可・開けたら可'); }

  { const x = pvp(); const w = sock(); x.room.addWatcher(w); x.room.leave(x.b, 1);
    const go = evs(w, 'gameOver')[0]; ok(go && go.winner === 0 && go.reason === 'disconnect' && go.spectator === true, 'S15) 片方が抜けて終わった時も、観戦者に結果が届く'); stop(x); }

  { const x = pvp(); let n = 0; for (let i = 0; i < Spectate.MAX_WATCHERS + 3; i++) if (x.room.addWatcher(sock())) n++;
    ok(n === Spectate.MAX_WATCHERS && x.room.spectators.size === Spectate.MAX_WATCHERS, 'S16) 同時に見られるのは ' + Spectate.MAX_WATCHERS + ' 人まで'); stop(x); }

  { const rooms = new Map(); const xs = [];
    for (let i = 0; i < 7; i++) { const x = pvp('名前' + i, 'あいて' + i, i === 6, false); x.room.startedAt = 1000 + i; rooms.set(x.room.roomId, x.room); xs.push(x); }
    const ai = new GameRoom('ai2'); ai.join(sock(), 'P', STARTER_DECKS.fantasy, 'u_c'); ai.joinAI(null); rooms.set('ai2', ai);
    xs[6].room.addWatcher(sock());
    const L = Spectate.liveList(rooms), top = L.list[0];
    ok(L.count === 7 && L.list.length === 5 && top.a === '名前6' && top.b === 'プレイヤーB' && top.watchers === 1 && /^[0-9a-f]{16}$/.test(top.id) && top.id !== xs[6].room.roomId && L.list[1].a === 'プレイヤーA', 'S17) 一覧は新しい順に5件・件数は全部・部屋のIDは出さない・名前は出す設定の人だけ');
    ok(Spectate.findByWatchId(rooms, top.id) === xs[6].room && Spectate.findByWatchId(rooms, 'x') === null && Spectate.findByWatchId(rooms, null) === null && Spectate.findByWatchId(rooms, xs[6].room.roomId) === null, 'S18) 観戦の合言葉でだけ部屋を引ける(部屋のIDでは引けない)');
    const txt = JSON.stringify(L); ok(txt.indexOf('あいて') < 0 && txt.indexOf('名前0') < 0, 'S19) 一覧にも、出していない人の名前は入らない');
    xs.forEach(stop); if (ai.ai) ai.ai.stop(); }

  // 画面側(client/spectate.js): 他の人の名前をそのまま画面に書かない・設定の保存
  { const src = fs.readFileSync(path.join(ROOT, 'client/spectate.js'), 'utf8'); const el = {}; const ls = {}; const sent = [];
    const mkEl = () => ({ hidden: false, innerHTML: '', textContent: '', checked: false, classList: { add() {}, toggle() {} }, querySelectorAll: () => [], querySelector: () => null, appendChild() {} });
    ['lobbyWatch', 'lobbyWatchList', 'lobbyWatchCount', 'specNameChk'].forEach(k => { el[k] = mkEl(); });
    const env = { window: {}, document: { getElementById: k => el[k] || null, querySelector: () => null, createElement: mkEl, body: { className: '' } }, localStorage: { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); } },
      socket: { on() {}, emit: (e, d) => sent.push([e, d]) }, _sockAuth: {}, _playerNames: ['<b>x</b>', null], showModal() {}, closeModal() {}, location: { reload() {} } };
    new Function('env', 'with (env) {' + src + '}')(env); const S = env.window.Spectate;
    S.renderLive({ count: 1, list: [{ id: 'abc"><script>', a: '<img src=x onerror=1>', b: 'プレイヤーB', turn: '3<i>', watchers: 2 }] }, true);
    const h = el.lobbyWatchList.innerHTML;
    ok(h.indexOf('<img') < 0 && h.indexOf('<script') < 0 && h.indexOf('&lt;img') >= 0 && h.indexOf('3ターン目') >= 0 && el.lobbyWatch.hidden === false && el.lobbyWatchCount.textContent === '1件', 'S20) 一覧: 名前や合言葉に記号が入っていても、そのまま画面の部品にならない');
    S.renderLive({ count: 3, list: [] }, false); ok(el.lobbyWatch.hidden === true, 'S21) スイッチが閉じている間は、いま対戦中の枠を出さない');
    const r = S.resultHTML(0, 'surrender'), t = S.turnBannerHTML(0, 2);
    ok(r.indexOf('<b>x</b>') < 0 && r.indexOf('&lt;b&gt;x&lt;/b&gt; の勝ち') >= 0 && r.indexOf('プレイヤーB が降参しました') >= 0 && t.indexOf('<b>x</b>') < 0 && t.indexOf('Turn 2') >= 0, 'S22) 結果・番の表示も名前をそのまま書かない');
    S.setShowName(true); const on = ls.salvado_spec_name === '1' && env._sockAuth.specName === true && sent.some(x => x[0] === 'specPref' && x[1].showName === true);
    S.setShowName(false); ok(on && ls.salvado_spec_name === '0' && env._sockAuth.specName === false, 'S23) 設定「観戦で自分の名前を出す」は端末に残り、サーバーへ届く');
    const js = fs.readFileSync(path.join(ROOT, 'client/client.js'), 'utf8');
    ok(js.indexOf("if (window._isSpectator && ev === 'action') return socket;") >= 0 && js.indexOf("window._isSpectator = !!_sp;") >= 0, 'S24) 観戦中は操作を送らない・観戦でない対戦が始まったら観戦の印を消す');
    // 観戦の表示の後片づけ: 対戦が始まる時(joined)と待機に入る時(waiting)の両方で呼ぶ
    const removed = []; el.gameScreen = mkEl(); el.gameScreen.classList.remove = c => removed.push(c); el.specPill = { parentNode: { removeChild: e => removed.push('pill') } }; el.specLeaveBtn = { parentNode: { removeChild: e => removed.push('btn') } };
    S.cleanup();
    ok(removed.join() === 'spectating,pill,btn' && (js.match(/Spectate\.cleanup\(\)/g) || []).length === 2 && /socket\.on\('waiting'[^\n]*\n\s*window\._isSpectator = false;/.test(js), 'S29) ふつうの対戦・待機に移る時、観戦の印と表示を外す(残ると操作ボタンが隠れ、操作も送られない)'); }

  _log('RESULT: ' + (fails ? 'FAIL (' + fails + ')' : 'PASS')); process.exit(fails ? 1 : 0);
})();
