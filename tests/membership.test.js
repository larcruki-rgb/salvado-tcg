// 「メンバーシップ限定コンテンツ」(2026-12): 手札のカード1枚を、打ち消されず・割り込まれずに使う。実行: node tests/membership.test.js
const path = require('path');
const ROOT = path.join(__dirname, '..');
const GameState = require(path.join(ROOT, 'server/GameState.js'));
const { CARD_DB, makeCard } = require(path.join(ROOT, 'shared/cards.js'));
const mc = id => { const d = CARD_DB.find(c => c.id === id); if (!d) throw new Error('カードが無い: ' + id); return makeCard(d); };
const cost = id => CARD_DB.find(c => c.id === id).cost;
let fails = 0; const ok = (c, l) => { console.log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; };
const ready = id => { const c = mc(id); c.tapped = false; c.summonSick = false; return c; };
const _log = console.log; const quiet = fn => { console.log = () => {}; try { return fn(); } finally { console.log = _log; } };

function setup(mana) {
  const gs = new GameState('t'); const prompts = []; const toasts = []; gs.on('prompt', d => prompts.push(d)); gs.on('toast', d => toasts.push(d));
  gs.log = () => {};
  gs.on('resolveResults', () => { setImmediate(() => { gs.handleAckResolve(0); gs.handleAckResolve(1); }); });
  for (const P of gs.G.players) { for (let i = 0; i < (mana || 9); i++) { const m = mc('kaera'); m.manaTapped = false; P.mana.push(m); } P.deck = []; P.hand = []; P.life = 2000; }
  gs.G.cp = 0; gs.G.phase = 'main'; gs.G.turn = 3;
  return { gs, prompts, toasts, P: gs.G.players[0], O: gs.G.players[1] };
}
// 出てきた質問に順に答える。answer が undefined を返した質問は、割り込み=パス・ブロック=なし・蘇生=する
async function settle(gs, prompts, answer) {
  let idle = 0; const seen = [];
  console.log = () => {};
  try {
    for (let i = 0; i < 400 && idle < 6; i++) {
      await new Promise(r => setImmediate(r));
      const idx = prompts.findIndex(p => p && !p._done);
      if (idx < 0) { idle++; continue; }
      idle = 0; const p = prompts[idx]; p._done = true; const s = p.player;
      if (!gs.pendingPrompt[s] || gs.pendingPrompt[s].type !== p.type) continue;
      seen.push(s + ':' + p.type);
      let r = answer ? answer(p, s) : undefined;
      if (r === undefined) r = (p.type === 'regen_confirm') ? { accept: true } : (p.type === 'block' ? { assignments: {} } : { action: 'pass' });
      gs.handlePromptResponse(s, r);
    }
  } finally { console.log = _log; }
  return seen;
}
const untapped = P => P.mana.filter(m => !m.manaTapped).length;
const ids = a => a.map(c => c.id).join();
const pickOf = id => p => (p.type === 'membership_pick' ? { idx: (p.data.targets.find(t => t.id === id) || { idx: 99 }).idx } : undefined);

(async () => {
  { const m = CARD_DB.find(c => c.id === 'membership');
    ok(m && m.type === 'support' && m.cost === 2 && m.speed === 'sorcery' && m.subtype.join() === '規約' && m.deckMax === 2 && m.release === 'ousatsu' && m.copies === undefined && m.acquire === 'quest', 'M1) カードの中身: サポート・規約・コスト2・割り込みでは使えない・2枚まで・公開グループ ousatsu・既定の山札に入らない・クエスト報酬(quest_11。ステイル・アトリアと同じ)'); }

  // まず比べる元: ふつうに出すと、相手(動画削除を持っている)に割り込みの確認が出る
  { const { gs, prompts, P, O } = setup(); P.hand = [mc('kaera')]; O.hand = [mc('douga_sakujo')];
    quiet(() => gs.playCard(0, 0)); const seen = await settle(gs, prompts);
    ok(seen.includes('1:chain') && ids(P.field) === 'kaera', 'M2) (比べる元) ふつうに出すと、相手に割り込みの確認が出る'); }

  { const { gs, prompts, toasts, P, O } = setup(); P.hand = [mc('membership'), mc('kaera')]; O.hand = [mc('douga_sakujo')];
    quiet(() => gs.playCard(0, 0));
    const first = prompts[0] || {}, before = [untapped(P), P.hand.length];
    ok(first.type === 'membership_pick' && first.player === 0 && first.data.targets.length === 1 && first.data.targets[0].id === 'kaera' && first.data.targets[0].total === 2 + cost('kaera') && before[0] === 9 && before[1] === 2, 'M3) 使うと、すぐ「使うカードを選ぶ」画面。この時点では応援もカードも減らない(必要な応援 ' + (first.data && first.data.targets[0].total) + ')');
    const seen = await settle(gs, prompts, pickOf('kaera'));
    ok(!seen.includes('1:chain') && ids(P.field) === 'kaera' && ids(P.grave) === 'membership' && P.hand.length === 0 && untapped(P) === 9 - 2 - cost('kaera') && untapped(O) === 9 && O.hand.length === 1, 'M4) 選んだキャラは、相手に割り込みの確認が出ないまま場に出る。応援は 2＋コスト、このカードはゴミ箱へ');
    ok(toasts.some(t => t.msg.indexOf('メンバーシップ限定コンテンツ → ') === 0 && t.msg.indexOf('打ち消し不可') > 0 && t.only === undefined), 'M5) 「〜（打ち消し不可）」の知らせが両者に出る');
    ok(gs._noChain === false, 'M6) 解決し終わったら、割り込めない印は外れる');
    P.hand = [mc('kaera')]; P.mana.forEach(m => { m.manaTapped = false; }); prompts.length = 0;
    quiet(() => gs.playCard(0, 0)); const seen2 = await settle(gs, prompts);
    ok(seen2.includes('1:chain'), 'M7) その後にふつうに出したカードには、今までどおり割り込める'); }

  { const { gs, prompts, P } = setup(); P.hand = [mc('membership'), mc('kaera')];
    quiet(() => gs.playCard(0, 0)); await settle(gs, prompts, p => (p.type === 'membership_pick' ? { idx: -1 } : undefined));
    const a = [untapped(P), ids(P.hand), P.grave.length, !!gs.pendingPrompt[0]];
    quiet(() => gs.playCard(0, 0)); await settle(gs, prompts, p => (p.type === 'membership_pick' ? { idx: 99 } : undefined));
    quiet(() => gs.playCard(0, 0)); await settle(gs, prompts, p => (p.type === 'membership_pick' ? { idx: 0 } : undefined)); // 自分自身の番号
    ok(a[0] === 9 && a[1] === 'membership,kaera' && a[2] === 0 && a[3] === false && untapped(P) === 9 && ids(P.hand) === 'membership,kaera' && P.field.length === 0 && gs._noChain === false, 'M8) キャンセル・一覧に無い番号・自分自身を選んだ時は、応援もカードも減らない'); }

  { const { gs, prompts, toasts, P } = setup(); P.hand = [mc('membership')];
    quiet(() => gs.playCard(0, 0)); await settle(gs, prompts);
    const t = toasts.find(x => x.msg.indexOf('いま使えるカードがありません') >= 0);
    ok(prompts.length === 0 && t && t.only === 0 && untapped(P) === 9 && ids(P.hand) === 'membership', 'M9) 使えるカードが1枚も無い時は、何も払わず止まらない(知らせは本人にだけ)'); }

  // 一覧の絞り方
  { const { gs, P } = setup(14); const self = mc('membership');
    P.life = 400; P.field = [ready('steil')];
    P.hand = [self, mc('membership'), mc('douga_sakujo'), mc('kawauso_kawaiso'), mc('douga_fukugen'), mc('99wari'), mc('yashiro'), mc('steil'), mc('kaera')];
    const a = gs._membershipCandidates(0, self).map(t => t.id).join();
    P.field = []; P.hand = [self, mc('healthy_sleep'), mc('holy_sword')];
    const b = gs._membershipCandidates(0, self).map(t => t.id).join();
    P.field = [ready('kaera')]; const c = gs._membershipCandidates(0, self).map(t => t.id).join();
    ok(a === 'kaera' && b === '' && c === 'healthy_sleep', 'M10) 一覧に出さない: このカード自身(2枚目も)・動画削除・かわうそのいない かわうそかわいそ・出せるキャラのいない 動画復元・LPが足りない 99割/山岩ヤシロ・同名制限のキャラ・付け先の無いエンチャント(聖剣は勇者だけ)  → ' + a + ' / ' + c);
    P.life = 2000; P.field = [ready('kaera'), ready('kawauso')]; P.grave = [mc('kaera')];
    P.hand = [self, mc('kawauso_kawaiso'), mc('douga_fukugen'), mc('99wari'), mc('yashiro'), mc('steil')];
    const d = gs._membershipCandidates(0, self).map(t => t.id).join();
    P.mana.forEach((m, i) => { m.manaTapped = i >= 5; }); const e = gs._membershipCandidates(0, self).map(t => t.id + ':' + t.total).join();
    ok(d === 'kawauso_kawaiso,douga_fukugen,99wari,yashiro,steil' && e === 'kawauso_kawaiso:3', 'M11) 条件がそろえば出る / 応援が「2＋コスト」に足りないものは出ない(応援5の時: ' + e + ')'); }

  // 対象が要るサポート: 対象がいない時は一覧に出さない(出すと、選んだ後に「対象なし」で応援とカードを失う)
  { const TARGETED = ['kikaku_botsu', 'salvado_cat_yarakashi', 'douga_henshuu', 'super_chat', 'akapo', 'seishun_kiben', 'salvado_cat', 'daisuke_dare'];
    const mk = () => { const x = setup(14); const self = mc('membership'); x.P.hand = [self].concat(TARGETED.map(mc)); return Object.assign(x, { self, list: () => x.gs._membershipCandidates(0, self).map(t => t.id) }); };
    const a = mk(); const none = a.list();
    const b = mk(); b.P.field = [ready('kaera')]; const mine = b.list();          // 自分の場にキャラ(主人公ではない)
    const c = mk(); c.O.field = [ready('kaera')]; const theirs = c.list();        // 相手の場にキャラ
    const d = mk(); d.O.field = [ready('steil')]; const hero = d.list();          // 相手の場に主人公
    const e = mk(); e.P.hand.push(mc('steil')); const kiben = e.list();           // 手札に出せる主人公
    const f = mk(); f.P.deck = [mc('komi')]; const cat = f.list();                // 山札にクリエイター
    const g = mk(); const al = ready('kaera'); al.enchantments.push({ id: 'alminium', src: mc('alminium') }); g.O.field = [al]; const alm = g.list(); // アルミホイル付きだけ
    ok(none.length === 0 && mine.join() === 'kikaku_botsu,salvado_cat_yarakashi,super_chat,akapo' && theirs.join() === 'kikaku_botsu,salvado_cat_yarakashi,douga_henshuu' && hero.includes('daisuke_dare') && !theirs.includes('daisuke_dare')
      && kiben.includes('seishun_kiben') && kiben.includes('steil') && cat.join() === 'salvado_cat' && alm.length === 0,
      'M22) 対象が要るサポートは、対象がいる時だけ一覧に出る(場が空: ' + (none.join() || 'なし') + ' / 自分の場にキャラ: ' + mine.join() + ' / 相手の場にキャラ: ' + theirs.join() + ')'); }
  // 一覧に出たサポートを選んで「対象なし」で終わる物が無いこと: 場が空の時に企画ボツを選ぼうとしても(番号を直に送っても)、何も払わない
  { const { gs, prompts, P } = setup(); P.hand = [mc('membership'), mc('kikaku_botsu'), mc('kaera')];
    quiet(() => gs.playCard(0, 0)); const offered = prompts[0].data.targets.map(t => t.id).join();
    await settle(gs, prompts, p => (p.type === 'membership_pick' ? { idx: 1 } : undefined));
    ok(offered === 'kaera' && untapped(P) === 9 && ids(P.hand) === 'membership,kikaku_botsu,kaera' && P.grave.length === 0, 'M23) 場が空の時、企画ボツは一覧に出ず、番号を直に送っても応援もカードも減らない'); }

  // 対象を選ぶサポート・エンチャントでも、相手に割り込みの確認が出ない
  { const { gs, prompts, P, O } = setup(); P.hand = [mc('membership'), mc('kikaku_botsu')]; O.hand = [mc('douga_sakujo')]; O.field = [ready('kaera')];
    quiet(() => gs.playCard(0, 0));
    const seen = await settle(gs, prompts, p => (p.type === 'membership_pick' ? pickOf('kikaku_botsu')(p) : p.type === 'destroy_target' ? { targetIdx: p.data.targets[0].idx, pi: p.data.targets[0].pi } : undefined));
    ok(seen.includes('0:destroy_target') && !seen.some(s => s.indexOf('1:chain') === 0) && O.field.length === 0 && untapped(P) === 9 - 2 - cost('kikaku_botsu') && ids(P.grave).indexOf('membership') >= 0 && gs._noChain === false, 'M12) 対象を選ぶサポート(企画ボツ): 対象選びの後も、相手は割り込めずに解決する'); }
  { const { gs, prompts, P, O } = setup(); P.hand = [mc('membership'), mc('healthy_sleep')]; P.field = [ready('kaera')]; O.hand = [mc('douga_sakujo')];
    quiet(() => gs.playCard(0, 0));
    const seen = await settle(gs, prompts, p => (p.type === 'membership_pick' ? pickOf('healthy_sleep')(p) : p.type === 'enchant_target' ? { fieldIdx: p.data.targets[0].idx } : undefined));
    ok(seen.includes('0:enchant_target') && !seen.some(s => s.indexOf('1:chain') === 0) && P.field[0].enchantments.some(e => e.id === 'healthy_sleep') && untapped(P) === 9 - 2 - cost('healthy_sleep') && gs._noChain === false, 'M13) エンチャント: 付け先を選んだ後も、相手は割り込めずに付く'); }
  // 相手の起動能力(サギの打ち消し)でも割り込めない
  { const { gs, prompts, P, O } = setup(); P.hand = [mc('membership'), mc('kaera')]; O.field = [ready('sagi')];
    quiet(() => gs.playCard(0, 0)); const seen = await settle(gs, prompts, pickOf('kaera'));
    const c2 = setup(); c2.P.hand = [mc('kaera')]; c2.O.field = [ready('sagi')]; quiet(() => c2.gs.playCard(0, 0)); const seen2 = await settle(c2.gs, c2.prompts);
    ok(!seen.some(s => s.indexOf('1:chain') === 0) && ids(P.field) === 'kaera' && seen2.includes('1:chain'), 'M14) 相手の場の起動能力(盗賊サギの打ち消し)でも割り込めない(ふつうに出した時は確認が出る)'); }

  // まっきーに: 応援で払う / クリエイター2枚を捨てて払う
  { const { gs, prompts, P, O } = setup(); P.hand = [mc('membership'), mc('makkinii'), mc('komi'), mc('akapo')]; O.hand = [mc('douga_sakujo')];
    quiet(() => gs.playCard(0, 0));
    const t = prompts[0].data.targets.find(x => x.id === 'makkinii');
    const seen = await settle(gs, prompts, p => (p.type === 'membership_pick' ? pickOf('makkinii')(p) : p.type === 'makkinii_choice' ? { choice: 'mana' } : undefined));
    ok(t && t.alt === false && seen.includes('0:makkinii_choice') && !seen.some(s => s.indexOf('1:chain') === 0) && untapped(P) === 9 - 2 - cost('makkinii') && ids(P.hand) === 'komi,akapo' && ids(P.grave) === 'membership,makkinii', 'M15) まっきーにを応援で払う: 応援は 2＋5、クリエイターは手札に残る'); }
  { const { gs, prompts, P, O } = setup(); P.hand = [mc('membership'), mc('makkinii'), mc('komi'), mc('akapo')]; O.hand = [mc('douga_sakujo')];
    P.mana.forEach((m, i) => { m.manaTapped = i >= 4; }); // 応援4: 2＋5 は払えないが、2＋クリエイター2枚なら払える
    quiet(() => gs.playCard(0, 0));
    const t = prompts[0].data.targets.find(x => x.id === 'makkinii');
    const seen = await settle(gs, prompts, p => (p.type === 'membership_pick' ? pickOf('makkinii')(p) : p.type === 'creator_discard' ? { selected: p.data.creators.slice(0, 2).map(c => c.idx) } : undefined));
    ok(t && t.alt === true && seen.includes('0:creator_discard') && !seen.some(s => s.indexOf('1:chain') === 0) && untapped(P) === 4 - 2 && P.hand.length === 0 && ids(P.grave).split(',').sort().join() === 'akapo,komi,makkinii,membership' && gs._noChain === false, 'M16) まっきーにをクリエイター2枚で払う: 応援はこのカードの2だけ。相手は割り込めない');
    const self = mc('membership'); const c2 = setup(); c2.P.hand = [self, mc('makkinii'), mc('komi')]; c2.P.mana.forEach((m, i) => { m.manaTapped = i >= 4; });
    ok(c2.gs._membershipCandidates(0, self).every(x => x.id !== 'makkinii'), 'M17) クリエイターが1枚しか無い時は、まっきーには一覧に出ない(このカード自身はクリエイターに数えない)'); }

  // 割り込みでは使えない / CPU は使わない
  { const { gs, P, O } = setup(); O.hand = [mc('membership'), mc('kaera')]; P.hand = [mc('kaera')];
    quiet(() => gs.playCard(0, 0));
    ok(gs._validChainSupport(1, 0) === false && gs._getChainOptions(1).supports.every(s => s.id !== 'membership'), 'M18) 相手の番・割り込みの時には使えない(候補にも出ない)');
    quiet(() => gs.playCard(1, 0)); ok(ids(O.hand) === 'membership,kaera' && untapped(O) === 9, 'M19) 自分の番でない時に送っても何も起きない'); }
  { const AI = require(path.join(ROOT, 'server/AIPlayer.js')); const { EventEmitter } = require('events');
    const { gs, P } = setup(); P.hand = [mc('membership'), mc('kaera')]; gs.G.manaPlaced = true;
    const s = new EventEmitter(); s.seat = 0; const sent = []; s.on('action', d => sent.push(d)); const ai = quiet(() => new AI(s, gs));
    quiet(() => { ai.acting = false; ai.doMainPhase(); });
    const played = sent.filter(x => x.type === 'playCard').map(x => P.hand[x.idx] && P.hand[x.idx].id);
    let r = null; ai.respond = x => { r = x; }; quiet(() => ai.handlePrompt('membership_pick', { targets: [{ idx: 1, id: 'kaera' }] })); ai.stop();
    ok(!played.includes('membership') && r && r.idx === -1, 'M20) CPU はこのカードを使わない(聞かれてもやめる)。出したのは: ' + (played.join() || 'なし')); }

  // デッキに入れられるのは、公開されてから・quest_11 をクリアして解除した人だけ・2枚まで(2026-12-02 オーナー: 入手はステイル・アトリアと同じ)
  { const V = require(path.join(ROOT, 'server/deckValidation.js')); const Release = require(path.join(ROOT, 'server/release.js'));
    const deck60 = JSON.parse(require('fs').readFileSync(path.join(__dirname, 'deck60.json'), 'utf8'));
    const withM = n => { const d = deck60.map(x => ({ id: x.id, count: x.count })); let left = n; for (const e of d) { while (left > 0 && e.count > 1) { e.count--; left--; } } d.push({ id: 'membership', count: n }); return d; };
    Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: false } });
    const closed = V.validateDeck('p_x', withM(2), new Set()).ok;
    Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: true } });
    const got = new Set(['membership']);
    const locked2 = V.validateDeck('p_x', withM(2), new Set()).ok, open2 = V.validateDeck('p_x', withM(2), got).ok, open3 = V.validateDeck('p_x', withM(3), got).ok;
    const closedGot = (() => { Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: false } }); const v = V.validateDeck('p_x', withM(2), got).ok; Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: true } }); return v; })();
    const q11 = require(path.join(ROOT, 'shared/quests.js')); const rw = ((q11.QUESTS || q11).find(x => x.id === 'quest_11').reward.unlockCards || []);
    Release._setForTest({ released: true, groups: { kawauso: true, maou13: true, ousatsu: false } });
    ok(closed === false && closedGot === false && locked2 === false && open2 === true && open3 === false && rw.indexOf('membership') >= 0, 'M21) デッキ: 公開前は入れられない / 公開後も quest_11 をクリアするまでは入れられない / クリアした人は2枚まで(3枚は不可) / quest_11 の報酬に入っている'); }

  console.log(fails ? 'RESULT FAIL ' + fails : 'RESULT ALL PASS'); process.exit(fails ? 1 : 0);
})();
