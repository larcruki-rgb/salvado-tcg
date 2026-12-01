const EventEmitter = require('events');
const { CARD_DB, TOKEN_MONSTER, TOKEN_JK, TOKEN_V, TOKEN_V_ARTS, TOKEN_ZERATINE_CHILD, TOKEN_DAISUKE, TOKEN_KAWAUSO, TOKEN_SHARK, cardArt, makeCard, buildDeck, newUid } = require('../shared/cards');
const { QUESTS, BOSS_RUSH_COURSES, PUZZLES } = require('../shared/quests');

class GameState extends EventEmitter {
  constructor(roomId) {
    super();
    // 解決演出(resolveResults)を出したら確認待ち。両者(または安全網)のackで解除。待機外のackは無視する
    this.on('resolveResults', () => { this._awaitingAck = true; });
    this.roomId = roomId;
    this._noChain = false; // 「メンバーシップ限定コンテンツ」で使ったカードの解決中は true(誰も割り込めない)
    this.G = {
      lastAction: '',
      players: [
        { hand: [], field: [], mana: [], grave: [], deck: [], life: 2000 },
        { hand: [], field: [], mana: [], grave: [], deck: [], life: 2000 }
      ],
      cp: 0, phase: 'start', turn: 1,
      firstPlayer: 0, // 先行の席。対人戦は init() の抽選で決まる(2026-11-30)。「最初の番は引けない」と「ターン数を進める」はこの席で判定する
      attackers: [], blockAssignments: {}, // 攻撃者の uid の配列 / 攻撃者uid → ブロッカーuid(場の番号では持たない。_leaveCombat 参照)
      waitingAction: null, manaPlaced: false,
      chain: [], chainDepth: 0, effectStack: [],
      chainContext: null, chainResponder: undefined
    };
    this.logs = [];
    this.pendingPrompt = [null, null];
  }

  // ======== ユーティリティ ========
  opp() { return this.G.cp === 0 ? 1 : 0; }
  me() { return this.G.cp; }
  // 解決演出の確認待ち(ack)や解決キュー/戦闘キューの処理中。通常操作(投稿・攻撃・ターン終了・能力起動)はこの間受け付けない
  _busy() { return !!(this._awaitingAck || this._resolveQueue || this._combatQueue || this.pendingAfterResolve); }
  // どの処理も進んでいない状態か(質問なし・積まれた効果なし・割り込みなし・対象選びなし・解決の確認待ちなし)
  _isIdle() { return !this.pendingPrompt[0] && !this.pendingPrompt[1] && this.G.effectStack.length === 0 && this.G.chainDepth === 0 && !this.G.waitingAction && !this._busy(); }
  // 「メンバーシップ限定コンテンツ」の印(_noChain)は、中で使ったカードが全部解決し終わったら外す。
  // 外し忘れると、その後のカードや攻撃にも割り込めなくなるので、盤面を配る時と、新しい操作の入口の両方で確かめる
  _clearNoChainIfIdle() { if (this._noChain && this._isIdle()) this._noChain = false; }
  // 解決待ち中に受けたターン終了を、解決が終わった時点で実行する
  _flushDeferredEndTurn() {
    const p = this._deferredEndTurn;
    if (p === null || p === undefined) return;
    if (this._gameOver || this._busy() || this.G.chainDepth > 0 || this.G.effectStack.length > 0 || this.pendingPrompt[0] || this.pendingPrompt[1]) return;
    this._deferredEndTurn = null;
    if (p === this.me()) this.endTurn(p);
  }
  avMana(p) { if (p === undefined) p = this.me(); return this.G.players[p].mana.filter(c => !c.manaTapped).length; }

  // 「1ターンに1度」の能力(今はルシアの竜化だけ)。使った印をカードに残し、持ち主の次の番の開始(untapAll)で消す。
  // 一時強化(tempBuff)が消えるのも同じ untapAll なので、「強化が残っている間は重ねられない」＝ +300 が二重に乗ることはない
  // (番ごとに印を切ると、自分の番に使った強化が相手の番にも残っているため、相手の番にもう一度使って +600 になる。Codex 指摘)。
  // 場に入り直した時(_enterField)・ボスラッシュの引き継ぎでも印を消す。打ち消されても「使った」扱い(宣言時に印を付ける)
  // 2026-11-29: 一般女子高生A のトークン生成は「1ターンに2度」。印は回数で持ち、上限(ABILITY_USE_LIMIT、無ければ1)に届いたら使用済み
  _useCount(c, aid) { return (c && c._once && Number(c._once[aid])) || 0; }
  _onceUsed(c, aid) { return this._useCount(c, aid) >= (GameState.ABILITY_USE_LIMIT[aid] || 1); }
  _markOnce(c, aid) { c._once = c._once || {}; c._once[aid] = this._useCount(c, aid) + 1; }
  // 回数つき(上限2以上)の能力の「あと何回」。画面のボタンに出す(女子高生A: 自分の番と相手の番を合わせて2回、が文だけでは伝わりにくいため)
  _useLeft(c, aid) { return Math.max(0, (GameState.ABILITY_USE_LIMIT[aid] || 1) - this._useCount(c, aid)); }
  _useLeftMap(c) { const m = {}; Object.keys(GameState.ABILITY_USE_LIMIT).forEach(a => { if (c.abilities && c.abilities.includes(a)) m[a] = this._useLeft(c, a); }); return m; }

  // 属性(subtype)を持つか。魔の寄生体が付いたキャラは「魔王」も持つ(2026-11。原作再現: 寄生体を付けたマオリアは魔王扱い)。
  // 十三魔王の追加カード(聖剣・ジョー・ブラックヴォルテックス号)の判定はここを通す。既存カードの判定は変えていない
  hasSubtype(c, s) {
    if (!c) return false;
    if (c.subtype && c.subtype.includes(s)) return true;
    return s === '魔王' && !!(c.enchantments && c.enchantments.some(e => e.id === 'parasite'));
  }
  _isMaouKin(c) { return this.hasSubtype(c, '13魔王') || this.hasSubtype(c, '魔王') || this.hasSubtype(c, '魔物'); }
  // 勇者の聖剣が効いているか。装備先が今も勇者である時だけ(ダイスケに変えられた等で勇者でなくなったら、強化も能力も無し)
  _holySwordActive(c) { return !!(c && c.enchantments && c.enchantments.some(e => e.id === 'holy_sword') && this.hasSubtype(c, '勇者')); }

  stripEnchantState(c) {
    c._lethal = false; // 場に出し直す・手札に戻す等の経路では死亡判定の印を必ず消す(印が残ると再投稿直後に破壊される)
    if (c.enchantments && c.enchantments.some(e => e.id === 'smasher' || e.id === 'holy_sword')) { // 装着で足した能力(俊足・油断しない・聖剣の破壊)を元に戻す
      let orig = CARD_DB.find(d => d.id === c.id);
      if (orig) c.abilities = [...orig.abilities];
    }
    if (c._tempFlying) { c.abilities = c.abilities.filter(a => a !== 'flying'); c._tempFlying = false; }
  }

  tapMana(amt, p) {
    if (p === undefined) p = this.me();
    let n = 0;
    this.G.players[p].mana.forEach(c => { if (n < amt && !c.manaTapped) { c.manaTapped = true; n++; } });
  }

  untapAll() {
    this.G.players[this.me()].field.forEach(c => {
      c.tapped = false; c.summonSick = false; c.tempBuff = { power: 0, toughness: 0 }; c._once = null;
      if (c._tempFlying) { c.abilities = c.abilities.filter(a => a !== 'flying'); c._tempFlying = false; }
    });
    this.G.players[this.me()].mana.forEach(c => { c.manaTapped = false; });
  }

  getP(c, p) {
    let pw = (c.power || 0) + (c.tempBuff ? c.tempBuff.power : 0);
    if (c.counters) c.counters.forEach(k => { pw += (k.power || 0); }); // カウンター(場にいる間だけ残る永続強化)
    if (c.enchantments) {
      c.enchantments.forEach(e => { if (e.id === 'parasite') pw += 200; });
      c.enchantments.forEach(e => { if (e.id === 'smasher') pw += (c.id === 'yuri' ? 200 : 100); });
      if (c.abilities.includes('enchant_boost')) pw += c.enchantments.length * 100;
    }
    this.G.players[p].field.forEach(o => { if (o.abilities.includes('lord_evil') && c.subtype && c.subtype.includes('悪')) pw += 100; });
    this.G.players[p].field.forEach(o => { if (o !== c && o.abilities.includes('lord_ally')) pw += 100; });
    if (c.id === 'token_kawauso' && this.G.players[p].field.some(o => o.abilities.includes('lord_kawauso'))) pw += 100; // かわうそ: トークンだけ+100。何体いても+100
    if (this._holySwordActive(c)) pw += 300 * c.enchantments.filter(e => e.id === 'holy_sword').length; // 寄生体・スマッシャーと同じく、付いている枚数ぶん重なる
    if (this.hasSubtype(c, '魔物')) this.G.players[p].field.forEach(o => { if (o !== c && o.abilities.includes('lord_monster')) pw += 100; }); // ブラックヴォルテックス号
    if (c.abilities.includes('menhera_power')) { let n = 0; for (let pi = 0; pi < 2; pi++) this.G.players[pi].field.forEach(o => { if (o.type === 'creature' && this.hasSubtype(o, 'ヒロイン')) n++; }); pw += n * 100; } // 場(両方)のヒロインの数
    if (c.abilities.includes('yandere_power')) pw += this.G.players[p].grave.filter(g => g.subtype && g.subtype.includes('主人公')).length * 100; // 自分のゴミ箱の主人公の数
    this.G.players[1 - p].field.forEach(o => { if (o.abilities.includes('debuff_opp')) pw -= 100; });
    return pw;
  }

  getT(c, p) {
    let t = (c.toughness || 0) + (c.tempBuff ? c.tempBuff.toughness : 0);
    if (c.counters) c.counters.forEach(k => { t += (k.toughness || 0); });
    if (c.enchantments) {
      c.enchantments.forEach(e => { if (e.id === 'parasite') t += 200; });
      c.enchantments.forEach(e => { if (e.id === 'smasher') t += (c.id === 'yuri' ? 200 : 100); });
      c.enchantments.forEach(e => { if (e.id === 'healthy_sleep') t += 300; });
      if (c.abilities.includes('enchant_boost')) t += c.enchantments.length * 100;
    }
    this.G.players[p].field.forEach(o => { if (o.abilities.includes('lord_evil') && c.subtype && c.subtype.includes('悪')) t += 100; });
    this.G.players[p].field.forEach(o => { if (o !== c && o.abilities.includes('lord_ally')) t += 100; });
    if (this._holySwordActive(c)) t += 300 * c.enchantments.filter(e => e.id === 'holy_sword').length;
    if (this.hasSubtype(c, '魔物')) this.G.players[p].field.forEach(o => { if (o !== c && o.abilities.includes('lord_monster')) t += 100; });
    this.G.players[1 - p].field.forEach(o => { if (o.abilities.includes('debuff_opp')) t -= 100; });
    return t;
  }

  canPlay(c, p) {
    if (p === undefined) p = this.me();
    if (c.id === 'makkinii') {
      let creators = this.G.players[p].hand.filter(h => h !== c && h.subtype && h.subtype.some(s => ['クリエイター','管理者','ディレクター','ライター','イラストレーター','声優'].includes(s)));
      if (creators.length >= 2) return true;
    }
    return this.avMana(p) >= c.cost;
  }

  checkLeg(c, p) {
    if (p === undefined) p = this.me();
    if (!c.hero && !c.heroine) return true;
    return !this.G.players[p].field.find(f => f.id === c.id);
  }

  // ======== 場に出す処理の唯一の入口(2026-09-20 集約) ========
  // 通常投稿(playCard)・青春詭弁(手札から無料投稿)・動画復元(ゴミ箱から投稿)など、
  // 「クリーチャーを場に出す」経路は必ずここを通す。登場時能力(ETB)の処理もここだけに書く。
  // カードごとにコピーすると能力の抜け(例: 旧free_playは回復と俊足しか処理していなかった)が起きるため。
  // src: ログ用の出どころ('青春詭弁'等)。null なら通常投稿
  _enterField(card, p, src) {
    const self = this;
    this.stripEnchantState(card);
    // 場に入り直したカードは別物として扱う。出し直す前に積まれていた対象指定(除去・強化・装着)や戦闘参加が、戻ってきたカードに当たらない
    card.uid = newUid();
    card.summonSick = true; card.tapped = false; card.damage = 0;
    card.enchantments = []; card.tempBuff = { power: 0, toughness: 0 }; card.counters = []; card._once = null;
    this.G.players[p].field.push(card);
    this.log((src ? src + ':' : '') + card.name + '投稿');
    this.emit('summonVoice', { cardId: card.id });
    if (card.abilities.includes('etb_heal')) { this.changeLife(p, 200, card.name); this.log(card.name + ':LP+200→' + this.G.players[p].life); }
    if (card.abilities.includes('haste')) card.summonSick = false;
    if (card.abilities.includes('etb_search_shinigami')) {
      let di = this.G.players[p].deck.findIndex(d => d.id === 'shinigami');
      if (di >= 0) { let found = this.G.players[p].deck.splice(di, 1)[0]; this.G.players[p].hand.push(found); this.log('ジュン:死神少女→手札'); }
      else { this.log('ジュン:死神少女なし'); }
    }
    if (card.abilities.includes('etb_search_holy_sword')) {
      let di = this.G.players[p].deck.findIndex(d => d.id === 'holy_sword');
      if (di >= 0) { let found = this.G.players[p].deck.splice(di, 1)[0]; this.G.players[p].hand.push(found); this.log(card.name + ':勇者の聖剣→手札'); }
      else { this.log(card.name + ':勇者の聖剣なし'); }
    }
    if (card.abilities.includes('etb_draw')) {
      if (this.G.players[p].deck.length > 0) {
        let drawn = this.G.players[p].deck.pop();
        this.G.players[p].hand.push(drawn);
        this.log(card.name + ':1枚ドロー');
      }
    }
    if (card.abilities.includes('etb_search_hero')) {
      let di = this.G.players[p].deck.findIndex(d => d.hero === true);
      if (di >= 0) { let found = this.G.players[p].deck.splice(di, 1)[0]; this.G.players[p].hand.push(found); this.log(card.name + ':' + found.name + '→手札'); }
      else { this.log(card.name + ':主人公なし'); }
    }
    if (card.abilities.includes('etb_destroy_hero')) {
      let oppIdx = p === 0 ? 1 : 0;
      let heroes = this.G.players[oppIdx].field.map((f, i) => ({ f, i })).filter(x => x.f.hero === true && x.f.type === 'creature' && !x.f.enchantments?.some(e => e.id === 'alminium'));
      if (heroes.length === 1) {
        this.destroyCreature(heroes[0].f, oppIdx);
        this.log('面接官ヒロイン:' + heroes[0].f.name + 'を破壊');
        this.sweepDeadCreatures();
      } else if (heroes.length > 1) {
        let targets = heroes.map(h => ({ name: h.f.name, idx: h.i, pi: oppIdx }));
        this.prompt(p, 'mensetsu_target', { targets });
      } else { this.log('面接官ヒロイン:対象なし'); }
    }
    if (card.abilities.includes('etb_bounce_heroine')) {
      let bounced = 0;
      for (let pi = 0; pi < 2; pi++) {
        let heroines = this.G.players[pi].field.filter(c => c.heroine === true && c.type === 'creature');
        heroines.forEach(h => {
          let fi = this.G.players[pi].field.indexOf(h);
          if (fi < 0) return;
          if (h.enchantments) {
            h.enchantments.forEach(e => { self.G.players[pi].grave.push(makeCard(CARD_DB.find(d => d.id === e.id) || e.src)); });
          }
          this.G.players[pi].field.splice(fi, 1);
          this._leaveField(h);
          this.stripEnchantState(h);
          h.enchantments = []; h.damage = 0; h.tempBuff = { power: 0, toughness: 0 }; h.summonSick = true; h.tapped = false;
          this.G.players[pi].hand.push(h);
          this.log('水素水:' + h.name + '→手札(' + (pi === p ? '自分' : '相手') + ')');
          bounced++;
        });
      }
      if (bounced === 0) this.log('水素水:対象なし');
    }
    if (card.abilities.includes('etb_peek_top')) {
      let deck = this.G.players[p].deck;
      if (deck.length > 0) {
        let topCard = deck[deck.length - 1];
        this.log(card.name + ':デッキトップ確認');
        this.prompt(p, 'shuffle_confirm', { topCard: { name: topCard.name, cost: topCard.cost } });
      }
    }
  }

  // 「ゾーンから選んで場に出す」系の候補は、選ばせる瞬間に同名制限まで含めて絞る(選んでから弾くと停止/無限ループの元)
  _legalHandHeroCandidates(p) {
    const hand = this.G.players[p].hand;
    return hand.map((h, i) => ({ name: h.name, idx: i, power: h.power, toughness: h.toughness, hero: h.hero, heroine: h.heroine }))
      .filter(t => (t.hero || t.heroine) && this.checkLeg(hand[t.idx], p));
  }
  _legalGraveCreatureCandidates(p) {
    const grave = this.G.players[p].grave;
    return grave.map((g, i) => ({ name: g.name, id: g.id, type: g.type, cost: g.cost, idx: i }))
      .filter(x => x.type === 'creature' && this.checkLeg(grave[x.idx], p));
  }

  getActivatable(c, pidx) {
    let abs = [];
    if (c.type !== 'creature') return abs;
    if (c.abilities.includes('create_token_jk') && !this._onceUsed(c, 'create_token_jk')) abs.push({ id: 'create_token_jk', label: 'トークン(【応援2】・あと' + this._useLeft(c, 'create_token_jk') + '回)' });
    if (c.abilities.includes('activated_reichen_heal')) abs.push({ id: 'activated_reichen_heal', label: '回復(【応援1】)' });
    if (c.abilities.includes('activated_atria_heal') && this._atriaHealTargets(pidx).length > 0) abs.push({ id: 'activated_atria_heal', label: '回復(【応援1】)' });
    if (c.abilities.includes('activated_sagi_recover')) abs.push({ id: 'activated_sagi_recover', label: '墓地回収(【応援4】)' });
    if (c.abilities.includes('activated_dansou_buff')) abs.push({ id: 'activated_dansou_buff', label: '攻撃+200(【応援3】)' });
    if (c.abilities.includes('activated_lucia_dragon') && !this._onceUsed(c, 'activated_lucia_dragon')) abs.push({ id: 'activated_lucia_dragon', label: '竜化(【応援3】・1ターンに1度)' });
    if (c.abilities.includes('activated_maoria_flying')) abs.push({ id: 'activated_maoria_flying', label: '飛行(【応援4】)' });
    if (c.abilities.includes('activated_joe_shark')) abs.push({ id: 'activated_joe_shark', label: 'サメ魔物(【応援2】)' });
    if (c.abilities.includes('activated_joe_buff')) abs.push({ id: 'activated_joe_buff', label: '魔王・魔物+100/+100(【応援2】)' });
    // 捕食は、食べる相手(自分以外の味方キャラ)がいる時だけ出す。2026-11-29: タップが要らなくなった(タップ中でも使える)。
    // 代わりに回数を1回にした(ケーさん決定)。印はルシア・女子高生と同じで、持ち主の次の番の開始に消える＝自分の番に使ったら、相手の番には使えない
    if (c.abilities.includes('activated_zeratine_eat') && !this._onceUsed(c, 'activated_zeratine_eat') && this.G.players[pidx].field.some(f => f !== c && f.type === 'creature')) abs.push({ id: 'activated_zeratine_eat', label: '【捕食】味方1体を生贄' });
    if (!c.tapped) {
      if (c.abilities.includes('activated_zeratine_split')) abs.push({ id: 'activated_zeratine_split', label: '【分裂】応援3＋タップ＋自身を生贄' }); // 2026-10-02 オーナー変更: 分裂にはタップが必要
      if (c.abilities.includes('activated_lead_search')) abs.push({ id: 'activated_lead_search', label: 'キャラサーチ(【応援3】+T)' });
      // 勇者の聖剣: 割り込みとしても使える(相手の番・戦闘中も)。効果はスタックに積まず即時に解決する=聖剣の効果自体には割り込めない。対象がいる時だけ出す
      if (c.abilities.includes('activated_holy_sword') && this._holySwordActive(c) && this._holySwordTargets(pidx).length > 0) abs.push({ id: 'activated_holy_sword', label: '魔王・魔物破壊(【応援3】+T)' });
      if (c.abilities.includes('activated_lucia_breath')) abs.push({ id: 'activated_lucia_breath', label: '全体200(【応援5】+T)' });
      if (c.abilities.includes('activated_izuna')) abs.push({ id: 'activated_izuna', label: 'ダメージ(【応援2】+T)' });
      if (c.abilities.includes('activated_reichen_dmg')) abs.push({ id: 'activated_reichen_dmg', label: '500ダメージ(【応援4】+T)' });
      if (c.abilities.includes('activated_maoria')) abs.push({ id: 'activated_maoria', label: '火力(【応援3】+T)' });
      if (c.abilities.includes('activated_asaki')) abs.push({ id: 'activated_asaki', label: '手札覗き(T)' });
      if (c.abilities.includes('activated_azusa')) abs.push({ id: 'activated_azusa', label: 'ハンデス(2+T)' });
      if (c.abilities.includes('activated_kanaria_mana')) abs.push({ id: 'activated_kanaria_mana', label: '視聴者追加(【応援3】+T)' });
      if (c.abilities.includes('activated_shinigami')) {
        abs.push({ id: 'shinigami_destroy', label: '確定除去(T+LP3)' });
        abs.push({ id: 'shinigami_discard', label: 'ハンデス(T+LP2)' });
        if (this.G.chainDepth > 0) abs.push({ id: 'shinigami_counter', label: '打ち消し(T+LP5)' });
      }
      if (c.abilities.includes('activated_sagi_counter') && this.G.chainDepth > 0 && this.G.players[pidx].hand.length > 0) abs.push({ id: 'activated_sagi_counter', label: '打ち消し(【応援3】+T+手札1枚)' });
    }
    return abs;
  }

  abilityManaCost(aid) {
    const COSTS = { activated_izuna: 2, activated_maoria: 3, activated_maoria_flying: 4, activated_asaki: 0, activated_azusa: 2, create_token_jk: 2, activated_reichen_heal: 1, activated_atria_heal: 1, activated_reichen_dmg: 4, activated_sagi_counter: 3, activated_sagi_recover: 4, activated_dansou_buff: 3, activated_lucia_dragon: 3, activated_lucia_breath: 5, activated_kanaria_mana: 3, activated_lead_search: 3, activated_zeratine_split: 3, activated_joe_shark: 2, activated_joe_buff: 2, activated_holy_sword: 3 };
    return COSTS[aid] || 0; // shinigami abilities cost 0 mana (life cost instead)
  }

  // チェーン復帰 or broadcastの統合ヘルパー
  returnToChain(p) {
    if (this._resolveQueue && this._resolveQueue.length > 0) {
      let next = this._resolveQueue[0];
      if (next._prebuilt) {
        this._resolveQueue.shift();
        this.emit('resolveResults', { results: [next.result] });
      } else {
        this._resolveNextEffect();
      }
      return;
    }
    if (this._resolveQueue) {
      this._finishResolve();
      return;
    }
    let other = p === 0 ? 1 : 0;
    console.log('[returnToChain] p=' + p + ' chainDepth=' + this.G.chainDepth + ' chainContext=' + this.G.chainContext + ' canRespond=' + this._canChainRespond(other) + ' oppHand=' + this.G.players[other].hand.filter(c => c.speed === 'instant').map(c => c.name).join(',') + ' oppMana=' + this.avMana(other));
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(other); }
    else if (this.G.chainDepth > 0) { this.offerChain('play', other); }
    else { this.broadcastState(); }
  }

  _guessCardId(desc) {
    if (!desc) return null;
    let name = desc.split(' → ')[0].split('を投稿')[0].split(' ')[0];
    let card = CARD_DB.find(c => c.name === name);
    return card ? card.id : null;
  }

  // ======== ログ・通知 ========
  log(m) { this.logs.push(m); this.emit('log', m); }
  toast(msg, type, cardId, opts) {
    var o = opts || {};
    // o.only = 席(0/1): その席の人にだけ届ける知らせ。まだ手札にあるカードの名前が入る物(出そうとして出せなかった時)に使う。
    // 相手にも観戦者にも送らない(GameRoom が見る)。解決結果のまとめ(_pendingResults)は両者に届くので、そこには混ぜずに直接出す
    if (o.only === 0 || o.only === 1) { this.emit('toast', { msg, type, cardId: cardId || null, isActivated: o.isActivated || false, by: o.by || null, only: o.only, secret: true }); return; }
    // o.secret: 対戦している2人には届け、観戦者には送らない知らせ
    if (this._pendingResults) { const r = { text: msg, type: type || 'default', cardId: cardId || null, isActivated: o.isActivated || false, by: o.by || null }; if (o.secret) r.secret = true; this._pendingResults.push(r); }
    else { const d = { msg, type, cardId: cardId || null, isActivated: o.isActivated || false, by: o.by || null }; if (o.secret) d.secret = true; this.emit('toast', d); } // by=効果を使ったカード(聖剣を持つ勇者など。声の出し分け用)
  }
  changeLife(pi, amount, source) {
    this.G.players[pi].life += amount;
    if (this._pendingResults) {
      this._pendingResults.push({ text: (source ? source + ': ' : '') + 'LP ' + (amount > 0 ? '+' : '') + amount, type: amount > 0 ? 'heal' : 'damage' });
    } else {
      this.emit('lifeChange', { player: pi, amount, newLife: this.G.players[pi].life, source: source || '' });
    }
  }

  // ======== プロンプト ========
  prompt(playerIdx, type, data) {
    if (this._gameOver) return;
    this.pendingPrompt[playerIdx] = { type, data };
    console.log('[prompt] type=' + type + ' p=' + playerIdx + ' field_before=' + this.G.players[playerIdx].field.map(f=>f.name+'('+f.uid+')').join(','));
    this.emit('stateUpdate');
    console.log('[prompt] after stateUpdate field=' + this.G.players[playerIdx].field.map(f=>f.name+'('+f.uid+')').join(','));
    for (let i = 0; i < 2; i++) {
      if (this.pendingPrompt[i]) this.emit('prompt', { player: i, type: this.pendingPrompt[i].type, data: this.pendingPrompt[i].data });
    }
    console.log('[prompt] after prompt emit field=' + this.G.players[playerIdx].field.map(f=>f.name+'('+f.uid+')').join(','));
  }

  // ======== 状態フィルタリング ========
  getStateForPlayer(playerIdx) {
    const G = this.G;
    const myP = G.players[playerIdx];
    const oppP = G.players[1 - playerIdx];
    const addEffStats = (field, pi) => field.map(c => ({...c, effP: this.getP(c, pi), effT: this.getT(c, pi), onceUsed: c._once ? Object.keys(c._once).filter(a => this._onceUsed(c, a)) : [], useLeft: this._useLeftMap(c)}));
    return {
      me: { hand: myP.hand, field: addEffStats(myP.field, playerIdx), mana: myP.mana, grave: myP.grave, deckCount: myP.deck.length, life: myP.life },
      opp: { handCount: oppP.hand.length, field: addEffStats(oppP.field, 1 - playerIdx), mana: oppP.mana, grave: oppP.grave, deckCount: oppP.deck.length, life: oppP.life },
      phase: G.phase, turn: G.turn, cp: G.cp, isMyTurn: G.cp === playerIdx, myIndex: playerIdx,
      attackers: this._attackerIndices(), manaPlaced: G.manaPlaced, // attackers は従来どおり「手番プレイヤーの場の番号」で送る(内部は uid)
      combat: this._combatView(), // 攻撃者ごとの「誰にブロックされているか」(同名キャラが並んだ時に、どれがブロックされているか画面で分かるように。2026-10-18)
      effectStack: G.effectStack.map(e => ({ description: e.description, player: e.player, cancelled: !!e.cancelled })),
      chainDepth: G.chainDepth, chainContext: G.chainContext, lastAction: G.lastAction, waitingAction: !!G.waitingAction, hasPendingPrompt: !!(this.pendingPrompt[0] || this.pendingPrompt[1]), logs: this.logs.slice(-20)
    };
  }

  // 観戦者向けの盤面: 席0から見た盤面。操作はできないので isMyTurn は常に false。
  // open=false(既定): 手札の中身を抜いて枚数だけにする(両者の手札を伏せる)
  // open=true: 両者の手札を入れる(me.hand=席0、opp.hand=席1)。**この盤面は、遅らせて流す時にだけ作る**(GameRoom._watchOpen。すぐ流すと対戦中の相手に筒抜けになる)
  getStateForSpectator(open) {
    const s = this.getStateForPlayer(0);
    const h0 = this.G.players[0].hand, h1 = this.G.players[1].hand;
    s.me = Object.assign({}, s.me, { hand: open ? h0 : [], handCount: h0.length });
    if (open) s.opp = Object.assign({}, s.opp, { hand: h1 });
    s.openHands = !!open;
    s.isMyTurn = false;
    s.spectator = true;
    s.logs = []; // ログには手札に加えたカードの名前が入る物があるので、観戦者には渡さない
    return s;
  }

  // ======== HP0掃除（蘇生チェック付き）========
  sweepDeadCreatures() {
    if (this._gameOver) return false;
    // 同時判定: 除去を始める前に、今の盤面で致死のもの全部に印を付ける。
    // 以前は席0の場から順に除去していたため、先に消えた相手の静的効果(アークの-100等)が外れて
    // 後から判定される側の耐久が戻り、席の順番で生存者が変わっていた(アーク同士が相打ちにならない)。
    // 印は蘇生・ダメージ回復で消す。印が付いたものは、その後に耐久が上がっても破壊する
    for (let pi = 0; pi < 2; pi++) {
      for (const c of this.G.players[pi].field) {
        if (c.type === 'creature' && (c.damage || 0) >= this.getT(c, pi)) c._lethal = true;
      }
    }
    for (let pi = 0; pi < 2; pi++) {
      if (this.pendingPrompt[pi]) continue;
      for (let fi = this.G.players[pi].field.length - 1; fi >= 0; fi--) {
        let c = this.G.players[pi].field[fi];
        if (c.type !== 'creature') continue;
        if (!c._lethal && (c.damage || 0) < this.getT(c, pi)) continue;
        c._lethal = true;

        // タフネス0以下は蘇生不可（状況起因の死亡）
        if (this.getT(c, pi) > 0) {
          let rejected = c._regenRejected || [];
          // 寄生体蘇生（応援1）
          if (c.enchantments && c.enchantments.some(e => e.id === 'parasite') && this.avMana(pi) >= 1 && !this.pendingPrompt[pi] && !rejected.includes('parasite')) {
            this.prompt(pi, 'regen_confirm', { card: { name: c.name, uid: c.uid }, source: 'parasite', cost: 1, manaLeft: this.avMana(pi) });
            return true;
          }
          // ミーコ蘇生（応援2）
          let miiko = this.G.players[pi].field.find(f => f.abilities.includes('regen_miiko') && f !== c && !f._lethal && (f.damage || 0) < this.getT(f, pi));
          if (miiko && this.avMana(pi) >= 2 && !this.pendingPrompt[pi] && !rejected.includes('miiko')) {
            this.prompt(pi, 'regen_confirm', { card: { name: c.name, uid: c.uid }, source: 'miiko', cost: 2, manaLeft: this.avMana(pi) });
            return true;
          }
          // アトリア蘇生（応援3）: 自分以外の味方。アトリア自身も倒れる時は使えない(ミーコと同じ)
          let atria = this.G.players[pi].field.find(f => f.abilities.includes('regen_atria') && f !== c && !f._lethal && (f.damage || 0) < this.getT(f, pi));
          if (atria && this.avMana(pi) >= 3 && !this.pendingPrompt[pi] && !rejected.includes('atria')) {
            this.prompt(pi, 'regen_confirm', { card: { name: c.name, uid: c.uid }, source: 'atria', cost: 3, manaLeft: this.avMana(pi) });
            return true;
          }
          // レナ蘇生（応援3）
          if (c.enchantments && c.enchantments.some(e => e.id === 'rena') && this.avMana(pi) >= 3 && !this.pendingPrompt[pi] && !rejected.includes('rena')) {
            this.prompt(pi, 'regen_confirm', { card: { name: c.name, uid: c.uid }, source: 'rena', cost: 3, manaLeft: this.avMana(pi) });
            return true;
          }
          // ブラックヴォルテックス号(応援0): 船を生贄(蘇生不可)にして、13魔王・魔王・魔物を蘇生。同時に死ぬ船は使えない
          if (this._isMaouKin(c) && !rejected.includes('black_vortex')) {
            let ship = this.G.players[pi].field.find(f => f !== c && f.abilities.includes('regen_black_vortex') && !f._lethal && (f.damage || 0) < this.getT(f, pi));
            if (ship && !this.pendingPrompt[pi]) {
              this.prompt(pi, 'regen_confirm', { card: { name: c.name, uid: c.uid }, source: 'black_vortex', cost: 0, shipUid: ship.uid, manaLeft: this.avMana(pi) });
              return true;
            }
          }
        }
        // 破壊
        this._executeDestroy(c, pi);
      }
    }
    // 処理し終えた席の印は消す(印の付いたものは破壊か蘇生で処理済み。別経路で回復したものを後で誤って壊さない)。
    // 蘇生確認(pendingPrompt)で飛ばした席は未処理なので印を残す(消すと確認後に生き残ってしまう)
    for (let pi = 0; pi < 2; pi++) { if (this.pendingPrompt[pi]) continue; for (const c of this.G.players[pi].field) c._lethal = false; }
    return false;
  }

  broadcastState() {
    if (this._gameOver) return;
    this._clearNoChainIfIdle();
    if (this.sweepDeadCreatures()) return;
    if (this._afterSweepAction) {
      let action = this._afterSweepAction;
      this._afterSweepAction = null;
      this[action]();
      return;
    }
    this.emit('stateUpdate');
    for (let i = 0; i < 2; i++) {
      if (this.pendingPrompt[i]) this.emit('prompt', { player: i, type: this.pendingPrompt[i].type, data: this.pendingPrompt[i].data });
    }
    this._flushDeferredEndTurn();
  }

  // ======== ゲーム初期化 ========
  // opts.randomFirst: 先行を五分五分の抽選で決める(対人戦)。opts.firstPlayer: 0/1 を直接指定(テスト用)。どちらも無ければ席0が先行(CPU戦は今までどおり)
  init(deckDefs, opts) {
    this.G.players[0].deck = buildDeck(deckDefs && deckDefs[0]);
    this.G.players[1].deck = buildDeck(deckDefs && deckDefs[1]);
    for (let p = 0; p < 2; p++) {
      for (let i = 0; i < 7; i++) this.G.players[p].hand.push(this.G.players[p].deck.pop());
      for (let i = 0; i < 3 && this.G.players[p].deck.length > 0; i++) {
        let mc = this.G.players[p].deck.pop();
        mc.manaTapped = false;
        this.G.players[p].mana.push(mc);
      }
    }
    // 先行の抽選。以前は「部屋に先に入った人(席0)が必ず先行」で、クイックマッチは待っていた側が毎回先行だった
    let first = 0;
    if (opts && (opts.firstPlayer === 0 || opts.firstPlayer === 1)) first = opts.firstPlayer;
    else if (opts && opts.randomFirst) first = Math.random() < 0.5 ? 0 : 1;
    this.G.firstPlayer = first;
    this.G.cp = first; this.G.phase = 'start'; this.G.turn = 1;
    if (opts && opts.randomFirst) this.log('先行は抽選: P' + (first + 1) + ' が先行');
    this.emit('turnScreen', { player: this.G.cp, turn: this.G.turn });
  }

  initTutorial() {
    const mc = (id) => makeCard(CARD_DB.find(c => c.id === id));
    // プレイヤー手札: キャマキリ、動画削除、妹系ヒロイン、視聴者用ダミー2枚
    this.G.players[0].hand = [mc('kyamakiri'), mc('douga_sakujo'), mc('imouto'), mc('kaera'), mc('kaera')];
    // プレイヤー視聴者: 3枚
    for (let i = 0; i < 3; i++) { let m = mc('kaera'); m.manaTapped = false; this.G.players[0].mana.push(m); }
    // プレイヤーデッキ: 適当に数枚（ドロー用）
    for (let i = 0; i < 10; i++) this.G.players[0].deck.push(mc('kaera'));
    this.G.players[0].life = 2000;
    // 相手手札: 動画編集(ターン1・打ち消される)、一般女子高生A(ターン1・ブロック役)、ママチャリ暴走族(ターン2・俊足で攻撃→ブロック練習)
    this.G.players[1].hand = [mc('douga_henshuu'), mc('jk_a'), mc('mamachari')];
    // 相手視聴者: 4枚(動画編集2+一般女子高生A2 を同じターンに出すため。相手はフォローしない)
    for (let i = 0; i < 4; i++) { let m = mc('kaera'); m.manaTapped = false; this.G.players[1].mana.push(m); }
    for (let i = 0; i < 10; i++) this.G.players[1].deck.push(mc('kaera'));
    this.G.players[1].life = 2000;
    this.G.cp = 0; this.G.phase = 'start'; this.G.turn = 1;
    this.isTutorial = true;
    this.emit('turnScreen', { player: this.G.cp, turn: this.G.turn });
  }

  initQuest(questId, playerDeckDef) {
    const quest = QUESTS.find(q => q.id === questId);
    if (!quest) { this.init([playerDeckDef, null]); return; }
    const mc = (id) => makeCard(CARD_DB.find(c => c.id === id));
    this.G.players[0].deck = buildDeck(playerDeckDef);
    this.G.players[0].life = quest.player.life;
    for (let i = 0; i < 7; i++) this.G.players[0].hand.push(this.G.players[0].deck.pop());
    for (let i = 0; i < quest.player.mana && this.G.players[0].deck.length > 0; i++) {
      let m = this.G.players[0].deck.pop(); m.manaTapped = false;
      this.G.players[0].mana.push(m);
    }
    this.G.players[1].life = quest.cpu.life;
    if (quest.cpu.field) {
      quest.cpu.field.forEach(entry => {
        let id = typeof entry === 'string' ? entry : entry.id;
        let c = mc(id); c.summonSick = false;
        if (typeof entry === 'object' && entry.enchantments) {
          c.enchantments = c.enchantments || [];
          entry.enchantments.forEach(eId => {
            let enchCard = mc(eId);
            c.enchantments.push({ id: enchCard.id, src: enchCard });
            if (eId === 'smasher') {
              if (!c.abilities.includes('haste')) c.abilities.push('haste');
              if (c.id === 'yuri' && !c.abilities.includes('flying')) c.abilities.push('flying');
            }
            if (eId === 'rena') {
              if (!c.abilities.includes('flying')) c.abilities.push('flying');
            }
            if (eId === 'holy_sword') { // 普通に付けた時(handleEnchantTarget)と同じ
              ['haste', 'vigilance', 'activated_holy_sword'].forEach(a => { if (!c.abilities.includes(a)) c.abilities.push(a); });
            }
            if (eId === 'alminium') {
              if (!c.abilities.includes('untargetable')) c.abilities.push('untargetable');
            }
          });
        }
        this.G.players[1].field.push(c);
      });
    }
    if (quest.cpu.hand) {
      quest.cpu.hand.forEach(id => this.G.players[1].hand.push(mc(id)));
    }
    for (let i = 0; i < (quest.cpu.mana || 0); i++) {
      let m = mc('kaera'); m.manaTapped = false;
      this.G.players[1].mana.push(m);
    }
    this.G.players[1].deck = buildDeck(null);
    if (!quest.cpu.hand) {
      for (let i = 0; i < 7 && this.G.players[1].deck.length > 0; i++) this.G.players[1].hand.push(this.G.players[1].deck.pop());
    } else if (quest.cpu.handFill) {
      // 初期手札を指定した上で、山札から引いて handFill 枚にする(指定が無ければ従来どおり、指定した枚数だけ)
      while (this.G.players[1].hand.length < quest.cpu.handFill && this.G.players[1].deck.length > 0) this.G.players[1].hand.push(this.G.players[1].deck.pop());
    }
    // 山札に足すカード。いちばん下に入れる(ふつうには引かない。オリオンの登場時効果のように、山札から探してくる用)
    if (quest.cpu.deckAdd) quest.cpu.deckAdd.forEach(id => this.G.players[1].deck.unshift(mc(id)));
    this.G.cp = quest.firstPlayer || 0;
    this.G.phase = 'start'; this.G.turn = 1;
    this.isQuest = true;
    this.emit('turnScreen', { player: this.G.cp, turn: this.G.turn });
  }

  initBossRush(playerDeckDef, stage, playerLife, courseId, playerState, bossData) {
    let boss;
    if (bossData) {
      boss = bossData;
    } else {
      const course = BOSS_RUSH_COURSES.find(c => c.id === courseId) || BOSS_RUSH_COURSES[0];
      boss = course.stages[stage];
    }
    if (!boss) return;
    const mc = (id) => makeCard(CARD_DB.find(c => c.id === id));
    if (playerState && playerState.field) {
      this.G.players[0].field = playerState.field;
      this.G.players[0].hand = playerState.hand;
      this.G.players[0].deck = playerState.deck;
      this.G.players[0].mana = playerState.mana;
      this.G.players[0].manaCards = playerState.manaCards;
      this.G.players[0].life = playerState.life;
      if (playerState.grave) this.G.players[0].grave = playerState.grave;
      this.G.players[0].field.forEach(c => { c.summonSick = false; c.tapped = false; c._lethal = false; c._once = null; });
      this.G.players[0].mana.forEach(m => { m.manaTapped = false; });
      // 手札のリセット(2026-10-21 オーナー決定): WAVE10 から5つごと(WAVE 10, 15, 20, …)の開始時に、手札をデッキに戻してシャッフルし、7枚引き直す。
      // 直前の WAVE をどんな状態で勝っていても(手札0枚でも)7枚に戻る。デッキが7枚未満ならある分だけ
      if (GameState.bossRushHandResetAt(stage)) {
        const P = this.G.players[0];
        P.deck.push(...P.hand); P.hand = [];
        for (let j = P.deck.length - 1; j > 0; j--) { const k = Math.floor(Math.random() * (j + 1)); [P.deck[j], P.deck[k]] = [P.deck[k], P.deck[j]]; }
        for (let i = 0; i < 7 && P.deck.length > 0; i++) P.hand.push(P.deck.pop());
        this.log('WAVE ' + (stage + 1) + ': 手札をシャッフルして7枚に');
        this.emit('toast', { msg: 'WAVE ' + (stage + 1) + ' 手札シャッフル → 7枚', type: 'info' });
      }
    } else {
      this.G.players[0].deck = buildDeck(playerDeckDef);
      this.G.players[0].life = playerLife || 2000;
      for (let i = 0; i < 7; i++) this.G.players[0].hand.push(this.G.players[0].deck.pop());
      for (let i = 0; i < 5 && this.G.players[0].deck.length > 0; i++) {
        let m = this.G.players[0].deck.pop(); m.manaTapped = false;
        this.G.players[0].mana.push(m);
      }
    }
    this.G.players[1].life = boss.cpu.life;
    if (boss.cpu.field) {
      boss.cpu.field.forEach(entry => {
        let id = typeof entry === 'string' ? entry : entry.id;
        let c = mc(id); c.summonSick = false;
        if (typeof entry === 'object' && entry.enchantments) {
          c.enchantments = c.enchantments || [];
          entry.enchantments.forEach(eId => {
            let enchCard = mc(eId);
            c.enchantments.push({ id: enchCard.id, src: enchCard });
            if (eId === 'smasher') {
              if (!c.abilities.includes('haste')) c.abilities.push('haste');
              if (c.id === 'yuri' && !c.abilities.includes('flying')) c.abilities.push('flying');
            }
            if (eId === 'rena') {
              if (!c.abilities.includes('flying')) c.abilities.push('flying');
            }
            if (eId === 'alminium') {
              if (!c.abilities.includes('untargetable')) c.abilities.push('untargetable');
            }
            if (eId === 'holy_sword') { // 普通に付けた時(handleEnchantTarget)と同じく、俊足・油断しない・聖剣の破壊能力を足す
              ['haste', 'vigilance', 'activated_holy_sword'].forEach(a => { if (!c.abilities.includes(a)) c.abilities.push(a); });
            }
          });
        }
        this.G.players[1].field.push(c);
      });
    }
    for (let i = 0; i < (boss.cpu.mana || 0); i++) {
      let m = mc('kaera'); m.manaTapped = false;
      this.G.players[1].mana.push(m);
    }
    this.G.players[1].deck = buildDeck(boss.cpu.deck || null);
    for (let i = 0; i < 7 && this.G.players[1].deck.length > 0; i++) this.G.players[1].hand.push(this.G.players[1].deck.pop());
    this.G.cp = 0;
    this.G.phase = 'start'; this.G.turn = 1;
    this.isQuest = true;
    this.bossRushStage = stage;
    this.emit('toast', { msg: boss.name, type: 'info' });
    this.emit('turnScreen', { player: this.G.cp, turn: this.G.turn });
  }

  // トレーニング: 指定した盤面から、自分の番で始める(setup は server/training.js で検証済み)。山札は自分のデッキ、相手は既定の山札
  initTraining(setup, deckDef) {
    const mc = (id) => makeCard(CARD_DB.find(c => c.id === id));
    [setup.me, setup.op].forEach((side, i) => {
      const P = this.G.players[i];
      P.life = side.life;
      P.field = side.field.map(f => {
        const c = mc(f.id); c.summonSick = false;
        f.en.forEach(e => { // 付く能力は handleEnchantTarget と同じ
          c.enchantments.push({ id: e, src: mc(e) });
          const add = a => { if (!c.abilities.includes(a)) c.abilities.push(a); };
          if (e === 'rena') add('flying');
          if (e === 'smasher') { add('haste'); if (c.id === 'yuri') add('flying'); }
          if (e === 'holy_sword') ['haste', 'vigilance', 'activated_holy_sword'].forEach(add);
        });
        return c;
      });
      P.hand = side.hand.map(mc);
      P.grave = side.grave.map(mc);
      P.mana = [];
      for (let k = 0; k < side.mana; k++) { const m = mc('kaera'); m.manaTapped = false; P.mana.push(m); }
      P.deck = buildDeck(i === 0 ? deckDef : null);
    });
    this.G.cp = 0;
    this.G.phase = 'start'; this.G.turn = 1;
    this.isTraining = true;
    this.emit('turnScreen', { player: this.G.cp, turn: this.G.turn });
  }

  initPuzzle(puzzleId) {
    const puzzle = PUZZLES.find(p => p.id === puzzleId);
    if (!puzzle) return;
    const TOKENS = { token_monster: TOKEN_MONSTER, token_jk: TOKEN_JK, token_v: TOKEN_V };
    const mc = (id) => makeCard(TOKENS[id] || CARD_DB.find(c => c.id === id));
    this.G.players[0].life = puzzle.player.life;
    if (puzzle.player.field) {
      puzzle.player.field.forEach(entry => {
        let id = typeof entry === 'string' ? entry : entry.id;
        let c = mc(id); c.summonSick = false;
        if (typeof entry === 'object' && entry.enchantments) {
          c.enchantments = c.enchantments || [];
          entry.enchantments.forEach(eId => {
            let enchCard = mc(eId);
            c.enchantments.push({ id: enchCard.id, src: enchCard });
          });
        }
        this.G.players[0].field.push(c);
      });
    }
    if (puzzle.player.hand) {
      puzzle.player.hand.forEach(id => this.G.players[0].hand.push(mc(id)));
    }
    for (let i = 0; i < (puzzle.player.manaCards || 0); i++) {
      let m = mc('kaera'); m.manaTapped = false;
      this.G.players[0].mana.push(m);
    }
    this.G.players[1].life = puzzle.cpu.life;
    if (puzzle.cpu.field) {
      puzzle.cpu.field.forEach(entry => {
        let id = typeof entry === 'string' ? entry : entry.id;
        let c = mc(id); c.summonSick = false;
        if (typeof entry === 'object' && entry.enchantments) {
          c.enchantments = c.enchantments || [];
          entry.enchantments.forEach(eId => {
            let enchCard = mc(eId);
            c.enchantments.push({ id: enchCard.id, src: enchCard });
            if (eId === 'smasher') {
              if (!c.abilities.includes('haste')) c.abilities.push('haste');
              if (c.id === 'yuri' && !c.abilities.includes('flying')) c.abilities.push('flying');
            }
            if (eId === 'rena') {
              if (!c.abilities.includes('flying')) c.abilities.push('flying');
            }
          });
        }
        this.G.players[1].field.push(c);
      });
    }
    for (let i = 0; i < (puzzle.cpu.mana || 0); i++) {
      let m = mc('kaera'); m.manaTapped = false;
      this.G.players[1].mana.push(m);
    }
    this.G.players[1].deck = [];
    if (puzzle.player.deck) {
      this.G.players[0].deck = puzzle.player.deck.map(id => mc(id));
    } else {
      this.G.players[0].deck = [];
    }
    this.G.cp = 0;
    this.G.phase = 'start'; this.G.turn = 1;
    this.isQuest = true;
    this.isPuzzle = true;
    this.puzzleTurnLimit = puzzle.turnLimit || 1;
    this.emit('turnScreen', { player: this.G.cp, turn: this.G.turn });
  }

  // ======== ターン開始 ========
  startTurn(playerIdx) {
    this._clearNoChainIfIdle();
    if (playerIdx !== this.G.cp) return;
    if (this.G.phase !== 'start') return;
    this._deferredEndTurn = null;
    this.untapAll();
    // 寄生体トークン生成
    this.G.players[this.me()].field.forEach(c => {
      if (c.enchantments) c.enchantments.forEach(e => {
        if (e.id === 'parasite') {
          let tk = makeCard(TOKEN_MONSTER); tk.summonSick = true;
          this.G.players[this.me()].field.push(tk);
          this.log('寄生体→魔物トークン生成');
          this.toast('寄生体 → 魔物トークン生成', 'info');
        }
      });
    });
    if (!(this.G.turn === 1 && this.G.cp === (this.G.firstPlayer || 0))) { // 先行の最初の番だけ引かない
      if (this.G.players[this.me()].deck.length > 0) {
        this.G.players[this.me()].hand.push(this.G.players[this.me()].deck.pop());
        this.log('P' + (this.me() + 1) + 'ドロー');
      } else {
        // デッキ切れ(2026-10-15 オーナー決定): 自分の番の最初に引けない時は、代わりに LP を DECKOUT_LP 減らす。
        // 以前は何も起きず、お互いデッキ0・出せるカードなしで決着がつかない対戦があった(掲示板 10/13 フカさん)。
        // 負けにはしない(引けないだけで即敗北は厳しいため)。じわじわ減って、いずれ決着がつく
        this.changeLife(this.me(), -GameState.DECKOUT_LP, 'デッキ切れ');
        this.log('P' + (this.me() + 1) + ' デッキ切れ: 引けないので LP-' + GameState.DECKOUT_LP + '→' + this.G.players[this.me()].life);
        this.toast('デッキ切れ → LP-' + GameState.DECKOUT_LP, 'damage');
        if (this.G.players[this.me()].life <= 0) { this._terminate(this.me(), 'deckout'); return; } // 理由を「デッキ切れ」として結果画面に出す
        if (this.checkWin()) return;
      }
    }
    this.G.phase = 'main'; this.G.manaPlaced = false;
    this.broadcastState();
  }

  // ======== マナセット ========
  placeMana(playerIdx, idx) {
    this._clearNoChainIfIdle();
    if (playerIdx !== this.me() || this.G.manaPlaced) return;
    if (this._busy()) return;
    if (this.G.chainDepth > 0 || this.G.effectStack.length > 0) return;
    if (this.pendingPrompt[0] || this.pendingPrompt[1]) return;
    if (this.pendingPrompt[0] || this.pendingPrompt[1]) return;
    let c = this.G.players[playerIdx].hand[idx];
    if (!c) return;
    c.manaTapped = false;
    this.G.players[playerIdx].mana.push(c);
    this.G.players[playerIdx].hand.splice(idx, 1);
    this.G.manaPlaced = true;
    this.log(c.name + '→視聴者');
    this.toast(c.name + ' → フォロー', 'effect');
    if (this.G.phase === 'mana') this.G.phase = 'main';
    this.broadcastState();
  }

  // ======== カードプレイ ========
  // _inner: 「メンバーシップ限定コンテンツ」の中から呼ぶ時だけ true(割り込めない印を付けたまま、ふつうにカードを使う処理に乗せる)
  playCard(playerIdx, idx, _inner) {
    if (playerIdx === undefined) playerIdx = this.me();
    if (!_inner) this._clearNoChainIfIdle();
    // 自分のターンでなければ出せない(割り込みはチェーンの応答経路 playSupport/activateAbility で処理される)。
    // これが無いと、ターン切替の直前に押した「プレイ」が切替後に届いた時にそのまま通り、相手のターン中にカードが出る(9/26 問い合わせで発覚)
    if (playerIdx !== this.me()) { this.log('自分のターンではありません'); return; }
    if (this.G.chainDepth > 0 || this.G.effectStack.length > 0) return;
    if (this.pendingPrompt[0] || this.pendingPrompt[1]) return;
    if (this._busy()) return; // 解決確認待ち中の追加投稿は _resolveQueue を上書きして未解決カードを消してしまう
    let c = this.G.players[playerIdx].hand[idx];
    if (!c) return;
    if (!this.canPlay(c, playerIdx)) { this.log('応援不足'); return; }
    if (c.abilities.includes('membership')) { this.playMembership(c, playerIdx); return; } // スタックに積まず、すぐ「使うカードを選ぶ」へ(このカード自体も打ち消されない)
    if (c.type === 'creature' && !this.checkLeg(c, playerIdx)) { this.log('同名制限で出せない'); this.toast(c.name + ' は同名制限カードです', 'info', null, { only: playerIdx }); return; } // 手札に残るので、カード名は本人にだけ(ログにも入れない)
    // 動画復元など「ゴミ箱から出す」カード: 出せる投稿キャラがいない時は、カードも応援も使わずに知らせる
    // (以前は「動画復元 発動」とだけ出て、何も起きないままカードと応援5を失っていた)
    if (c.type === 'support' && c.abilities.includes('grave_play') && this._legalGraveCreatureCandidates(playerIdx).length === 0) {
      this.log('ゴミ箱に出せる投稿キャラなし(発動せず)'); // カードは手札に残るので、名前は本人にだけ(ログにも入れない)
      this.toast(c.name + ': ゴミ箱に出せる投稿キャラがいません', 'info', null, { only: playerIdx });
      this.broadcastState(); return;
    }
    if (c.type === 'support' && c.abilities.includes('sacrifice_kawauso') && this._kawausoOnField(playerIdx).length === 0) {
      this.log('場にかわうそがいない(発動せず)'); // カードは手札に残るので、名前は本人にだけ(ログにも入れない)
      this.toast(c.name + ': 場にかわうそがいません', 'info', null, { only: playerIdx });
      this.broadcastState(); return;
    }
    if (c.type === 'support') { this.playSupport(c, idx, playerIdx); return; }
    if (c.type === 'enchantment') {
      let enchTargets = this.G.players[playerIdx].field.map((f, i) => ({ f, i })).filter(x => x.f.type === 'creature' && !x.f.enchantments?.some(e => e.id === 'alminium') && (c.id !== 'holy_sword' || this.hasSubtype(x.f, '勇者'))).map(x => ({ name: x.f.name, idx: x.i })); // 勇者の聖剣は勇者だけ
      if (enchTargets.length === 0) { this.log(c.name + ':対象なし'); this.broadcastState(); return; }
      this.tapMana(c.cost, playerIdx);
      this.G.players[playerIdx].hand.splice(idx, 1);
      this.G.lastAction = 'P' + (playerIdx + 1) + ': ' + c.name + ' 宣言';
      this.log('P' + (playerIdx + 1) + ':' + c.name + ' 宣言');
      this.toast(c.name + ' 宣言', 'info', c.id);
      this.G.waitingAction = { type: 'enchant_target', card: c, player: playerIdx };
      this.prompt(playerIdx, 'enchant_target', { card: { name: c.name, id: c.id }, targets: enchTargets });
      return;
    }
    // 投稿キャラ投稿 → スタック
    this.tapMana(c.cost, playerIdx);
    this.G.players[playerIdx].hand.splice(idx, 1);
    this.G.lastAction = 'P' + (playerIdx + 1) + ': ' + c.name + 'を投稿宣言 (' + (c.power) + '/' + (c.toughness) + ')';
    this.log('P' + (playerIdx + 1) + ':' + c.name + '投稿宣言');
    this.toast(c.name + ' 投稿宣言', 'summon', c.id);
    const self = this, summonCard = c, summonPlayer = playerIdx;
    this.G.effectStack.push({
      player: playerIdx, description: c.name + 'を投稿 (' + (c.power) + '/' + (c.toughness) + ')', isSummon: true,
      resolve() {
        self._enterField(summonCard, summonPlayer, null);
        return summonCard.name + ' 投稿完了';
      },
      onCancel() {
        self.G.players[summonPlayer].grave.push(summonCard);
        self.log(summonCard.name + 'は打ち消された');
        return summonCard.name + ' 打ち消し → ゴミ箱';
      }
    });
    this.offerChain('play');
  }

  // ======== メンバーシップ限定コンテンツ ========
  // 「手札のカード1枚を、そのコストを払って使う。そのカードは打ち消されず、割り込まれない」。このカードの応援2は、選んだ時に一緒に払う。
  // 選べないカードは一覧に出さない(選ばせてから弾くと、応援だけ払って何も起きない・止まる、の元になる):
  //   応援が「2＋そのカードのコスト」に足りない(まっきーには、クリエイター2枚を捨てる払い方でもよい) / LPを払えない(99割=900・山岩ヤシロ=500) /
  //   使っても空振りする(動画削除=打ち消す対象が無い・かわうそかわいそ=かわうそがいない・動画復元=出せるキャラがいない・付け先の無いエンチャント・対象のいない対象つきサポート) /
  //   同名制限で出せないキャラ / このカード自身(2枚目も)
  // 対象が要るサポートに、今、対象がいるか。いないまま使うと「対象なし」で何も起きずにカードと応援を失う(ふつうに使う時はそれでよいが、
  // メンバーシップ限定コンテンツの一覧には出さない)。条件は SUPPORT_EFFECTS の各カードの「対象なし」の判定と同じにしてある。
  // **対象が要るサポートを新しく作った時・対象の条件を変えた時は、ここも直す**(tests/membership.test.js の M22 が見ている)
  _supportHasTarget(h, p) {
    const o = p === 0 ? 1 : 0, F = this.G.players;
    const free = f => f.type === 'creature' && !f.enchantments?.some(e => e.id === 'alminium'); // アルミホイル付きは対象にできない
    switch (h.id) {
      case 'kikaku_botsu': case 'salvado_cat_yarakashi': return F[0].field.some(free) || F[1].field.some(free); // どちらかの場のキャラ
      case 'douga_henshuu': return F[o].field.some(free);                                                      // 相手の場のキャラ
      case 'super_chat': case 'akapo': return F[p].field.some(free);                                           // 自分の場のキャラ
      case 'seishun_kiben': case 'seishun': return this._legalHandHeroCandidates(p).length > 0;                // 手札の、今出せる主人公・ヒロイン
      case 'salvado_cat': return F[p].deck.some(d => d.subtype && d.subtype.some(s => ['クリエイター', '管理者', 'ディレクター', 'ライター', 'イラストレーター', '声優'].includes(s))); // 山札のクリエイター
      case 'daisuke_dare': return F[0].field.concat(F[1].field).some(f => f.type === 'creature' && this.hasSubtype(f, '主人公')); // 場の主人公
      default: return true;
    }
  }
  _membershipCandidates(p, self) {
    const P = this.G.players[p], av = this.avMana(p), base = self ? self.cost : 2;
    const CREATOR = ['クリエイター', '管理者', 'ディレクター', 'ライター', 'イラストレーター', '声優'];
    const out = [];
    P.hand.forEach((h, idx) => {
      if (h === self || h.abilities.includes('membership')) return;
      const byMana = av >= base + h.cost;
      const byCreators = h.id === 'makkinii' && av >= base && P.hand.filter(x => x !== h && x.subtype && x.subtype.some(s => CREATOR.includes(s))).length >= 2;
      if (!byMana && !byCreators) return;
      if (h.id === '99wari' && P.life < 900) return;
      if (h.id === 'yashiro' && P.life < 500) return;
      if (h.type === 'creature' && !this.checkLeg(h, p)) return;
      if (h.type === 'enchantment' && !P.field.some(f => f.type === 'creature' && !f.enchantments?.some(e => e.id === 'alminium') && (h.id !== 'holy_sword' || this.hasSubtype(f, '勇者')))) return;
      if (h.type === 'support') {
        if (h.abilities.includes('counterspell')) return; // スタックが空の時にしか使えないので、打ち消す対象が無い
        if (h.abilities.includes('grave_play') && this._legalGraveCreatureCandidates(p).length === 0) return;
        if (h.abilities.includes('sacrifice_kawauso') && this._kawausoOnField(p).length === 0) return;
        if (!this._supportHasTarget(h, p)) return; // 対象が要るのに対象がいない(企画ボツ・動画編集・投げ銭・あかぽ・猫のやらかし・青春詭弁・サルベド猫・ダイスケ誰その男)
      }
      out.push({ idx, id: h.id, name: h.name, cost: h.cost, total: base + h.cost, type: h.type, alt: !byMana });
    });
    return out;
  }
  playMembership(c, p) {
    const cands = this._membershipCandidates(p, c);
    if (cands.length === 0) {
      this.log('使えるカードなし(発動せず)'); // カードは手札に残るので、名前は本人にだけ(ログにも入れない)
      this.toast(c.name + ': いま使えるカードがありません', 'info', null, { only: p });
      this.broadcastState(); return;
    }
    this.prompt(p, 'membership_pick', { srcUid: c.uid, mana: this.avMana(p), targets: cands });
  }

  // ======== サポート発動 ========
  playSupport(c, idx, p) {
    const self = this;
    if (c.id === 'makkinii') {
      let creatorCards = this.G.players[p].hand.filter((h, i) => i !== idx && h.subtype && h.subtype.some(s => ['クリエイター','管理者','ディレクター','ライター','イラストレーター','声優'].includes(s)));
      let canMana = this.avMana(p) >= c.cost;
      let canAlt = creatorCards.length >= 2;
      if (canMana && canAlt) { this.prompt(p, 'makkinii_choice', { idx, canMana, canAlt, remainingMana: this.avMana(p) - c.cost }); return; }
      else if (canMana) { this.tapMana(c.cost, p); }
      else if (canAlt) { this.startCreatorDiscard(c, idx, p); return; }
      else { this.log('コスト不足'); return; }
    } else {
      if (!this.canPlay(c, p)) { this.log('応援不足'); return; }
      this.tapMana(c.cost, p);
    }
    let cardName = c.name;
    let handIdx = this.G.players[p].hand.indexOf(c);
    if (handIdx >= 0) { this.G.players[p].hand.splice(handIdx, 1); this.G.players[p].grave.push(c); }
    this.G.lastAction = 'P' + (p + 1) + ': ' + cardName + 'を発動';
    this.log('P' + (p + 1) + ':' + cardName + '発動');
    this.toast(cardName + ' 発動', 'effect', c.id);
    this._pushSupportEffect(c, cardName, p);
  }

  // ======== サポート効果（データ駆動）========
  _pushSupportEffect(c, cardName, p) {
    const self = this;
    const opp = p === 0 ? 1 : 0;
    const handler = SUPPORT_EFFECTS[c.id];
    if (handler) {
      handler.call(this, c, cardName, p, opp);
    } else {
      this.broadcastState();
    }
  }

  // ======== チェーンシステム ========
  _kawausoOnField(p) { return this.G.players[p].field.filter(f => f.type === 'creature' && (f.id === 'kawauso' || f.id === 'token_kawauso')); }

  _canChainRespond(o) {
    if (this._noChain) return false; // メンバーシップ限定コンテンツで使ったカードには、誰も割り込めない(打ち消し・割り込みサポート・起動能力の全部)
    let hasSup = this.G.players[o].hand.some(c => c.type === 'support' && c.speed === 'instant'
      && (this.avMana(o) >= c.cost || (c.id === 'makkinii' && this.canPlay(c, o)))
      && !(c.abilities.includes('sacrifice_kawauso') && this._kawausoOnField(o).length === 0)
      && !(c.abilities.includes('counterspell') && !this.G.effectStack.some(e => !e.cancelled)));
    let savedDepth = this.G.chainDepth;
    this.G.chainDepth = Math.max(this.G.chainDepth, 1);
    let hasAb = this.G.players[o].field.some(c => this.getActivatable(c, o).some(a => this.avMana(o) >= this.abilityManaCost(a.id)));
    this.G.chainDepth = savedDepth;
    return hasSup || hasAb;
  }

  _getChainOptions(o) {
    let supports = this.G.players[o].hand.map((c, i) => ({ card: c, idx: i }))
      .filter(x => x.card.type === 'support' && x.card.speed === 'instant'
        && (this.avMana(o) >= x.card.cost || (x.card.id === 'makkinii' && this.canPlay(x.card, o)))
        && !(x.card.abilities.includes('counterspell') && !this.G.effectStack.some(e => !e.cancelled))
        && !(x.card.abilities.includes('grave_play') && this._legalGraveCreatureCandidates(o).length === 0) // 出せるキャラがいない動画復元は割り込みの候補に出さない
        && !(x.card.abilities.includes('sacrifice_kawauso') && this._kawausoOnField(o).length === 0)); // かわうそがいない時のかわいそも出さない
    let abilities = [];
    this.G.players[o].field.forEach((c, i) => {
      this.getActivatable(c, o).forEach(a => { if (this.avMana(o) >= this.abilityManaCost(a.id)) abilities.push({ fi: i, cardName: c.name, ability: a, cardId: c.id }); });
    });
    return { supports: supports.map(s => ({ idx: s.idx, name: s.card.name, cost: s.card.cost, id: s.card.id })), abilities };
  }

  // チェーン応答で出せるのは「割り込みのサポートで、コストが払える手札」だけ(相手ターン中に通常サポートを出す抜け道を塞ぐ)
  _validChainSupport(o, idx) {
    const h = this.G.players[o].hand[idx];
    return !!(h && h.type === 'support' && h.speed === 'instant' && this.canPlay(h, o));
  }
  offerChain(trigger, responder) {
    this.G.chainContext = null;
    let o = (responder !== undefined) ? responder : this.opp();
    if (!this._canChainRespond(o) || this.G.chainDepth >= 3) { this.resolveStack(); return; }
    this.G.chainDepth++;
    this.G.chainResponder = o;
    let opts = this._getChainOptions(o);
    this.prompt(o, 'chain', {
      lastAction: this.G.lastAction,
      stack: this.G.effectStack.map(e => ({ description: e.description, player: e.player, cancelled: !!e.cancelled, cardId: e.cardId })),
      supports: opts.supports, abilities: opts.abilities, chainDepth: this.G.chainDepth
    });
  }

  _combatChainCallback() {
    return this.G.chainContext === 'block' ? '_resolveCombatDamage' : 'showBlockPrompt';
  }

  offerChainAttack(responder) {
    let o = (responder !== undefined) ? responder : this.opp();
    this.G.chainResponder = o;
    if (!this._canChainRespond(o) || this.G.chainDepth >= 3) { this.resolveStack(this._combatChainCallback()); return; }
    this.G.chainDepth++;
    let atkNames = this.G.attackers.map(u => { let c = this._attackerCard(u); return c ? c.name : '?'; }).join(', ');
    let opts = this._getChainOptions(o);
    let blockInfo = null;
    if (this.G.blockAssignments && Object.keys(this.G.blockAssignments).length >= 0 && this.G.chainContext === 'block') {
      const _mf = this.G.players[this.me()].field, _df = this.G.players[this.opp()].field;
      blockInfo = this.G.attackers.map(u => {
        let atk = this._attackerCard(u);
        let blk = this._blockerCardFor(u);
        return { attacker: atk ? atk.name : '?', blocker: blk ? blk.name : null, blocked: !!blk, atkIdx: atk ? _mf.indexOf(atk) : -1, blkIdx: blk ? _df.indexOf(blk) : -1 };
      });
    }
    this.prompt(o, 'chain_attack', {
      attackers: atkNames, lastAction: this.G.lastAction, blockInfo,
      stack: this.G.effectStack.map(e => ({ description: e.description, player: e.player, cancelled: !!e.cancelled, cardId: e.cardId })),
      supports: opts.supports, abilities: opts.abilities, chainDepth: this.G.chainDepth
    });
  }

  passChain() {
    this.G.chainDepth = 0; this.G.chainContext = null;
    this.resolveStack();
  }

  passChainAttack() {
    let cb = this._combatChainCallback();
    this.G.chainDepth = 0; this.G.chainContext = null;
    this.resolveStack(cb);
  }

  // ======== スタック解決（統合版）========
  resolveStack(thenCallback) {
    let wasAttack = this.G.chainContext === 'attack';
    let wasBlock = this.G.chainContext === 'block';
    if (wasAttack || wasBlock) this.G.chainContext = null;
    let afterFunc = thenCallback || (wasAttack ? 'showBlockPrompt' : (wasBlock ? '_resolveCombatDamage' : null));
    console.log('[resolveStack] wasAttack=' + wasAttack + ' afterFunc=' + afterFunc + ' stackLen=' + this.G.effectStack.length);

    if (this.G.effectStack.length === 0) {
      this.G.chainDepth = 0;
      this._afterSweepAction = afterFunc || null;
      if (this.sweepDeadCreatures()) { console.log('[resolveStack] sweep interrupted (empty stack)'); return; }
      this._afterSweepAction = null;
      if (afterFunc) { console.log('[resolveStack] calling ' + afterFunc); this[afterFunc](); } else { this.broadcastState(); }
      return;
    }
    this._resolveQueue = this.G.effectStack.slice().reverse();
    this.G.effectStack = [];
    this.G.chainDepth = 0;
    this._resolveAfterFunc = afterFunc;
    this._resolveNextEffect();
  }

  _resolveNextEffect() {
    if (this._gameOver) return;
    if (this._resolveQueue.length === 0) {
      this._finishResolve();
      return;
    }
    let eff = this._resolveQueue.shift();
    console.log('[resolveNext] resolving: ' + eff.description + ' cancelled=' + !!eff.cancelled);
    let cardId = eff.cardId || this._guessCardId(eff.description);
    if (eff.cancelled) {
      if (eff.onCancel) eff.onCancel();
      this.emit('resolveResults', { results: [{ type: 'cancel', desc: eff.description }] });
      return;
    }
    this._pendingResults = [];
    eff.resolve();
    let sub = this._pendingResults;
    this._pendingResults = null;
    let result = { type: 'effect', cardId, desc: eff.description, sub: sub, isSummon: eff.isSummon || false, isActivated: eff.isActivated || false, abilityId: eff.abilityId || null };
    if (this.pendingPrompt[0] || this.pendingPrompt[1]) {
      this._resolveQueue.unshift({ _prebuilt: true, result });
      return;
    }
    this.emit('resolveResults', { results: [result] });
  }

  _continueAfterPick() {
    if (this._gameOver) return;
    // 直前の処理が新たなプロンプト(シャッフル確認/対象選択など)を出していたら、ここでは進めない。
    // 進めると同じプレイヤーへ次のプロンプトが被さって上書き・二重進行になる。再開は応答側(returnToChain)が行う
    if (this.pendingPrompt[0] || this.pendingPrompt[1]) return;
    if (!this._resolveQueue) { this.broadcastState(); return; }
    if (this._resolveQueue.length === 0) {
      this._finishResolve();
    } else {
      let next = this._resolveQueue[0];
      if (next._prebuilt) {
        this._resolveQueue.shift();
        this.emit('resolveResults', { results: [next.result] });
      } else {
        this._resolveNextEffect();
      }
    }
  }

  _finishResolve() {
    if (this._gameOver) return;
    let afterFunc = this._resolveAfterFunc;
    this._resolveAfterFunc = null;
    this._resolveQueue = null;
    this._afterSweepAction = afterFunc || null;
    console.log('[finishResolve] pre-sweep afterFunc=' + afterFunc);
    if (this.sweepDeadCreatures()) {
      console.log('[finishResolve] sweep interrupted');
      this.checkWin(); return;
    }
    if (!this.pendingPrompt[0] && !this.pendingPrompt[1]) {
      this._afterSweepAction = null;
      if (afterFunc) { this[afterFunc](); } else { this.broadcastState(); }
    }
    this.checkWin();
    this._flushDeferredEndTurn();
  }

  // ======== 戦闘 ========
  startCombat(playerIdx) {
    this._clearNoChainIfIdle();
    if (playerIdx !== this.me() || this.G.phase !== 'main') return;
    if (this._busy() || this.pendingPrompt[0] || this.pendingPrompt[1] || this.G.chainDepth > 0 || this.G.effectStack.length > 0) return;
    if (this.G.chainDepth > 0 || this.G.effectStack.length > 0) return;
    if (this.pendingPrompt[0] || this.pendingPrompt[1]) return;
    this.G.phase = 'attack'; this.G.attackers = []; this.G.blockAssignments = {}; this._blocksDeclared = false;
    this.log('戦闘開始:攻撃者選択');
    this.broadcastState();
  }

  toggleAttacker(playerIdx, fi) {
    if (playerIdx !== this.me() || this.G.phase !== 'attack') return;
    let c = this.G.players[playerIdx].field[fi];
    if (!c || c.type !== 'creature' || c.tapped) return;
    if (c.summonSick && !c.abilities.includes('haste')) return;
    if (c.abilities.includes('cannot_attack')) return;
    let ai = this.G.attackers.indexOf(c.uid);
    if (ai >= 0) this.G.attackers.splice(ai, 1); else this.G.attackers.push(c.uid);
    this.broadcastState();
  }

  cancelAttack(playerIdx) {
    if (playerIdx !== this.me() || this.G.phase !== 'attack') return;
    this.G.phase = 'main'; this.G.attackers = [];
    this.log('攻撃キャンセル');
    this.broadcastState();
  }

  confirmAttack(playerIdx) {
    this._clearNoChainIfIdle();
    if (playerIdx !== this.me()) return;
    if (this.G.phase !== 'attack') return; // ブロック選択待ち中の再送で攻撃時強化が重複加算されるのを防ぐ
    if (this.G.chainDepth > 0 || this.G.effectStack.length > 0) return;
    if (this.pendingPrompt[0] || this.pendingPrompt[1] || this._busy()) return;
    this.G.attackers = this.G.attackers.filter(u => this._attackerCard(u));
    if (this.G.attackers.length === 0) { this.G.phase = 'main'; this.broadcastState(); return; }
    const atkCards = this.G.attackers.map(u => this._attackerCard(u));
    atkCards.forEach(c => {
      if (!c.abilities.includes('vigilance')) c.tapped = true;
      // 「他の悪」は実体で比べる(自分自身を数えない)
      if (c.abilities.includes('attack_evil_buff') && this.G.players[this.me()].field.some(o => o !== c && o.subtype && o.subtype.includes('悪'))) c.tempBuff.power += 100;
      if (c.abilities.includes('attack_power_buff')) c.tempBuff.power += 200;
    });
    let atkNames = atkCards.map(c => c.name).join('、');
    this.G.lastAction = 'P' + (this.me() + 1) + ': ' + atkNames + 'で攻撃';
    this.G.phase = 'block';
    this.log('攻撃確定→ブロック選択');
    this.G.chainDepth = 0; this.G.chainContext = 'attack';
    this.offerChainAttack();
  }

  showBlockPrompt() {
    let blocker = this.opp();
    let blockerCards = this.G.players[blocker].field.filter(c => c.type === 'creature' && !c.tapped && !c.abilities.includes('cannot_block'));
    // 戦闘中に破壊された投稿キャラを除外
    this.G.attackers = this.G.attackers.filter(u => this._attackerCard(u));
    if (this.G.attackers.length === 0) { this.G.phase = 'main2'; this.broadcastState(); return; }
    const myField = this.G.players[this.me()].field;
    // idx は攻撃側の「場全体の番号」(応答 assignments のキーになる)。blockers の idx は「アンタップのキャラだけに絞った一覧の中の番号」で意味が違う
    let attackerInfo = this.G.attackers.map(u => {
      let c = this._attackerCard(u);
      return { name: c.name, power: this.getP(c, this.me()), toughness: this.getT(c, this.me()), flying: c.abilities.includes('flying'), idx: myField.indexOf(c) };
    });
    this.prompt(blocker, 'block', {
      attackers: attackerInfo,
      blockers: blockerCards.map((c, i) => ({ name: c.name, power: this.getP(c, blocker), toughness: this.getT(c, blocker), flying: c.abilities.includes('flying'), idx: i }))
    });
  }

  resolveBlocks(playerIdx, assignments) {
    let def = this.opp();
    let defField = this.G.players[def].field.filter(c => c.type === 'creature' && !c.tapped && !c.abilities.includes('cannot_block')); // showBlockPrompt と同じ絞り方(番号を揃える)
    this.G.blockAssignments = {};
    let hasBlock = false;
    const myField = this.G.players[this.me()].field;
    this.G.attackers.forEach(u => {
      let atk = this._attackerCard(u);
      if (!atk) return;
      let bi = assignments[myField.indexOf(atk)]; // キー=攻撃側の場全体の番号 / 値=絞った一覧(defField)の中の番号
      if (bi !== undefined && bi >= 0 && defField[bi] && !(atk.abilities.includes('flying') && !defField[bi].abilities.includes('flying'))) {
        this.G.blockAssignments[u] = defField[bi].uid;
        this.log(defField[bi].name + ' → ' + atk.name + ' をブロック宣言');
        this.toast(defField[bi].name + ' → ' + atk.name + ' ブロック宣言', 'effect');
        hasBlock = true;
      }
    });
    if (!hasBlock) {
      this.log('ブロックなし');
      this.toast('ブロックなし', 'info');
    }
    this.G.lastAction = 'P' + (def + 1) + ': ブロック' + (hasBlock ? '宣言' : 'パス');
    this._blocksDeclared = true;
    this.G.chainContext = 'block';
    this.offerChainAttack(this.me());
  }

  _resolveCombatDamage() {
    let def = this.opp();
    let combatResults = [];
    let totalDirectDamage = 0;
    const heroHurt = [0, 0]; // 席ごとの「主人公が戦闘ダメージを受けた回数」(アトリア用)
    this.G.attackers.forEach(u => {
      let atk = this._attackerCard(u);
      if (!atk) return;
      let blk = this._blockerCardFor(u); // 場を離れたブロッカーは null(ブロックなし扱い)
      if (blk) {
        let hasBlockImmune = blk.abilities.includes('block_immune') || (blk.enchantments && blk.enchantments.some(e => e.id === 'ki_no_sei'));
        let atkP = this.getP(atk, this.me()), blkP = this.getP(blk, def);
        if (!hasBlockImmune) blk.damage = (blk.damage || 0) + Math.max(0, atkP);
        atk.damage = (atk.damage || 0) + Math.max(0, blkP);
        if (blkP > 0 && this.hasSubtype(atk, '主人公')) heroHurt[this.me()]++;
        if (atkP > 0 && !hasBlockImmune && this.hasSubtype(blk, '主人公')) heroHurt[def]++;
        this.log(atk.name + '(' + atkP + ') vs ' + blk.name + '(' + blkP + ')');
        combatResults.push({ type: 'combat', attackerPlayer: this.me(), attacker: atk.name, attackerId: atk.id, attackerArt: cardArt(atk), attackerArtStyle: atk.artStyle, blocker: blk.name, blockerId: blk.id, blockerArt: cardArt(blk), blockerArtStyle: blk.artStyle, atkP, blkP });
      } else {
        let dmg = Math.max(0, this.getP(atk, this.me()));
        totalDirectDamage += dmg;
        this.log(atk.name + '→P' + (def + 1) + 'に' + dmg + '点ダメージ');
        combatResults.push({ type: 'combat_direct', attackerPlayer: this.me(), attacker: atk.name, attackerId: atk.id, attackerArt: cardArt(atk), attackerArtStyle: atk.artStyle, damage: dmg });
      }
    });
    // アトリア: 自分の主人公が戦闘ダメージを受けるたび攻撃+100(永続)。この戦闘のダメージを全部計算した後に上げる(並び順で結果が変わらないように)
    for (let pi = 0; pi < 2; pi++) {
      if (!heroHurt[pi]) continue;
      this.G.players[pi].field.filter(f => f.abilities.includes('atria_joy')).forEach(f => {
        f.counters = f.counters || [];
        for (let i = 0; i < heroHurt[pi]; i++) f.counters.push({ power: 100, toughness: 0, source: 'atria_joy' });
        this.log(f.name + ':攻撃+' + heroHurt[pi] * 100);
      });
    }
    this._combatTotalDamage = totalDirectDamage;
    this._combatDefender = def;
    this.G.blockAssignments = {}; this._blocksDeclared = false;
    this.G.phase = 'main2'; this.G.attackers = [];
    this.G.chainContext = null; this.G.chainDepth = 0;
    if (combatResults.length > 0) {
      this._combatQueue = combatResults;
      this._sendNextCombat();
    } else {
      this.checkWin();
      this.broadcastState();
    }
  }

  _sendNextCombat() {
    if (this._gameOver) return;
    if (!this._combatQueue || this._combatQueue.length === 0) {
      this._combatQueue = null;
      if (this._combatTotalDamage > 0) {
        this.changeLife(this._combatDefender, -this._combatTotalDamage, '戦闘ダメージ');
        this.log('戦闘ダメージ合計:LP-' + this._combatTotalDamage + '→' + this.G.players[this._combatDefender].life);
        this._combatTotalDamage = 0;
      }
      this.checkWin();
      this.broadcastState();
      return;
    }
    let c = this._combatQueue.shift();
    this.emit('resolveResults', { results: [c] });
  }

  // ======== 戦闘参加の追跡(uid) ========
  // 以前は攻撃者を「場の番号」で持っていたため、戦闘中に場からカードが消えると番号がずれた
  // (ブロックした攻撃が直撃に化ける/攻撃していないカードが攻撃者になる)。uid で持てばずれない。
  // 見つからない uid は「場にいない」= 攻撃者なら攻撃なし、ブロッカーならブロックなし
  _attackerCard(uid) { return this.G.players[this.me()].field.find(c => c.uid === uid) || null; }
  _blockerCardFor(atkUid) {
    const b = this.G.blockAssignments && this.G.blockAssignments[atkUid];
    return b ? (this.G.players[this.opp()].field.find(c => c.uid === b) || null) : null;
  }
  // 攻撃中の対応関係(両プレイヤー共通の見え方): attackerSeat の場の番号 → ブロッカー(相手の場の番号)。
  // declared=false はまだブロック宣言前(blockerIdx は全部 null)。攻撃者がいない時は null
  _combatView() {
    const atks = this.G.attackers || [];
    if (!atks.length) return null;
    // 攻撃者選択〜ブロック解決の間だけ。攻撃者を選んだまま時間切れでターンが移ると attackers が残ることがあるので、フェーズでも絞る(Codex指摘)
    if (this.G.phase !== 'attack' && this.G.phase !== 'block' && this.G.chainContext !== 'block') return null;
    const cp = this.G.cp, defField = this.G.players[1 - cp].field, myField = this.G.players[cp].field;
    const list = [];
    atks.forEach(u => {
      const a = myField.findIndex(c => c.uid === u); if (a < 0) return;
      const bu = this.G.blockAssignments && this.G.blockAssignments[u];
      const b = bu ? defField.findIndex(c => c.uid === bu) : -1;
      list.push({ idx: a, blockerIdx: b >= 0 ? b : null });
    });
    return { attackerSeat: cp, declared: !!this._blocksDeclared, attackers: list };
  }
  _attackerIndices() {
    const f = this.G.players[this.G.cp].field;
    return (this.G.attackers || []).map(u => f.findIndex(c => c.uid === u)).filter(i => i >= 0);
  }
  // 場を離れたカードを戦闘から外す。破壊・手札戻しなど「場を離れる全経路」で呼ぶ。
  // その場の蘇生(寄生体・ミーコ・レナ)や、致死の印(_lethal)が付いただけの時は呼ばない(場にいる扱いのまま)
  _leaveCombat(uid) {
    if (!uid) return;
    if (this.G.attackers && this.G.attackers.length) this.G.attackers = this.G.attackers.filter(u => u !== uid);
    const ba = this.G.blockAssignments;
    if (ba) { for (const k of Object.keys(ba)) { if (k === uid || ba[k] === uid) delete ba[k]; } }
  }
  // カードが場を離れた時の共通の後処理(墓地・手札・山札・消滅のどこへ行く場合も)。戦闘から外し、カウンターを消す。
  // カウンターは「場にいる間だけ」。ターン開始(untapAll)とその場の蘇生(regen_confirm)では消さない
  _leaveField(c) {
    this._leaveCombat(c.uid);
    c.counters = [];
  }
  // 戦闘参加を別のカードへ引き継ぐ(ダイスケ誰その男の変身だけが使う。通常の離脱は _leaveField)
  _replaceInCombat(oldUid, nu) {
    if (this.G.attackers) this.G.attackers = this.G.attackers.map(u => (u === oldUid ? nu : u));
    const ba = this.G.blockAssignments;
    if (ba) {
      for (const k of Object.keys(ba)) { if (ba[k] === oldUid) ba[k] = nu; }
      if (ba[oldUid] !== undefined) { ba[nu] = ba[oldUid]; delete ba[oldUid]; }
    }
  }

  // HPが尽きている(致死ダメージ・破壊を受けて、片付け待ち)か。回復(komi・レイチェン)はこの状態のものを戻さない
  _isDying(c, pi) {
    return !!c._lethal || (c.damage || 0) >= this.getT(c, pi);
  }

  // ======== 投稿キャラ破壊 ========
  destroyCreature(c, pi) {
    c.damage = 99999;
  }

  // 蘇生確認を出さない破壊(確定除去・生贄)。how はログと表示の言い方('破壊' / '生贄')
  _executeDestroy(c, pi, how) {
    how = how || '破壊';
    let fi = this.G.players[pi].field.indexOf(c);
    if (fi < 0) return;
    // 付いていたエンチャントは墓地へ(トークンでも同じ。以前はトークンに付いたエンチャントが墓地へ行かずに消えていた)
    if (c.enchantments) {
      c.enchantments.forEach(e => { this.G.players[pi].grave.push(makeCard(CARD_DB.find(d => d.id === e.id) || e.src)); });
    }
    if (c.isToken) {
      this.G.players[pi].field.splice(fi, 1);
      this._leaveField(c);
      c.enchantments = [];
      this.log(c.name + '(トークン)' + how);
    } else {
      this.G.players[pi].field.splice(fi, 1);
      this._leaveField(c);
      this.stripEnchantState(c);
      c.enchantments = []; c.damage = 0; c._lethal = false; c.tempBuff = { power: 0, toughness: 0 }; c._regenRejected = null;
      this.G.players[pi].grave.push(c);
      this.log(c.name + how);
    }
    this.toast(c.name + ' ' + how, 'destroy');
  }

  // 聖剣の対象: 相手の場の13魔王・魔王・魔物(アルミホイル付きは除く)。pi は相手の席
  _holySwordTargets(p) {
    const o = 1 - p;
    return this.G.players[o].field.map((t, idx) => ({ t, idx })).filter(x => x.t.type === 'creature' && this._isMaouKin(x.t) && !x.t.enchantments?.some(e => e.id === 'alminium')).map(x => ({ id: x.t.id, name: x.t.name, idx: x.idx, pi: o }));
  }

  // アトリアの回復の対象: 傷ついた味方(自分も含む。アルミホイル付き・HPが尽きたものは除く)
  _atriaHealTargets(p) {
    return this.G.players[p].field.map((f, idx) => ({ f, idx })).filter(x => x.f.type === 'creature' && (x.f.damage || 0) > 0 && !this._isDying(x.f, p) && !x.f.enchantments?.some(e => e.id === 'alminium')).map(x => ({ id: x.f.id, name: x.f.name, idx: x.idx, uid: x.f.uid, damage: x.f.damage }));
  }

  // ======== 能力起動 ========
  activateAbility(fi, aid, p) {
    if (p === undefined) p = this.me();
    this._clearNoChainIfIdle();
    const inChainResponse = (this._chainRespondingSeat === p); // 本人宛ての chain/chain_attack 応答から呼ばれた時だけ true
    if (!inChainResponse) {
      // 通常起動: チェーン中・プロンプト中・解決待ち中は不可、自分のターンの人だけ
      if (this.G.chainDepth > 0 || this.G.effectStack.length > 0) return;
      if (this.pendingPrompt[0] || this.pendingPrompt[1]) return;
      if (this._busy()) return;
      if (p !== this.me()) return;
    }
    { const c0 = this.G.players[p].field[fi];
      // 配布済みのアプリは回数の上限を知らず、3回目のボタンも出る。黙って無視せず、一言返す(割り込みの候補には元から出ない)
      if (c0 && aid === 'create_token_jk' && !inChainResponse && c0.abilities.includes('create_token_jk') && this._onceUsed(c0, 'create_token_jk')) { this.toast(c0.name + ' のトークン生成は2回まで(自分のターンの開始で戻る)', 'info'); return; }
      if (c0 && aid === 'activated_zeratine_eat' && !inChainResponse && c0.abilities.includes('activated_zeratine_eat') && this._onceUsed(c0, 'activated_zeratine_eat')) { this.toast(c0.name + ' の捕食は1回まで(自分のターンの開始で戻る)', 'info'); return; }
      if (!c0 || !this.getActivatable(c0, p).some(a => a.id === aid)) return; } // そのクリーチャーが持つ能力だけ
    const self = this;
    const opp = p === 0 ? 1 : 0;

    if (aid === 'activated_izuna') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.avMana(p) < 2) return;
      let targets = this.G.players[opp].field.map((t, i) => ({ id: t.id, name: t.name, idx: i, hp: this.getT(t, opp), damage: t.damage || 0 })).filter(t => !this.G.players[opp].field[t.idx].enchantments?.some(e => e.id === 'alminium'));
      this.prompt(p, 'target_damage', { source: c.name, sourceId: c.id, fi, damage: 200, targets, noTap: false, cost: 2 });
      return;
    }
    if (aid === 'activated_maoria') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.avMana(p) < 3) return;
      let dmg = this.getP(c, p) + 300;
      let targets = this.G.players[opp].field.map((t, i) => ({ id: t.id, name: t.name, idx: i, hp: this.getT(t, opp), damage: t.damage || 0 })).filter(t => !this.G.players[opp].field[t.idx].enchantments?.some(e => e.id === 'alminium'));
      this.prompt(p, 'target_damage', { source: c.name, sourceId: c.id, fi, damage: dmg, targets, noTap: false, cost: 3 });
      return;
    }
    if (aid === 'activated_asaki') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped) return;
      c.tapped = true;
      let self = this, pp = p, oo = opp;
      this.G.effectStack.push({
        player: pp, cardId: 'asaki', description: 'アサキ → 相手の手札を確認', isActivated: true,
        resolve() {
          let handNames = self.G.players[oo].hand.map(h => h.name);
          self.log('アサキ:相手の手札確認(' + handNames.length + '枚)');
          self.toast('アサキ → 手札確認(' + handNames.length + '枚)', 'effect', 'asaki');
          self.emit('peekHand', { player: pp, cards: handNames });
          return 'アサキ: 相手の手札を確認';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
    if (aid === 'activated_azusa') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.avMana(p) < 2) return;
      this.tapMana(2, p); c.tapped = true;
      let self = this, pp = p, oo = opp;
      this.G.effectStack.push({
        player: pp, cardId: 'azusa', description: 'アズサ → 相手の手札からランダム1枚捨て', isActivated: true,
        resolve() {
          let oppHand = self.G.players[oo].hand;
          if (oppHand.length > 0) {
            let ri = Math.floor(Math.random() * oppHand.length);
            let discarded = oppHand.splice(ri, 1)[0];
            self.G.players[oo].grave.push(discarded);
            self.log('アズサ:相手の' + discarded.name + 'を捨てさせた');
            self.toast('アズサ → ' + discarded.name + ' ハンデス', 'destroy', 'azusa');
          } else { self.log('アズサ:相手の手札なし'); }
          return 'アズサ: ランダムハンデス';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
    if (aid === 'activated_reichen_heal') {
      let c = this.G.players[p].field[fi];
      if (!c || this.avMana(p) < 1) return;
      this.tapMana(1, p);
      let targets = this.G.players[p].field.map((f, i) => ({ f, i })).filter(x => x.f.type === 'creature' && x.f.damage > 0 && !x.f.enchantments?.some(e => e.id === 'alminium')).map(x => ({ name: x.f.name, idx: x.i }));
      if (targets.length === 0) { this.log('レイチェン:回復対象なし'); if (this.G.chainDepth > 0) this.returnToChain(p); else this.broadcastState(); return; }
      this.prompt(p, 'reichen_heal_target', { targets });
      return;
    }
    // アトリアの回復。応援は対象を選んだ時に払う(atria_heal_target)。「やめる」なら何も払わない
    if (aid === 'activated_atria_heal') {
      let c = this.G.players[p].field[fi];
      let targets = this._atriaHealTargets(p);
      if (!c || this.avMana(p) < 1 || targets.length === 0) { this.returnToChain(p); return; }
      this.prompt(p, 'atria_heal_target', { srcUid: c.uid, targets });
      return;
    }
    if (aid === 'activated_reichen_dmg') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.avMana(p) < 4) return;
      let targets = this.G.players[opp].field.map((t, i) => ({ id: t.id, name: t.name, idx: i, hp: this.getT(t, opp), damage: t.damage || 0 })).filter(t => !this.G.players[opp].field[t.idx].enchantments?.some(e => e.id === 'alminium'));
      this.prompt(p, 'target_damage', { source: c.name, sourceId: c.id, fi, damage: 500, targets, noTap: false, cost: 4 });
      return;
    }
    if (aid === 'activated_sagi_counter') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.avMana(p) < 3 || this.G.players[p].hand.length === 0) {
        // 発動条件を満たさない場合もチェーンを進める（素のreturnだとチェーンが止まり固まる）
        if (this.G.chainDepth > 0) this.returnToChain(p); else this.broadcastState();
        return;
      }
      if (this.G.chainDepth <= 0 || !this.G.effectStack.some(e => !e.cancelled)) { this.log('サギ:打ち消す対象なし'); this.returnToChain(p); return; }
      c.tapped = true;
      this.tapMana(3, p);
      let hand = this.G.players[p].hand;
      let discIdx = Math.floor(Math.random() * hand.length);
      let discarded = hand.splice(discIdx, 1)[0];
      this.G.players[p].grave.push(discarded);
      this.log('サギ:打ち消しコストで ' + discarded.name + ' を手札から捨てた');
      this.toast('サギ → ' + discarded.name + ' 手札破棄', 'destroy');
      let targets = this.G.effectStack.map((e, i) => ({ e, i })).filter(x => !x.e.cancelled);
      this.prompt(p, 'counterspell_target', { source: 'サギ', sourceId: 'sagi', isActivated: true, targets: targets.map(x => ({ idx: x.i, description: x.e.description, player: x.e.player })) });
      return;
    }
    if (aid === 'activated_sagi_recover') {
      let c = this.G.players[p].field[fi];
      if (!c || this.avMana(p) < 4) return;
      this.tapMana(4, p);
      let grave = this.G.players[p].grave;
      if (grave.length === 0) { this.log('サギ:ゴミ箱にカードなし'); if (this.G.chainDepth > 0) this.returnToChain(p); else this.broadcastState(); return; }
      let cards = grave.map((g, i) => ({ name: g.name, cost: g.cost, idx: i }));
      this.prompt(p, 'sagi_recover_pick', { cards });
      return;
    }
    if (aid === 'activated_kanaria_mana') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.avMana(p) < 3) return;
      c.tapped = true;
      this.tapMana(3, p);
      let cUid = c.uid;
      this.G.effectStack.push({
        player: p, cardId: 'kanaria', description: 'カナリア → デッキトップを視聴者に追加', isActivated: true,
        resolve() {
          let deck = self.G.players[p].deck;
          if (deck.length === 0) { self.log('カナリア:デッキなし'); return 'カナリア: デッキなし'; }
          let card = deck.pop();
          card.manaTapped = false;
          self.G.players[p].mana.push(card);
          self.log('カナリア:' + card.name + 'を視聴者に追加');
          self.toast('カナリア → ' + card.name + ' を視聴者に', 'effect', 'kanaria');
          return 'カナリア: ' + card.name + ' → 視聴者';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
    if (aid === 'activated_dansou_buff') {
      let c = this.G.players[p].field[fi];
      if (!c || this.avMana(p) < 3) return;
      this.tapMana(3, p);
      let self = this, pp = p, cUid = c.uid;
      this.G.effectStack.push({
        player: pp, cardId: 'dansou', description: '男装系ヒロイン → 攻撃+200', isActivated: true,
        resolve() {
          let t = self.G.players[pp].field.find(f => f.uid === cUid);
          if (t) { t.tempBuff.power += 200; self.log('男装系ヒロイン:攻撃+200'); self.toast('男装系ヒロイン → 攻撃+200', 'effect', 'dansou'); }
          else { self.log('男装系ヒロイン:対象消滅'); }
          return '男装系ヒロイン: 攻撃+200';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
    if (aid === 'activated_lucia_dragon') {
      let c = this.G.players[p].field[fi];
      // 2026-10-04 オーナー変更: 竜化は応援5→3(全体200の方は5のまま)。重ねがけ防止で1ターンに1度
      if (!c || this.avMana(p) < 3 || this._onceUsed(c, 'activated_lucia_dragon')) { if (this.G.chainDepth > 0) this.returnToChain(p); else this.broadcastState(); return; }
      this.tapMana(3, p);
      this._markOnce(c, 'activated_lucia_dragon');
      let cUid = c.uid;
      this.G.effectStack.push({
        player: p, cardId: 'lucia', description: 'ルシア → 竜化 +300/+300 飛行', isActivated: true,
        resolve() {
          let t = self.G.players[p].field.find(f => f.uid === cUid);
          if (t) {
            t.tempBuff.power += 300; t.tempBuff.toughness += 300;
            if (!t.abilities.includes('flying')) { t.abilities.push('flying'); t._tempFlying = true; }
            self.log('ルシア:竜化 +300/+300 飛行');
            self.toast('ルシア → 竜化', 'effect', 'lucia');
          } else { self.log('ルシア:対象消滅'); }
          return 'ルシア: 竜化 +300/+300 飛行';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
    if (aid === 'activated_maoria_flying') {
      let c = this.G.players[p].field[fi];
      if (!c || this.avMana(p) < 4) return;
      this.tapMana(4, p);
      let cUid = c.uid;
      this.G.effectStack.push({
        player: p, cardId: 'maoria', description: 'マオリア → 飛行', isActivated: true,
        resolve() {
          let t = self.G.players[p].field.find(f => f.uid === cUid);
          if (t) {
            if (!t.abilities.includes('flying')) { t.abilities.push('flying'); t._tempFlying = true; }
            self.log('マオリア:飛行');
            self.toast('マオリア → 飛行', 'effect', 'maoria');
          } else { self.log('マオリア:対象消滅'); }
          return 'マオリア: 飛行';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
    if (aid === 'activated_lucia_breath') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.avMana(p) < 5) return;
      c.tapped = true;
      this.tapMana(5, p);
      let cUid = c.uid;
      this.G.effectStack.push({
        player: p, cardId: 'lucia', description: 'ルシア → 全体200ダメージ', isActivated: true,
        resolve() {
          let src = self.G.players[p].field.find(f => f.uid === cUid);
          for (let ti = 0; ti < 2; ti++) {
            self.G.players[ti].field.forEach(f => {
              if (f.type === 'creature' && f !== src) {
                f.damage = (f.damage || 0) + 200;
                self.log('ルシアブレス:' + f.name + 'に200ダメージ');
              }
            });
          }
          self.toast('ルシア → 全体200ダメージ', 'destroy', 'lucia');
          self.sweepDeadCreatures();
          return 'ルシア: 全体200ダメージ';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
    if (aid === 'shinigami_destroy') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.G.players[p].life < 300) { if (this.G.chainDepth > 0) this.returnToChain(p); else this.broadcastState(); return; }
      c.tapped = true;
      this.changeLife(p, -300, '死神少女');
      this.log('死神少女:LP-300→' + this.G.players[p].life);
      if (this.checkWin()) return;
      let targets = [];
      for (let ti = 0; ti < 2; ti++) {
        this.G.players[ti].field.forEach((t, idx) => {
          if (t.type === 'creature' && t !== c && !t.enchantments?.some(e => e.id === 'alminium')) targets.push({ id: t.id, name: t.name, idx, pi: ti });
        });
      }
      if (targets.length === 0) { this.log('対象なし'); this.returnToChain(p); return; }
      this.prompt(p, 'shinigami_destroy_target', { fi, targets });
      return;
    }
    if (aid === 'shinigami_discard') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.G.players[p].life < 200) { if (this.G.chainDepth > 0) this.returnToChain(p); else this.broadcastState(); return; }
      c.tapped = true;
      this.changeLife(p, -200, '死神少女');
      this.log('死神少女:LP-200→' + this.G.players[p].life);
      if (this.checkWin()) return;
      let self = this, pp = p, oo = opp;
      this.G.effectStack.push({
        player: pp, cardId: 'shinigami', description: '死神少女 → 相手の手札からランダム1枚捨て', isActivated: true,
        resolve() {
          if (self.G.players[oo].hand.length > 0) {
            let ri = Math.floor(Math.random() * self.G.players[oo].hand.length);
            let dc = self.G.players[oo].hand.splice(ri, 1)[0];
            self.G.players[oo].grave.push(dc);
            self.log('死神少女:P' + (oo + 1) + 'の' + dc.name + '捨て');
            self.toast('死神少女 → ' + dc.name + ' ハンデス', 'destroy', 'shinigami');
          } else { self.log('相手手札なし'); }
          return '死神少女: ランダムハンデス';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
    if (aid === 'shinigami_counter') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.G.players[p].life < 500) { if (this.G.chainDepth > 0) this.returnToChain(p); else this.broadcastState(); return; }
      if (this.G.chainDepth <= 0 || !this.G.effectStack.some(e => !e.cancelled)) { this.log('打ち消す対象なし'); this.returnToChain(p); return; }
      c.tapped = true;
      this.changeLife(p, -500, '死神少女');
      this.log('死神少女:LP-500→' + this.G.players[p].life);
      if (this.checkWin()) return;
      let targets = this.G.effectStack.map((e, i) => ({ e, i })).filter(x => !x.e.cancelled);
      this.prompt(p, 'counterspell_target', { source: '死神少女', sourceId: 'shinigami', isActivated: true, targets: targets.map(x => ({ idx: x.i, description: x.e.description, player: x.e.player })) });
      return;
    }
    // ---- 店主 リード: 【応援3】+T 山札からキャラをランダムに1枚手札に ----
    if (aid === 'activated_lead_search') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.avMana(p) < 3) { if (this.G.chainDepth > 0) this.returnToChain(p); else this.broadcastState(); return; }
      c.tapped = true;
      this.tapMana(3, p);
      this.G.effectStack.push({
        player: p, cardId: 'lead', description: 'リード → 山札からキャラを1枚手札に', isActivated: true,
        resolve() {
          const deck = self.G.players[p].deck;
          const idxs = [];
          deck.forEach((d, i) => { if (d.type === 'creature') idxs.push(i); });
          if (idxs.length === 0) { self.log('リード:山札にキャラなし'); return 'リード: 対象なし'; }
          const found = deck.splice(idxs[Math.floor(Math.random() * idxs.length)], 1)[0];
          self.G.players[p].hand.push(found);
          // 取ったカードの名前はログ・表示に出さない(ログは両プレイヤーに配信される。相手に手札が漏れる)
          self.log('リード:キャラを1枚手札に加えた');
          self.toast('リード → キャラを1枚手札に', 'effect', 'lead');
          return 'リード: キャラを1枚手札に';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
    // ---- 大食冠 ゼラチネ: 分裂。自身の生贄は「宣言時に払うコスト」 ----
    // 解決時に生贄にすると、応援もタップも要らないので同じゼラチネで2回宣言できてしまう。宣言時に場から除けば起きない。
    // 体数は宣言時の残りHP(カウンター・エンチャント・一時強化込み)で確定。打ち消されたら何も出ず、生贄は戻らない
    // コストは「応援3＋タップ＋自身の生贄」(2026-10-04 オーナー変更で応援3を追加)。タップ済み(攻撃した後・捕食した後)のゼラチネは分裂できない
    if (aid === 'activated_zeratine_split') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.avMana(p) < 3) { if (this.G.chainDepth > 0) this.returnToChain(p); else this.broadcastState(); return; }
      c.tapped = true;
      this.tapMana(3, p);
      const remain = this.getT(c, p) - (c.damage || 0);
      const n = remain >= 1000 ? 10 : Math.max(0, Math.floor(remain / 100));
      this.G.lastAction = 'P' + (p + 1) + ': ゼラチネ 分裂(' + n + '体)';
      this.log('ゼラチネ:分裂を宣言(残りHP' + remain + ' → ' + n + '体)');
      this._executeDestroy(c, p, '生贄'); // 蘇生確認なし。エンチャントは墓地へ、カウンターは消える、戦闘からも外れる
      this.G.effectStack.push({
        player: p, cardId: 'zeratine', abilityId: 'zeratine_split', description: 'ゼラチネ → 分裂(ゼラチネ子供 ' + n + '体)', isActivated: true,
        resolve() {
          for (let i = 0; i < n; i++) {
            let tk = makeCard(TOKEN_ZERATINE_CHILD); tk.summonSick = true;
            self.G.players[p].field.push(tk);
          }
          self.log('ゼラチネ:ゼラチネ子供 ' + n + '体');
          self.toast('ゼラチネ子供(100/100) ' + n + '体', 'summon', 'zeratine');
          return 'ゼラチネ: ゼラチネ子供 ' + n + '体';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
    // ---- 大食冠 ゼラチネ: 捕食。対象を選ばせる(生贄は回答時に払う: PROMPT_HANDLERS.zeratine_eat_target)。2026-11-29: タップは不要 ----
    if (aid === 'activated_zeratine_eat') {
      let c = this.G.players[p].field[fi];
      if (!c || this._onceUsed(c, 'activated_zeratine_eat')) { if (this.G.chainDepth > 0) this.returnToChain(p); else this.broadcastState(); return; }
      // 生贄はコストで、効果の対象ではない。アルミホイル(効果の対象にならない)が付いていても選べる
      let targets = this.G.players[p].field.map((t, i) => ({ id: t.id, name: t.name, idx: i, power: t.power || 0, toughness: t.toughness || 0 })).filter(t => this.G.players[p].field[t.idx] !== c && this.G.players[p].field[t.idx].type === 'creature');
      if (targets.length === 0) { this.log('ゼラチネ:捕食できる味方がいない'); if (this.G.chainDepth > 0) this.returnToChain(p); else this.broadcastState(); return; }
      this.prompt(p, 'zeratine_eat_target', { srcUid: c.uid, targets });
      return;
    }
    // キャプテン・ジョー: サメ魔物トークン(タップ不要)
    if (aid === 'activated_joe_shark') {
      if (this.avMana(p) < 2) { this.returnToChain(p); return; }
      this.tapMana(2, p);
      let self = this, pp = p;
      this.G.effectStack.push({
        player: pp, cardId: 'captain_joe', abilityId: 'joe_shark', description: 'キャプテン・ジョー → サメ魔物トークン(100/100)投稿', isActivated: true,
        resolve() {
          let tk = makeCard(TOKEN_SHARK); tk.summonSick = true;
          self.G.players[pp].field.push(tk);
          self.log('キャプテン・ジョー:サメ魔物トークン投稿');
          self.toast('サメ魔物トークン(100/100) 投稿', 'summon', 'captain_joe');
          return 'キャプテン・ジョー: サメ魔物トークン投稿';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
    // キャプテン・ジョー: 自分以外の自分の13魔王・魔王・魔物 +100/+100(ターン終了まで。タップ不要)。対象は解決時の場で決める
    if (aid === 'activated_joe_buff') {
      let c = this.G.players[p].field[fi];
      if (!c || this.avMana(p) < 2) { this.returnToChain(p); return; }
      this.tapMana(2, p);
      let self = this, pp = p, jUid = c.uid;
      this.G.effectStack.push({
        player: pp, cardId: 'captain_joe', abilityId: 'joe_buff', description: 'キャプテン・ジョー → 自分の13魔王・魔王・魔物+100/+100', isActivated: true,
        resolve() {
          let n = 0;
          self.G.players[pp].field.forEach(f => { if (f.type === 'creature' && f.uid !== jUid && self._isMaouKin(f)) { f.tempBuff.power += 100; f.tempBuff.toughness += 100; n++; } });
          self.log('キャプテン・ジョー:' + n + '体+100/+100');
          self.toast('キャプテン・ジョー → ' + n + '体 +100/+100', 'effect', 'captain_joe');
          return 'キャプテン・ジョー: ' + n + '体+100/+100';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
    // 勇者の聖剣: 相手の13魔王・魔王・魔物を破壊(蘇生不可)。割り込み不可・打ち消し不可=スタックに積まず即時に解決。
    // 応援とタップは対象を選んだ時点で払う(選ばずに戻ったら払わない)
    if (aid === 'activated_holy_sword') {
      let c = this.G.players[p].field[fi];
      if (!c || c.tapped || this.avMana(p) < 3 || !this._holySwordActive(c)) { this.returnToChain(p); return; }
      let targets = this._holySwordTargets(p);
      if (targets.length === 0) { this.log('勇者の聖剣:対象なし'); this.toast('勇者の聖剣: 相手の場に13魔王・魔王・魔物がいません', 'info'); this.returnToChain(p); return; }
      this.prompt(p, 'holy_sword_target', { fi, srcUid: c.uid, targets });
      return;
    }
    if (aid === 'create_token_jk') {
      // 応援2・2回まで(2026-11-29 ケーさん決定。以前は応援3・回数無制限)。回数は持ち主の次の番の開始で戻る(ルシアの竜化と同じ印)。
      // つまり「自分の番＋相手の番で合計2回」。カードの文は「1ターンに2度」と書かず、この通りに書く(ケーさん指摘: 紛らわしい)
      let jk = this.G.players[p].field[fi];
      if (!jk || this.avMana(p) < 2 || this._onceUsed(jk, 'create_token_jk')) { this.returnToChain(p); return; }
      this.tapMana(2, p);
      this._markOnce(jk, 'create_token_jk');
      let self = this, pp = p;
      this.G.effectStack.push({
        player: pp, cardId: 'jk_a', description: '女子高生A → トークン(100/100)生成', isActivated: true,
        resolve() {
          let tk = makeCard(TOKEN_JK); tk.summonSick = true;
          self.G.players[pp].field.push(tk);
          self.log('女子高生トークン生成');
          self.toast('女子高生トークン(100/100) 生成', 'summon', 'jk_a');
          return '女子高生A: トークン生成';
        }
      });
      if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
      return;
    }
  }

  // ======== プロンプト応答（ハンドラマップ）========
  handlePromptResponse(playerIdx, response) {
    if (this._gameOver) return;
    let pending = this.pendingPrompt[playerIdx];
    if (!pending) return;
    this.pendingPrompt[playerIdx] = null;
    let handler = PROMPT_HANDLERS[pending.type];
    if (!response || typeof response !== 'object') response = {};
    // 例外が出た時に「処理がどこまで進んでいたか」を見分けるための控え(応援・手札・場・LP・積まれた効果の数)
    const snap = () => JSON.stringify([this.G.effectStack.length, this.G.players.map(P => [P.life, P.hand.length, P.field.length, P.grave.length, P.mana.filter(m => m.manaTapped).length, P.field.filter(f => f.tapped).length])]);
    const before = snap();
    try {
      if (handler) { handler.call(this, playerIdx, response, pending); }
      else { this.broadcastState(); }
    } catch (e) {
      // 応答の処理で例外が出た(想定外の形の入力など)。質問を消したまま進めると、誰にも質問が出ない状態で対戦が止まる。
      // 「まだ答えていない」状態に戻して質問を出し直す。正しく答えれば進み、答えなければ質問の時間切れ(再送→無回答で敗北)が効く
      console.error('[prompt-response] ' + pending.type + ' の処理で例外:', (e && e.stack) || e);
      // 同じ質問で3回続けて例外になったら、その席の負けで終わらせる(CPU席は自動で答え直すので、出し直しを無限に繰り返さないため。
      // 人間が壊れた応答を送り続ける場合も同じ扱い)
      // コストの支払いや効果の追加まで進んだ後の例外なら、同じ質問をもう一度答えさせない(二重に支払う・二重に積むことになる)。その席の負けで終わらせる
      let changed = true; try { changed = snap() !== before; } catch (e2) {}
      if (!this._gameOver && changed) { this.log('P' + (playerIdx + 1) + ' の応答の処理が途中で失敗したため終了'); this._terminate(playerIdx, 'prompt_timeout'); return; }
      pending._errors = (pending._errors || 0) + 1;
      if (!this._gameOver && pending._errors >= 3) { this.log('P' + (playerIdx + 1) + ' の応答を処理できなかったため終了'); this._terminate(playerIdx, 'prompt_timeout'); return; }
      if (!this._gameOver && !this.pendingPrompt[playerIdx]) {
        this.pendingPrompt[playerIdx] = pending;
        this.emit('prompt', { player: playerIdx, type: pending.type, data: pending.data });
      }
    }
  }

  // ======== いちこ解決 ========
  _resolveIchiko(p, mode) {
    const self = this;
    const opp = p === 0 ? 1 : 0;
    const desc = ['300点ダメージ', '自分LP500回復', '味方全体+200/+0', '相手全体-100/+0'][mode - 1];
    this.G.effectStack.push({
      player: p, cardId: 'ichiko', description: 'いちこ → ' + desc,
      resolve() {
        if (mode === 1) { self.changeLife(opp, -300, 'いちこ'); self.log('いちこ:P' + (opp + 1) + 'に300点'); return 'いちこ: 300点ダメージ'; }
        if (mode === 2) { self.changeLife(p, 500, 'いちこ'); self.log('いちこ:LP+500→' + self.G.players[p].life); return 'いちこ: LP+500回復'; }
        if (mode === 3) { self.G.players[p].field.forEach(f => { if (f.type === 'creature') f.tempBuff.power += 200; }); self.log('いちこ:味方+200/+0'); return 'いちこ: 味方全体+200/+0'; }
        if (mode === 4) { self.G.players[opp].field.forEach(f => { if (f.type === 'creature') f.tempBuff.power -= 100; }); self.log('いちこ:相手-100/+0'); return 'いちこ: 相手全体-100/+0'; }
      }
    });
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(p === 0 ? 1 : 0); } else { this.offerChain('play', p === 0 ? 1 : 0); }
  }

  // ======== クリエイター捨て ========
  startCreatorDiscard(c, idx, p) {
    this.G.waitingAction = { type: 'discard_creators', card: c, handIdx: idx, count: 2, selected: [], player: p };
    let creators = this.G.players[p].hand.filter((h, i) => i !== idx && h.subtype && h.subtype.some(s => ['クリエイター','管理者','ディレクター','ライター','イラストレーター','声優'].includes(s)));
    this.prompt(p, 'creator_discard', { cardName: c.name, idx, creators: creators.map((cr) => ({ name: cr.name, idx: this.G.players[p].hand.indexOf(cr) })) });
  }

  handleCreatorDiscard(playerIdx, selectedIndices) {
    let wa = this.G.waitingAction;
    if (!wa || wa.type !== 'discard_creators') return;
    if (playerIdx !== wa.player) return; // 相手の代替コスト選択を横取りさせない
    if (!Array.isArray(selectedIndices)) return;
    const CREATOR_TYPES = ['クリエイター','管理者','ディレクター','ライター','イラストレーター','声優'];
    const hand = this.G.players[wa.player].hand;
    selectedIndices = [...new Set(selectedIndices.filter(x => typeof x === 'number' || typeof x === 'string').map(x => parseInt(x)))].filter(si => Number.isInteger(si) && si >= 0 && si < hand.length && hand[si] !== wa.card && hand[si].subtype && hand[si].subtype.some(t => CREATOR_TYPES.includes(t)));
    if (selectedIndices.length < 2) return;
    selectedIndices = selectedIndices.slice(0, 2);
    this.pendingPrompt[playerIdx] = null;
    selectedIndices.sort((a, b) => b - a).forEach(si => {
      let dc = this.G.players[wa.player].hand.splice(si, 1)[0];
      this.G.players[wa.player].grave.push(dc);
    });
    let ci = this.G.players[wa.player].hand.indexOf(wa.card);
    let cardName = wa.card.name, pp = wa.player;
    if (ci >= 0) this.G.players[wa.player].grave.push(this.G.players[wa.player].hand.splice(ci, 1)[0]);
    this.G.lastAction = 'P' + (pp + 1) + ': ' + cardName + 'を発動（代替コスト）';
    this.log('P' + (pp + 1) + ':' + cardName + '発動(代替コスト)');
    this.toast(cardName + ' 発動(代替コスト)', 'effect', wa.card.id);
    this._pushSupportEffect(wa.card, cardName, pp);
    this.G.waitingAction = null;
  }

  // ======== ターン終了 ========
  endTurn(playerIdx) {
    this._clearNoChainIfIdle();
    if (playerIdx !== this.me()) return;
    if (this.G.chainDepth > 0 || this.G.effectStack.length > 0) return;
    if (this.pendingPrompt[0] || this.pendingPrompt[1]) return;
    if (this._busy()) { this._deferredEndTurn = playerIdx; return; } // 解決確認待ちの間は保留し、解決が終わってから実行(捨てるとAIや押した人の操作が消える)
    // 攻撃者を選んだまま(戦闘せずに)ターンを終えた時の残りを消す。残ると次の自分の番に「攻撃中」の印が出る(Codex指摘)
    this.G.attackers = []; this.G.blockAssignments = {}; this._blocksDeclared = false;
    // 寄生体ライフロス（魔物1体につきLP-1）
    let monsterCount = this.G.players[this.me()].field.filter(c => c.isToken && c.id === 'token_monster').length;
    if (monsterCount > 0) {
      this.changeLife(this.me(), -(monsterCount * 100), '寄生体');
      this.log('寄生体:魔物' + monsterCount + '体→LP-' + (monsterCount * 100) + '→' + this.G.players[this.me()].life);
      this.toast('寄生体:魔物' + monsterCount + '体 LP-' + (monsterCount * 100), 'info');
    }
    this.checkWin();
    if (this._gameOver) return;
    if (this.isPuzzle && playerIdx === 0) {
      this.emit('gameOver', { loser: 0, winner: 1 });
      this._gameOver = true;
      return;
    }
    this.G.cp = this.opp();
    if (this.G.cp === (this.G.firstPlayer || 0)) this.G.turn++; // 先行の番に戻ったらターン数を進める
    this.G.phase = 'start'; this.G.waitingAction = null;
    this.G.chainDepth = 0; this.G.chainContext = null; this.G.chainResponder = undefined;
    this.G.effectStack = [];
    this.pendingPrompt = [null, null];
    this.emit('turnScreen', { player: this.G.cp, turn: this.G.turn });
  }

  // ======== 解決結果確認 ========
  handleAckResolve(playerIdx) {
    if (this._gameOver) return;
    if (!this._awaitingAck) return; // 待機外(安全網で先に進んだ後に遅れて届いた等)のackは無視。記録が残るとAIが「確認待ち」と誤認して止まる
    if (!this.ackResolve) this.ackResolve = new Set();
    this.ackResolve.add(playerIdx);
    if (this.ackResolve.size >= 2) {
      this.ackResolve = null;
      this._awaitingAck = false;
      if (this._combatQueue) {
        this._sendNextCombat();
        return;
      }
      if (this._resolveQueue && this._resolveQueue.length > 0) {
        let next = this._resolveQueue[0];
        if (next._prebuilt) {
          this._resolveQueue.shift();
          this.emit('resolveResults', { results: [next.result] });
        } else {
          this._resolveNextEffect();
        }
        return;
      }
      if (this._resolveQueue) {
        this._finishResolve();
        return;
      }
      let action = this.pendingAfterResolve;
      this.pendingAfterResolve = null;
      if (action === 'showBlockModal') { this.showBlockPrompt(); }
      else if (action === '_resolveCombatDamage') { this._resolveCombatDamage(); }
      else { this.broadcastState(); }
      this._flushDeferredEndTurn();
    }
  }

  // ======== 降参 ========
  surrender(p) {
    if (this._gameOver) return;
    this.log('P' + (p + 1) + ' が降参');
    this._terminate(p, 'surrender');
  }

  // ======== 勝利判定 ========
  checkWin() {
    if (this._gameOver) return true;
    for (let p = 0; p < 2; p++) {
      if (this.G.players[p].life <= 0) { this._terminate(p, 'life'); return true; }
    }
    return false;
  }

  // ゲーム終了を「割り込まれない終端」にする（2026-09-20）。
  // 終了フラグを立てた後に蘇生プロンプト等の非同期処理が走ると、クライアントの勝敗モーダルが
  // 蘇生モーダルに上書きされ、応答は部屋側で捨てられて試合が閉じなくなる。
  // ここで待ち行列とプロンプトを全て破棄し、最終盤面を送ってから gameOver を最後のイベントとして送る。
  // reason: 'life'(LP0) / 'deckout'(デッキ切れでLP0) / 'surrender'(降参) / 'afk'(操作なしの時間切れ) / 'prompt_timeout'(選択に無回答)。結果画面と戦績に出す
  _terminate(loser, reason) {
    if (this._gameOver) return;
    this._gameOver = true;
    this._endReason = reason || 'life';
    for (let p = 0; p < 2; p++) if (this.G.players[p].life < 0) this.G.players[p].life = 0;
    this.pendingPrompt = [null, null];
    this.ackResolve = null;
    this._awaitingAck = false;
    this._deferredEndTurn = null;
    this._combatQueue = null;
    this._resolveQueue = null;
    this._resolveAfterFunc = null;
    this._afterSweepAction = null;
    this.pendingAfterResolve = null;
    this._pendingResults = null;
    this.G.effectStack = [];
    this.emit('stateUpdate');
    this.emit('gameOver', { loser, winner: 1 - loser, reason: this._endReason });
  }

  // ======== サルベド猫: 選んだカードからランダム1枚ゴミ箱、残り手札 ========
  _resolveSalvadoCatPicked(p, picked) {
    let discardIdx = Math.floor(Math.random() * picked.length);
    picked.forEach((c, i) => {
      let di = this.G.players[p].deck.indexOf(c);
      if (di < 0) return;
      this.G.players[p].deck.splice(di, 1);
      if (i === discardIdx) {
        this.G.players[p].grave.push(c);
        this.log('サルベド猫:' + c.name + '→ゴミ箱');
      } else {
        this.G.players[p].hand.push(c);
        this.log('サルベド猫:' + c.name + '→手札');
      }
    });
  }

  // ======== エンチャント装着 ========
  handleEnchantTarget(playerIdx, fieldIdx) {
    let wa = this.G.waitingAction;
    if (!wa || wa.type !== 'enchant_target' || playerIdx !== wa.player) return;
    let target = this.G.players[playerIdx].field[fieldIdx];
    if (!target || target.type !== 'creature') return;
    if (wa.card.id === 'holy_sword' && !this.hasSubtype(target, '勇者')) { // 勇者以外を選んだ時は、質問を出し直す(消したままだと止まる)
      const pp = this.G.players[playerIdx], tg = pp.field.map((f, i) => ({ f, i })).filter(x => x.f.type === 'creature' && !x.f.enchantments?.some(e => e.id === 'alminium') && this.hasSubtype(x.f, '勇者')).map(x => ({ name: x.f.name, idx: x.i }));
      if (tg.length > 0) { this.prompt(playerIdx, 'enchant_target', { card: { name: wa.card.name, id: wa.card.id }, targets: tg }); return; }
    }
    const self = this, enchCard = wa.card, enchPlayer = playerIdx, tName = target.name, tUid = target.uid;
    this.G.waitingAction = null;
    this.pendingPrompt[playerIdx] = null;
    this.G.effectStack.push({
      player: enchPlayer, description: enchCard.name + ' → ' + tName + ' 装着', isEnchant: true,
      resolve() {
        let t = self.G.players[enchPlayer].field.find(f => f.uid === tUid);
        if (t && enchCard.id === 'holy_sword' && !self.hasSubtype(t, '勇者')) t = null; // 解決までに勇者でなくなった(ダイスケ等)
        if (!t || t.type !== 'creature') {
          self.log(enchCard.name + ':対象消失 → ゴミ箱');
          self.G.players[enchPlayer].grave.push(enchCard);
          return;
        }
        t.enchantments = t.enchantments || [];
        t.enchantments.push({ id: enchCard.id, src: enchCard });
        if (enchCard.id === 'rena') {
          if (!t.abilities.includes('flying')) t.abilities.push('flying');
        }
        if (enchCard.id === 'smasher') {
          if (!t.abilities.includes('haste')) t.abilities.push('haste');
          t.summonSick = false;
          if (t.id === 'yuri' && !t.abilities.includes('flying')) t.abilities.push('flying');
        }
        if (enchCard.id === 'holy_sword') { // 俊足・油断しない・聖剣の破壊能力を付与(外れる時は stripEnchantState で元に戻す)
          ['haste', 'vigilance', 'activated_holy_sword'].forEach(a => { if (!t.abilities.includes(a)) t.abilities.push(a); });
          t.summonSick = false;
        }
        self.log(enchCard.name + ' → ' + t.name);
      },
      onCancel() {
        self.G.players[enchPlayer].grave.push(enchCard);
        self.log(enchCard.name + 'は打ち消された');
      }
    });
    this.offerChain('play');
  }
}

// ======== サポート効果マップ ========
const SUPPORT_EFFECTS = {
  // ダイスケ誰その男: 場の全ての主人公(両プレイヤー)をダイスケ(100/100)トークンに変える
  daisuke_dare(c, cardName, p, opp) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: 'ダイスケ誰その男 → 全ての主人公をダイスケに',
      resolve() {
        // 先に両陣営の対象を確定し、途中で状態配信・死亡判定を挟まずに全て置き換える。
        // 1体ずつ処理して途中で死亡判定が走ると、まだ置き換えていない相手アーク(-100/-100)の影響でトークンが0/0として死ぬ
        const list = [];
        for (let pi = 0; pi < 2; pi++) self.G.players[pi].field.forEach(f => { if (f.type === 'creature' && f.hero === true) list.push({ f, pi }); });
        list.forEach(({ f, pi }) => {
          const P = self.G.players[pi];
          const fi = P.field.indexOf(f);
          if (fi < 0) return;
          // トークンは新規に作る(新しい uid)。元の主人公を対象に先に積まれていた効果は、対象消滅として不発になる。
          // 引き継ぐのは、攻撃・ブロックの割り当てとタップ状態だけ
          const tk = makeCard(TOKEN_DAISUKE);
          tk.summonSick = false; tk.tapped = !!f.tapped;
          if (f.enchantments) f.enchantments.forEach(e => { P.grave.push(makeCard(CARD_DB.find(d => d.id === e.id) || e.src)); });
          P.field[fi] = tk;
          self._replaceInCombat(f.uid, tk.uid);
          // 元のカードは蘇生確認なしで墓地へ(墓地からの再投稿はできる)
          f.counters = [];
          self.stripEnchantState(f);
          f.enchantments = []; f.damage = 0; f._lethal = false; f.tempBuff = { power: 0, toughness: 0 }; f._regenRejected = null;
          if (!f.isToken) P.grave.push(f);
          self.log('ダイスケ誰その男:' + f.name + ' → ダイスケ');
        });
        if (list.length === 0) self.log('ダイスケ誰その男:場に主人公がいない');
        self.toast('ダイスケ誰その男 → 主人公' + list.length + '体がダイスケに', 'effect', 'daisuke_dare');
        return 'ダイスケ誰その男: 主人公' + list.length + '体 → ダイスケ';
      }
    });
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
  },

  makkinii(c, cardName, p, opp) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: cardName + ' → 全投稿キャラ+300/+300',
      resolve() {
        self.G.players[p].field.forEach(f => { if (f.type === 'creature') { f.tempBuff.power += 300; f.tempBuff.toughness += 300; } });
        self.log('まっきーに:全体+300/+300'); return 'まっきーに: 全投稿キャラ+300/+300';
      }
    });
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(p === 0 ? 1 : 0); } else { this.offerChain('play', p === 0 ? 1 : 0); }
  },

  ichiko(c, cardName, p) { this.prompt(p, 'ichiko_choice', {}); },

  douga_sakujo(c, cardName, p) {
    let targets = this.G.effectStack.map((e, i) => ({ e, i })).filter(x => !x.e.cancelled);
    if (targets.length === 0) {
      this.log('動画削除:打ち消す対象なし'); this.toast('動画削除 → 対象なし', 'effect', 'douga_sakujo');
      this.returnToChain(p); return;
    }
    this.prompt(p, 'counterspell_target', { source: '動画削除', targets: targets.map(x => ({ idx: x.i, description: x.e.description, player: x.e.player })) });
  },

  shueki_teishi(c, cardName, p, opp) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: '収益停止 → 相手の視聴者全タップ',
      resolve() {
        self.G.players[opp].mana.forEach(m => { m.manaTapped = true; });
        self.log('収益停止:P' + (opp + 1) + '視聴者全タップ');
        return '収益停止: P' + (opp + 1) + 'の視聴者全タップ';
      }
    });
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(p === 0 ? 1 : 0); } else { this.offerChain('play', p === 0 ? 1 : 0); }
  },

  douga_fukugen(c, cardName, p, opp) {
    const self = this;
    let creatures = this.G.players[p].grave.filter(g => g.type === 'creature');
    if (creatures.length === 0) {
      this.log('動画復元:ゴミ箱に投稿キャラなし');
      this.returnToChain(p); return;
    }
    this.G.effectStack.push({
      player: p, cardId: c.id, description: '動画復元 → ゴミ箱から投稿キャラ投稿',
      resolve() {
        let cards = self._legalGraveCreatureCandidates(p);
        if (cards.length === 0) { self.log('動画復元:対象消失'); return '動画復元: 対象なし'; }
        self.prompt(p, 'douga_fukugen_pick', { cards });
        return '動画復元: 選択中...';
      }
    });
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(p === 0 ? 1 : 0); } else { this.offerChain('play', p === 0 ? 1 : 0); }
  },

  impression_seigen(c, cardName, p, opp) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: 'インプレッション制限 → 全キャラ-500/-500',
      resolve() {
        for (let ti = 0; ti < 2; ti++) {
          self.G.players[ti].field.forEach(f => {
            if (f.type === 'creature') { f.tempBuff.power -= 500; f.tempBuff.toughness -= 500; }
          });
        }
        self.log('インプレッション制限:全キャラ-500/-500');
        self.toast('インプレッション制限!', 'destroy');
        self.sweepDeadCreatures();
        return 'インプレッション制限: 全キャラ-500/-500';
      }
    });
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(p === 0 ? 1 : 0); } else { this.offerChain('play', p === 0 ? 1 : 0); }
  },

  channel_sakujo(c, cardName, p) {
    const self = this;
    let opp = p === 0 ? 1 : 0;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: 'チャンネル削除 → 全場破壊+手札入替',
      resolve() {
        for (let pi = 0; pi < 2; pi++) {
          [...self.G.players[pi].field].forEach(cr => { self.destroyCreature(cr, pi); });
          self.G.players[pi].hand.forEach(dc => { self.G.players[pi].grave.push(dc); });
          self.G.players[pi].hand = [];
          for (let d = 0; d < 7 && self.G.players[pi].deck.length > 0; d++) self.G.players[pi].hand.push(self.G.players[pi].deck.pop());
        }
        self.log('チャンネル削除:全場破壊+手札入替');
        self.toast('チャンネル削除!', 'destroy');
        return 'チャンネル削除: 全場破壊+手札入替';
      }
    });
    this.offerChain('play', opp);
  },

  shiko_touchou(c, cardName, p) {
    const self = this;
    let opp = p === 0 ? 1 : 0;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: '思考盗聴 → 相手の手札を見る',
      resolve() {
        let handNames = self.G.players[opp].hand.map(h => h.name);
        self.log('思考盗聴:相手の手札確認(' + handNames.length + '枚)');
        self.emit('peekHand', { player: p, cards: handNames });
        return '思考盗聴: 相手の手札を確認';
      }
    });
    this.offerChain('play', opp);
  },

  seishun_kiben(c, cardName, p) {
    const self = this;
    let opp = p === 0 ? 1 : 0;
    // 宣言時は「主人公/ヒロインが手札にいるか」だけを見る。同名制限で絞るのは解決時(相手の割り込みで場が変わりうるため)。
    // ここで絞ると「場と手札に同じカード」の時に即終了して応援とカードが無駄になる(Codex指摘)
    let targets = this.G.players[p].hand.filter(h => h.hero || h.heroine);
    if (targets.length === 0) { this.log('青春詭弁:対象なし'); if (this.G.chainDepth > 0) this.returnToChain(p); else this.broadcastState(); return; }
    this.G.effectStack.push({
      player: p, cardId: c.id, description: '青春詭弁 → 主人公/ヒロイン無料投稿',
      resolve() {
        // 宣言時ではなく解決時の手札で候補を作り直す(チェーン中に手札や場が変わっている場合がある)
        let now = self._legalHandHeroCandidates(p);
        if (now.length === 0) { self.log('青春詭弁:解決時に対象なし'); return '青春詭弁: 対象なし'; }
        self.prompt(p, 'seishun_kiben_target', { targets: now });
        return '青春詭弁: 対象選択中...';
      }
    });
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
  },

  kanwa_kyuudai(c, cardName, p) {
    const self = this;
    let opp = p === 0 ? 1 : 0;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: '閑話休題 → 全投稿キャラタップ',
      resolve() {
        for (let ti = 0; ti < 2; ti++) {
          self.G.players[ti].field.forEach(f => { if (f.type === 'creature') f.tapped = true; });
        }
        self.log('閑話休題:全投稿キャラタップ');
        return '閑話休題: 全投稿キャラタップ';
      }
    });
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); }
    else { this.offerChain('play', opp); }
  },

  hikaru(c, cardName, p) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: 'ひかる → 2枚ドロー+視聴者全タップ',
      resolve() {
        for (let d = 0; d < 2 && self.G.players[p].deck.length > 0; d++) {
          let drawn = self.G.players[p].deck.pop(); self.G.players[p].hand.push(drawn);
          self.log('ひかる:' + drawn.name + 'ドロー');
        }
        // 2026-11-29: タップするのは視聴者だけ(以前は投稿キャラも全部タップしていた)
        self.G.players[p].mana.forEach(m => { m.manaTapped = true; });
        return 'ひかる: 2枚ドロー → 視聴者全タップ';
      }
    });
    this.offerChain('play', p === 0 ? 1 : 0);
  },

  oyuchi(c, cardName, p) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: 'おゆち → ドロー',
      resolve() {
        if (self.G.players[p].deck.length > 0) {
          let drawn = self.G.players[p].deck.pop(); self.G.players[p].hand.push(drawn);
          self.log('おゆち:' + drawn.name + 'ドロー');
          if (drawn.subtype && drawn.subtype.some(s => s === 'イラストレーター')) {
            if (self.G.players[p].deck.length > 0) { let d2 = self.G.players[p].deck.pop(); self.G.players[p].hand.push(d2); self.log('おゆち:イラストレーター!追加ドロー:' + d2.name); }
          }
        }
        return 'おゆち: ドロー完了';
      }
    });
    this.offerChain('play', p === 0 ? 1 : 0);
  },

  nari(c, cardName, p) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: 'NARI → デッキトップ5枚確認',
      resolve() {
        let top5 = self.G.players[p].deck.slice(-5).reverse();
        if (top5.length === 0) { self.log('NARI:デッキなし'); return 'NARI: デッキなし'; }
        self.prompt(p, 'nari_pick', { cards: top5.map((c, i) => ({ name: c.name, cost: c.cost, idx: i })) });
        return 'NARI: 選択中...';
      }
    });
    this.offerChain('play', p === 0 ? 1 : 0);
  },

  ai_tsubame(c, cardName, p, opp) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: '愛つばめ → 3枚ドロー→相手1枚捨て',
      resolve() {
        let drawn = [];
        for (let d = 0; d < 3 && self.G.players[p].deck.length > 0; d++) { let dc = self.G.players[p].deck.pop(); self.G.players[p].hand.push(dc); drawn.push(dc); }
        self.log('愛つばめ:3枚ドロー');
        if (drawn.length > 0) {
          self.pendingPrompt[p] = { type: 'waiting', data: { msg: '相手がカードを選んでいます...' } };
          self.emit('prompt', { player: p, type: 'waiting', data: { msg: '相手がカードを選んでいます...' } });
          self.prompt(opp, 'discard_one', { cards: drawn.map(dc => ({ name: dc.name, idx: self.G.players[p].hand.indexOf(dc) })), targetPlayer: p });
        }
        return '愛つばめ: 3枚ドロー';
      }
    });
    this.offerChain('play', p === 0 ? 1 : 0);
  },

  seishun(c, cardName, p) {
    const self = this;
    let tgts = this.G.players[p].hand.filter(h => h.hero || h.heroine);
    if (tgts.length === 0) { this.log('対象なし'); this.returnToChain(p); return; }
    this.G.effectStack.push({
      player: p, cardId: c.id, description: '青春詭弁 → 主人公/ヒロイン無料投稿',
      resolve() {
        self.prompt(p, 'free_play', {
          targets: self.G.players[p].hand.filter(h => h.hero || h.heroine).map(h => ({
            name: h.name, power: h.power, toughness: h.toughness, idx: self.G.players[p].hand.indexOf(h)
          }))
        });
        return '青春詭弁: 選択中...';
      }
    });
    this.offerChain('play', p === 0 ? 1 : 0);
  },

  sakamachi(c, cardName, p) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: '坂街透 → イラストレーターサーチ',
      resolve() {
        let illustrators = self.G.players[p].deck.filter(d => d.subtype && d.subtype.some(s => s === 'イラストレーター'));
        let top3 = illustrators.slice(0, 3);
        if (top3.length === 0) { self.log('坂街透:対象なし'); return '坂街透: 対象なし'; }
        self.prompt(p, 'sakamachi_pick', { cards: top3.map((c, i) => ({ name: c.name, cost: c.cost, idx: i })), mode: 'discard1' });
        return '坂街透: 選択中...';
      }
    });
    this.offerChain('play', p === 0 ? 1 : 0);
  },

  salvado_cat(c, cardName, p) {
    const self = this;
    let creators = this.G.players[p].deck.filter(d => d.subtype && d.subtype.some(s => ['クリエイター','管理者','ディレクター','ライター','イラストレーター','声優'].includes(s)));
    if (creators.length === 0) { this.log('サルベド猫:対象なし'); this.broadcastState(); return; }
    if (creators.length <= 4) {
      this._resolveSalvadoCatPicked(p, creators);
      this.broadcastState();
      return;
    }
    this.prompt(p, 'salvado_cat_pick', { cards: creators.map((c, i) => ({ name: c.name, cost: c.cost, idx: i })), needSelect: 4 });
  },

  gomo(c, cardName, p) {
    const self = this;
    let opp = p === 0 ? 1 : 0;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: 'ごも → ヒロインサーチ',
      resolve() {
        let heroines = self.G.players[p].deck.filter(d => d.heroine);
        if (heroines.length === 0) { self.log('ごも:対象なし'); return 'ごも: 対象なし'; }
        if (heroines.length <= 2) {
          heroines.forEach(h => {
            let di = self.G.players[p].deck.indexOf(h);
            if (di >= 0) { self.G.players[p].deck.splice(di, 1); self.G.players[p].hand.push(h); }
          });
          self.log('ごも:ヒロイン' + heroines.length + '枚→手札');
          let dk = self.G.players[p].deck;
          for (let j = dk.length - 1; j > 0; j--) { let k = Math.floor(Math.random() * (j + 1)); [dk[j], dk[k]] = [dk[k], dk[j]]; }
          return 'ごも: ' + heroines.length + '枚サーチ';
        }
        self.prompt(p, 'gomo_pick', { cards: heroines.map((c, i) => ({ name: c.name, cost: c.cost, idx: i })) });
        return 'ごも: 選択中...';
      }
    });
    this.offerChain('play', opp);
  },

  douga_henshuu(c, cardName, p, opp) {
    let targets = this.G.players[opp].field.map((t, i) => ({ id: t.id, name: t.name, idx: i })).filter(t => this.G.players[opp].field[t.idx].type === 'creature' && !this.G.players[opp].field[t.idx].enchantments?.some(e => e.id === 'alminium'));
    if (targets.length === 0) { this.log('動画編集:対象なし'); this.broadcastState(); return; }
    this.prompt(p, 'debuff_target', { targets });
  },

  super_chat(c, cardName, p, opp) {
    let targets = this.G.players[p].field.map((t, i) => ({ id: t.id, name: t.name, idx: i })).filter(t => this.G.players[p].field[t.idx].type === 'creature' && !this.G.players[p].field[t.idx].enchantments?.some(e => e.id === 'alminium'));
    if (targets.length === 0) { this.log('投げ銭:対象なし'); this.returnToChain(p); return; }
    this.prompt(p, 'buff_target', { targets });
  },

  kikaku_botsu(c, cardName, p, opp) {
    let targets = [];
    for (let ti = 0; ti < 2; ti++) {
      this.G.players[ti].field.forEach((t, idx) => {
        if (t.type === 'creature' && !t.enchantments?.some(e => e.id === 'alminium')) targets.push({ id: t.id, name: t.name, idx, pi: ti });
      });
    }
    if (targets.length === 0) { this.log('企画ボツ:対象なし'); this.broadcastState(); return; }
    this.prompt(p, 'destroy_target', { targets });
  },

  salvado_cat_yarakashi(c, cardName, p, opp) {
    let targets = [];
    for (let ti = 0; ti < 2; ti++) {
      this.G.players[ti].field.forEach((t, idx) => {
        if (t.type === 'creature' && !t.enchantments?.some(e => e.id === 'alminium')) targets.push({ id: t.id, name: t.name, idx, pi: ti });
      });
    }
    if (targets.length === 0) { this.log('サルベド猫のやらかし:対象なし'); this.broadcastState(); return; }
    this.prompt(p, 'yarakashi_target', { targets });
  },

  '99wari'(c, cardName, p, opp) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: '99割間違いない → 相手全破壊+全ハンデス',
      resolve() {
        self.changeLife(p, -900, '99割間違いない');
        self.log('99割:LP-900→' + self.G.players[p].life);
        [...self.G.players[opp].field].forEach(cr => { if (cr.type === 'creature') self.destroyCreature(cr, opp); });
        self.log('99割:相手投稿キャラ全破壊');
        self.G.players[opp].hand.forEach(dc => { self.G.players[opp].grave.push(dc); });
        let discarded = self.G.players[opp].hand.length;
        self.G.players[opp].hand = [];
        self.log('99割:相手手札' + discarded + '枚捨て');
        return '99割間違いない: LP-900 / 相手全破壊 / 手札' + discarded + '枚捨て';
      }
    });
    this.offerChain('play', opp);
  },

  katorina(c, cardName, p, opp) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: 'かとりーな → Vトークン2体生成',
      resolve() {
        for (let i = 0; i < 2; i++) {
          let tk = makeCard({ ...TOKEN_V, art: TOKEN_V_ARTS[i] }); tk.summonSick = true; // 1体目=かとりーな、2体目=けゔぃん の絵
          self.G.players[p].field.push(tk);
        }
        self.log('かとりーな:Vトークン2体生成');
        return 'かとりーな: Vトークン(200/200) x2 生成';
      }
    });
    this.offerChain('play', opp);
  },

  // ---- かわうそ3枚(2026-10-29) ----
  kawauso_kawauso(c, cardName, p, opp) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: 'かわうそかわうそ → かわうそトークン2体生成',
      resolve() {
        for (let i = 0; i < 2; i++) { let tk = makeCard(TOKEN_KAWAUSO); tk.summonSick = true; self.G.players[p].field.push(tk); }
        self.log('かわうそかわうそ:かわうそトークン2体生成');
        self.toast('かわうそトークン(100/100) x2 生成', 'summon', 'kawauso_kawauso');
        return 'かわうそかわうそ: かわうそトークン(100/100) x2 生成';
      }
    });
    this.offerChain('play', opp);
  },

  // 自分の場のかわうそ(本体+トークン)を全部破壊(蘇生確認を出さない。出すとミーコ/寄生体で戻して撃ち直せる)→数×100ダメージ+数×100回復
  kawauso_kawaiso(c, cardName, p, opp) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: 'かわうそかわいそ → かわうそ全破壊→数×100ダメージ+数×100回復',
      resolve() {
        const ott = self._kawausoOnField(p);
        if (ott.length === 0) { self.log('かわうそかわいそ:場にかわうそがいない'); return 'かわうそかわいそ: 対象なし'; }
        const n = ott.length;
        ott.forEach(o => self._executeDestroy(o, p, '破壊(蘇生不可)'));
        self.changeLife(opp, -n * 100, 'かわうそかわいそ');
        self.changeLife(p, n * 100, 'かわうそかわいそ');
        self.log('かわうそかわいそ:' + n + '体破壊→P' + (opp + 1) + 'に' + (n * 100) + '点/LP+' + (n * 100) + '→' + self.G.players[p].life);
        self.toast('かわうそかわいそ → ' + n + '体 → ' + (n * 100) + '点ダメージ / LP+' + (n * 100), 'effect', 'kawauso_kawaiso');
        return 'かわうそかわいそ: ' + n + '体 → ' + (n * 100) + '点ダメージ / LP+' + (n * 100);
      }
    });
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
  },

  akapo(c, cardName, p, opp) {
    let targets = this.G.players[p].field.map((t, i) => ({ id: t.id, name: t.name, idx: i })).filter(t => this.G.players[p].field[t.idx].type === 'creature' && !this.G.players[p].field[t.idx].enchantments?.some(e => e.id === 'alminium'));
    if (targets.length === 0) { this.log('あかぽ:対象なし'); this.returnToChain(p); return; }
    this.prompt(p, 'akapo_target', { targets });
  },

  komi(c, cardName, p, opp) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: 'komi → 味方全回復+LP300回復',
      resolve() {
        // HPが尽きた投稿キャラは回復しない(2026-11-15 ケーさん決定)。以前は割り込みで致死ダメージや破壊を受けた後に
        // komi が解決すると、片付け(sweepDeadCreatures)の前にダメージが0に戻って生き残っていた
        self.G.players[p].field.forEach(f => { if (f.type === 'creature' && !self._isDying(f, p)) { f.damage = 0; f._lethal = false; } });
        self.changeLife(p, 300, 'komi');
        self.log('komi:味方全回復+LP300回復→' + self.G.players[p].life);
        self.toast('komi → LP+300', 'effect');
        return 'komi: 味方全回復+LP300回復';
      }
    });
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
  },

  nanase(c, cardName, p, opp) {
    const self = this;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: 'ななせ → 手札4枚までドロー',
      resolve() {
        let hand = self.G.players[p].hand;
        let draw = Math.max(0, 4 - hand.length);
        for (let i = 0; i < draw && self.G.players[p].deck.length > 0; i++) {
          hand.push(self.G.players[p].deck.pop());
        }
        self.log('ななせ:' + draw + '枚ドロー(手札→' + hand.length + '枚)');
        return 'ななせ: ' + draw + '枚ドロー';
      }
    });
    self.offerChain('play', opp);
  },

  yashiro(c, cardName, p) {
    const self = this;
    let opp = p === 0 ? 1 : 0;
    this.G.effectStack.push({
      player: p, cardId: c.id, description: '山岩ヤシロ → LP500支払い/3枚ドロー',
      resolve() {
        self.changeLife(p, -500, '山岩ヤシロ');
        for (let d = 0; d < 3 && self.G.players[p].deck.length > 0; d++) {
          let drawn = self.G.players[p].deck.pop(); self.G.players[p].hand.push(drawn);
          self.log('ヤシロ:' + drawn.name + 'ドロー');
        }
        self.toast('ヤシロ → LP-500 / 3枚ドロー', 'effect');
        return '山岩ヤシロ: LP500支払い → 3枚ドロー';
      }
    });
    // 2026-11-29: 割り込みで使えるようにした(戦闘中の割り込みから使った時は、戦闘のチェーンへ戻す)
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
  }
};

// ======== プロンプトハンドラマップ ========
const PROMPT_HANDLERS = {
  chain(playerIdx, response, pending) {
    if (response.action === 'pass') { this.passChain(); }
    else {
      let chainCardId = null;
      if (response.action === 'playSupport') { let h = this.G.players[this.G.chainResponder].hand[response.idx]; if (h) chainCardId = h.id; }
      this.emit('chainDeclare', { player: this.G.chainResponder, cardId: chainCardId });
      let o = this.G.chainResponder;
      if (playerIdx !== o) { this.passChain(); return; }
      const opts = this._getChainOptions(o);
      if (response.action === 'playSupport' && opts.supports.some(x => x.idx === response.idx)) { this._chainRespondingSeat = o; try { this.playSupport(this.G.players[o].hand[response.idx], response.idx, o); } finally { this._chainRespondingSeat = null; } }
      else if (response.action === 'activate' && opts.abilities.some(a => a.fi === response.fi && a.ability.id === response.aid)) { this._chainRespondingSeat = o; try { this.activateAbility(response.fi, response.aid, o); } finally { this._chainRespondingSeat = null; } }
      else { this.passChain(); } // 提示していない選択(不正な手札番号・能力ID)はパス扱いにして進行を止めない
    }
  },

  chain_attack(playerIdx, response, pending) {
    if (response.action === 'pass') { this.passChainAttack(); }
    else {
      let chainCardId = null;
      if (response.action === 'playSupport') { let h = this.G.players[this.G.chainResponder].hand[response.idx]; if (h) chainCardId = h.id; }
      this.emit('chainDeclare', { player: this.G.chainResponder, cardId: chainCardId });
      let o = this.G.chainResponder;
      if (playerIdx !== o) { this.passChainAttack(); return; }
      const opts = this._getChainOptions(o);
      if (response.action === 'playSupport' && opts.supports.some(x => x.idx === response.idx)) { if (!this.G.chainContext) this.G.chainContext = 'attack'; this._chainRespondingSeat = o; try { this.playSupport(this.G.players[o].hand[response.idx], response.idx, o); } finally { this._chainRespondingSeat = null; } }
      else if (response.action === 'activate' && opts.abilities.some(a => a.fi === response.fi && a.ability.id === response.aid)) { if (!this.G.chainContext) this.G.chainContext = 'attack'; this._chainRespondingSeat = o; try { this.activateAbility(response.fi, response.aid, o); } finally { this._chainRespondingSeat = null; } }
      else { this.passChainAttack(); }
    }
  },

  block(playerIdx, response) { this.resolveBlocks(playerIdx, response.assignments || {}); },

  makkinii_choice(playerIdx, response, pending) {
    if (response.choice === 'mana') {
      let idx = pending.data.idx, c = this.G.players[playerIdx].hand[idx];
      this.tapMana(c.cost, playerIdx);
      let cardName = c.name;
      this.G.players[playerIdx].hand.splice(idx, 1); this.G.players[playerIdx].grave.push(c);
      this.G.lastAction = 'P' + (playerIdx + 1) + ': ' + cardName + 'を発動';
      this.log('P' + (playerIdx + 1) + ':' + cardName + '発動');
      this.toast(cardName + ' 発動', 'effect', c.id);
      this._pushSupportEffect(c, cardName, playerIdx);
    } else if (response.choice === 'alt') {
      let c = this.G.players[playerIdx].hand[pending.data.idx];
      this.startCreatorDiscard(c, pending.data.idx, playerIdx);
    } else {
      this.returnToChain(playerIdx);
    }
  },

  ichiko_choice(playerIdx, response) { this._resolveIchiko(playerIdx, response.mode); },

  counterspell_target(playerIdx, response, pending) {
    let source = (pending && pending.data && pending.data.source) || '動画削除';
    let sourceId = (pending && pending.data && pending.data.sourceId) || undefined;
    let isAct = (pending && pending.data && pending.data.isActivated) || false;
    let self = this;
    if (response.idx >= 0 && response.idx < this.G.effectStack.length) {
      // 打ち消しを「効果」としてスタックに積む。対象は実体参照で捕捉（解決時にcancel）。
      // これにより打ち消し自体も割り込みの対象になる＝打ち消しを打ち消せる。
      let targetEff = this.G.effectStack[response.idx];
      this.G.effectStack.push({
        player: playerIdx, cardId: sourceId, isActivated: isAct,
        description: source + '→「' + targetEff.description + '」を打ち消し',
        resolve() {
          if (!targetEff.cancelled) {
            targetEff.cancelled = true;
            self.log(source + ':「' + targetEff.description + '」を打ち消し');
            self.toast(source + ' → 打ち消し!', 'destroy', sourceId, { isActivated: isAct });
          } else {
            self.log(source + ':対象は既に打ち消されている');
            self.toast(source + ' → 対象消失', 'effect', sourceId, { isActivated: isAct });
          }
          return source + ': 打ち消し';
        }
      });
    }
    this.returnToChain(playerIdx);
  },

  discard_one(playerIdx, response, pending) {
    let tp = pending.data.targetPlayer;
    this.pendingPrompt[tp] = null; // ドロー側のwaitingを解除
    if (response.idx >= 0 && response.idx < this.G.players[tp].hand.length) {
      let c = this.G.players[tp].hand[response.idx];
      this.G.players[tp].hand.splice(response.idx, 1); this.G.players[tp].grave.push(c);
      this.log('愛つばめ:' + c.name + '捨て');
    }
    this.returnToChain(playerIdx);
  },

  regen_confirm(playerIdx, response, pending) {
    console.log('[regen_confirm] p=' + playerIdx + ' accept=' + response.accept + ' card=' + pending.data.card.name + ' uid=' + pending.data.card.uid + ' afterSweep=' + this._afterSweepAction);
    console.log('[regen_confirm] field uids=' + this.G.players[playerIdx].field.map(f => f.name + '(' + f.uid + ')').join(','));
    let rc = this.G.players[playerIdx].field.find(f => f.uid === pending.data.card.uid)
          || this.G.players[playerIdx].field.find(f => f.name === pending.data.card.name);
    console.log('[regen_confirm] rc=' + (rc ? rc.name : 'NULL'));
    if (response.accept && pending.data.source === 'black_vortex') {
      // 船がもういない(確認の間に場を離れた)時は蘇生しない(断ったのと同じ扱い)
      const ship = this.G.players[playerIdx].field.find(f => f.uid === pending.data.shipUid);
      if (!ship) response = { accept: false };
      else this._executeDestroy(ship, playerIdx, '生贄(蘇生不可)');
    }
    if (response.accept) {
      this.tapMana(pending.data.cost, playerIdx);
      if (rc) { rc.damage = 0; rc._lethal = false; rc.tempBuff = { power: 0, toughness: 0 }; rc._regenRejected = null; this.log(pending.data.source + '蘇生:' + rc.name); if (pending.data.source === 'black_vortex') this.toast('ブラックヴォルテックス号 → ' + rc.name + ' 蘇生', 'effect', 'black_vortex'); else if (pending.data.source === 'atria') this.toast('アトリア → ' + rc.name + ' 蘇生', 'effect', 'atria'); else this.toast(pending.data.source + ' → ' + rc.name + ' 蘇生', 'effect'); }
      else { console.log('[regen_confirm] FAILED: target not found on field'); }
    } else {
      if (rc) {
        if (!rc._regenRejected) rc._regenRejected = [];
        rc._regenRejected.push(pending.data.source);
      }
    }
    if (this._resolveQueue && this._resolveQueue.length > 0) {
      const next = this._resolveQueue[0];
      if (next._prebuilt) {
        this._resolveQueue.shift();
        this.emit('resolveResults', { results: [next.result] });
      } else if (this._resolveQueue.length > 0) {
        this._resolveNextEffect();
      } else {
        this._finishResolve();
      }
      return;
    }
    this.broadcastState();
  },

  creator_discard(playerIdx, response, pending) {
    this.handleCreatorDiscard(playerIdx, response.selected || []);
    // 選択が受理されなかった(2枚に満たない・形が違う)時は、質問を出し直す。消したままだと、選択待ちのまま質問が無い状態になる
    if (!this._gameOver && this.G.waitingAction && this.G.waitingAction.type === 'discard_creators' && !this.pendingPrompt[playerIdx]) {
      // 出し直しのたびに質問の制限時間が延びるので、回数に上限を置く(3回受理されなければ、その席の負け)
      pending._errors = (pending._errors || 0) + 1;
      if (pending._errors >= 3) { this.log('P' + (playerIdx + 1) + ' の選択を受理できなかったため終了'); this._terminate(playerIdx, 'prompt_timeout'); return; }
      this.pendingPrompt[playerIdx] = pending;
      this.emit('prompt', { player: playerIdx, type: pending.type, data: pending.data });
    }
  },

  target_damage(playerIdx, response, pending) {
    if (response.targetIdx >= 0) {
      let opp = playerIdx === 0 ? 1 : 0;
      let target = this.G.players[opp].field[response.targetIdx];
      if (target) {
        let src = this.G.players[playerIdx].field[pending.data.fi];
        if (src) {
          this.tapMana(pending.data.cost, playerIdx);
          if (!pending.data.noTap) src.tapped = true;
          let self = this, srcName = src.name, srcId = pending.data.sourceId || src.id, tName = target.name, tUid = target.uid, dmg = pending.data.damage, p = playerIdx;
          this.G.effectStack.push({
            player: p, cardId: srcId, description: srcName + ' → ' + tName + 'に' + dmg + 'ダメージ', isActivated: true,
            resolve() {
              let t = null, tOpp = p === 0 ? 1 : 0;
              self.G.players[tOpp].field.forEach(f => { if (f.uid === tUid) t = f; });
              if (t) {
                t.damage = (t.damage || 0) + dmg;
                let totalT = self.getT(t, tOpp);
                self.log(srcName + ':' + tName + 'に' + dmg + '点 (累計' + t.damage + '/' + totalT + ')');
                self.toast(srcName + ' → ' + tName + ' ' + dmg + 'ダメージ', 'destroy', srcId);
                if (t.damage >= totalT) self.destroyCreature(t, tOpp);
              } else { self.log(srcName + ':' + tName + '対象消滅'); }
              return srcName + ': ' + tName + 'に' + dmg + 'ダメージ';
            }
          });
          if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); }
          else { this.offerChain('play', opp); }
          return;
        }
      }
    }
    this.returnToChain(playerIdx);
  },

  // メンバーシップ限定コンテンツ: 使うカードを選んだ。ここで初めて、このカードの応援2を払ってゴミ箱へ送り、選んだカードをふつうに使う。
  // キャンセル(idx:-1)・候補に無い番号は、何も払わず、このカードも手札に残す
  membership_pick(playerIdx, response, pending) {
    const P = this.G.players[playerIdx];
    const src = P.hand.find(h => h.uid === pending.data.srcUid);
    const idx = Number.isInteger(response.idx) ? response.idx : -1;
    const pick = (src && idx >= 0) ? this._membershipCandidates(playerIdx, src).find(t => t.idx === idx) : null;
    if (!pick) { this.broadcastState(); return; }
    const chosen = P.hand[idx];
    this.tapMana(src.cost, playerIdx);
    P.hand.splice(P.hand.indexOf(src), 1); P.grave.push(src);
    this.G.lastAction = 'P' + (playerIdx + 1) + ': ' + src.name + ' → ' + chosen.name + '（打ち消し不可）';
    this.log('P' + (playerIdx + 1) + ':' + src.name + '→' + chosen.name);
    this.toast(src.name + ' → ' + chosen.name + '（打ち消し不可）', 'effect', src.id);
    this._noChain = true; // ここから、選んだカードの解決が全部終わるまで、誰も割り込めない(_clearNoChainIfIdle が外す)
    this.playCard(playerIdx, P.hand.indexOf(chosen), true);
    this._clearNoChainIfIdle(); // 何も始まらずに終わった時(対象なし等)のため
  },

  seishun_kiben_target(playerIdx, response, pending) {
    if (response.idx >= 0) {
      let hand = this.G.players[playerIdx].hand;
      let card = hand[response.idx];
      if (!card || !(card.hero || card.heroine) || !this.checkLeg(card, playerIdx)) {
        // 弾く時は「今出せる候補」だけで選び直し。候補が無ければ解決を再開(動画復元と同じ作法)
        if (card) { this.log('青春詭弁:同名制限で出せない'); this.toast(card.name + ' は同名制限カードです', 'info', null, { only: playerIdx }); } // 選んだカードは手札に残るので、名前は本人にだけ
        let legal = this._legalHandHeroCandidates(playerIdx);
        if (legal.length === 0) { this._continueAfterPick(); return; }
        this.prompt(playerIdx, 'seishun_kiben_target', Object.assign({}, pending && pending.data, { targets: legal }));
        return;
      }
      hand.splice(response.idx, 1);
      this.toast(card.name + ' 無料投稿 (' + (card.power) + '/' + (card.toughness) + ')', 'summon', card.id);
      this._enterField(card, playerIdx, '青春詭弁');
    }
    this._continueAfterPick();
  },

  shuffle_confirm(playerIdx, response) {
    if (response.shuffle) {
      let dk = this.G.players[playerIdx].deck;
      for (let j = dk.length - 1; j > 0; j--) { let k = Math.floor(Math.random() * (j + 1)); [dk[j], dk[k]] = [dk[k], dk[j]]; }
      this.log('自分デッキシャッフル');
    }
    this.returnToChain(playerIdx);
  },

  asaki_peek(playerIdx, response, pending) {
    if (response.shuffle) {
      let opp = pending.data.oppPlayer, dk = this.G.players[opp].deck;
      for (let j = dk.length - 1; j > 0; j--) { let k = Math.floor(Math.random() * (j + 1)); [dk[j], dk[k]] = [dk[k], dk[j]]; }
      this.log('相手デッキシャッフル');
    }
    this.returnToChain(playerIdx);
  },

  nari_pick(playerIdx, response) {
    if (response.idx >= 0) {
      let dk = this.G.players[playerIdx].deck;
      let top5 = dk.slice(-5).reverse();
      let picked = top5[response.idx];
      if (picked) { let di = dk.indexOf(picked); if (di >= 0) { dk.splice(di, 1); this.G.players[playerIdx].hand.push(picked); this.log('NARI:' + picked.name + '→手札'); } }
    } else { this.log('NARI:選択なし→シャッフル'); }
    let dk = this.G.players[playerIdx].deck;
    for (let j = dk.length - 1; j > 0; j--) { let k = Math.floor(Math.random() * (j + 1)); [dk[j], dk[k]] = [dk[k], dk[j]]; }
    this.returnToChain(playerIdx);
  },

  free_play(playerIdx, response) {
    if (response.idx >= 0) {
      let hand = this.G.players[playerIdx].hand;
      let c = hand[response.idx];
      if (c && (c.hero || c.heroine) && this.checkLeg(c, playerIdx)) {
        hand.splice(response.idx, 1);
        this._enterField(c, playerIdx, '青春詭弁');
      }
    }
    this.returnToChain(playerIdx);
  },

  shinigami_destroy_target(playerIdx, response) {
    if (response.targetIdx >= 0 && response.pi >= 0 && response.pi < 2) {
      let target = this.G.players[response.pi].field[response.targetIdx];
      if (target) {
        let self = this, tName = target.name, tUid = target.uid, tPi = response.pi, p = playerIdx;
        this.G.effectStack.push({
          player: p, cardId: 'shinigami', description: '死神少女 → ' + tName + ' 確定除去(蘇生不可)', isActivated: true,
          resolve() {
            let t = self.G.players[tPi].field.find(f => f.uid === tUid);
            if (t) {
              self._executeDestroy(t, tPi);
              self.log('死神少女:' + tName + '破壊(蘇生不可)');
              self.toast('死神少女 → ' + tName + ' 破壊(蘇生不可)', 'destroy', 'shinigami');
            } else { self.log('死神少女:' + tName + '対象消滅'); }
            return '死神少女: ' + tName + ' 確定除去';
          }
        });
        let opp = playerIdx === 0 ? 1 : 0;
        if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
        return;
      }
    }
    this.returnToChain(playerIdx);
  },

  enchant_target(playerIdx, response) { this.handleEnchantTarget(playerIdx, response.fieldIdx); },

  // 大食冠 ゼラチネの捕食。タップと生贄(蘇生確認なしの破壊)は、ここ(対象選択に回答した時点)で払う。
  // 増える量は「生贄にしたカードの素の攻撃・HP」だけ(一時強化・エンチャント・全体強化・アークの弱体化は入れない)。
  // キャンセル・不正な回答・対象や捕食元がいない、のどれでも必ず returnToChain へ戻す(止まる経路を作らない)
  zeratine_eat_target(playerIdx, response, pending) {
    const p = playerIdx, opp = p === 0 ? 1 : 0;
    const field = this.G.players[p].field;
    const data = (pending && pending.data) || {};
    const src = field.find(f => f.uid === data.srcUid);
    const ti = (response && Number.isInteger(response.targetIdx)) ? response.targetIdx : -1;
    const offered = Array.isArray(data.targets) && data.targets.some(t => t.idx === ti);
    const target = offered ? field[ti] : null;
    if (!src || this._onceUsed(src, 'activated_zeratine_eat') || !target || target === src || target.type !== 'creature') { this.returnToChain(p); return; }
    const self = this, srcUid = src.uid, tName = target.name;
    const addP = target.power || 0, addT = target.toughness || 0;
    this._markOnce(src, 'activated_zeratine_eat'); // 生贄を払う時に「使った」印を付ける(対象選びをやめた時は付けない。打ち消されても使った扱い)
    this.G.lastAction = 'P' + (p + 1) + ': ゼラチネ 捕食(' + tName + ')';
    this._executeDestroy(target, p, '生贄');
    this.G.effectStack.push({
      player: p, cardId: 'zeratine', abilityId: 'zeratine_eat', description: 'ゼラチネ → 捕食(' + tName + ') +' + addP + '/+' + addT, isActivated: true,
      resolve() {
        const z = self.G.players[p].field.find(f => f.uid === srcUid);
        if (z) {
          z.counters = z.counters || [];
          z.counters.push({ power: addP, toughness: addT, source: 'zeratine_eat' });
          self.log('ゼラチネ:捕食 +' + addP + '/+' + addT);
          self.toast('ゼラチネ → +' + addP + '/+' + addT, 'effect', 'zeratine');
        } else { self.log('ゼラチネ:場にいないため捕食の強化は不発'); }
        return 'ゼラチネ: 捕食 +' + addP + '/+' + addT;
      }
    });
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
  },

  debuff_target(playerIdx, response) {
    let opp = playerIdx === 0 ? 1 : 0;
    if (response.targetIdx >= 0) {
      let target = this.G.players[opp].field[response.targetIdx];
      if (target && target.type === 'creature') {
        let self = this, tName = target.name, tUid = target.uid, tOpp = opp, p = playerIdx;
        this.G.effectStack.push({
          player: p, cardId: 'douga_henshuu', description: '動画編集 → ' + tName + ' -300/-300',
          resolve() {
            let t = self.G.players[tOpp].field.find(f => f.uid === tUid);
            if (t) {
              t.tempBuff.power -= 300; t.tempBuff.toughness -= 300;
              self.log('動画編集:' + tName + ' -300/-300');
            } else { self.log('動画編集:' + tName + '対象消滅'); }
          }
        });
        this.offerChain('play', opp);
        return;
      }
    }
    this.returnToChain(playerIdx);
  },

  buff_target(playerIdx, response) {
    if (response.targetIdx >= 0) {
      let target = this.G.players[playerIdx].field[response.targetIdx];
      if (target && target.type === 'creature') {
        let self = this, tName = target.name, tUid = target.uid, p = playerIdx;
        this.G.effectStack.push({
          player: p, cardId: 'super_chat', description: '投げ銭 → ' + tName + ' +300/+300',
          resolve() {
            let t = self.G.players[p].field.find(f => f.uid === tUid);
            if (t) { t.tempBuff.power += 300; t.tempBuff.toughness += 300; self.log('投げ銭:' + tName + ' +300/+300'); }
            else { self.log('投げ銭:対象消滅'); }
            return '投げ銭: ' + tName + ' +300/+300';
          }
        });
        if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(playerIdx === 0 ? 1 : 0); }
        else { this.offerChain('play', playerIdx === 0 ? 1 : 0); }
        return;
      }
    }
    this.returnToChain(playerIdx);
  },

  akapo_target(playerIdx, response) {
    if (response.targetIdx >= 0) {
      let target = this.G.players[playerIdx].field[response.targetIdx];
      if (target && target.type === 'creature') {
        let self = this, tName = target.name, tUid = target.uid, p = playerIdx;
        this.G.effectStack.push({
          player: p, cardId: 'akapo', description: 'あかぽ → ' + tName + ' +500/+0',
          resolve() {
            let t = self.G.players[p].field.find(f => f.uid === tUid);
            if (t) { t.tempBuff.power += 500; self.log('あかぽ:' + tName + ' +500/+0'); }
            else { self.log('あかぽ:対象消滅'); }
            return 'あかぽ: ' + tName + ' +500/+0';
          }
        });
        if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(playerIdx === 0 ? 1 : 0); }
        else { this.offerChain('play', playerIdx === 0 ? 1 : 0); }
        return;
      }
    }
    this.returnToChain(playerIdx);
  },

  // 勇者の聖剣の対象選択。正しい対象を選んだ時だけ応援3とタップを払い、即時に破壊する(スタックに積まない=割り込み・打ち消し不可)。
  // チェーンの途中で使った時は、破壊の後にそのチェーンへ戻る(returnToChain。チェーン外なら盤面を配るだけ)
  holy_sword_target(playerIdx, response, pending) {
    const p = playerIdx, data = (pending && pending.data) || {};
    const src = this.G.players[p].field.find(f => f.uid === data.srcUid);
    const ok = src && !src.tapped && this._holySwordActive(src) && this.avMana(p) >= 3 && response.targetIdx >= 0
      && this._holySwordTargets(p).some(t => t.idx === response.targetIdx && t.pi === response.pi);
    if (ok) {
      const t = this.G.players[response.pi].field[response.targetIdx];
      this.tapMana(3, p); src.tapped = true;
      // 演出の順: 聖剣のカットイン → 破壊の表示(_executeDestroy のトースト)。逆だと「破壊」が先に出てから聖剣が出る
      this.toast('勇者の聖剣 → ' + t.name + ' 破壊(蘇生不可)', 'destroy', 'holy_sword', { by: src.id }); // by=聖剣を持つ勇者(声はその勇者のもの)
      this._executeDestroy(t, response.pi, '破壊(蘇生不可)');
      this.log('勇者の聖剣:' + t.name + '破壊(蘇生不可)');
      // チェーンの途中でも、破壊した盤面をすぐ見せる(この後に積まれた効果の解決が続くと、それまで盤面が古いままになるため)。
      // broadcastState は通さない(死亡判定・後続処理は returnToChain の先で通常どおり走る)
      if (this.G.chainDepth > 0) this.emit('stateUpdate');
    }
    this.returnToChain(p);
  },

  yarakashi_target(playerIdx, response) {
    if (response.targetIdx >= 0 && response.pi >= 0 && response.pi < 2) {
      let target = this.G.players[response.pi].field[response.targetIdx];
      if (target) {
        this._executeDestroy(target, response.pi);
        this.log('サルベド猫のやらかし:' + target.name + '破壊(蘇生不可)');
        this.toast('サルベド猫のやらかし → ' + target.name + ' 破壊(蘇生不可)', 'destroy');
      }
    }
    this.returnToChain(playerIdx);
  },

  destroy_target(playerIdx, response) {
    if (response.targetIdx >= 0 && response.pi >= 0 && response.pi < 2) {
      let target = this.G.players[response.pi].field[response.targetIdx];
      if (target) {
        let self = this, tName = target.name, tUid = target.uid, tPi = response.pi, p = playerIdx;
        this.G.effectStack.push({
          player: p, cardId: 'kikaku_botsu', description: '企画ボツ → ' + tName + ' 破壊',
          resolve() {
            let t = self.G.players[tPi].field.find(f => f.uid === tUid);
            if (t) {
              self.destroyCreature(t, tPi);
              self.log('企画ボツ:' + tName + '破壊');
            } else { self.log('企画ボツ:' + tName + '対象消滅'); }
          }
        });
        this.offerChain('play', playerIdx === 0 ? 1 : 0);
        return;
      }
    }
    this.returnToChain(playerIdx);
  },

  mensetsu_target(playerIdx, response) {
    if (response.targetIdx >= 0 && response.pi >= 0 && response.pi < 2) {
      let target = this.G.players[response.pi].field[response.targetIdx];
      if (target && target.hero) {
        this.destroyCreature(target, response.pi);
        this.log('面接官ヒロイン:' + target.name + '破壊');
        this.toast('面接官ヒロイン → ' + target.name + ' 破壊', 'destroy');
        this.sweepDeadCreatures();
      }
    }
    this.returnToChain(playerIdx);
  },

  reichen_heal_target(playerIdx, response) {
    if (response.targetIdx >= 0) {
      let target = this.G.players[playerIdx].field[response.targetIdx];
      if (target && target.type === 'creature') {
        let self = this, tName = target.name, tUid = target.uid, p = playerIdx;
        this.G.effectStack.push({
          player: p, cardId: 'reichen', description: 'レイチェン → ' + tName + ' 全回復', isActivated: true,
          resolve() {
            let t = self.G.players[p].field.find(f => f.uid === tUid);
            if (t && self._isDying(t, p)) { self.log('レイチェン:' + tName + 'はHPが尽きているので回復しない'); }
            else if (t) { t.damage = 0; t._lethal = false; self.log('レイチェン:' + tName + 'のダメージ回復'); self.toast('レイチェン → ' + tName + ' 全回復', 'effect', 'reichen'); }
            else { self.log('レイチェン:' + tName + '対象消滅'); }
            return 'レイチェン: ' + tName + ' 全回復';
          }
        });
        let opp = playerIdx === 0 ? 1 : 0;
        if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
        return;
      }
    }
    this.returnToChain(playerIdx);
  },

  atria_heal_target(playerIdx, response, pending) {
    const src = this.G.players[playerIdx].field.find(f => f.uid === pending.data.srcUid);
    const pick = src && this.avMana(playerIdx) >= 1 ? this._atriaHealTargets(playerIdx).find(t => t.idx === response.targetIdx) : null;
    if (!pick) { this.returnToChain(playerIdx); return; }
    this.tapMana(1, playerIdx);
    let self = this, p = playerIdx, tName = pick.name, tUid = pick.uid;
    this.G.effectStack.push({
      player: p, cardId: 'atria', abilityId: 'atria_heal', description: 'アトリア → ' + tName + ' 全回復', isActivated: true,
      resolve() {
        let t = self.G.players[p].field.find(f => f.uid === tUid);
        if (t && self._isDying(t, p)) { self.log('アトリア:' + tName + 'はHPが尽きているので回復しない'); }
        else if (t) { t.damage = 0; t._lethal = false; self.log('アトリア:' + tName + 'のダメージ回復'); self.toast('アトリア → ' + tName + ' 全回復', 'effect', 'atria'); }
        else { self.log('アトリア:' + tName + '対象消滅'); }
        return 'アトリア: ' + tName + ' 全回復';
      }
    });
    let opp = playerIdx === 0 ? 1 : 0;
    if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
  },

  reichen_dmg_target(playerIdx, response) {
    let oppIdx = playerIdx === 0 ? 1 : 0;
    if (response.targetIdx >= 0) {
      let target = this.G.players[oppIdx].field[response.targetIdx];
      if (target && target.type === 'creature') {
        let self = this, tName = target.name, tUid = target.uid, tOpp = oppIdx, p = playerIdx;
        let src = this.G.players[playerIdx].field.find(f => f.id === 'reichen');
        if (src) src.tapped = true;
        this.tapMana(4, playerIdx);
        this.G.effectStack.push({
          player: p, cardId: 'reichen', description: 'レイチェン → ' + tName + 'に500ダメージ', isActivated: true,
          resolve() {
            let t = self.G.players[tOpp].field.find(f => f.uid === tUid);
            if (t) {
              t.damage = (t.damage || 0) + 500;
              self.log('レイチェン:' + tName + 'に500ダメージ');
              self.toast('レイチェン → ' + tName + ' 500ダメージ', 'destroy', 'reichen');
              if (t.damage >= self.getT(t, tOpp)) self.destroyCreature(t, tOpp);
            } else { self.log('レイチェン:' + tName + '対象消滅'); }
            return 'レイチェン: ' + tName + 'に500ダメージ';
          }
        });
        if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(oppIdx); } else { this.offerChain('play', oppIdx); }
        return;
      }
    }
    this.returnToChain(playerIdx);
  },

  sagi_recover_pick(playerIdx, response) {
    if (response.idx >= 0) {
      let grave = this.G.players[playerIdx].grave;
      if (response.idx < grave.length) {
        let self = this, p = playerIdx, cardName = grave[response.idx].name, graveIdx = response.idx;
        this.G.effectStack.push({
          player: p, cardId: 'sagi', description: 'サギ → ' + cardName + ' 墓地回収', isActivated: true,
          resolve() {
            let g = self.G.players[p].grave;
            let ci = g.findIndex(c => c.name === cardName);
            if (ci >= 0) {
              let card = g.splice(ci, 1)[0];
              self.G.players[p].hand.push(card);
              self.log('サギ:' + card.name + 'を墓地から手札へ');
              self.toast('サギ → ' + card.name + ' 墓地回収', 'effect', 'sagi');
            } else { self.log('サギ:' + cardName + '墓地になし'); }
            return 'サギ: ' + cardName + ' 墓地回収';
          }
        });
        let opp = playerIdx === 0 ? 1 : 0;
        if (this.G.chainContext === 'attack' || this.G.chainContext === 'block') { this.offerChainAttack(opp); } else { this.offerChain('play', opp); }
        return;
      }
    }
    this.returnToChain(playerIdx);
  },

  douga_fukugen_pick(playerIdx, response, pending) {
    if (response.idx >= 0) {
      let grave = this.G.players[playerIdx].grave;
      if (response.idx < grave.length) {
        let card = grave[response.idx];
        if (card.type !== 'creature' || !this.checkLeg(card, playerIdx)) {
          // 弾く時は「今出せる候補」だけで選び直し。候補が無ければ解決を再開(CPUの無限ループ防止)
          this.log('動画復元:' + card.name + (card.type !== 'creature' ? 'は投稿キャラではない' : '同名制限'));
          if (card.type === 'creature') this.toast(card.name + ' は同名制限カードです', 'info');
          let legal = this._legalGraveCreatureCandidates(playerIdx);
          if (legal.length === 0) { this._continueAfterPick(); return; }
          this.prompt(playerIdx, 'douga_fukugen_pick', Object.assign({}, pending.data, { cards: legal }));
          return;
        }
        grave.splice(response.idx, 1);
        this.toast('動画復元 → ' + card.name + ' 投稿', 'summon');
        this._enterField(card, playerIdx, '動画復元');
        this._continueAfterPick();
        return;
      }
    }
    this._continueAfterPick();
  },

  gomo_pick(playerIdx, response) {
    if (response.selected && response.selected.length > 0) {
      let heroines = this.G.players[playerIdx].deck.filter(d => d.heroine);
      let picked = response.selected.slice(0, 2).map(i => heroines[i]).filter(Boolean);
      picked.forEach(h => {
        let di = this.G.players[playerIdx].deck.indexOf(h);
        if (di >= 0) { this.G.players[playerIdx].deck.splice(di, 1); this.G.players[playerIdx].hand.push(h); this.log('ごも:' + h.name + '→手札'); }
      });
    }
    let dk = this.G.players[playerIdx].deck;
    for (let j = dk.length - 1; j > 0; j--) { let k = Math.floor(Math.random() * (j + 1)); [dk[j], dk[k]] = [dk[k], dk[j]]; }
    this.returnToChain(playerIdx);
  },

  sakamachi_pick(playerIdx, response) {
    if (response.idx >= 0) {
      let illustrators = this.G.players[playerIdx].deck.filter(d => d.subtype && d.subtype.some(s => s === 'イラストレーター'));
      let top3 = illustrators.slice(0, 3);
      let discarded = top3[response.idx];
      if (discarded) {
        let di = this.G.players[playerIdx].deck.indexOf(discarded);
        if (di >= 0) { this.G.players[playerIdx].deck.splice(di, 1); this.G.players[playerIdx].grave.push(discarded); this.log('坂街透:' + discarded.name + '→ゴミ箱'); }
        top3.forEach((c, i) => {
          if (i !== response.idx) {
            let di2 = this.G.players[playerIdx].deck.indexOf(c);
            if (di2 >= 0) { this.G.players[playerIdx].deck.splice(di2, 1); this.G.players[playerIdx].hand.push(c); this.log('坂街透:' + c.name + '→手札'); }
          }
        });
      }
    }
    let dk = this.G.players[playerIdx].deck;
    for (let j = dk.length - 1; j > 0; j--) { let k = Math.floor(Math.random() * (j + 1)); [dk[j], dk[k]] = [dk[k], dk[j]]; }
    this.returnToChain(playerIdx);
  },

  salvado_cat_pick(playerIdx, response, pending) {
    // response.selected = 選んだ4枚のインデックス配列(2026-11-29: 3枚→4枚。1枚がランダムでゴミ箱、残りが手札)
    if (Array.isArray(response.selected) && response.selected.length > 0) {
      let creators = this.G.players[playerIdx].deck.filter(d => d.subtype && d.subtype.some(s => ['クリエイター','管理者','ディレクター','ライター','イラストレーター','声優'].includes(s)));
      // 受け付けるのは「候補の中の番号・重複なし・ちょうど4枚(候補が4枚未満ならその枚数)」だけ。
      // 送られた番号をそのまま使うと、同じ札の二重取り・5枚以上の取得ができる。少ない枚数も通さない
      // (1枚だけ選ぶと、その1枚が必ずゴミ箱へ行く＝ランダムのはずの捨て札を選べてしまう。Codex 指摘)
      const need = Math.min(4, creators.length);
      const sel = response.selected;
      const valid = sel.length === need && sel.every((v, i) => Number.isInteger(v) && v >= 0 && v < creators.length && sel.indexOf(v) === i);
      if (!valid) {
        // 質問を出し直す(消したままだと、選択待ちのまま質問が無い状態になる)。答えなければ質問の時間切れが効く。
        // 出し直しのたびに制限時間が延びるので、3回受理できなければその席の負け(クリエイター捨ての選択と同じ扱い)
        pending._errors = (pending._errors || 0) + 1;
        if (pending._errors >= 3) { this.log('P' + (playerIdx + 1) + ' の選択を受理できなかったため終了'); this._terminate(playerIdx, 'prompt_timeout'); return; }
        this.prompt(playerIdx, 'salvado_cat_pick', pending.data);
        if (this.pendingPrompt[playerIdx]) this.pendingPrompt[playerIdx]._errors = pending._errors;
        return;
      }
      this._resolveSalvadoCatPicked(playerIdx, sel.map(i => creators[i]));
    }
    let dk = this.G.players[playerIdx].deck;
    for (let j = dk.length - 1; j > 0; j--) { let k = Math.floor(Math.random() * (j + 1)); [dk[j], dk[k]] = [dk[k], dk[j]]; }
    this.returnToChain(playerIdx);
  }
};

GameState.DECKOUT_LP = 200;
// 回数制限つきの能力の上限(書いていない能力は1回)。印は持ち主の次の番の開始(untapAll)で消える
GameState.ABILITY_USE_LIMIT = { create_token_jk: 2 };
// ボスラッシュで手札をシャッフルし直す WAVE(0始まりの stage で判定): WAVE 10, 15, 20, …
GameState.bossRushHandResetAt = (stage) => ((stage + 1) >= 10 && (stage + 1) % 5 === 0); // デッキ切れで引けない時に減る LP(自分の番の最初・1回につき)
module.exports = GameState;
