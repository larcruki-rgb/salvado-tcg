// 観戦(2026-12): 対人戦を「見るだけ」の席。オーナー決定:
//  - 手札は両者とも見せる。その代わり、観戦者に届く物はぜんぶ 100 秒おくれにする(2026-12-01 夜にオーナーが変更。それまでは「両者とも伏せる」)。
//    おくれが OPEN_MIN_MS より短い時(WATCH_DELAY_MS=0 など)と、ロビーのスイッチ watchHands を閉じた時は、今までどおり手札を抜く
//  - 対戦している人の名前は明かさないのが基本(「プレイヤーA／B」)。本人が設定「観戦で自分の名前を出す」をオンにした時だけ出す
//  - 入口はロビーの「いま対戦中」の一覧。1人用(CPU戦・クエスト・ボスラッシュ・パズル・チュートリアル・トレーニング)は対象外
// 観戦者は席を持たない(socket.roomId も付けない)ので、操作は一切通らない
const crypto = require('crypto');

const MAX_WATCHERS = 30;                         // 1つの対戦を同時に見られる人数
const LABELS = ['プレイヤーA', 'プレイヤーB'];   // 名前を出していない人の呼び名(席0=A、席1=B)
const LIST_MAX = 5;                              // ロビーの一覧に出す件数
const DELAY_DEFAULT_MS = 100000;                 // 観戦者に届くのを遅らせる長さ(オーナー 12/1「まずは100秒ぐらい」)。環境変数 WATCH_DELAY_MS で変えられる(0=遅らせない)
const OPEN_MIN_MS = 30000;                       // これより短い遅れでは、手札は絶対に見せない(遅れ無しで手札が流れると、対戦中の相手に筒抜けになる)
const QUEUE_MAX = 1500, QUEUE_MAX_BYTES = 8 * 1024 * 1024; // 1つの対戦で、流すのを待たせておく量の上限(超えたら古い物から捨てる。早く流すことはしない)
let _handsOn = false;                            // ロビーのスイッチ watchHands(管理用。閉じると、その時から手札を抜いて流す)。起動して設定を読めるまでは閉じておく
let _handsSet = false;                           // もう値が決まったか(起動時の読み出し・管理用の変更のどちらかが済んだ)
let _clock = null;                               // テスト用の時計
function now() { return _clock ? _clock() : Date.now(); }
function delayMs() {
  const v = process.env.WATCH_DELAY_MS; if (v === undefined || v === '') return DELAY_DEFAULT_MS;
  const n = +v; return Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), 600000) : 0;
}
// メモリの値を変えるのは次の2つだけ(ロビーの取得や観戦の開始のたびに設定を読んで入れ直すと、読んでいる最中に管理者が閉じた時、古い「開」で上書きされる。Codex指摘):
//  setHandsOn … 管理用の変更(server/index.js の lobby-flags。検証と保存が済んでから)
//  initHandsOn … 起動時の読み出し。まだ誰も値を決めていない時だけ入れる(読み出しより先に管理者が変えていたら、そちらが正しい)
function setHandsOn(v) { if (typeof v === 'boolean') { _handsOn = v; _handsSet = true; } }
function initHandsOn(v) { if (!_handsSet && typeof v === 'boolean') { _handsOn = v; _handsSet = true; } }
function handsOn() { return _handsOn; }
// 盤面から両者の手札の中身を抜く(枚数だけ残す)
function stripHands(s) {
  if (!s || !s.me) return s;
  const n = typeof s.me.handCount === 'number' ? s.me.handCount : (Array.isArray(s.me.hand) ? s.me.hand.length : 0);
  s.me = Object.assign({}, s.me, { hand: [], handCount: n });
  if (s.opp && s.opp.hand !== undefined) { s.opp = Object.assign({}, s.opp); delete s.opp.hand; }
  s.openHands = false;
  return s;
}

// 見られる対戦か(対人戦で、進行中のものだけ)
// 公開前のカードが入ったデッキの対戦か(先行テストの人どうしの対戦など)。場に出た公開前のカードが観戦者に見えてしまうので、見せない
function hasUnreleased(room) {
  const DV = require('./deckValidation');
  return !!(room && Array.isArray(room.deckDefs) && room.deckDefs.some(d => d && DV.hasUnreleasedCards(d)));
}
// 対人戦の部屋か(進行中かどうかは見ない)
function pvpType(room) { return !!(room && !room.isAI && !room._aiSocket && !room.isTutorial && !room.questId && !room.puzzleId && !room.isTraining && !room.isBossRush); }
function watchable(room) {
  if (!(room && room.state === 'playing' && room.game && pvpType(room))) return false;
  return !hasUnreleased(room); // 公開されたら見られる
}
// 観戦に入れるか・一覧に載せるか: 進行中の対戦と、終わった直後でまだ流し終えていない対戦(観戦者には 100 秒おくれで届くので、本当の決着の後もしばらく続きがある)
// 終わった対戦で、観戦者に流す分がまだ残っているか(残っている間は、部屋を消さない。server/index.js)
function watchTail(room) { return !!(room && room.state === 'finished' && room._watchQ && room._watchQ.length > 0); }
function joinable(room) {
  if (watchable(room)) return true;
  return !!(watchTail(room) && room.game && pvpType(room) && !hasUnreleased(room));
}
// 観戦用の合言葉(部屋のIDとは別。部屋のIDを一覧に出さないため)
function ensureId(room) { if (!room.watchId) room.watchId = crypto.randomBytes(8).toString('hex'); return room.watchId; }
// 名前として出せない既定の名前(ゲスト等)は、出す設定でも呼び名にする
function isDefaultName(n) { return !n || typeof n !== 'string' || /^(ゲスト|ゲスト\(ゲスト\)|P[12]|名無し)$/.test(n); }
// 観戦者に見せる名前 [席0, 席1]
function names(room) {
  return [0, 1].map(i => (room.showName && room.showName[i] && !isDefaultName(room.names && room.names[i])) ? String(room.names[i]).slice(0, 20) : LABELS[i]);
}
function findByWatchId(rooms, id) {
  if (typeof id !== 'string' || !id || id.length > 64) return null;
  for (const [, r] of rooms) if (r.watchId && r.watchId === id) return r;
  return null;
}
// ロビーの「いま対戦中」: 新しく始まった順に LIST_MAX 件
function liveList(rooms) {
  const all = [];
  if (!rooms) return { count: 0, list: [] };
  for (const [, r] of rooms) { if (joinable(r)) all.push(r); } // 終わった直後でも、観戦者に流し終えるまでは載せておく(すぐ消すと、終わった事が先に分かる)
  all.sort((a, b) => (b.startedAt || b.createdAt || 0) - (a.startedAt || a.createdAt || 0));
  const d = delayMs(); // おくらせている時、「Nターン目」は観戦者に見えている所のターン(今のターンを出すと先の展開が分かる)
  return {
    count: all.length,
    delay: Math.round(d / 1000), open: d >= OPEN_MIN_MS && _handsOn, // 何秒おくれか・手札が見えるか(ロビーの説明に使う)
    list: all.slice(0, LIST_MAX).map(r => { const n = names(r); return { id: ensureId(r), a: n[0], b: n[1], turn: d > 0 ? (r._watchTurn || 1) : ((r.game && r.game.G && r.game.G.turn) || 1), watchers: r.spectators ? r.spectators.size : 0 }; }),
  };
}
module.exports = { MAX_WATCHERS, LABELS, DELAY_DEFAULT_MS, OPEN_MIN_MS, QUEUE_MAX, QUEUE_MAX_BYTES, hasUnreleased, pvpType, watchable, joinable, watchTail, ensureId, names, isDefaultName, findByWatchId, liveList,
  now, delayMs, setHandsOn, initHandsOn, handsOn, stripHands, _setClock: f => { _clock = f || null; } };
