// トレーニングモード(2026-11): 好きな盤面を作ってコンボを試す。
// 盤面はクライアントから届くので、ここで必ず作り直してから使う(知らない項目は捨てる・数には上限を置く)。
// 使えるカードは本人が使えるものだけ(相手の場に置くものも同じ。未公開・未解除のカードは置けない)。戦績・ランキングには残らない
const { CARD_DB } = require('../shared/cards');
const DeckValidation = require('./deckValidation');
const Release = require('./release');

const cardById = new Map(CARD_DB.map(c => [c.id, c]));
const LIMITS = { life: [100, 9900], mana: [0, 20], field: 10, hand: 15, grave: 40, enchant: 20 };

function int(v, [min, max], def) { return Number.isInteger(v) ? Math.min(max, Math.max(min, v)) : def; }
function ids(v, max) { return Array.isArray(v) ? v.slice(0, max).filter(id => typeof id === 'string' && cardById.has(id)) : []; }

// 届いた盤面 → 使ってよい形の盤面。場に置けるのは投稿キャラだけ、主人公・ヒロインの同名は片側に1体まで
function cleanSide(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const seen = new Set();
  // 場の1体は 'カードID' または { id, en: [エンチャントのID] }。出力は必ず { id, en } にそろえる
  const field = (Array.isArray(r.field) ? r.field.slice(0, LIMITS.field) : []).map(e => {
    const id = typeof e === 'string' ? e : e && e.id, c = typeof id === 'string' ? cardById.get(id) : null;
    if (!c || c.type !== 'creature') return null;
    if (c.hero || c.heroine) { if (seen.has(id)) return null; seen.add(id); }
    const en = ids(e && e.en, LIMITS.enchant).filter(x => cardById.get(x).type === 'enchantment' && (x !== 'holy_sword' || (c.subtype || []).includes('勇者'))); // 聖剣は勇者専用
    return { id, en };
  }).filter(Boolean);
  return { life: int(r.life, LIMITS.life, 2000), mana: int(r.mana, LIMITS.mana, 5), field, hand: ids(r.hand, LIMITS.hand), grave: ids(r.grave, LIMITS.grave) };
}
function cleanSetup(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return { opp: r.opp === 'cpu' ? 'cpu' : 'dummy', me: cleanSide(r.me), op: cleanSide(r.op) };
}
// 盤面に出てくるカード(重複なし)。解除情報を読み込む必要があるかの判定にも使う
function setupCards(setup) {
  const s = new Set();
  for (const side of [setup.me, setup.op]) { side.field.forEach(f => { s.add(f.id); f.en.forEach(e => s.add(e)); }); side.hand.concat(side.grave).forEach(id => s.add(id)); }
  return Array.from(s);
}
function asDeck(setup) { return setupCards(setup).map(id => ({ id, count: 1 })); }
// 本人が使えないカードの名前(空なら問題なし)
function lockedNames(userId, setup, unlocked) {
  return setupCards(setup).filter(id => {
    const c = cardById.get(id);
    return !Release.cardVisibleTo(c, userId) || DeckValidation.getAllowedCount(userId, id, unlocked) < 1;
  }).map(id => cardById.get(id).name);
}
module.exports = { cleanSetup, setupCards, asDeck, lockedNames, LIMITS };
