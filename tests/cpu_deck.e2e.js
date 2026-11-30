// CPU対戦の「CPUのデッキ」を、本物のサーバーで通しで確かめる。ローカルサーバー起動後に:
//   SIO_CLIENT=<socket.io-clientのパス> PORT=<ポート> [SECS=40] node tests/cpu_deck.e2e.js
// 見ること: 何も送らない(古いアプリ)と今までどおり / テーマを選ぶと CPU の場に出るカードがそのデッキの物だけ / 自分のスロットのデッキも同じ /
//           使えないデッキは対戦を始めず理由を返す / CPU が止まらずに番が回る
const { io } = require(process.env.SIO_CLIENT || 'socket.io-client');
const path = require('path');
const B = 'http://localhost:' + (process.env.PORT || 3200), SECS = +process.env.SECS || 40;
const deck60 = JSON.parse(require('fs').readFileSync(__dirname + '/deck60.json', 'utf8'));
const { STARTER_DECKS } = require(path.join(__dirname, '..', 'shared/cards.js'));
let fails = 0; const ok = (c, l) => { console.log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ids = d => new Set(d.map(e => e.id));

// 1戦: 人側は応援を置いて番を終えるだけ。CPU の場に見えたカードと、知らせ・エラーを集める
function run(tag, cpuDeck, secs) {
  return new Promise(res => {
    const s = io(B, { transports: ['websocket'], forceNew: true });
    const out = { tag, joined: false, toasts: [], errors: [], seen: new Set(), cpuTurns: 0, deckAtStart: null, lastEv: Date.now(), over: false };
    s.on('joined', () => { out.joined = true; });
    s.on('toast', d => out.toasts.push(d.msg));
    s.on('error', d => out.errors.push(d && d.msg));
    s.on('turnScreen', ({ isYourTurn }) => { out.lastEv = Date.now();
      if (isYourTurn) { setTimeout(() => s.emit('action', { type: 'startTurn' }), 150); setTimeout(() => s.emit('action', { type: 'placeMana', data: { idx: 0 } }), 400); setTimeout(() => s.emit('action', { type: 'endTurn' }), 700); }
      else out.cpuTurns++; });
    s.on('stateUpdate', st => { out.lastEv = Date.now();
      if (st.opp) { if (out.deckAtStart === null && typeof st.opp.deckCount === 'number') out.deckAtStart = st.opp.deckCount + (st.opp.handCount || 0) + (st.opp.mana || []).length + (st.opp.field || []).length + (st.opp.grave || []).length;
        (st.opp.field || []).forEach(c => { if (c && c.id && !c.isToken) out.seen.add(c.id); }); (st.opp.grave || []).forEach(c => { if (c && c.id && !c.isToken) out.seen.add(c.id); }); } });
    s.on('resolveResults', () => setTimeout(() => s.emit('action', { type: 'ackResolve' }), 100));
    s.on('prompt', p => { const d = p.type === 'block' ? { assignments: {} } : { action: 'pass', cancel: true, skip: true, idx: -1, targetIdx: -1, selected: [] }; setTimeout(() => s.emit('action', { type: 'promptResponse', data: d }), 100); });
    s.on('gameOver', () => { out.over = true; });
    s.on('connect', () => { const m = { name: 'CPUデッキ確認', deck: deck60, playerId: 'p_cpudeck_' + tag }; if (cpuDeck !== undefined) m.cpuDeck = cpuDeck; s.emit('aiMatch', m); });
    setTimeout(() => { out.idle = Date.now() - out.lastEv; s.disconnect(); res(out); }, secs * 1000);
  });
}

(async () => {
  const mirror = deck60.map(d => ({ id: d.id, count: d.count }));
  const bad59 = deck60.map(d => ({ id: d.id, count: d.count })); bad59.find(d => d.count >= 2).count -= 1; // 59枚
  const [old, all, love, fan, cre, mine, bad, junk] = await Promise.all([
    run('old', undefined, SECS), run('all', 'all', SECS), run('love', 'lovecome', SECS), run('fan', 'fantasy', SECS), run('cre', 'creator', SECS),
    run('mine', mirror, SECS), run('bad', bad59, 6), run('junk', [{ id: 'nai_card', count: 60 }], 6)]);
  const inDeck = (o, set) => [...o.seen].every(id => set.has(id));
  const alive = o => o.joined && o.cpuTurns >= 2 && (o.over || o.idle < 20000);
  ok(old.joined && old.deckAtStart === 60 && !old.toasts.some(m => /CPUのデッキ/.test(m)) && alive(old), '1) 何も送らない(古いアプリ): 今までどおり始まり、知らせは出ない (CPUの番 ' + old.cpuTurns + '回・山札の合計 ' + old.deckAtStart + ')');
  ok(all.joined && !all.toasts.some(m => /CPUのデッキ/.test(m)) && alive(all), "2) 'all'(全部混ぜ): 今までどおり (CPUの番 " + all.cpuTurns + '回)');
  for (const [o, k, label] of [[love, 'lovecome', 'ラブコメ'], [fan, 'fantasy', 'ファンタジー'], [cre, 'creator', 'クリエイター']]) {
    ok(o.joined && o.deckAtStart === 60 && o.toasts.includes('CPUのデッキ：' + label) && o.seen.size > 0 && inDeck(o, ids(STARTER_DECKS[k])) && alive(o),
      '3) ' + label + ': 知らせが出て、CPUの場・ゴミ箱に見えた ' + o.seen.size + ' 種は全部そのデッキのカード (CPUの番 ' + o.cpuTurns + '回)' + (inDeck(o, ids(STARTER_DECKS[k])) ? '' : ' 外のカード: ' + [...o.seen].filter(id => !ids(STARTER_DECKS[k]).has(id)).join(',')));
  }
  ok(mine.joined && mine.deckAtStart === 60 && mine.toasts.includes('CPUのデッキ：自分のデッキ') && mine.seen.size > 0 && inDeck(mine, ids(mirror)) && alive(mine), '4) 自分のスロットのデッキ: 知らせが出て、CPUが同じデッキのカードだけを使う (' + mine.seen.size + ' 種・CPUの番 ' + mine.cpuTurns + '回)');
  ok(!bad.joined && bad.errors.some(m => /CPUのデッキが使えません/.test(m) && /60枚/.test(m)), '5) 59枚のデッキ: 対戦を始めず、理由を返す: ' + JSON.stringify(bad.errors));
  ok(!junk.joined && junk.errors.some(m => /CPUのデッキが使えません/.test(m)), '6) 無いカードのデッキ: 対戦を始めず、理由を返す: ' + JSON.stringify(junk.errors));
  console.log('RESULT: ' + (fails ? 'FAIL' : 'PASS'));
  process.exit(fails ? 1 : 0);
})();
