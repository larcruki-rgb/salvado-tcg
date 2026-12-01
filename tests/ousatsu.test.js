// 「傷つくあなたが好き」の2枚(2026-12): 勇者 ステイル / 鏖殺公 アトリア と、入手クエスト quest_11
// 実行: node tests/ousatsu.test.js
const path = require('path');
const ROOT = path.join(__dirname, '..');
const GameState = require(path.join(ROOT, 'server/GameState.js'));
const { CARD_DB, makeCard } = require(path.join(ROOT, 'shared/cards.js'));
const mc = id => makeCard(CARD_DB.find(c => c.id === id));
let fails = 0; const ok = (c, l) => { console.log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; };
const ready = id => { const c = mc(id); c.tapped = false; c.summonSick = false; return c; };
const _log = console.log; const quiet = fn => { console.log = () => {}; try { return fn(); } finally { console.log = _log; } };

function setup(cp) {
  const gs = new GameState('t'); const prompts = []; gs.on('prompt', d => prompts.push(d)); gs.toast = () => {};
  gs.logLines = []; gs.log = m => gs.logLines.push(m);
  gs.on('resolveResults', () => { setImmediate(() => { gs.handleAckResolve(0); gs.handleAckResolve(1); }); });
  for (const P of gs.G.players) { for (let i = 0; i < 9; i++) { const m = mc('kaera'); m.manaTapped = false; P.mana.push(m); } P.deck = []; P.hand = []; P.life = 2000; }
  gs.G.cp = cp || 0; gs.G.phase = 'main'; gs.G.turn = 3;
  return { gs, prompts };
}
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
const F = (gs, pi) => gs.G.players[pi].field;
const count = (gs, pi, id) => F(gs, pi).filter(c => c.id === id).length;
const inGrave = (gs, pi, id) => gs.G.players[pi].grave.filter(c => c.id === id).length;
const untapped = (gs, pi) => gs.G.players[pi].mana.filter(m => !m.manaTapped).length;
const idle = gs => !gs.pendingPrompt[0] && !gs.pendingPrompt[1] && gs.G.chainDepth === 0 && gs.G.effectStack.length === 0;


const put = (gs, pi, id, en) => { const c = ready(id); (en || []).forEach(e => c.enchantments.push({ id: e, src: mc(e) })); F(gs, pi).push(c); return c; };
// 席0が攻撃する。atk=攻撃するカード、assign=ブロックの割り当て(キー=攻撃側の場の番号、値=受け側の場の番号)
async function fight(gs, prompts, atk, assign) {
  quiet(() => { gs.startCombat(0); atk.forEach(c => gs.toggleAttacker(0, F(gs, 0).indexOf(c))); gs.confirmAttack(0); });
  return settle(gs, prompts, q => q.type === 'block' ? { assignments: assign } : undefined);
}
(async () => {
  const { QUESTS } = require(path.join(ROOT, 'shared/quests.js')); const fs = require('fs');
  { const s = CARD_DB.find(c => c.id === 'steil'), a = CARD_DB.find(c => c.id === 'atria');
    ok(s.cost === 4 && s.power === 400 && s.toughness === 400 && s.hero && s.subtype.includes('勇者') && a.cost === 5 && a.power === 400 && a.toughness === 200 && a.heroine && a.subtype.includes('13魔王'), 'A1) 2枚の数値と属性');
    ok([s, a].every(c => c.release === 'ousatsu' && c.acquire === 'quest' && c.copies === undefined && c.deckMax === 2), 'A1) 公開グループ ousatsu・クエスト報酬・2枚まで・既定デッキに入らない'); }
  { const { gs, prompts } = setup(0); const a = put(gs, 0, 'atria'), s = put(gs, 0, 'steil'); put(gs, 1, 'kyamakiri');
    await fight(gs, prompts, [s], { 1: 0 }); ok(gs.getP(a, 0) === 500 && s.damage === 100, 'A2) 攻撃した主人公が傷つく→アトリア+100');
    gs.untapAll(); ok(gs.getP(a, 0) === 500, 'A2) 次の番になっても残る(永続)');
    quiet(() => gs._executeDestroy(a, 0)); ok((a.counters || []).length === 0, 'A2) 場を離れると元に戻る'); }
  { const { gs, prompts } = setup(0); const a = put(gs, 0, 'atria'), s = put(gs, 0, 'steil'); put(gs, 1, 'daria');
    await fight(gs, prompts, [s], { 1: 0 }); ok(gs.getP(a, 0) === 400, 'A3) 攻撃0のダリアにブロックされた(0ダメージ)→上がらない'); }
  { const { gs, prompts } = setup(0); const k = put(gs, 0, 'kyamakiri'), a = put(gs, 1, 'atria'), s = put(gs, 1, 'steil');
    await fight(gs, prompts, [k], { 0: 1 }); ok(gs.getP(a, 1) === 500 && s.damage > 0, 'A4) 相手の番、主人公でブロック→+100'); }
  { const { gs, prompts } = setup(0); const k = put(gs, 0, 'kyamakiri'), a = put(gs, 1, 'atria'); put(gs, 1, 'steil', ['ki_no_sei']);
    await fight(gs, prompts, [k], { 0: 1 }); ok(gs.getP(a, 1) === 400, 'A5) 木の精でダメージ無効→上がらない'); }
  { const { gs, prompts } = setup(0); const a = put(gs, 0, 'atria'), t = put(gs, 0, 'tomo'); put(gs, 1, 'kyamakiri');
    await fight(gs, prompts, [t], { 1: 0 }); ok(gs.getP(a, 0) === 400, 'A6) 主人公でない味方(トモ)が傷ついても上がらない'); }
  { const { gs, prompts } = setup(0); const s = put(gs, 0, 'steil'), m = put(gs, 0, 'asaki'), a = put(gs, 0, 'atria'); put(gs, 1, 'kyamakiri'); put(gs, 1, 'kyamakiri'); const d = put(gs, 1, 'daria');
    await fight(gs, prompts, [s, m, a], { 0: 0, 1: 1, 2: 2 }); ok(gs.getP(a, 0) === 600, 'A7) 主人公2体が傷つく→+200');
    ok(d.damage === 0 && gs.logLines.some(l => l.includes('鏖殺公 アトリア(400)')), 'A7) 同じ戦闘でのアトリアの攻撃は、上がる前の400(並び順で変わらない)'); }
  { const { gs, prompts } = setup(0); const a = put(gs, 0, 'atria'), s = put(gs, 0, 'steil'); put(gs, 1, 'tomo');
    const before = gs.avMana(0); await fight(gs, prompts, [s], { 1: 0 });
    ok(F(gs, 0).includes(s) && s.damage === 0 && before - gs.avMana(0) === 3 && gs.getP(a, 0) === 500, 'A8) ステイルが致死→応援3で蘇生。攻撃も+100'); }
  { const { gs, prompts } = setup(0); const a = put(gs, 0, 'atria'); put(gs, 1, 'tomo');
    await fight(gs, prompts, [a], { 0: 0 }); ok(count(gs, 0, 'atria') === 0 && inGrave(gs, 0, 'atria') === 1, 'A9) アトリア自身は蘇生できない'); }
  { const { gs, prompts } = setup(0); const a = put(gs, 0, 'atria'), s = put(gs, 0, 'steil'); put(gs, 1, 'tomo'); put(gs, 1, 'tomo');
    await fight(gs, prompts, [a, s], { 0: 0, 1: 1 }); ok(F(gs, 0).length === 0, 'A10) アトリアも同時に倒れる→どちらも蘇生できない'); }
  { const { gs, prompts } = setup(0); const a = put(gs, 0, 'atria'); put(gs, 0, 'miiko'); put(gs, 1, 'tomo');
    await fight(gs, prompts, [a], { 0: 0 }); ok(count(gs, 0, 'atria') === 1, 'A11) ミーコがいれば、アトリアも蘇生される'); }
  { const { gs, prompts } = setup(0); const s = put(gs, 0, 'steil'); put(gs, 0, 'atria'); gs.G.players[0].mana.forEach((m, i) => { m.manaTapped = i >= 2; }); put(gs, 1, 'tomo');
    await fight(gs, prompts, [s], { 0: 0 }); ok(count(gs, 0, 'steil') === 0, 'A12) 応援が2しかない→蘇生できない'); }
  { const { gs, prompts } = setup(0); const a = put(gs, 0, 'atria'), s = put(gs, 0, 'steil'); s.damage = 300; const b = gs.avMana(0);
    ok(gs.getActivatable(a, 0).some(x => x.id === 'activated_atria_heal'), 'A13) 傷ついた味方がいる→回復が選べる');
    quiet(() => gs.activateAbility(0, 'activated_atria_heal', 0)); ok(gs.avMana(0) === b, 'A13) 対象を選ぶまでは応援を払わない');
    await settle(gs, prompts, p => p.type === 'atria_heal_target' ? { targetIdx: p.data.targets[0].idx } : undefined); ok(s.damage === 0 && b - gs.avMana(0) === 1, 'A13) 選ぶと応援1で全回復');
    ok(!gs.getActivatable(a, 0).some(x => x.id === 'activated_atria_heal'), 'A13) 傷ついた味方がいなければ選べない'); }
  { const { gs, prompts } = setup(0); put(gs, 0, 'atria'); const s = put(gs, 0, 'steil'); s.damage = 300; const b = gs.avMana(0);
    quiet(() => gs.activateAbility(0, 'activated_atria_heal', 0)); await settle(gs, prompts, p => p.type === 'atria_heal_target' ? { targetIdx: -1 } : undefined);
    ok(s.damage === 300 && gs.avMana(0) === b && !gs.pendingPrompt[0], 'A14) やめる→何も払わず元に戻る'); }
  { const { gs } = setup(0); const a = put(gs, 0, 'atria'); const s = put(gs, 0, 'steil', ['alminium']); s.damage = 100; const t = put(gs, 0, 'jk_a'); t.damage = 100;
    ok(gs._atriaHealTargets(0).length === 0, 'A15) アルミホイル付き・HPが尽きた味方は対象にならない'); a.damage = 100; ok(gs._atriaHealTargets(0).length === 1, 'A15) 自分自身は回復できる'); }
  { const q = QUESTS.find(x => x.id === 'quest_11'); const gs = new GameState('q'); gs.log = () => {}; gs.toast = () => {}; quiet(() => gs.initQuest('quest_11', JSON.parse(fs.readFileSync(path.join(__dirname, 'deck60.json'), 'utf8'))));
    const c = gs.G.players[1], m = gs.G.players[0];
    ok(c.field.map(x => x.id).join() === 'steil,atria' && c.field.every(x => x.enchantments.length === 0), 'A16) quest_11 の場: エンチャントなしのステイルとアトリア');
    ok(m.life === 1000 && m.mana.length === 4 && c.life === 1000 && c.mana.length === 4 && q.release === 'ousatsu' && q.reward.unlockCards.join() === 'steil,atria,membership', 'A16) LP1000同士・応援4同士・報酬2枚');
    ok(c.hand.length === 7 && c.hand.slice(0, 4).map(x => x.id).join() === 'holy_sword,miiko,reichen,healthy_sleep', 'A16) 敵の手札: 聖剣・ミーコ・レイチェン・健康的な生活＋山札から3枚');
    const cl = fs.readFileSync(path.join(ROOT, 'client/client.js'), 'utf8').split('\n').find(l => l.includes("{ id: 'quest_11'")) || '';
    ok(cl.includes("name: '" + q.name + "'") && cl.includes('difficulty: ' + q.difficulty) && cl.includes('（自LP1000/応援4 | 敵LP1000/応援4）') && cl.includes("release: 'ousatsu'"), 'A16) 名前・星・数字が client.js とそろっている'); }
  // CPU の動き
  const AI = require(path.join(ROOT, 'server/AIPlayer.js')); const { EventEmitter } = require('events');
  const mkAI = gs => { const s = new EventEmitter(); s.seat = 0; const sent = []; s.on('action', d => sent.push(d)); const ai = quiet(() => new AI(s, gs)); return { ai, sent }; };
  const main = (hand, n, f) => { const { gs } = setup(0); f(gs); const P = gs.G.players[0]; P.hand = hand.map(mc); P.mana = P.mana.slice(0, n); gs.G.manaPlaced = true; const { ai, sent } = mkAI(gs); quiet(() => { ai.acting = false; ai.doMainPhase(); }); ai.stop(); return { gs, sent, ai, P }; };
  const played = r => { const a = r.sent.find(x => x.type === 'playCard'); return a ? r.P.hand[a.idx].id : '(' + r.sent.map(x => x.type + (x.aid ? ':' + x.aid : '')).join() + ')'; };
  const both = gs => { put(gs, 0, 'steil'); put(gs, 0, 'atria'); };
  ok(played(main(['miiko', 'healthy_sleep', 'holy_sword', 'reichen'], 5, both)) === 'holy_sword', 'A17) CPU: 最初の一手は聖剣');
  ok(played(main(['miiko', 'healthy_sleep', 'reichen'], 2, both)) === 'healthy_sleep', 'A17) CPU: 次に健康的な生活(取り置きの応援も使う)');
  ok(played(main(['alminium', 'ki_no_sei', 'kaera'], 3, both)) !== 'alminium', 'A17) CPU: アルミホイル・木の精は優先しない');
  ok(played(main(['miiko'], 6, both)) === 'miiko' && played(main(['miiko'], 5, both)) !== 'miiko', 'A17) CPU: 蘇生の応援3を残してキャラを出す');
  { const { gs } = setup(0); const a = put(gs, 0, 'atria'), s = put(gs, 0, 'steil'); a.counters = [{ power: 900, toughness: 0 }]; const { ai } = mkAI(gs); let r = null; ai.respond = x => { r = x; };
    const T = [{ name: a.name, idx: 0 }, { name: s.name, idx: 1 }];
    ai.handleEnchantTarget({ card: { id: 'healthy_sleep' }, targets: T }); ok(r.fieldIdx === 1, 'A18) CPU: アトリアの方が強くても、エンチャントはステイルに付ける');
    ai.handleEnchantTarget({ card: { id: 'alminium' }, targets: T }); ok(r.fieldIdx === 0, 'A18) CPU: アルミホイルはステイルに付けない'); ai.stop();
    gs.G.players[0].hand = ['holy_sword', 'healthy_sleep', 'miiko', 'reichen', 'kaera'].map(mc); ok(gs.G.players[0].hand[ai.pickManaCard()].id === 'kaera', 'A19) CPU: エンチャントとミーコを応援に置かない'); }

  // ================= 声(2026-12-01 ケーさんが選んだ。アプリに同梱) =================
  { const client = fs.readFileSync(path.join(ROOT, 'client/client.js'), 'utf8'); const vm = require('vm');
    const FILES = ['steil_voice', 'steil_holy_sword_voice', 'atria_voice', 'atria_heal_voice', 'atria_regen_voice'];
    ok(FILES.every(f => { try { return fs.statSync(path.join(ROOT, 'client/img', f + '.mp3')).size > 8000; } catch (e) { return false; } }), 'V1) 声のファイル5本が client/img にある');
    // client.js の声の表と選び方の関数だけを取り出して動かす(画面は要らない)
    const a = client.indexOf('var CARD_VOICES = '), b = client.indexOf('var CARD_ABILITY_VOICES = '), c = client.indexOf('function playVoice(');
    const box = {}; vm.createContext(box);
    vm.runInContext(client.slice(a, client.indexOf('\n', a)) + '\n' + client.slice(b, c) + '\nthis.T = { CARD_VOICES: CARD_VOICES, abilityVoiceFor: abilityVoiceFor, swordAttachVoice: swordAttachVoice, reset: function() { _swordSeen = null; } };', box);
    const T = box.T;
    ok(T.CARD_VOICES.steil === 'img/steil_voice.mp3' && T.CARD_VOICES.atria === 'img/atria_voice.mp3', 'V2) 登場の声: ステイル・アトリア');
    ok(T.abilityVoiceFor({ cardId: 'atria', abilityId: 'atria_heal', text: 'アトリア → 勇者 ステイル 全回復' }) === 'img/atria_heal_voice.mp3'
      && T.abilityVoiceFor({ cardId: 'atria', text: 'アトリア → 勇者 ステイル 全回復' }) === 'img/atria_heal_voice.mp3', 'V3) アトリアの応援1(回復)の声');
    ok(T.abilityVoiceFor({ cardId: 'atria', text: 'アトリア → 勇者 ステイル 蘇生' }) === 'img/atria_regen_voice.mp3', 'V4) アトリアの応援3(蘇生)の声');
    ok(T.abilityVoiceFor({ cardId: 'atria', text: '鏖殺公 アトリア' }) === null, 'V5) アトリアのそれ以外の知らせは、能力の声を出さない(登場の声になる)');
    ok(T.abilityVoiceFor({ cardId: 'holy_sword', by: 'steil' }) === 'img/steil_holy_sword_voice.mp3' && T.abilityVoiceFor({ cardId: 'holy_sword', by: 'orion' }) === 'img/holy_sword_orion_voice.mp3'
      && T.abilityVoiceFor({ cardId: 'reichen' }) === 'img/reichen_ability_voice.mp3', 'V6) 聖剣の破壊: ステイルは聖剣の声。ほかの勇者・ほかのカードは今まで通り');
    // 聖剣が付いた瞬間の声: 前の盤面との差で見つける
    const st = (mine, theirs) => ({ me: { field: mine }, opp: { field: theirs } });
    const card = (id, uid, sw) => ({ id, uid, enchantments: Array.from({ length: sw || 0 }, () => ({ id: 'holy_sword' })) });
    T.reset(); const r1 = T.swordAttachVoice(st([card('steil', 1, 1)], []));                       // 最初の盤面(入り直し・観戦の途中参加): 付いていても鳴らさない
    const r2 = T.swordAttachVoice(st([card('steil', 1, 1)], []));                                  // 変わらない
    const r3 = T.swordAttachVoice(st([card('steil', 1, 1), card('steil', 2, 0)], [card('orion', 3, 0)])); // 2体目が出た
    const r4 = T.swordAttachVoice(st([card('steil', 1, 1), card('steil', 2, 1)], [card('orion', 3, 1)])); // 2体目に付いた(オリオンにも付いたが、オリオンは対象外)
    const r5 = T.swordAttachVoice(st([card('steil', 1, 2), card('steil', 2, 1)], [card('steil', 9, 1)])); // 1体目に2本目 / 相手の場に聖剣つきで現れた(=前の盤面にいない)
    const r6 = T.swordAttachVoice(st([card('steil', 1, 1)], [card('steil', 9, 2)]));               // 1本外れた / 相手のステイルに付いた
    const r7 = T.swordAttachVoice(st([card('steil', 1, 1)], [card('steil', 9, 2)]));
    ok(r1 === null && r2 === null && r3 === null && r4 && r4.cardId === 'steil' && r4.url === 'img/steil_holy_sword_voice.mp3' && r5 && r5.cardId === 'steil' && r6 && r6.cardId === 'steil' && r7 === null,
      'V7) 聖剣が付いた瞬間だけ鳴る(最初の盤面・変化なし・聖剣つきで現れた時・外れた時は鳴らない。相手のステイルでも鳴る)');
    ok(/_swordSeen = null; \/\/ 新しい対戦/.test(client) && /var _sv = swordAttachVoice\(state\); if \(_sv\) playVoice\(_sv\.cardId, _sv\.url\);/.test(client), 'V8) 盤面が届くたびに調べ、対戦が始まる時に覚えを消している'); }
  // サーバーが送る知らせが、声の見分けに使う形になっているか(回復=abilityId、蘇生=「〜 蘇生」の知らせ)
  { const { gs, prompts } = setup(0); const a = put(gs, 0, 'atria'), s = put(gs, 0, 'steil'); s.damage = 300; const res = []; gs.on('resolveResults', d => res.push(...d.results));
    quiet(() => gs.activateAbility(0, 'activated_atria_heal', 0)); await settle(gs, prompts, p => p.type === 'atria_heal_target' ? { targetIdx: p.data.targets[0].idx } : undefined);
    const r = res.find(x => x.cardId === 'atria');
    ok(r && r.abilityId === 'atria_heal' && r.isActivated === true && /全回復/.test(r.desc), 'V9) 回復の解決結果に、アトリアの印(cardId・abilityId=atria_heal・起動能力)が付く'); }
  { const { gs, prompts } = setup(0); put(gs, 0, 'atria'); const s = put(gs, 0, 'steil'); put(gs, 1, 'tomo'); const toasts = []; gs.toast = (m, t, c) => toasts.push([m, t, c].join('|'));
    await fight(gs, prompts, [s], { 1: 0 });
    ok(toasts.includes('アトリア → 勇者 ステイル 蘇生|effect|atria'), 'V10) 蘇生の知らせは「アトリア → 名前 蘇生」・effect・atria で出る(' + toasts.filter(x => /蘇生/.test(x)).join(' / ') + ')'); }
  { const { gs, prompts } = setup(0); const s = put(gs, 0, 'steil', ['holy_sword']); ['haste', 'vigilance', 'activated_holy_sword'].forEach(x => s.abilities.push(x)); put(gs, 1, 'atria'); const toasts = []; gs.toast = (m, t, c, o) => toasts.push({ m, t, c, by: o && o.by });
    quiet(() => gs.activateAbility(0, 'activated_holy_sword', 0)); await settle(gs, prompts, p => p.type === 'holy_sword_target' ? { targetIdx: p.data.targets[0].idx, pi: p.data.targets[0].pi } : undefined);
    const d = toasts.find(x => x.c === 'holy_sword');
    ok(d && d.t === 'destroy' && d.by === 'steil' && count(gs, 1, 'atria') === 0, 'V11) ステイルが聖剣で破壊: 知らせに by=steil が付く(=聖剣の声が鳴る)'); }
  console.log(fails ? 'RESULT FAIL ' + fails : 'RESULT ALL PASS'); process.exit(fails ? 1 : 0);
})();
