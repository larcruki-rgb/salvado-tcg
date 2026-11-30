// CPU対戦で CPU が使うデッキの決め方(server/cpuDeck.js。2026-11-30 オーナー決定)。実行: node tests/cpu_deck.test.js
// 全部混ぜ(無い・'all') / 初期デッキ3種 / 自分のスロットのデッキ(検査を通ったものだけ)
const path = require('path'); const ROOT = path.join(__dirname, '..');
const CpuDeck = require(path.join(ROOT, 'server/cpuDeck.js'));
const { STARTER_DECKS, CARD_DB } = require(path.join(ROOT, 'shared/cards.js'));
let fails = 0; const ok = (c, l) => { console.log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; };
const ALL = [{ id: 'kaera', count: 60 }]; // 「全部混ぜ」の代わり(中身は何でもよい。同じ物が返ることだけ見る)
const total = d => d.reduce((s, e) => s + e.count, 0);
const deck60 = JSON.parse(require('fs').readFileSync(path.join(__dirname, 'deck60.json'), 'utf8'));

// A) 全部混ぜ: 何も送らない古いアプリ・'all'・知らない値は、今までのデッキのまま(知らせも出さない)
for (const [v, name] of [[undefined, '無い'], [null, 'null'], ['all', "'all'"], ['nazo', '知らない名前'], [42, '数字'], [{}, '物'], ['constructor', "'constructor'"], ['__proto__', "'__proto__'"], ['toString', "'toString'"]]) {
  const r = CpuDeck.resolve(v, ALL, 'p1', null);
  ok(r.ok && r.deck === ALL && r.label === null, 'A) ' + name + ' → 全部混ぜ');
}

// B) 初期デッキ3種: 60枚・中身は STARTER_DECKS と同じ・元の一覧は書き換わらない
for (const k of ['lovecome', 'fantasy', 'creator']) {
  const r = CpuDeck.resolve(k, ALL, 'p1', null);
  ok(r.ok && total(r.deck) === 60 && JSON.stringify(r.deck) === JSON.stringify(STARTER_DECKS[k].map(d => ({ id: d.id, count: d.count }))) && r.deck !== STARTER_DECKS[k] && r.deck[0] !== STARTER_DECKS[k][0], 'B) ' + k + ' → 初期デッキ60枚(写し) / 知らせ「' + r.label + '」');
}
ok(CpuDeck.THEME_LABEL.lovecome === 'ラブコメ' && CpuDeck.THEME_LABEL.fantasy === 'ファンタジー' && CpuDeck.THEME_LABEL.creator === 'クリエイター', 'B4) 知らせの名前');

// C) 自分のスロットのデッキ: 検査を通れば使う。余計な項目は落とす
{ const sent = deck60.map(d => ({ id: d.id, count: d.count, evil: '<b>x</b>' }));
  const r = CpuDeck.resolve(sent, ALL, 'p1', null);
  ok(r.ok && total(r.deck) === 60 && r.label === '自分のデッキ' && r.deck.every(d => Object.keys(d).join() === 'id,count') && r.deck !== sent, 'C1) 60枚の正しいデッキ → そのデッキ(id と count だけ)'); }
{ const d = deck60.map(x => ({ id: x.id, count: x.count })); d.find(x => x.count >= 2).count -= 1; // 2枚以上入っているカードを1枚減らして59枚にする
  const r = CpuDeck.resolve(d, ALL, 'p1', null);
  ok(!r.ok && /CPUのデッキが使えません/.test(r.reason) && /60枚/.test(r.reason), 'C2) 59枚 → 使えない(理由つき): ' + r.reason); }
{ const r = CpuDeck.resolve([{ id: 'nai_card', count: 60 }], ALL, 'p1', null);
  ok(!r.ok && /CPUのデッキが使えません/.test(r.reason), 'C3) 無いカード → 使えない: ' + r.reason); }
{ const r = CpuDeck.resolve([{ id: 'kaera', count: 60 }], ALL, 'p1', null);
  ok(!r.ok, 'C4) 上限を超えた枚数 → 使えない: ' + r.reason); }
{ const r = CpuDeck.resolve(new Array(500).fill({ id: 'kaera', count: 1 }), ALL, 'p1', null);
  ok(!r.ok, 'C5) 種類が多すぎる配列 → 使えない'); }
{ const r = CpuDeck.resolve([], ALL, 'p1', null);
  ok(!r.ok, 'C6) 空の配列 → 使えない(全部混ぜに黙って替えない)'); }
{ // クエスト報酬カード: 持っていない人のスロットのデッキは通らない(公開スイッチと解除の検査は、プレイヤーのデッキと同じ物を使う)
  const q = CARD_DB.find(c => c.acquire === 'quest');
  ok(CpuDeck.needsUnlockCheck('fantasy', 'p1') === false && CpuDeck.needsUnlockCheck(undefined, 'p1') === false && CpuDeck.needsUnlockCheck(deck60, 'p1') === false, 'C7) テーマ・未指定・報酬カードなしのデッキは、解除の読み込み不要' + (q ? '' : ' (報酬カードなし)')); }

console.log('RESULT: ' + (fails ? 'FAIL' : 'PASS')); process.exit(fails ? 1 : 0);
