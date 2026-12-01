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

// D) ブラウザ版だけ先に出さない: 既定ではスイッチは閉じていて、ボタンは隠してある(サーバーの newUi167 が開くと lobby.js が出す)
{ const fs = require('fs'); const html = fs.readFileSync(path.join(ROOT, 'client/index.html'), 'utf8'), js = fs.readFileSync(path.join(ROOT, 'client/client.js'), 'utf8'), lj = fs.readFileSync(path.join(ROOT, 'client/lobby.js'), 'utf8');
  const Lobby = require(path.join(ROOT, 'server/lobbyExtras.js'));
  ok(Lobby.DEFAULT_FLAGS.newUi167 === false, 'D1) スイッチ newUi167 の既定は閉じている');
  ok(/id="cpuDeckRow" hidden/.test(html) && /id="endlessOldBtn" hidden/.test(html), 'D2) 「CPUのデッキ」とランキングの「旧」は、最初は隠してある');
  ok(/setNewUi167\(!!d\.newUi167\)/.test(lj) && /if \(!_newUi167\) return undefined;/.test(js), 'D3) 開くのはサーバーの値だけ・閉じている間は cpuDeck を送らない');
  // 画面側の関数を取り出して動かす: 閉じている間は何も送らず、開くとテーマ名を送る
  const store = { salvado_cpu_deck: 'lovecome' }; const el = { cpuDeckRow: { hidden: true }, endlessOldBtn: { hidden: true }, cpuDeckBtn: { textContent: '' } };
  const a = js.indexOf('var _newUi167 = false;'), b = js.indexOf('function showCpuDeckSelect()');
  const f = new Function('localStorage', 'document', 'DECK_SLOT_COUNT', '_deckSlotNames', 'closeModal', js.slice(a, b) + '; return { setNewUi167, cpuDeckPayload };');
  const api = f({ getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } }, { getElementById: id => el[id] || null }, 10, [], () => {});
  const off = api.cpuDeckPayload(); api.setNewUi167(true); const on = api.cpuDeckPayload(); const shown = el.cpuDeckRow.hidden === false && el.endlessOldBtn.hidden === false; api.setNewUi167(false);
  ok(off === undefined && on === 'lovecome' && shown && el.cpuDeckRow.hidden === true && api.cpuDeckPayload() === undefined, 'D4) 閉じている間は送らない(' + off + ') → 開くと出て送る(' + on + ') → 閉じるとまた隠れる');
  // 「旧」を見ている最中に閉じられたら、週間に戻る。開いている間・ほかの期間の時は触らない
  el.endlessRankingPeriod = { value: 'old' }; api.setNewUi167(true); const keep = el.endlessRankingPeriod.value; api.setNewUi167(false); const back = el.endlessRankingPeriod.value;
  el.endlessRankingPeriod.value = '30'; api.setNewUi167(false); const other = el.endlessRankingPeriod.value;
  ok(keep === 'old' && back === '7' && other === '30', 'D5) 「旧」を選んだまま閉じられたら週間に戻る(' + keep + ' → ' + back + ')・月間はそのまま(' + other + ')');
  // トレーニングの入口も同じスイッチの中(クエストモードの一覧に、開いている時だけ足す)
  const tr = js.split('\n').filter(l => l.indexOf('Training.open()') >= 0);
  ok(tr.length === 1 && /^\s*if \(_newUi167\) html \+=/.test(tr[0]), 'D6) トレーニングの入口は1か所で、スイッチが開いている時だけ出す'); }

console.log('RESULT: ' + (fails ? 'FAIL' : 'PASS')); process.exit(fails ? 1 : 0);
