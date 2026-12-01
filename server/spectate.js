// 観戦(2026-12): 対人戦を「見るだけ」の席。オーナー決定:
//  - 手札は両者とも伏せる(観戦者に送る盤面から手札の中身を抜く。GameState.getStateForSpectator)
//  - 対戦している人の名前は明かさないのが基本(「プレイヤーA／B」)。本人が設定「観戦で自分の名前を出す」をオンにした時だけ出す
//  - 入口はロビーの「いま対戦中」の一覧。1人用(CPU戦・クエスト・ボスラッシュ・パズル・チュートリアル・トレーニング)は対象外
// 観戦者は席を持たない(socket.roomId も付けない)ので、操作は一切通らない
const crypto = require('crypto');

const MAX_WATCHERS = 30;                         // 1つの対戦を同時に見られる人数
const LABELS = ['プレイヤーA', 'プレイヤーB'];   // 名前を出していない人の呼び名(席0=A、席1=B)
const LIST_MAX = 5;                              // ロビーの一覧に出す件数

// 見られる対戦か(対人戦で、進行中のものだけ)
// 公開前のカードが入ったデッキの対戦か(先行テストの人どうしの対戦など)。場に出た公開前のカードが観戦者に見えてしまうので、見せない
function hasUnreleased(room) {
  const DV = require('./deckValidation');
  return !!(room && Array.isArray(room.deckDefs) && room.deckDefs.some(d => d && DV.hasUnreleasedCards(d)));
}
function watchable(room) {
  if (!(room && room.state === 'playing' && room.game && !room.isAI && !room._aiSocket && !room.isTutorial && !room.questId && !room.puzzleId && !room.isTraining && !room.isBossRush)) return false;
  return !hasUnreleased(room); // 公開されたら見られる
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
  for (const [, r] of rooms) { if (watchable(r)) all.push(r); }
  all.sort((a, b) => (b.startedAt || b.createdAt || 0) - (a.startedAt || a.createdAt || 0));
  return {
    count: all.length,
    list: all.slice(0, LIST_MAX).map(r => { const n = names(r); return { id: ensureId(r), a: n[0], b: n[1], turn: (r.game && r.game.G && r.game.G.turn) || 1, watchers: r.spectators ? r.spectators.size : 0 }; }),
  };
}
module.exports = { MAX_WATCHERS, LABELS, hasUnreleased, watchable, ensureId, names, isDefaultName, findByWatchId, liveList };
