const GameState = require('./GameState');
const AIPlayer = require('./AIPlayer');
const TutorialPlayer = require('./TutorialPlayer');
const DummyPlayer = require('./DummyPlayer');
const Spectate = require('./spectate');
const EventEmitter = require('events');
const { recordMatch, recordEndless, ENDLESS_SEASON } = require('./Ranking');
const db = require('./db');
const { BOSS_RUSH_COURSES, QUESTS } = require('../shared/quests');
const { CARD_DB } = require('../shared/cards');
const Unlocks = require('./unlocks');
const Release = require('./release');

const ENDLESS_WEAK = ['reichen', 'sagi', 'lucia', 'asaki', 'zeratine'];
// { set: [...] } は抽選では1枠として数え、場に出す時に中身を全部並べる(ジョーとブラックヴォルテックス号は必ず一緒に出る)
const ENDLESS_MID = [{ id: 'yuri', enchantments: ['smasher'] }, 'shinigami', 'azusa', 'milia', { id: 'orion', enchantments: ['holy_sword'] }, { set: ['captain_joe', 'black_vortex'] }];
const ENDLESS_STRONG = ['maoria', 'tomo', 'ark'];
const ENDLESS_EXTREME = [
  { id: 'maoria', enchantments: ['parasite'] },
  { id: 'tomo', enchantments: ['alminium'] },
  { id: 'ark', enchantments: ['rena'] }
];
// ここに書いた WAVE に着くごとに、ランダム枠のエンチャント持ちを1体ずつ増やす(20で1体・30で2体。2026-11-30 オーナー決定。
// 同じ盤面で必ず勝てる形を無くすため)
const ENDLESS_ENCHANT_WAVES = [20, 30];
const ENDLESS_ENCHANTS = ['rena', 'alminium', 'parasite'];
const ENDLESS_NO_ENCHANT = ['black_vortex']; // 船には付けない(オーナー指定)
const ENDLESS_MANA = [5, 7, 10, 13, 15];

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    let j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickRandom(pool, n) {
  let copy = pool.slice();
  shuffle(copy);
  return copy.slice(0, n);
}

// 抽選の1枠に入っているカードの id(セット枠なら中身全部)
function endlessEntryIds(e) {
  if (e && e.set) return e.set.map(x => typeof x === 'string' ? x : x.id);
  return [typeof e === 'string' ? e : e.id];
}
// セット枠を中身に展開する(抽選が終わった後に呼ぶ)
function expandEndlessField(list) {
  return list.reduce((out, e) => out.concat(e && e.set ? e.set : [e]), []);
}

// 無限ボスラッシュのボスの山札: 既定の山札(copies)に、copies の無いカード(クエスト報酬などの新カード)を全部足す。
// copies は初期デッキ・全CPU戦と共通なので触らない。公開前のグループのカードは入れない(公開すると自動で入る)。
// 枚数は、デッキ上限4枚のカードは2枚、それ以外は1枚(2026-11-30 オーナー決定「入ってないカードは全て含める」)
function endlessBossDeck() {
  return CARD_DB.filter(c => c.copies || Release.isGroupOpen(Release.cardGroup(c)))
    .map(c => ({ id: c.id, count: c.copies || ((c.deckMax || 4) >= 4 ? 2 : 1) }));
}

function generateEndlessStage(stage) {
  let field, mana = ENDLESS_MANA[Math.min(stage, ENDLESS_MANA.length - 1)];
  if (stage === 0) {
    field = pickRandom(ENDLESS_WEAK, 3);
  } else if (stage === 1) {
    field = pickRandom(ENDLESS_MID, 3);
  } else if (stage === 2) {
    field = ENDLESS_STRONG.slice();
  } else if (stage === 3) {
    let extra = pickRandom([...ENDLESS_WEAK, ...ENDLESS_MID], 2);
    field = [...ENDLESS_STRONG, ...extra];
  } else {
    let ex = ENDLESS_EXTREME[Math.floor(Math.random() * ENDLESS_EXTREME.length)];
    let exBaseId = ex.id;
    let pool = [...ENDLESS_STRONG, ...ENDLESS_MID, ...ENDLESS_WEAK].filter(e => !endlessEntryIds(e).includes(exBaseId));
    let rest = expandEndlessField(pickRandom(pool, 5));
    // ランダム枠のうち何体かに、エンチャントを1枚ずつ足す(極枠は対象外・同じキャラには重ねない)
    const count = ENDLESS_ENCHANT_WAVES.filter(w => stage + 1 >= w).length;
    const cand = rest.map((e, i) => i).filter(i => !ENDLESS_NO_ENCHANT.includes(endlessEntryIds(rest[i])[0]));
    pickRandom(cand, count).forEach(i => {
      const base = typeof rest[i] === 'string' ? { id: rest[i] } : rest[i];
      rest[i] = { ...base, enchantments: [...(base.enchantments || []), ENDLESS_ENCHANTS[Math.floor(Math.random() * ENDLESS_ENCHANTS.length)]] };
    });
    field = [ex, ...rest];
  }
  field = expandEndlessField(field);
  let name = 'WAVE ' + (stage + 1);
  return { name, cpu: { life: 1000, mana, field, deck: endlessBossDeck() } };
}

// ターン制限時間(ms)。テスト用に環境変数で短縮できる
const TURN_TIMER_MS = +process.env.TURN_TIMER_MS || 90000;
// 表示は TURN_TIMER_MS のまま、サーバーの実際の期限はこの分だけ後ろにずらす。
// 残り0秒で押した操作が通信の遅れで届いても、まだ自分のターン内として受理される(交代後に届いて拒否されるのを防ぐ)
const TURN_TIMER_GRACE_MS = process.env.TURN_TIMER_GRACE_MS !== undefined ? +process.env.TURN_TIMER_GRACE_MS : 2000;
const dispSec = ms => Math.max(0, Math.ceil((ms - TURN_TIMER_GRACE_MS) / 1000)); // クライアント表示用(猶予を差し引く)
// 解決演出の確認(ack)が片方から来ない時の安全網。この時間を過ぎたら来ていない席の分をサーバーが代わりに入れて進める
const ACK_TIMEOUT_MS = +process.env.ACK_TIMEOUT_MS || 20000;
// 質問(プロンプト)の制限時間。質問中は90秒のターン制限が止まるため、質問そのものに時間をつける。
// 割り込み確認/ブロック選択: PROMPT_TIMEOUT_MS で自動パス/ブロック無し。それ以外: PROMPT_TIMEOUT_MS で再送、PROMPT_FORFEIT_MS で放置扱い(敗北)
const PROMPT_TIMEOUT_MS = +process.env.PROMPT_TIMEOUT_MS || 60000; // 2026-10-06 30秒→60秒(場のキャラが増えるとブロックの組み合わせを考える時間が足りない。オーナー決定)
const PROMPT_FORFEIT_MS = +process.env.PROMPT_FORFEIT_MS || 120000; // 再送してからさらに60秒(従来と同じ間隔を保つため、TIMEOUT を60秒にしたのに合わせて 90→120秒)

class GameRoom {
  constructor(roomId) {
    this.createdAt = Date.now();
    this._acted = [0, 0];         // 各席の明示的な操作回数(試合全体。放置判定用)
    this._actedThisTurn = [0, 0]; // そのターン中の操作回数(時間切れが「放置」かどうかの判定用)
    this._timeoutStreak = [0, 0]; // 各席の「操作なしの時間切れ」の連続回数(操作したターンの時間切れは数えない)
    this.roomId = roomId;
    this.sockets = [null, null];
    this.names = ['P1', 'P2'];
    this.state = 'waiting';
    this.game = null;
    this.ai = null;
  }

  join(socket, name, deckDef, playerId, forceSeat) {
    let seat = -1;
    // forceSeat: 募集主が席を外している部屋に参加者が入る時、参加者を席1に座らせて席0を募集主に空けておく
    if (forceSeat === 0 || forceSeat === 1) { if (this.sockets[forceSeat]) return -1; seat = forceSeat; }
    else if (!this.sockets[0]) seat = 0;
    else if (!this.sockets[1]) seat = 1;
    else return -1;

    this.sockets[seat] = socket;
    this.names[seat] = name || ('P' + (seat + 1));
    if (!this.deckDefs) this.deckDefs = [null, null];
    this.deckDefs[seat] = deckDef || null;
    if (!this.playerIds) this.playerIds = [null, null];
    this.playerIds[seat] = playerId || null;
    if (!this.deviceKeys) this.deviceKeys = [null, null];
    this.deviceKeys[seat] = socket.deviceKey || null; // 起動時の自動復帰を同じ端末だけに許可するための鍵
    if (!this.showName) this.showName = [false, false];
    this.showName[seat] = socket.specName === true; // 観戦している人に名前を出してよいか(本人の設定。既定は出さない)
    socket.seat = seat;
    socket.roomId = this.roomId;

    if (this.sockets[0] && this.sockets[1]) {
      this.start();
    }
    return seat;
  }

  joinAI(deckDef, tutorial, questId) {
    if (tutorial) this.isTutorial = true;
    if (questId) this.questId = questId;
    const aiSocket = new EventEmitter();
    aiSocket.seat = 1;
    aiSocket.roomId = this.roomId;
    this.sockets[1] = aiSocket;
    this.names[1] = 'CPU';
    if (!this.deckDefs) this.deckDefs = [null, null];
    this.deckDefs[1] = deckDef || null;
    this.isAI = true;
    this._aiSocket = aiSocket;
    if (this.sockets[0]) this.start();
    return 1;
  }

  // ==== 観戦(server/spectate.js) ====
  _watchers() { return this.spectators && this.spectators.size ? this.spectators : null; }
  // 観戦者に届くのを何ミリ秒おくらせるか(部屋ごとに、最初に使った時の値で固定する)
  _watchDelayMs() { if (this._watchDelay === undefined) this._watchDelay = Spectate.delayMs(); return this._watchDelay; }
  // 手札入りの盤面を記録するか。十分におくらせる時だけ(見せるかどうかは、流す時にロビーのスイッチ watchHands も見る)
  _watchOpen() { return this._watchDelayMs() >= Spectate.OPEN_MIN_MS; }
  // 観戦者全員に送る。data が関数なら、要る時だけ呼んで作る。
  // おくらせる設定の時は、その場では送らず、今の中身を写して待たせておく(_watchPush)。観戦者がいなくても写す(後から見始めた人に、100秒前の盤面から見せるため)。
  // opt.now=true: おくらせずにすぐ送る(見ている人の数・名前の出し方の変更。対戦の中身ではない物だけ)
  _toWatchers(ev, data, opt) {
    if (this._watchDelayMs() > 0 && !(opt && opt.now)) {
      if (!Spectate.pvpType(this)) return; // 1人用の対戦は観戦の対象外なので、写さない
      this._watchPush(ev, typeof data === 'function' ? data() : data);
      return;
    }
    this._emitWatchers(ev, data);
  }
  // 待たせておく列に足す。中身はその場で文字にして写す(後で盤面が変わっても、写した時のまま流れるように)
  _watchPush(ev, d) {
    const q = this._watchQ || (this._watchQ = []);
    const j = d === undefined ? null : JSON.stringify(d);
    q.push({ at: Spectate.now() + this._watchDelayMs(), ev, j, turn: (ev === 'stateUpdate' && d && d.turn) || 0 });
    this._watchBytes = (this._watchBytes || 0) + (j ? j.length : 0);
    // 上限を超えたら古い物から捨てる(早く流すことは絶対にしない。捨てても、後の盤面が届けば画面は追いつく)。結果(gameOver)だけは捨てない
    while (q.length > 1 && (q.length > Spectate.QUEUE_MAX || this._watchBytes > Spectate.QUEUE_MAX_BYTES)) {
      const i = q.findIndex(x => x.ev !== 'gameOver'); if (i < 0 || i === q.length - 1) break;
      const x = q.splice(i, 1)[0]; this._watchBytes -= x.j ? x.j.length : 0;
    }
    this._watchArm();
  }
  _watchArm() {
    if (this._watchT || !this._watchQ || !this._watchQ.length) return;
    const wait = Math.max(0, this._watchQ[0].at - Spectate.now());
    this._watchT = setTimeout(() => { this._watchT = null; this._watchFlush(); }, wait);
    if (this._watchT.unref) this._watchT.unref();
  }
  // 時間が来た物を、写した順に流す
  _watchFlush() {
    const q = this._watchQ; if (!q) return;
    const now = Spectate.now();
    while (q.length && q[0].at <= now) {
      const it = q.shift(); this._watchBytes -= it.j ? it.j.length : 0;
      // 後から見始めた人に渡す「今、観戦者に見えている所」
      if (it.ev === 'stateUpdate') this._watchState = it.j;
      else if (it.ev === 'turnTimer') this._watchTimer = { j: it.j, at: now };
      else if (it.ev === 'gameOver') this._watchOver = it.j;
      if (it.turn) this._watchTurn = it.turn; // 一覧の「Nターン目」用
      if (it.ev === 'logNamed') { // 名前入りのログ: 名前は今の設定で入れる
        this._emitWatchers('log', () => { const d = JSON.parse(it.j); const nm = String(this.watchNames()[d.seat]).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); return nm + d.text; });
        continue;
      }
      this._emitWatchers(it.ev, () => this._watchParse(it.ev, it.j));
    }
    this._watchArm();
  }
  // 写しておいた中身を戻す。盤面は、ロビーのスイッチ watchHands が閉じていたら手札を抜く
  _watchParse(ev, j) {
    if (j === null || j === undefined) return undefined;
    const d = JSON.parse(j);
    return (ev === 'stateUpdate' && !Spectate.handsOn()) ? Spectate.stripHands(d) : d;
  }
  _emitWatchers(ev, data) {
    const w = this._watchers(); if (!w) return;
    // 見ている最中に公開スイッチを閉じ直した時: 公開前のカードが入った対戦は、その場で観戦を終わらせる(盤面を送り続けない。Codex指摘)
    if (Spectate.hasUnreleased(this)) {
      for (const s of w) { try { s.watchRoom = null; s.emit('spectateFailed', { msg: 'この対戦は観戦できなくなりました' }); } catch (e) {} }
      this.spectators.clear(); return;
    }
    const d = typeof data === 'function' ? data() : data;
    for (const s of w) { try { s.emit(ev, d); } catch (e) {} }
  }
  watchNames() { return Spectate.names(this); }
  // 名前入りのログ: 対戦している2人には本当の名前、観戦者には見せてよい名前で送る
  _logNamed(seat, text) {
    const escH = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); // 画面はログを HTML として入れるので、名前の記号は文字に直す
    const n = escH(this.names[seat] || 'P' + (seat + 1));
    for (let i = 0; i < 2; i++) if (this.sockets[i]) this.sockets[i].emit('log', n + text);
    // おくらせて流す時は、席と文だけ写しておき、名前は流す時の設定で入れる(写した後に名前を伏せ直した人の名前が、後から流れるログに出ないように)
    if (this._watchDelayMs() > 0) { if (Spectate.pvpType(this)) this._watchPush('logNamed', { seat, text }); return; }
    this._toWatchers('log', () => escH(this.watchNames()[seat]) + text);
  }
  _watchInfo() { this._toWatchers('watchInfo', () => ({ count: this.spectators.size }), { now: true }); }
  // 観戦を始める。返り値: true=入れた。
  // おくらせない設定の時: 今の盤面・残り時間をすぐ送る。おくらせる設定の時: 今ではなく「観戦者に見えている所」(_watchState)を送る。
  // まだ何も流れていない(始まって100秒たっていない)対戦は、あと何秒で映るかだけ知らせる(watchWait)。**今の盤面は絶対に送らない**(手札が入っている)
  addWatcher(socket) {
    if (!Spectate.joinable(this)) return false;
    if (socket.connected === false) return false; // もう切れている接続は入れない(枠を埋めたままになる)
    if (!this.spectators) this.spectators = new Set();
    if (!this.spectators.has(socket) && this.spectators.size >= Spectate.MAX_WATCHERS) return false;
    this.spectators.add(socket);
    socket.watchRoom = this;
    const G = this.game.G, delay = this._watchDelayMs();
    if (!delay) {
      socket.emit('joined', { roomId: null, seat: 0, names: this.watchNames(), spectator: true, turn: G.turn, currentPlayer: G.cp, watchDelay: 0, openHands: false });
      const t = this.getTurnTimerState(); if (t) socket.emit('turnTimer', t);
      socket.emit('stateUpdate', this.game.getStateForSpectator());
      this._watchInfo();
      return true;
    }
    const cur = this._watchState ? this._watchParse('stateUpdate', this._watchState) : null;
    socket.emit('joined', { roomId: null, seat: 0, names: this.watchNames(), spectator: true, turn: cur ? cur.turn : 1, currentPlayer: cur ? cur.cp : 0,
      watchDelay: Math.round(delay / 1000), openHands: this._watchOpen() && Spectate.handsOn() });
    if (cur) {
      if (this._watchTimer && this._watchTimer.j && !this._watchOver) { // 残り時間は、その知らせが観戦者に流れてからの経過ぶんを引く
        const t = JSON.parse(this._watchTimer.j); const left = Math.max(0, (t.remaining || 0) - Math.floor((Spectate.now() - this._watchTimer.at) / 1000));
        socket.emit('turnTimer', { remaining: left, total: t.total });
      }
      socket.emit('stateUpdate', cur);
      if (this._watchOver) socket.emit('gameOver', JSON.parse(this._watchOver));
    } else {
      const q = this._watchQ; const first = q && q.length ? q[0].at : Spectate.now() + delay;
      socket.emit('watchWait', { sec: Math.max(1, Math.ceil((first - Spectate.now()) / 1000)), delay: Math.round(delay / 1000) });
    }
    this._watchInfo();
    return true;
  }
  removeWatcher(socket) {
    if (socket.watchRoom === this) socket.watchRoom = null;
    if (!this.spectators || !this.spectators.delete(socket)) return;
    this._watchInfo();
  }
  // 名前を出す設定が対戦の途中で変わった時、観戦者の表示を直す
  pushWatchNames() { this._toWatchers('specNames', () => ({ names: this.watchNames() }), { now: true }); } // 名前を伏せ直した時にすぐ効くよう、おくらせない

  leave(socket, seatArg) {
    let seat = seatArg !== undefined ? seatArg : socket.seat;
    if (seat === undefined || seat < 0) return;
    this.sockets[seat] = null;
    this._clearTurnTimer();
    this._clearAckTimeout();
    this._clearAllPromptTimeouts();
    // 1人用の部屋から人が抜けた: CPU役を止め、ボスラッシュの次ステージへの予約も捨てる(残すと、終わった部屋に対して動き続ける)
    if (!this.sockets.some(s => s && s !== this._aiSocket)) {
      if (this.ai && this.ai.stop) this.ai.stop();
      this._pendingBossRush = null;
      if (this._pendingBossRushTimer) { clearTimeout(this._pendingBossRushTimer); this._pendingBossRushTimer = null; }
      if (this._bossRushStartTimer) { clearTimeout(this._bossRushStartTimer); this._bossRushStartTimer = null; }
    }
    if (this.state === 'playing') {
      this.state = 'finished'; this.finishedAt = Date.now();
      let other = this.sockets[1 - seat];
      if (other) other.emit('opponentLeft');
      this._toWatchers('gameOver', { winner: 1 - seat, loser: seat, youWin: false, reason: 'disconnect', spectator: true });
      if (!this.isAI && !this.isTutorial && !this.questId) {
        let winner = 1 - seat;
        let loserPid = this.playerIds && this.playerIds[seat];
        let winnerPid = this.playerIds && this.playerIds[winner];
        if (loserPid) recordMatch(loserPid, this.names[seat], false);
        if (winnerPid) recordMatch(winnerPid, this.names[winner], true);
        const turn = this.game && this.game.G ? this.game.G.turn : null;
        const fp = this.game && this.game.G ? (this.game.G.firstPlayer || 0) : 0; // 先行だった席(先行の勝率を測るため。2026-11-30)
        if (loserPid) db.recordMatch(loserPid, 'ranked', 'lose', { reason: 'disconnect', turn, opp: this.names[winner], first: seat === fp }).catch(e => console.error('db recordMatch error:', e.message));
        if (winnerPid) db.recordMatch(winnerPid, 'ranked', 'win', { reason: 'disconnect', turn, opp: this.names[seat], first: winner === fp }).catch(e => console.error('db recordMatch error:', e.message));
      }
    }
  }

  _startTurnTimer(player) {
    this._clearTurnTimer();
    console.log('[TIMER] _startTurnTimer p=' + player + ' isAI=' + this.isAI + ' isTut=' + this.isTutorial);
    if (this.isAI || this.isTutorial) return;
    this._turnTimerExpired = false;
    this._turnTimerPlayer = player;
    this._actedThisTurn[player] = 0; // 新しいターン
    this._turnTimerStart = Date.now();
    this._turnTimerRemaining = TURN_TIMER_MS + TURN_TIMER_GRACE_MS;
    for (let i = 0; i < 2; i++) {
      if (this.sockets[i]) this.sockets[i].emit('turnTimer', { remaining: Math.ceil(TURN_TIMER_MS / 1000), total: Math.ceil(TURN_TIMER_MS / 1000) });
    }
    this._toWatchers('turnTimer', { remaining: Math.ceil(TURN_TIMER_MS / 1000), total: Math.ceil(TURN_TIMER_MS / 1000) });
    this._turnTimer = setTimeout(() => this._onTurnTimeout(), this._turnTimerRemaining);
  }

  // 再接続した席に送る、ターン制限の現在値(進行中なら残り秒、プロンプト等で一時停止中なら停止時点の残り秒)
  getTurnTimerState() {
    if (this.isAI || this.isTutorial || this.state !== 'playing') return null;
    const total = Math.ceil(TURN_TIMER_MS / 1000);
    if (this._turnTimer) return { remaining: dispSec(Math.max(0, this._turnTimerRemaining - (Date.now() - this._turnTimerStart))), total };
    if (this._turnTimerRemaining != null) return { remaining: dispSec(this._turnTimerRemaining), total };
    return null;
  }

  // 質問(プロンプト)の制限時間
  _armPromptTimeout(player) {
    if (this.isAI && player === 1) return; // CPU側の質問はAIが自分で答える
    if (this.isTraining) return; // トレーニングは考える時間を制限しない
    if (this.isTutorial) return; // チュートリアルは制限時間なし(割り込みの自動パスで台本のキャマキリが破壊され、進行不能になる)
    this._clearPromptTimeout(player);
    if (!this._promptTimers) this._promptTimers = [null, null];
    const gs = this.game; const pending = gs && gs.pendingPrompt[player];
    if (!pending) return;
    this._promptTimers[player] = setTimeout(() => {
      this._promptTimers[player] = null;
      if (!this.game || this.game._gameOver || this.state !== 'playing') return;
      if (this.game.pendingPrompt[player] !== pending) return; // もう答えている
      const t = pending.type;
      if (t === 'chain' || t === 'chain_attack') {
        console.log('[prompt-timeout] seat=' + player + ' ' + t + ' → 自動パス room=' + this.roomId);
        this._logNamed(player, ' は時間切れで割り込みしませんでした');
        this.handleAction(this.sockets[player] || { seat: player }, 'promptResponse', { data: { action: 'pass' } });
      } else if (t === 'block') {
        console.log('[prompt-timeout] seat=' + player + ' block → ブロック無し room=' + this.roomId);
        this._logNamed(player, ' は時間切れでブロックしませんでした');
        this.handleAction(this.sockets[player] || { seat: player }, 'promptResponse', { data: { assignments: {} } });
      } else {
        // 答えないと進めない質問: 再送して、さらに待っても無回答なら放置扱い
        console.log('[prompt-timeout] seat=' + player + ' ' + t + ' → 再送 room=' + this.roomId);
        if (this.sockets[player]) this.sockets[player].emit('prompt', { type: pending.type, data: pending.data });
        this._promptTimers[player] = setTimeout(() => {
          this._promptTimers[player] = null;
          if (!this.game || this.game._gameOver || this.state !== 'playing') return;
          if (this.game.pendingPrompt[player] !== pending) return;
          console.log('[prompt-timeout] seat=' + player + ' ' + t + ' → 放置扱いで敗北 room=' + this.roomId);
          this._logNamed(player, ' は選択に応答しなかったため敗北');
          this.game._terminate(player, 'prompt_timeout');
        }, Math.max(0, PROMPT_FORFEIT_MS - PROMPT_TIMEOUT_MS));
      }
    }, PROMPT_TIMEOUT_MS);
  }
  _clearPromptTimeout(player) { if (this._promptTimers && this._promptTimers[player]) { clearTimeout(this._promptTimers[player]); this._promptTimers[player] = null; } }
  _clearAllPromptTimeouts() { if (this._promptTimers) { this._clearPromptTimeout(0); this._clearPromptTimeout(1); } }

  // 確認(ack)待ちの安全網: 一定時間で来ていない席を自動ack(相手が放置・裏に回した等で対戦が固まるのを防ぐ)
  _armAckTimeout() {
    this._clearAckTimeout();
    this._ackTimer = setTimeout(() => {
      this._ackTimer = null;
      const gs = this.game;
      if (!gs || gs._gameOver || !gs._awaitingAck || this.state !== 'playing') return;
      const got = gs.ackResolve || new Set();
      for (let i = 0; i < 2; i++) {
        if (!gs._awaitingAck) break;
        if (!got.has(i)) { console.log('[ack-timeout] seat=' + i + ' を自動ack room=' + this.roomId); gs.handleAckResolve(i); }
      }
      if (gs._awaitingAck) { this._armAckTimeout(); return; } // 次の演出が続いた場合もう一度見張る
      // 通常のack(handleAction)と同じくターン制限タイマーの復帰/満了判定を通す(通さないと解決後もタイマーが止まったまま)
      setTimeout(() => { if (this._turnTimerExpired) this._checkTimerExpired(); else if (!this._turnTimer) this._resumeTurnTimer(); }, 100);
    }, ACK_TIMEOUT_MS);
  }
  _clearAckTimeout() { if (this._ackTimer) { clearTimeout(this._ackTimer); this._ackTimer = null; } }

  _clearTurnTimer() {
    if (this._turnTimer) { clearTimeout(this._turnTimer); this._turnTimer = null; }
    if (this._turnTimerTick) { clearInterval(this._turnTimerTick); this._turnTimerTick = null; }
    this._turnTimerExpired = false;
  }

  _pauseTurnTimer() {
    if (!this._turnTimer) return;
    clearTimeout(this._turnTimer);
    this._turnTimer = null;
    let elapsed = Date.now() - this._turnTimerStart;
    this._turnTimerRemaining = Math.max(0, this._turnTimerRemaining - elapsed);
    console.log('[TIMER] _pauseTurnTimer elapsed=' + elapsed + ' remaining=' + this._turnTimerRemaining);
  }

  _resumeTurnTimer() {
    if (this.isAI || this.isTutorial || this._turnTimerExpired) return;
    if (this._turnTimer) return;
    if (this.game && (this.game.G.chainDepth > 0 || this.game.G.effectStack.length > 0 || this.game.pendingPrompt[0] || this.game.pendingPrompt[1] || this.game._awaitingAck)) return;
    console.log('[TIMER] _resumeTurnTimer remaining=' + this._turnTimerRemaining);
    if (this._turnTimerRemaining == null || this._turnTimerRemaining <= 0) { this._onTurnTimeout(); return; }
    this._turnTimerStart = Date.now();
    for (let i = 0; i < 2; i++) {
      if (this.sockets[i]) this.sockets[i].emit('turnTimer', { remaining: dispSec(this._turnTimerRemaining), total: Math.ceil(TURN_TIMER_MS / 1000) });
    }
    this._turnTimer = setTimeout(() => this._onTurnTimeout(), this._turnTimerRemaining);
  }

  _onTurnTimeout() {
    this._turnTimer = null;
    console.log('[TIMER] _onTurnTimeout state=' + this.state + ' player=' + this._turnTimerPlayer);
    if (this.state !== 'playing' || !this.game) return;
    const gs = this.game;
    const p = this._turnTimerPlayer;
    if (gs.G.chainDepth > 0 || gs.G.effectStack.length > 0 || gs.pendingPrompt[0] || gs.pendingPrompt[1] || gs._awaitingAck) {
      this._turnTimerExpired = true;
      return;
    }
    this._expireTurn(p);
  }

  // 時間切れでターンを終える。一度も操作していないプレイヤーの時間切れ、または2ターン連続の時間切れは
  // 放置(閉じたアプリの幽霊接続・バックグラウンドの端末)とみなして敗北にする。
  // これが無いと、幽霊とマッチした相手は「相手が何もしない」まま永久に待たされる
  _expireTurn(p) {
    const gs = this.game;
    // そのターンに何か操作していれば「考えていて時間が切れた」だけ → ターンが終わるだけで、放置のカウントには入れない(リセット)。
    // 操作ゼロの時間切れだけを数え、①試合を通して一度も操作していない、②操作なしの時間切れが2ターン連続、で放置=敗北
    const idle = (this._actedThisTurn[p] || 0) === 0;
    this._timeoutStreak[p] = idle ? (this._timeoutStreak[p] || 0) + 1 : 0;
    for (let i = 0; i < 2; i++) {
      if (this.sockets[i]) this.sockets[i].emit('turnTimer', { remaining: 0, total: 60 });
    }
    this._toWatchers('turnTimer', { remaining: 0, total: 60 });
    if (idle && (this._acted[p] === 0 || this._timeoutStreak[p] >= 2)) {
      console.log('[TIMER] AFK forfeit p=' + p + ' acted=' + this._acted[p] + ' idleStreak=' + this._timeoutStreak[p]);
      this._logNamed(p, ' は操作がないまま時間切れが続いたため敗北');
      gs._terminate(p, 'afk');
      return;
    }
    if (idle) this._logNamed(p, ' は時間切れ(操作なし)。次も操作がなければ敗北');
    gs.endTurn(p);
  }

  _checkTimerExpired() {
    if (!this._turnTimerExpired) return;
    if (!this.game) return;
    const gs = this.game;
    if (gs.G.chainDepth > 0 || gs.G.effectStack.length > 0 || gs.pendingPrompt[0] || gs.pendingPrompt[1] || gs._awaitingAck) return;
    this._turnTimerExpired = false;
    this._expireTurn(this._turnTimerPlayer);
  }

  _setupGameEvents(gs) {
    gs.on('stateUpdate', () => {
      for (let i = 0; i < 2; i++) {
        if (this.sockets[i]) this.sockets[i].emit('stateUpdate', gs.getStateForPlayer(i));
      }
      this._toWatchers('stateUpdate', () => gs.getStateForSpectator(this._watchOpen())); // 観戦者には、おくらせて流す時だけ手札入りの盤面(おくらせない設定なら手札を抜く)
    });
    gs.on('log', (msg) => {
      for (let i = 0; i < 2; i++) {
        if (this.sockets[i]) this.sockets[i].emit('log', msg);
      }
      // 観戦者には送らない: 「NARI:○○→手札」のように、山札から手札に加えたカードの名前が入るログがある(Codex指摘)。ログは画面に出していないので、見た目は変わらない
    });
    gs.on('toast', (data) => {
      if (data && (data.only === 0 || data.only === 1)) { // 本人にだけ届ける知らせ(手札に残るカードの名前が入る物)。相手にも観戦者にも送らない
        const d = Object.assign({}, data); delete d.only; delete d.secret;
        if (this.sockets[data.only]) this.sockets[data.only].emit('toast', d);
        return;
      }
      for (let i = 0; i < 2; i++) {
        if (this.sockets[i]) this.sockets[i].emit('toast', data);
      }
      if (!(data && data.secret)) this._toWatchers('toast', data); // 手札に残っているカードの名前が入る知らせは、観戦者には送らない
    });
    gs.on('prompt', ({ player, type, data }) => {
      if (this.sockets[player]) this.sockets[player].emit('prompt', { type, data });
      this._pauseTurnTimer();
      this._armPromptTimeout(player);
    });
    gs.on('turnScreen', ({ player, turn }) => {
      for (let i = 0; i < 2; i++) {
        if (this.sockets[i]) this.sockets[i].emit('turnScreen', { currentPlayer: player, turn, isYourTurn: player === i });
      }
      this._toWatchers('turnScreen', { currentPlayer: player, turn, isYourTurn: false });
      this._startTurnTimer(player);
    });
    gs.on('resolveResults', ({ results, thenAction }) => {
      gs._awaitingAck = true; // 両者のackが揃うまで解決が止まる。再接続時の自動ack判定に使う
      this._armAckTimeout();
      for (let i = 0; i < 2; i++) {
        if (this.sockets[i]) {
          let r = results.map(x => {
            if (x.attackerPlayer !== undefined) return Object.assign({}, x, { isMyAttack: x.attackerPlayer === i });
            return x;
          });
          this.sockets[i].emit('resolveResults', { results: r, thenAction });
        }
      }
      // 観戦者は席0の向きで見る。確認(ackResolve)は対戦している2人の分だけを待つ
      this._toWatchers('resolveResults', () => ({ results: results.map(x => {
        let y = x.attackerPlayer !== undefined ? Object.assign({}, x, { isMyAttack: x.attackerPlayer === 0 }) : x;
        if (Array.isArray(y.sub) && y.sub.some(s => s && s.secret)) y = Object.assign({}, y, { sub: y.sub.filter(s => !(s && s.secret)) }); // 観戦者に見せない知らせを抜く
        return y;
      }), thenAction }));
      this._pauseTurnTimer();
    });
    gs.on('chainDeclare', ({ player, cardId }) => {
      for (let i = 0; i < 2; i++) {
        if (this.sockets[i]) this.sockets[i].emit('chainDeclare', { isMe: player === i, cardId: cardId || null });
      }
      this._toWatchers('chainDeclare', { isMe: player === 0, cardId: cardId || null });
    });
    gs.on('summonVoice', ({ cardId }) => {
      for (let i = 0; i < 2; i++) {
        if (this.sockets[i]) this.sockets[i].emit('summonVoice', { cardId });
      }
      this._toWatchers('summonVoice', { cardId });
    });
    gs.on('lifeChange', (data) => {
      for (let i = 0; i < 2; i++) {
        if (this.sockets[i]) this.sockets[i].emit('lifeChange', { ...data, isMe: data.player === i });
      }
      this._toWatchers('lifeChange', () => ({ ...data, isMe: data.player === 0 }));
    });
    gs.on('peekHand', ({ player, cards }) => {
      if (this.sockets[player]) this.sockets[player].emit('peekHand', { player, cards });
    });
    gs.on('gameOver', ({ loser, winner, reason }) => {
      const detail = { reason: reason || 'life', turn: gs.G ? gs.G.turn : null, opp: [this.names[1], this.names[0]], firstSeat: gs.G ? (gs.G.firstPlayer || 0) : 0 }; // 戦績の理由(降参/放置/無回答/LP0)。後から問い合わせを調べられるように
      this._clearTurnTimer();
      this._clearAckTimeout();
      this._clearAllPromptTimeouts();
      if (this.isBossRush && winner === 0) {
        let canContinue = false;
        if (this.isEndless) {
          canContinue = true;
        } else {
          let course = this.bossRushCourseId ? BOSS_RUSH_COURSES.find(c => c.id === this.bossRushCourseId) : BOSS_RUSH_COURSES[0];
          let maxStage = course ? course.stages.length - 1 : 2;
          canContinue = this.bossRushStage < maxStage;
        }
        if (canContinue) {
          const p = this.game.G.players[0];
          let grave = p.grave.filter(c => !c.isToken).map(c => JSON.parse(JSON.stringify(c)));
          let deck = p.deck.filter(c => !c.isToken).map(c => JSON.parse(JSON.stringify(c)));
          deck = [...deck, ...grave]; // 下の引き継ぎ制限まで済ませてから、最後に山札全体をシャッフルする
          const playerState = {
            life: p.life,
            field: p.field.filter(c => c && !c.isToken).map(c => JSON.parse(JSON.stringify(c))),
            hand: p.hand.filter(c => !c.isToken).map(c => JSON.parse(JSON.stringify(c))),
            deck: deck,
            mana: p.mana.map(c => JSON.parse(JSON.stringify(c))),
            manaCards: p.manaCards,
            grave: []
          };
          this.bossRushStage++;
          if (this.isEndless && this.bossRushStage >= 5) {
            if (playerState.life > 2000) playerState.life = 2000;
            if (playerState.field.length > 4) {
              playerState.field.sort((a, b) => (b.power || 0) - (a.power || 0));
              let removed = playerState.field.splice(4);
              removed.forEach(c => { c.counters = []; playerState.grave.push(c); }); // 場を離れるのでカウンターは消す
            }
            if (playerState.hand.length > 7) {
              shuffle(playerState.hand);
              let removedHand = playerState.hand.splice(7);
              removedHand.forEach(c => playerState.deck.push(c));
            }
            if (playerState.mana.length > 10) {
              let removedMana = playerState.mana.splice(10);
              removedMana.forEach(c => playerState.deck.push(c));
              playerState.manaCards = playerState.mana.length;
            }
          }
          // ゴミ箱から戻したカードが山札の上に固まらないよう、全体を混ぜる(2026-11-30 オーナー決定。以前は上に積まれ、次の WAVE で先に引いていた)
          shuffle(playerState.deck);
          this._pendingBossRush = playerState;
          this._pendingBossRushTimer = setTimeout(() => this._triggerBossRushNext(), 5000);
          return;
        }
      }
      this.state = 'finished'; this.finishedAt = Date.now();
      if (this.isEndless && winner === 1) {
        let pid = this.playerIds && this.playerIds[0];
        if (pid) recordEndless(pid, this.names[0], this.bossRushStage);
        if (pid) db.recordMatch(pid, 'endless', 'lose', { stage: this.bossRushStage, reason: detail.reason, season: ENDLESS_SEASON }).catch(e => console.error('db recordMatch error:', e.message));
        for (let i = 0; i < 2; i++) {
          if (this.sockets[i]) this.sockets[i].emit('gameOver', { winner, loser, youWin: winner === i, endlessStage: this.bossRushStage, reason: detail.reason });
        }
        return;
      }
      for (let i = 0; i < 2; i++) {
        if (this.sockets[i]) this.sockets[i].emit('gameOver', { winner, loser, youWin: winner === i, reason: detail.reason });
      }
      this._toWatchers('gameOver', { winner, loser, youWin: winner === 0, reason: detail.reason, spectator: true });
      if (this.questId && this.isAI && winner === 0) this._grantQuestReward();
      if (!this.isAI && !this.isTutorial && !this.questId) {
        for (let i = 0; i < 2; i++) {
          let pid = this.playerIds && this.playerIds[i];
          if (pid) recordMatch(pid, this.names[i], winner === i);
          if (pid) db.recordMatch(pid, 'ranked', winner === i ? 'win' : 'lose', { reason: detail.reason, turn: detail.turn, opp: detail.opp[i], first: i === detail.firstSeat }).catch(e => console.error('db recordMatch error:', e.message));
        }
      } else if (this.isAI && !this.isTutorial && !this.isTraining) { // トレーニングは戦績に残さない
        // CPU戦/クエスト/ボスラッシュは「自分の戦績」用にだけ記録(ランキング集計には含めない)
        let pid = this.playerIds && this.playerIds[0];
        let mode = this.questId ? 'quest' : (this.isBossRush ? 'boss' : 'cpu');
        if (pid) db.recordMatch(pid, mode, winner === 0 ? 'win' : 'lose', this.questId ? { quest: this.questId } : null).catch(e => console.error('db recordMatch error:', e.message));
      }
    });
  }

  start() {
    this.state = 'playing';
    this.startedAt = Date.now();
    this.showName = [0, 1].map(i => !!(this.sockets[i] && this.sockets[i].specName === true));
    if (this._watchT) { clearTimeout(this._watchT); this._watchT = null; }
    this._watchQ = []; this._watchBytes = 0; this._watchState = null; this._watchTimer = null; this._watchOver = null; this._watchTurn = 0; // 観戦用の写し(server/spectate.js)
    this.game = new GameState(this.roomId);
    const gs = this.game;
    this._setupGameEvents(gs);

    // AI/Tutorial: ダミーsocketのactionイベントをhandleActionに中継
    if (this._aiSocket) {
      this._aiSocket.on('action', (data) => {
        this.handleAction(this._aiSocket, data.type, data);
      });
      if (this.isTutorial) {
        this.ai = new TutorialPlayer(this._aiSocket, gs);
        console.log('[GameRoom] Tutorial opponent created');
      } else if (this.isTraining && this.trainingSetup.opp === 'dummy') {
        this.ai = new DummyPlayer(this._aiSocket, gs);
      } else {
        this.ai = new AIPlayer(this._aiSocket, gs);
        console.log('[GameRoom] AI created (socket-route)');
      }
    }

    if (this.isTutorial) {
      gs.initTutorial();
    } else if (this.questId) {
      gs.initQuest(this.questId, this.deckDefs && this.deckDefs[0]);
    } else if (this.isBossRush && this.isEndless) {
      let bossData = generateEndlessStage(this.bossRushStage);
      gs.initBossRush(this.deckDefs && this.deckDefs[0], this.bossRushStage, this.bossRushLife, null, null, bossData);
    } else if (this.isBossRush) {
      gs.initBossRush(this.deckDefs && this.deckDefs[0], this.bossRushStage, this.bossRushLife, this.bossRushCourseId);
    } else if (this.isTraining) {
      gs.initTraining(this.trainingSetup, this.deckDefs && this.deckDefs[0]);
    } else if (this.puzzleId) {
      gs.initPuzzle(this.puzzleId);
    } else {
      // 対人戦は先行を抽選で決める(以前は席0=部屋に先に入った人が必ず先行)。CPU戦は今までどおり人が先行
      const pvp = !this.isAI && !this._aiSocket;
      gs.init(this.deckDefs, { randomFirst: pvp });
      if (pvp) {
        const first = gs.G.firstPlayer;
        for (let i = 0; i < 2; i++) {
          if (this.sockets[i]) this.sockets[i].emit('toast', { msg: i === first ? '抽選の結果、あなたが先行です' : '抽選の結果、あなたは後攻です', type: 'info' });
        }
        // 観戦用に、配った直後の盤面を写しておく(おくらせて流す設定の時だけ意味がある。最初の操作まで盤面の知らせが出ないので、これが無いと見始めた人に何も映らない)
        this._toWatchers('stateUpdate', () => gs.getStateForSpectator(this._watchOpen()));
      }
    }
  }

  _triggerBossRushNext() {
    if (!this._pendingBossRush) return;
    const ps = this._pendingBossRush;
    this._pendingBossRush = null;
    if (this._pendingBossRushTimer) { clearTimeout(this._pendingBossRushTimer); this._pendingBossRushTimer = null; }
    for (let i = 0; i < 2; i++) {
      if (this.sockets[i]) this.sockets[i].emit('bossRushNext', { stage: this.bossRushStage, life: ps.life });
    }
    if (this._bossRushStartTimer) clearTimeout(this._bossRushStartTimer);
    // 次のステージは必ず始める。席が空でも「一時的な切断(再接続待ち)」かもしれない(止めると、戻ってきた人が終わった盤面に取り残される)。
    // 明示的な退出・再接続待ちの時間切れは leave() が先にこのタイマーを消す
    this._bossRushStartTimer = setTimeout(() => { this._bossRushStartTimer = null; this.startBossRushStage(ps); }, 3000);
  }

  // クエスト報酬(カードの使用権の解除)。勝敗はサーバーが判定しているので、付与もここで行う(クライアントの申告では付与しない)。
  // 付与先は対戦開始時に確定した席0のID。ゲスト(p_)に付いた解除は、後からログインしても引き継がない(過去データを移行しない方針)。
  // 保存が済んでから結果を知らせる。失敗したら1回だけやり直す
  _grantQuestReward() {
    const quest = QUESTS.find(q => q.id === this.questId);
    const cards = quest && quest.reward && quest.reward.unlockCards;
    if (!cards || cards.length === 0) return;
    const sock = this.sockets[0];
    const pid = this.playerIds && this.playerIds[0];
    const nameOf = id => { const c = CARD_DB.find(x => x.id === id); return c ? c.name : id; };
    if (!pid) { if (sock) sock.emit('questReward', { ok: false, reason: 'noid', cards: [] }); return; }
    const devKey = (this.deviceKeys && this.deviceKeys[0]) || (sock && sock.deviceKey) || null; // ゲストは、クリアしたこの端末でだけ使えるようにする
    const tryGrant = (left) => Unlocks.grant(pid, cards, this.names[0], devKey).then(added => {
      console.log('[quest-reward] ' + this.questId + ' pid=' + pid + ' added=' + added.join(','));
      if (sock) sock.emit('questReward', { ok: true, cards: added, names: added.map(nameOf), all: cards, guest: !String(pid).startsWith('u_') });
    }).catch(e => {
      console.error('[quest-reward] error pid=' + pid + ': ' + e.message);
      if (e && e.message === 'nodevice') { if (sock) sock.emit('questReward', { ok: false, reason: 'nodevice', cards: [] }); return; }
      if (left > 0) return new Promise(r => setTimeout(r, 1500)).then(() => tryGrant(left - 1));
      if (sock) sock.emit('questReward', { ok: false, reason: 'save', cards: [] });
    });
    tryGrant(1);
  }

  startBossRushStage(playerState) {
    this.bossRushLife = playerState.life;
    if (this._aiSocket) {
      this._aiSocket.removeAllListeners('action');
      this._aiSocket.removeAllListeners('stateUpdate');
      this._aiSocket.removeAllListeners('prompt');
      this._aiSocket.removeAllListeners('turnScreen');
      this._aiSocket.removeAllListeners('resolveResults');
    }
    this.game = new GameState(this.roomId);
    const gs = this.game;
    this._setupGameEvents(gs);
    if (this._aiSocket) {
      this._aiSocket.on('action', (data) => {
        this.handleAction(this._aiSocket, data.type, data);
      });
      this.ai = new AIPlayer(this._aiSocket, gs);
    }
    if (this.isEndless) {
      let bossData = generateEndlessStage(this.bossRushStage);
      gs.initBossRush(this.deckDefs && this.deckDefs[0], this.bossRushStage, playerState.life, null, playerState, bossData);
    } else {
      gs.initBossRush(this.deckDefs && this.deckDefs[0], this.bossRushStage, playerState.life, this.bossRushCourseId, playerState);
    }
  }

  handleAction(socket, action, data) {
    if (this.state !== 'playing' || !this.game) return;
    let seat = socket.seat;
    if (seat !== 0 && seat !== 1) return; // 席の無い接続(観戦者など)の操作は通さない
    // 自動送信される startTurn/ackResolve/resendPrompt 以外は「本人の操作」として数える(放置判定用)。
    // 連続時間切れの回数は、自分でターンを終えた時だけリセットする(ターン中に何か操作しても時間切れは時間切れ)
    if ((seat === 0 || seat === 1) && action !== 'startTurn' && action !== 'ackResolve' && action !== 'resendPrompt') {
      this._acted[seat]++;
      this._actedThisTurn[seat] = (this._actedThisTurn[seat] || 0) + 1;
      if (action === 'endTurn') this._timeoutStreak[seat] = 0;
    }

    switch (action) {
      case 'startTurn': this.game.startTurn(seat); break;
      case 'placeMana': this.game.placeMana(seat, data.idx); break;
      case 'playCard': this.game.playCard(seat, data.idx); break;
      case 'startCombat': this.game.startCombat(seat); break;
      case 'toggleAttacker': this.game.toggleAttacker(seat, data.fi); break;
      case 'confirmAttack': this.game.confirmAttack(seat); break;
      case 'cancelAttack': this.game.cancelAttack(seat); break;
      case 'activateAbility': this.game.activateAbility(data.fi, data.aid, seat); break;
      case 'endTurn': this.game.endTurn(seat); break;
      case 'surrender': this.game.surrender(seat); break;
      // チュートリアル: 説明を読んでいる間、相手役を待たせる/進める(server/TutorialPlayer.js)
      case 'tutorialHold': if (this.isTutorial && seat === 0 && this.ai && this.ai.onHold) this.ai.onHold(); break;
      case 'tutorialContinue': if (this.isTutorial && seat === 0 && this.ai && this.ai.onContinue) this.ai.onContinue(); break;
      case 'enchantTarget': this.game.handleEnchantTarget(seat, data.fieldIdx); break;
      case 'creatorDiscard': this.game.handleCreatorDiscard(seat, data.selected); break;
      case 'promptResponse': this._clearPromptTimeout(seat); this.game.handlePromptResponse(seat, data); break;
      // クライアント側でプロンプトの表示が消えた時の再送（進行不能の自己回復）。未回答のものだけ再送する
      case 'resendPrompt': {
        let pp = this.game.pendingPrompt && this.game.pendingPrompt[seat];
        if (pp) this.game.emit('prompt', { player: seat, type: pp.type, data: pp.data });
        break;
      }
      case 'ackResolve':
        this.game.handleAckResolve(seat);
        if (!this.game._awaitingAck) this._clearAckTimeout();
        if (this._pendingBossRush) this._triggerBossRushNext();
        break;
    }
    if (this._turnTimerExpired) {
      setTimeout(() => this._checkTimerExpired(), 100);
    } else if ((action === 'ackResolve' || action === 'promptResponse') && !this._turnTimer) {
      setTimeout(() => this._resumeTurnTimer(), 100);
    }
  }
}

module.exports = GameRoom;
module.exports.generateEndlessStage = generateEndlessStage; // テスト用(tests/endless_pool.test.js)
