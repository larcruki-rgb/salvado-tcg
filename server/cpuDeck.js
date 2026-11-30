// CPU対戦で CPU が使うデッキを決める(2026-11-30 オーナー決定)。
// 画面の「CPUのデッキ」で選んだものが aiMatch の cpuDeck に入って届く:
//   無い・'all'                         … 全部混ぜ(今までの CPU のデッキ。配布済みの古いアプリは何も送らないので、これになる)
//   'lovecome' / 'fantasy' / 'creator'  … 初期デッキ(shared/cards.js の STARTER_DECKS)
//   配列 [{id,count}]                    … 自分のスロットのデッキ(自分のデッキと戦う)。プレイヤーのデッキと同じ検査を通ったものだけ使う
// クエスト・ボスラッシュ・チュートリアルの CPU には使わない(盤面や山札が作り込まれているため)
const { STARTER_DECKS } = require('../shared/cards');
const DeckValidation = require('./deckValidation');

const THEME_LABEL = { lovecome: 'ラブコメ', fantasy: 'ファンタジー', creator: 'クリエイター' };
const isTheme = k => typeof k === 'string' && Object.prototype.hasOwnProperty.call(THEME_LABEL, k) && Array.isArray(STARTER_DECKS[k]);

// 解除状況(クエスト報酬カード)の読み込みが要るか。スロットのデッキに報酬カードが入っている時だけ
function needsUnlockCheck(sel, userId) { return Array.isArray(sel) && DeckValidation.needsUnlockCheck(sel, userId); }

// 返り値: { ok:true, deck, label }(label は全部混ぜの時 null) / { ok:false, reason }
function resolve(sel, allDeck, userId, unlocked) {
  if (isTheme(sel)) return { ok: true, deck: STARTER_DECKS[sel].map(d => ({ id: d.id, count: d.count })), label: THEME_LABEL[sel] };
  if (Array.isArray(sel)) {
    const v = DeckValidation.validateDeck(userId, sel, unlocked);
    if (!v.ok) return { ok: false, reason: 'CPUのデッキが使えません: ' + (v.reason || 'デッキが不正です') };
    return { ok: true, deck: sel.map(d => ({ id: d.id, count: d.count })), label: '自分のデッキ' };
  }
  return { ok: true, deck: allDeck, label: null }; // 無い・'all'・知らない値は、今までどおり全部混ぜ
}

module.exports = { resolve, needsUnlockCheck, isTheme, THEME_LABEL };
