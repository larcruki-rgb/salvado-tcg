// 2026-11-29 の調整(サルベド猫=4枚選ぶ・2枚制限 / 一般女子高生A=応援2・2回まで / 山岩ヤシロ=割り込み / ひかる=視聴者だけタップ / ゼラチネ=捕食にタップ不要・1回まで)。
// 実行: node tests/balance_1129.test.js
const fs = require('fs'); const path = require('path'); const ROOT = path.join(__dirname, '..');
const GameState = require(path.join(ROOT, 'server/GameState.js'));
const Cards = require(path.join(ROOT, 'shared/cards.js')); const { CARD_DB, makeCard, OLD_APP_PATCH, oldAppAbilityHtml, DECK_MAX_BEFORE_RELEASE } = Cards;
const V = require(path.join(ROOT, 'server/deckValidation.js')); const Release = require(path.join(ROOT, 'server/release.js'));
let fails = 0; const _log = console.log; const ok = (c, l) => { _log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; };
console.log = () => {};
const mc = id => makeCard(CARD_DB.find(c => c.id === id));
const def = id => CARD_DB.find(c => c.id === id);
function setup(manaN) {
  const gs = new GameState(); const prompts = [];
  gs.on('resolveResults', () => { gs.handleAckResolve(0); gs.handleAckResolve(1); });
  gs.on('prompt', p => prompts.push(p));
  gs.G.cp = 0; gs.G.phase = 'main'; gs.G.turn = 3;
  for (const P of gs.G.players) { for (let i = 0; i < manaN; i++) { const m = mc('kaera'); m.manaTapped = false; P.mana.push(m); } P.deck = [mc('kaera'), mc('kaera'), mc('kaera'), mc('kaera')]; P.hand = []; P.life = 2000; }
  return { gs, prompts };
}
// 出ている質問に順に答える(answer が undefined を返したら、割り込みはパス)
async function settle(gs, prompts, answer) {
  let idle = 0; const seen = [];
  for (let i = 0; i < 400 && idle < 6; i++) {
    await new Promise(r => setImmediate(r));
    const idx = prompts.findIndex(p => p && !p._done);
    if (idx < 0) { idle++; continue; }
    idle = 0; const p = prompts[idx]; p._done = true; const s = p.player;
    if (!gs.pendingPrompt[s] || gs.pendingPrompt[s].type !== p.type) continue;
    seen.push({ seat: s, type: p.type, data: p.data });
    let r = answer ? answer(p, s) : undefined;
    if (r === undefined) r = { action: 'pass' };
    gs.handlePromptResponse(s, r);
  }
  return seen;
}
const tokens = (gs, pi) => gs.G.players[pi].field.filter(c => c.id === 'token_jk').length;
const JK = 'create_token_jk';

(async () => {
  // ================= 一般女子高生A: 応援2・1ターンに2度 =================
  { const { gs } = setup(9); const jk = mc('jk_a'); jk.summonSick = false; gs.G.players[0].field.push(jk);
    ok(gs.abilityManaCost(JK) === 2, 'J1) トークン生成の応援コストは2');
    ok(gs.getStateForPlayer(0).me.field[0].useLeft.create_token_jk === 2 && gs.getActivatable(jk, 0)[0].label === 'トークン(【応援2】・あと2回)', 'J1b) 使う前: 画面に「あと2回」が渡る');
    gs.activateAbility(0, JK, 0);
    ok(gs.avMana(0) === 7 && tokens(gs, 0) === 1, 'J2) 1回目: 応援9→7、トークン1体');
    ok(gs.getStateForPlayer(0).me.field[0].useLeft.create_token_jk === 1 && gs.getActivatable(jk, 0)[0].label === 'トークン(【応援2】・あと1回)', 'J2b) 1回使った後: 「あと1回」');
    ok(gs.getActivatable(jk, 0).some(a => a.id === JK) && !gs.getStateForPlayer(0).me.field[0].onceUsed.includes(JK), 'J3) 1回使っただけでは使用済みにならない(候補に残る・画面にも使用済みと渡さない)');
    gs.activateAbility(0, JK, 0);
    ok(gs.avMana(0) === 5 && tokens(gs, 0) === 2 && gs.getStateForPlayer(0).me.field[0].useLeft.create_token_jk === 0, 'J4) 2回目: 応援7→5、トークン2体、残り0回');
    ok(!gs.getActivatable(jk, 0).some(a => a.id === JK) && gs.getStateForPlayer(0).me.field[0].onceUsed.includes(JK), 'J5) 2回使ったら使用済み(候補から外れる・画面にも渡る)');
    let toasts = []; gs.on('toast', t => toasts.push(t.msg));
    gs.activateAbility(0, JK, 0);
    ok(gs.avMana(0) === 5 && tokens(gs, 0) === 2, 'J6) 3回目を送っても何も起きない(応援も減らない)');
    ok(toasts.some(m => m.indexOf('2回まで') >= 0), 'J6b) 3回目には一言返す(配布済みアプリは上限を知らずにボタンを出すため)');
    gs.endTurn(0); gs.startTurn(1);
    ok(!gs.getActivatable(jk, 0).some(a => a.id === JK), 'J7) 相手の番: 使用済みのまま(自分の番+相手の番で合計2回まで)');
    gs.endTurn(1); gs.startTurn(0);
    ok(gs.getActivatable(jk, 0).some(a => a.id === JK), 'J8) 自分の次の番: また使える');
    gs.activateAbility(0, JK, 0);
    ok(tokens(gs, 0) === 3, 'J9) 次の番の1回目でトークン3体目'); }
  { const { gs } = setup(1); const jk = mc('jk_a'); jk.summonSick = false; gs.G.players[0].field.push(jk);
    gs.activateAbility(0, JK, 0);
    ok(gs.avMana(0) === 1 && tokens(gs, 0) === 0 && gs._useCount(jk, JK) === 0, 'J10) 応援1: 不発(応援も減らず、回数も数えない)'); }
  { const { gs } = setup(2); const jk = mc('jk_a'); jk.summonSick = false; gs.G.players[0].field.push(jk);
    gs.activateAbility(0, JK, 0);
    ok(gs.avMana(0) === 0 && tokens(gs, 0) === 1, 'J11) 応援ちょうど2で使える'); }
  { // 2体いれば、それぞれ2回ずつ
    const { gs } = setup(9); const a = mc('jk_a'), b = mc('jk_a'); a.summonSick = b.summonSick = false; gs.G.players[0].field.push(a, b);
    gs.activateAbility(0, JK, 0); gs.activateAbility(0, JK, 0); gs.activateAbility(0, JK, 0);
    ok(tokens(gs, 0) === 2 && gs.avMana(0) === 5, 'J12) 1体目は2回まで(3回目は不発)');
    gs.activateAbility(1, JK, 0); gs.activateAbility(1, JK, 0);
    ok(tokens(gs, 0) === 4 && gs.avMana(0) === 1, 'J13) 2体目は別に2回使える(回数はカードごと)'); }
  { // 相手の番の割り込みで使った分も、同じ2回に数える(割り込めるのは相手の行動1回につき1回なので、相手に3回行動させる)
    const { gs, prompts } = setup(9); const jk = mc('jk_a'); jk.summonSick = false; gs.G.players[0].field.push(jk);
    gs.G.cp = 1; gs.G.players[1].hand.push(mc('oyuchi'), mc('oyuchi'), mc('oyuchi'));
    const offers = [];
    for (let k = 0; k < 3; k++) {
      const idx = gs.G.players[1].hand.findIndex(c => c.id === 'oyuchi');
      gs.playCard(1, idx);
      let done = false;
      const seen = await settle(gs, prompts, (p, s) => { if (s === 0 && p.type === 'chain' && !done) { done = true; const a = (p.data.abilities || []).find(x => x.ability.id === JK); if (a) return { action: 'activate', fi: a.fi, aid: JK }; } return undefined; });
      const first = seen.find(x => x.seat === 0 && x.type === 'chain');
      offers.push(!!(first && (first.data.abilities || []).some(a => a.ability.id === JK)));
    }
    ok(tokens(gs, 0) === 2 && gs.avMana(0) === 5, 'J14) 相手の番の割り込みでも2回まで(トークン' + tokens(gs, 0) + '体、応援' + gs.avMana(0) + ')');
    ok(offers.length === 3 && offers[0] && offers[1] && !offers[2], 'J15) 割り込みの候補: 2回使ったあとは出ない ' + JSON.stringify(offers)); }
  { const s = fs.readFileSync(path.join(ROOT, 'server/AIPlayer.js'), 'utf8');
    ok(/create_token_jk'\) && usableMana >= 2 && !this\.gs\._onceUsed\(c, 'create_token_jk'\)/.test(s), 'J16) CPU: 応援2以上・使い切っていない時だけ使う(使い切った後に送り続けない)'); }

  // ================= サルベド猫: 4枚選ぶ → 1枚ランダムでゴミ箱、3枚手札 =================
  const CREATORS = ['makkinii', 'hikaru', 'nanase', 'yashiro', 'gomo', 'akapo'];
  { const { gs, prompts } = setup(9); const P = gs.G.players[0];
    P.deck = CREATORS.map(mc).concat([mc('kaera'), mc('kaera')]); P.hand = [mc('salvado_cat')];
    gs.playCard(0, 0);
    const seen = await settle(gs, prompts, (p) => p.type === 'salvado_cat_pick' ? { selected: [0, 1, 2, 3] } : undefined);
    const pick = seen.find(x => x.type === 'salvado_cat_pick');
    ok(pick && pick.data.needSelect === 4 && pick.data.cards.length === 6, 'C1) 選ぶ枚数は4(候補はクリエイター6枚)');
    const got = P.hand.filter(c => CREATORS.includes(c.id)).length, dumped = P.grave.filter(c => CREATORS.includes(c.id)).length;
    ok(got === 3 && dumped === 1 && P.deck.length === 4, 'C2) 3枚が手札・1枚がゴミ箱(手札' + got + ' ゴミ箱' + dumped + ' 山札' + P.deck.length + ')'); }
  // 不正な選び方(重複・5枚以上・少なすぎ・範囲外)は受け付けず、質問を出し直す。正しく選び直せば進む
  for (const bad of [[0, 0, 1, 2], [0, 1, 2, 3, 4], [0], [0, 1, 2], [0, 1, 2, 99], [0, 1, 2, -1], [0, 1, 2, '3']]) {
    const { gs, prompts } = setup(9); const P = gs.G.players[0];
    P.deck = CREATORS.map(mc); P.hand = [mc('salvado_cat')];
    gs.playCard(0, 0);
    let n = 0; const state = [];
    await settle(gs, prompts, (p) => { if (p.type !== 'salvado_cat_pick') return undefined; n++; if (n === 1) return { selected: bad }; state.push(P.deck.length + '/' + P.hand.length + '/' + P.grave.filter(c => CREATORS.includes(c.id)).length); return { selected: [0, 1, 2, 3] }; });
    const got = P.hand.filter(c => CREATORS.includes(c.id)).length, dumped = P.grave.filter(c => CREATORS.includes(c.id)).length;
    ok(n === 2 && state[0] === '6/0/0' && got === 3 && dumped === 1 && P.deck.length === 2 && !gs.pendingPrompt[0], 'C3) 不正な選び方 ' + JSON.stringify(bad) + ' は何も動かさずに出し直し、選び直せば3枚手札・1枚ゴミ箱');
  }
  { // 不正な選び方を3回続けたら、その席の負けで終わる(出し直しで制限時間を延ばし続けられないように)
    const { gs, prompts } = setup(9); const P = gs.G.players[0];
    P.deck = CREATORS.map(mc); P.hand = [mc('salvado_cat')];
    let over = null; gs.on('gameOver', d => { over = d; });
    gs.playCard(0, 0);
    let n = 0;
    await settle(gs, prompts, (p) => { if (p.type !== 'salvado_cat_pick') return undefined; n++; return { selected: [0] }; });
    ok(n === 3 && gs._gameOver && P.hand.filter(c => CREATORS.includes(c.id)).length === 0, 'C3b) 不正な選び方を3回続けると、その席の負けで終わる(質問' + n + '回)'); }
  { const { gs, prompts } = setup(9); const P = gs.G.players[0];
    P.deck = CREATORS.slice(0, 4).map(mc).concat([mc('kaera')]); P.hand = [mc('salvado_cat')];
    gs.playCard(0, 0);
    const seen = await settle(gs, prompts);
    const got = P.hand.filter(c => CREATORS.includes(c.id)).length, dumped = P.grave.filter(c => CREATORS.includes(c.id)).length;
    ok(!seen.some(x => x.type === 'salvado_cat_pick') && got === 3 && dumped === 1, 'C4) 山札のクリエイターが4枚以下なら、選ばせずに全部(3枚手札・1枚ゴミ箱)'); }
  { const cat = def('salvado_cat');
    ok(cat.deckMax === 2 && DECK_MAX_BEFORE_RELEASE.maou13 && DECK_MAX_BEFORE_RELEASE.maou13.salvado_cat === 4, 'C5) サルベド猫の上限は2枚。十三魔王の公開前は旧上限4');
    const deck = n => [{ id: 'salvado_cat', count: n }, { id: 'kaera', count: 4 }, { id: 'kyamakiri', count: 4 }, { id: 'imouto', count: 4 }, { id: 'mamachari', count: 4 }, { id: 'jk_a', count: 4 }, { id: 'seitokaichou', count: 4 }, { id: 'osananajimi', count: 4 }, { id: 'onna_joushi', count: 4 }, { id: 'dansou', count: 4 }, { id: 'mensetsu_kan', count: 4 }, { id: 'daria', count: 4 }, { id: 'miiko', count: 4 }, { id: 'izuna', count: 4 }, { id: 'iron_chaser', count: 4 }, { id: 'hikaru', count: 4 - n }].filter(d => d.count > 0);
    Release._setForTest({ released: true, groups: { kawauso: true, maou13: true } });
    const r3 = V.validateDeck('p_x', deck(3)), r2 = V.validateDeck('p_x', deck(2));
    ok(r3.ok === false && r3.reason.indexOf('サルベド猫') >= 0 && r3.reason.indexOf('2枚まで') >= 0 && r2.ok === true, 'C6) 公開後: 3枚は拒否(' + (r3.reason || '') + ')、2枚は通る');
    Release._setForTest({ released: true, groups: { kawauso: true } });
    ok(V.validateDeck('p_x', deck(4)).ok === true, 'C7) 公開前: 4枚でもまだ通る(公開と同時に2枚制限が効く)');
    Release._setForTest({ released: true }); }
  { const s = fs.readFileSync(path.join(ROOT, 'server/AIPlayer.js'), 'utf8');
    ok(/case 'salvado_cat_pick':[\s\S]{0,200}slice\(0, data\.needSelect \|\| 3\)/.test(s), 'C8) CPU: 言われた枚数(4枚)を選ぶ'); }

  // ================= 山岩ヤシロ: 割り込み =================
  { const y = def('yashiro'); ok(y.speed === 'instant' && y.cost === 4 && y.text.indexOf('割り込み') === 0, 'Y1) ヤシロは割り込み(コスト4のまま)'); }
  { const { gs, prompts } = setup(9); const P = gs.G.players[0];
    P.hand = [mc('yashiro')]; gs.G.cp = 1; gs.G.players[1].hand.push(mc('hikaru'));
    gs.playCard(1, 0);
    let used = false;
    const seen = await settle(gs, prompts, (p, s) => { if (s === 0 && p.type === 'chain' && !used) { const sup = (p.data.supports || []).find(x => x.id === 'yashiro'); if (sup) { used = true; return { action: 'playSupport', idx: sup.idx }; } } return undefined; });
    ok(used, 'Y2) 相手の番の割り込みの候補に出る');
    ok(P.life === 1500 && P.hand.length === 3 && gs.avMana(0) === 5, 'Y3) 相手の番に使える: LP2000→1500、3枚ドロー、応援9→5(LP' + P.life + ' 手札' + P.hand.length + ' 応援' + gs.avMana(0) + ')');
    ok(gs.G.players[1].hand.length === 2 && !gs.pendingPrompt[0] && !gs.pendingPrompt[1] && gs.G.chainDepth === 0, 'Y4) 割り込まれた相手の効果(ひかる)もそのあと解決して、止まらない'); }
  { const { gs, prompts } = setup(9); const P = gs.G.players[0];
    P.hand = [mc('yashiro')];
    gs.playCard(0, 0); await settle(gs, prompts);
    ok(P.life === 1500 && P.hand.length === 3, 'Y5) 自分の番にも今まで通り使える'); }
  { const { gs, prompts } = setup(3); const P = gs.G.players[0];
    P.hand = [mc('yashiro')]; gs.G.cp = 1; gs.G.players[1].hand.push(mc('hikaru'));
    gs.playCard(1, 0);
    const seen = await settle(gs, prompts);
    ok(!seen.some(x => x.seat === 0 && x.type === 'chain' && (x.data.supports || []).some(s => s.id === 'yashiro')), 'Y6) 応援が足りない時は候補に出ない'); }
  { // 相手が攻撃してきた時の割り込みでも使えて、戦闘がそのまま最後まで進む
    const { gs, prompts } = setup(9); const P = gs.G.players[0];
    P.hand = [mc('yashiro')]; gs.G.cp = 1;
    const atk = mc('mamachari'); atk.summonSick = false; atk.tapped = false; gs.G.players[1].field.push(atk);
    gs.startCombat(1); gs.toggleAttacker(1, 0); gs.confirmAttack(1);
    let used = false;
    const seen = await settle(gs, prompts, (p, s) => {
      if (p.type === 'block') return { assignments: {} };
      if (s === 0 && p.type === 'chain_attack' && !used) { const sup = (p.data.supports || []).find(x => x.id === 'yashiro'); if (sup) { used = true; return { action: 'playSupport', idx: sup.idx }; } }
      return undefined; });
    ok(used && P.hand.length === 3, 'Y8) 攻撃への割り込みでも使える(3枚ドロー)');
    ok(P.life === 2000 - 500 - 200 && !gs.pendingPrompt[0] && !gs.pendingPrompt[1] && gs.G.chainDepth === 0 && gs.G.phase !== 'attack' && gs.G.phase !== 'block', 'Y9) そのあと戦闘が最後まで進む: LP 2000-500(ヤシロ)-200(素通りの攻撃)=' + P.life + ' / フェイズ ' + gs.G.phase); }
  { const s = fs.readFileSync(path.join(ROOT, 'server/AIPlayer.js'), 'utf8');
    ok(s.indexOf("c.id !== 'yashiro' && (INSTANT_IDS.includes(c.id) || c.speed === 'instant')") >= 0 && s.indexOf("c.speed === 'instant' && c.id !== 'yashiro'") >= 0, 'Y7) CPU: ヤシロのために応援を残さない(自分の番に使う)'); }

  // ================= ひかる: タップするのは視聴者だけ =================
  { const { gs, prompts } = setup(5); const P = gs.G.players[0];
    const a = mc('kaera'), b = mc('imouto'); a.summonSick = b.summonSick = false; a.tapped = false; b.tapped = true; P.field.push(a, b);
    P.hand = [mc('hikaru')];
    gs.playCard(0, 0); await settle(gs, prompts);
    ok(P.hand.length === 2 && P.deck.length === 2, 'H1) 2枚ドロー');
    ok(gs.avMana(0) === 0 && P.mana.every(m => m.manaTapped), 'H2) 視聴者は全部タップ');
    ok(a.tapped === false && b.tapped === true, 'H3) 投稿キャラはタップしない(元からタップしていたものはそのまま)');
    ok(def('hikaru').text === '2枚ドロー→視聴者を全タップ' && def('hikaru').cost === 2 && def('hikaru').speed === 'sorcery', 'H4) カードの文・コスト2・割り込み不可のまま'); }

  // ================= 大食冠 ゼラチネ: 捕食にタップが要らない・1回まで(自分の番の開始で戻る) =================
  const EAT = 'activated_zeratine_eat', SPLIT = 'activated_zeratine_split';
  const rdy = id => { const c = mc(id); c.summonSick = false; c.tapped = false; return c; };
  const eat = async (gs, prompts, ti) => { gs.activateAbility(0, EAT, 0); await settle(gs, prompts, (p) => p.type === 'zeratine_eat_target' ? { targetIdx: ti } : (p.type === 'block' ? { assignments: {} } : undefined)); };
  { const { gs, prompts } = setup(9); const P = gs.G.players[0]; const z = rdy('zeratine'); P.field.push(z, rdy('kaera'), rdy('imouto'), rdy('kyamakiri'));
    await eat(gs, prompts, 1);
    ok(!z.tapped && gs.getP(z, 0) === 400 && gs.getT(z, 0) === 400 && P.field.length === 3, 'Z1) 捕食してもタップしない(300/300 → 400/400)');
    ok(!gs.getActivatable(z, 0).some(a => a.id === EAT) && gs.getActivatable(z, 0).some(a => a.id === SPLIT) && gs.getStateForPlayer(0).me.field[0].onceUsed.includes(EAT), 'Z2) 1回使うと捕食は候補から消える(画面にも使用済みが渡る)。分裂は同じターンに選べる');
    let toasts = []; gs.on('toast', t => toasts.push(t.msg));
    await eat(gs, prompts, 1);
    ok(gs.getP(z, 0) === 400 && P.field.length === 3 && !gs.pendingPrompt[0] && toasts.some(m => m.indexOf('捕食は1回まで') >= 0), 'Z3) 同じターンの2回目は何も起きない(生贄も払わない・一言返す)');
    gs.startCombat(0); gs.toggleAttacker(0, 0); gs.confirmAttack(0); await settle(gs, prompts, (p) => p.type === 'block' ? { assignments: {} } : undefined);
    ok(gs.G.players[1].life === 2000 - 400 && z.tapped, 'Z4) 捕食したターンにそのまま攻撃できる(相手LP 2000 → ' + gs.G.players[1].life + ')');
    gs.endTurn(0); gs.startTurn(1);
    ok(!gs.getActivatable(z, 0).some(a => a.id === EAT), 'Z5) 相手の番: 使用済みのまま(自分の番に使ったら、相手の番には使えない)');
    gs.endTurn(1); gs.startTurn(0);
    ok(gs.getActivatable(z, 0).some(a => a.id === EAT), 'Z5b) 自分の次の番: また使える');
    await eat(gs, prompts, 1);
    ok(gs.getP(z, 0) === 500 && P.field.length === 2, 'Z5c) 次の番の捕食で 500/500(前の番の強化は残る)'); }
  { const { gs, prompts } = setup(9); const P = gs.G.players[0]; const z = rdy('zeratine'); z.tapped = true; P.field.push(z, rdy('kaera'));
    ok(gs.getActivatable(z, 0).some(a => a.id === EAT) && !gs.getActivatable(z, 0).some(a => a.id === SPLIT), 'Z6) タップ中でも捕食は候補に出る(分裂はタップが要るので出ない)');
    await eat(gs, prompts, 1);
    ok(z.tapped && gs.getP(z, 0) === 400 && P.field.length === 1, 'Z7) タップ中でも捕食できる(タップ状態はそのまま)'); }
  { const { gs, prompts } = setup(9); const P = gs.G.players[0]; const z = rdy('zeratine'); P.field.push(z, rdy('daria'));
    await eat(gs, prompts, 1);
    gs.activateAbility(0, SPLIT, 0); await settle(gs, prompts);
    ok(P.field.filter(c => c.id === 'token_zeratine_child').length === 8 && gs.avMana(0) === 6, 'Z8) 捕食(ダリア 0/500)→同じターンに分裂: 残りHP800で子供8体、応援9→6'); }
  { // 対象選びをやめた時は「使った」ことにならない
    const { gs, prompts } = setup(9); const P = gs.G.players[0]; const z = rdy('zeratine'); P.field.push(z, rdy('kaera'));
    await eat(gs, prompts, -1);
    ok(P.field.length === 2 && !gs._onceUsed(z, EAT) && gs.getActivatable(z, 0).some(a => a.id === EAT), 'Z8b) 対象選びをやめたら回数は減らない(生贄も払わない)');
    await eat(gs, prompts, 1);
    ok(P.field.length === 1 && gs._onceUsed(z, EAT), 'Z8c) そのあと選び直せば捕食できる'); }
  { // 相手の番に割り込みで使った分も数える(次の自分の番の開始で戻る)
    const { gs, prompts } = setup(9); const P = gs.G.players[0]; const z = rdy('zeratine'); P.field.push(z, rdy('kaera'), rdy('imouto'));
    gs.G.cp = 1; gs.G.players[1].hand.push(mc('oyuchi'), mc('oyuchi'));
    const offers = [];
    for (let k = 0; k < 2; k++) {
      gs.playCard(1, gs.G.players[1].hand.findIndex(c => c.id === 'oyuchi'));
      let done = false;
      const seen = await settle(gs, prompts, (p, s) => {
        if (p.type === 'zeratine_eat_target') return { targetIdx: 1 };
        if (s === 0 && p.type === 'chain' && !done) { done = true; const a = (p.data.abilities || []).find(x => x.ability.id === EAT); if (a) return { action: 'activate', fi: a.fi, aid: EAT }; }
        return undefined; });
      const first = seen.find(x => x.seat === 0 && x.type === 'chain');
      offers.push(!!(first && (first.data.abilities || []).some(a => a.ability.id === EAT)));
    }
    ok(offers[0] === true && offers[1] === false && gs.getP(z, 0) === 400 && P.field.length === 2, 'Z8d) 相手の番の割り込みでも1回まで ' + JSON.stringify(offers)); }
  { const s = fs.readFileSync(path.join(ROOT, 'server/AIPlayer.js'), 'utf8');
    ok(s.indexOf("!c.tapped && !this.gs._onceUsed(c, 'activated_zeratine_eat') && this.pickZeratineFood(c, false) >= 0") >= 0 && s.indexOf('_zEatMark') < 0, 'Z9) CPU: タップしていない時に、使い切っていなければ捕食する(使い切った後に送り続けない)');
    ok(def('zeratine').text.indexOf('【捕食】味方1体を生贄') >= 0 && def('zeratine').text.indexOf('【捕食】T') < 0 && def('zeratine').text.indexOf('【分裂】応援3+T') === 0 && def('zeratine').text.indexOf('1回使うと次の自分の番まで不可') >= 0, 'Z10) カードの文: 捕食からタップが消え、1回までと書いてある。分裂のタップは残る'); }

  // ================= 配布済みアプリの表示合わせ(OLD_APP_PATCH)と、新しい client.js の一致 =================
  const client = fs.readFileSync(path.join(ROOT, 'client/client.js'), 'utf8');
  const clientV = parseInt(/var CLIENT_V = (\d+);/.exec(client)[1], 10);
  ok(OLD_APP_PATCH.untilClientV === 165 && clientV > OLD_APP_PATCH.untilClientV, 'P1) 上書きは同梱版165以下にだけ当てる。今の client.js(' + clientV + ')には当てない');
  Object.keys(OLD_APP_PATCH.fullText).forEach(id => {
    ok(client.indexOf("  '" + id + "': '" + OLD_APP_PATCH.fullText[id] + "'") >= 0, 'P2) 拡大カードの説明文: client.js の ' + id + ' が上書きの文と同じ');
  });
  OLD_APP_PATCH.deckRows.forEach(id => {
    const c = def(id); const m = new RegExp("\\{id:'" + id + "',[^}]*text:'([^']*)',max:(\\d+)\\}").exec(client);
    ok(m && m[1] === c.text && parseInt(m[2], 10) === c.deckMax, 'P3) デッキ編集の一覧: client.js の ' + id + ' が cards.js と同じ(' + (m ? m[1] + ' / ' + m[2] : 'なし') + ')');
  });
  const gsSrc = fs.readFileSync(path.join(ROOT, 'server/GameState.js'), 'utf8');
  { const head = OLD_APP_PATCH.jkLabel.split('{n}')[0], tail = OLD_APP_PATCH.jkLabel.split('{n}')[1];
    ok(head === 'トークン(【応援2】・あと' && tail === '回)' && client.indexOf("label: '" + head + "' + ") >= 0 && client.indexOf(" + '" + tail + "' });") >= 0 && gsSrc.indexOf("label: '" + head + "' + this._useLeft(c, 'create_token_jk') + '" + tail + "' }") >= 0, 'P4) 女子高生のボタンの文言(あとN回)が、サーバー・client.js・上書きで同じ形');
    ok(OLD_APP_PATCH.jkCost === new GameState().abilityManaCost(JK) && OLD_APP_PATCH.jkLimit === GameState.ABILITY_USE_LIMIT[JK], 'P4b) 上書きのコスト・上限がサーバーと同じ'); }
  ok(/cardId === 'salvado_cat_yarakashi' \|\| cardId === 'salvado_cat'\) return 1;[\s\S]{0,200}CREATOR_IDS\.includes\(cardId\)\) return 0;/.test(client), 'P5) client.js: サルベド猫はレア(クリエイターの判定より先)');
  ok(client.indexOf("(need - 1) + '枚手札・1枚ゴミ箱") >= 0, 'P6) client.js: 猫の選択画面の見出しは「選ぶ枚数-1 枚手札」');

  // 同梱版(165)の showAbilitySelect が作る HTML を、新しい条件に直す
  const BOX = '<div style="background:#2c2c3a;padding:8px;border:1px solid #8a7d5a;border-radius:6px;min-width:100px;text-align:center;">';
  const oldBtn = (i, aid, label) => '<br><button style="margin:2px;padding:2px 6px;font-size:10px;" onclick="closeModal();doActivate(' + i + ',\'' + aid + '\')">' + label + '</button>';
  const wrap = inner => '<h3>能力起動</h3><div class="modal-cards">' + inner + '</div><button onclick="closeModal()">戻る</button>';
  const jkCard = (used, left) => ({ name: '一般女子高生A', abilities: ['create_token_jk'], onceUsed: used ? ['create_token_jk'] : [], useLeft: left === undefined ? undefined : { create_token_jk: left } });
  const L = n => OLD_APP_PATCH.jkLabel.replace('{n}', n);
  const izuna = { name: '魔法使い イズナ', abilities: ['flying', 'activated_izuna'], onceUsed: [] };
  const izunaBox = BOX + '<b>魔法使い イズナ</b>' + oldBtn(0, 'activated_izuna', 'ダメージ(【応援2】+T)') + '</div>';
  const cnt = (h, sub) => h.split(sub).length - 1;
  { // 応援3以上: 同梱版は「応援3」と書いたボタンを出している → 新しい文言の1つに置き換わる
    const h = oldAppAbilityHtml(wrap(izunaBox + BOX + '<b>一般女子高生A</b>' + oldBtn(1, JK, 'トークン(【応援3】)') + '</div>'), [izuna, jkCard(false)], 5);
    ok(cnt(h, "doActivate(1,'create_token_jk')") === 1 && h.indexOf('【応援3】') < 0 && h.indexOf(L(2)) >= 0, 'P7) 応援5: ボタンは1つ、文言は「応援2・あと2回」(残り回数が状態に無ければ上限)');
    ok(h.indexOf(izunaBox) >= 0 && h.slice(-('</div><button onclick="closeModal()">戻る</button>').length) === '</div><button onclick="closeModal()">戻る</button>', 'P7b) ほかのカードのボタンと「戻る」はそのまま'); }
  { // 応援ちょうど2: 同梱版はボタンを出さない → 足す
    const h = oldAppAbilityHtml(wrap(izunaBox), [izuna, jkCard(false, 1)], 2);
    ok(cnt(h, "doActivate(1,'create_token_jk')") === 1 && h.indexOf(L(1)) >= 0, 'P8) 応援2: 同梱版が出さなかったボタンを足す(1回使った後なら「あと1回」)');
    ok(h.indexOf(izunaBox) < h.indexOf("doActivate(1,'create_token_jk')") && h.indexOf("doActivate(1,'create_token_jk')") < h.lastIndexOf('戻る'), 'P8b) 足す場所はカードの並びの中(「戻る」より前)'); }
  { const h = oldAppAbilityHtml(wrap(izunaBox + BOX + '<b>一般女子高生A</b>' + oldBtn(1, JK, 'トークン(【応援3】)') + '</div>'), [izuna, jkCard(true)], 5);
    ok(cnt(h, 'create_token_jk') === 0 && h.indexOf('一般女子高生A') < 0 && h.indexOf(izunaBox) >= 0, 'P9) 使い切った後: 女子高生のボタンは枠ごと消える'); }
  { const h = oldAppAbilityHtml(wrap(BOX + '<b>一般女子高生A</b>' + oldBtn(0, JK, 'トークン(【応援3】)') + '</div>'), [jkCard(false, 0)], 5);
    ok(cnt(h, 'create_token_jk') === 0, 'P9b) 残り0回と渡された時も消える'); }
  { // ゼラチネの捕食(同梱版は、タップしていない時だけ「タップ＋」と書いたボタンを出す)
    const z = { name: '大食冠 ゼラチネ', type: 'creature', abilities: ['activated_zeratine_split', 'activated_zeratine_eat'] }, k = { name: 'パン屋の娘 カエラ', type: 'creature', abilities: ['etb_heal'] };
    const EAT = 'activated_zeratine_eat';
    let h = oldAppAbilityHtml(wrap(BOX + '<b>大食冠 ゼラチネ</b>' + oldBtn(0, 'activated_zeratine_split', '【分裂】応援3＋タップ＋自身を生贄') + oldBtn(0, EAT, '【捕食】タップ＋味方1体を生贄') + '</div>'), [z, k], 5);
    ok(cnt(h, "doActivate(0,'" + EAT + "')") === 1 && h.indexOf('>' + OLD_APP_PATCH.eatLabel + '<') >= 0 && h.indexOf('【捕食】タップ') < 0 && h.indexOf('【分裂】応援3＋タップ＋自身を生贄') >= 0, 'P12) 捕食: タップしていない時はボタンの文言だけ直す(分裂はそのまま)');
    h = oldAppAbilityHtml(wrap(''), [z, k], 5);
    ok(cnt(h, "doActivate(0,'" + EAT + "')") === 1 && h.indexOf('大食冠 ゼラチネ') >= 0, 'P13) 捕食: タップ中で同梱版がボタンを出していない時は足す');
    h = oldAppAbilityHtml(wrap(''), [z], 5);
    ok(cnt(h, EAT) === 0, 'P14) 捕食: 食べる相手がいなければ足さない');
    const zUsed = Object.assign({}, z, { onceUsed: [EAT] });
    h = oldAppAbilityHtml(wrap(BOX + '<b>大食冠 ゼラチネ</b>' + oldBtn(0, 'activated_zeratine_split', '【分裂】応援3＋タップ＋自身を生贄') + oldBtn(0, EAT, '【捕食】タップ＋味方1体を生贄') + '</div>'), [zUsed, k], 5);
    ok(cnt(h, EAT) === 0 && h.indexOf('【分裂】応援3＋タップ＋自身を生贄') >= 0 && h.indexOf('大食冠 ゼラチネ') >= 0, 'P14b) 捕食: 使い切った後は、同梱版が出したボタンを外す(分裂は残す)');
    h = oldAppAbilityHtml(wrap(BOX + '<b>大食冠 ゼラチネ</b>' + oldBtn(0, EAT, '【捕食】タップ＋味方1体を生贄') + '</div>' + izunaBox), [zUsed, k, izuna], 2);
    ok(cnt(h, EAT) === 0 && h.indexOf('大食冠 ゼラチネ') < 0 && h.indexOf(izunaBox) >= 0 && cnt(h, '<div') === cnt(h, '</div>'), 'P14c) 捕食: 使い切って他に能力が無ければ、枠ごと消える(ほかのカードはそのまま)');
    h = oldAppAbilityHtml(wrap(''), [Object.assign({}, zUsed, { tapped: true }), k], 5);
    ok(cnt(h, EAT) === 0, 'P14d) 捕食: 使い切った後は、タップ中でも足さない');
    ok(client.indexOf("label: '" + OLD_APP_PATCH.eatLabel + "'") >= 0 && gsSrc.indexOf("label: '" + OLD_APP_PATCH.eatLabel + "'") >= 0, 'P15) 捕食のボタンの文言が、サーバー・client.js・上書きで同じ'); }
  { const h = oldAppAbilityHtml(wrap(''), [jkCard(false)], 1);
    ok(cnt(h, 'create_token_jk') === 0, 'P10) 応援1: ボタンは出ない'); }
  { const h = oldAppAbilityHtml(wrap(BOX + '<b>一般女子高生A</b>' + oldBtn(0, JK, 'トークン(【応援3】)') + '</div>' + BOX + '<b>一般女子高生A</b>' + oldBtn(1, JK, 'トークン(【応援3】)') + '</div>'), [jkCard(true), jkCard(false)], 4);
    ok(cnt(h, "doActivate(0,'create_token_jk')") === 0 && cnt(h, "doActivate(1,'create_token_jk')") === 1, 'P11) 2体のうち使い切った方だけ消える(場の番号はずれない)'); }

  _log('RESULT: ' + (fails ? 'FAIL (' + fails + ')' : 'PASS')); process.exit(fails ? 1 : 0);
})();
