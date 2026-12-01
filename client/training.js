// トレーニングモード: 盤面を組む画面・保存・やり直し(サーバー側は server/training.js)
// client.js の socket / showModal / closeModal / getDisplayName / getMyDeckDef / getPlayerId / getCardDB / isHiddenNewCard / isCardLocked / DECK_CARDS を使う
(function () {
  var DRAFT_KEY = 'salvado_training_draft', SLOT_KEY = 'salvado_training_slot', AUTO_KEY = 'salvadoTrainingAuto', SLOTS = 5;
  // 上限は server/training.js の LIMITS と同じ(超えた分はサーバーでも切る)
  var LIM = { life: [100, 9900], mana: [0, 20], field: 10, hand: 15, grave: 40, enchant: 20 };
  var ZONES = [['field', '場'], ['hand', '手札'], ['grave', 'ゴミ箱']];
  var st = null, side = 'me', zone = 'field', query = '', kind = 'all';
  var target = -1; // エンチャントを付ける相手(今の盤面の場の番号。-1=選んでいない)

  function blank() { return { opp: 'dummy', me: { life: 2000, mana: 10, field: [], hand: [], grave: [] }, op: { life: 2000, mana: 10, field: [], hand: [], grave: [] } }; }
  function usable(id) { return !!getCardDB(id) && !isHiddenNewCard(id) && !isCardLocked(id); }
  function nameOf(id) { var c = getCardDB(id); return c ? c.name : id; }
  // 保存してあった盤面を読む時も、今使えるカードだけにする(壊れたデータ・公開前のカードで止まらないように)
  function normalize(o) {
    var b = blank(); if (!o || typeof o !== 'object') return b;
    b.opp = o.opp === 'cpu' ? 'cpu' : 'dummy';
    ['me', 'op'].forEach(function (s) {
      var x = o[s] || {};
      ['life', 'mana'].forEach(function (k) { var n = parseInt(x[k], 10); if (!isNaN(n)) b[s][k] = Math.min(LIM[k][1], Math.max(LIM[k][0], n)); });
      ZONES.forEach(function (z) {
        (Array.isArray(x[z[0]]) ? x[z[0]] : []).forEach(function (e) {
          var id = e && typeof e === 'object' ? e.id : e; // 場は { id, en }。エンチャントを付けられなかった頃の保存(文字だけ)も読める
          if (typeof id !== 'string' || !usable(id) || whyNot(b[s], z[0], id)) return;
          if (z[0] !== 'field') { b[s][z[0]].push(id); return; }
          var f = { id: id, en: [] };
          (e && Array.isArray(e.en) ? e.en : []).forEach(function (x2) { if (typeof x2 === 'string' && usable(x2) && !whyNotEn(f, x2)) f.en.push(x2); });
          b[s].field.push(f);
        });
      });
    });
    return b;
  }
  // そこに置けない理由(置けるなら空文字)
  function whyNot(sd, z, id) {
    var c = getCardDB(id);
    if (sd[z].length >= LIM[z]) return (z === 'field' ? '場' : z === 'hand' ? '手札' : 'ゴミ箱') + 'は' + LIM[z] + '枚までです';
    if (z === 'field' && c.type !== 'creature') return '場に置けるのは投稿キャラだけです';
    if (z === 'field' && (c.hero || c.heroine) && sd.field.some(function (f) { return f.id === id; })) return '主人公・ヒロインの同名は場に1体までです';
    return '';
  }
  // そのキャラにエンチャントを付けられない理由
  function whyNotEn(f, id) {
    var c = getCardDB(id), t = getCardDB(f.id);
    if (!c || c.type !== 'enchantment') return 'エンチャントではありません';
    if (f.en.length >= LIM.enchant) return 'エンチャントは1体に' + LIM.enchant + '枚までです';
    if (id === 'holy_sword' && (t.subtype || []).indexOf('勇者') < 0) return '勇者の聖剣は勇者にだけ付けられます';
    return '';
  }
  function get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function keep() { put(DRAFT_KEY, st); }

  function fieldChip(f, i) {
    var on = zone === 'field' && target === i;
    return '<span class="tr-unit' + (on ? ' on' : '') + '"><button type="button" class="tr-chip" onclick="event.stopPropagation();Training.pick(' + i + ')">' + nameOf(f.id) + (on ? '' : ' ＋') + '</button>'
      + f.en.map(function (e, n) { return '<button type="button" class="tr-chip en" onclick="event.stopPropagation();Training.removeEn(' + i + ',' + n + ')">' + nameOf(e) + ' ×</button>'; }).join('')
      + '<button type="button" class="tr-chip del" onclick="event.stopPropagation();Training.remove(\'field\',' + i + ')">×</button></span>';
  }
  function zonesHTML() {
    var sd = st[side];
    return ZONES.map(function (z) {
      var k = z[0];
      return '<div class="tr-zone' + (zone === k ? ' on' : '') + '" onclick="Training.zone(\'' + k + '\')"><div class="tr-zn">' + z[1] + ' <small>' + sd[k].length + '/' + LIM[k] + '</small></div><div class="tr-chips">'
        + (sd[k].length ? sd[k].map(function (id, i) { if (k === 'field') return fieldChip(id, i); return '<button type="button" class="tr-chip" onclick="event.stopPropagation();Training.remove(\'' + k + '\',' + i + ')">' + nameOf(id) + ' ×</button>'; }).join('') : '<span class="tr-empty">' + (zone === k ? '下の一覧から選ぶ' : 'タップして選ぶ') + '</span>') + '</div></div>';
    }).join('');
  }
  function listHTML() {
    var q = query.trim();
    var rows = DECK_CARDS.filter(function (d) {
      if (!usable(d.id)) return false;
      var c = getCardDB(d.id);
      if (zone === 'field' && c.type !== (target >= 0 ? 'enchantment' : 'creature')) return false;
      if (zone !== 'field' && kind !== 'all' && c.type !== kind) return false;
      return !q || c.name.indexOf(q) >= 0;
    });
    return rows.length ? rows.map(function (d) { var c = getCardDB(d.id); return '<button type="button" class="tr-card" onclick="Training.add(\'' + d.id + '\')"><b>' + c.cost + '</b>' + c.name + (c.type === 'creature' ? '<small>' + c.power + '/' + c.toughness + '</small>' : '') + '</button>'; }).join('') : '<div class="tr-empty">見つかりません</div>';
  }
  function refresh() {
    var z = document.getElementById('trZones'), l = document.getElementById('trList'), kd = document.getElementById('trKinds');
    if (z) z.innerHTML = zonesHTML();
    if (l) l.innerHTML = listHTML();
    if (kd) kd.style.display = zone === 'field' ? 'none' : '';
    var tg = document.getElementById('trTarget');
    if (tg) { var f = zone === 'field' && target >= 0 ? st[side].field[target] : null; tg.style.display = f ? '' : 'none'; tg.innerHTML = f ? '<b>' + nameOf(f.id) + '</b> に付けるエンチャントを選ぶ <button type="button" class="tr-mini" onclick="Training.pick(-1)">キャラを選ぶに戻る</button>' : ''; }
    keep();
  }
  function msg(t) { var m = document.getElementById('trMsg'); if (m) m.textContent = t || ''; }
  function seg(cur, items, fn) { return items.map(function (x) { return '<button type="button" class="tr-seg' + (cur === x[0] ? ' on' : '') + '" onclick="Training.' + fn + '(\'' + x[0] + '\')">' + x[1] + '</button>'; }).join(''); }

  function render() {
    var sd = st[side], h = '<div class="tr-wrap"><div class="qm-title">🛠 トレーニング</div>';
    h += '<div class="tr-row"><span>相手</span>' + seg(st.opp, [['dummy', '動かない'], ['cpu', 'CPU']], 'opp') + '</div>';
    h += '<div class="tr-row">' + seg(side, [['me', '自分の盤面'], ['op', '相手の盤面']], 'side') + '</div>';
    h += '<div class="tr-row"><label>LP <input id="trLife" type="number" inputmode="numeric" min="100" max="9900" step="100" value="' + sd.life + '" onchange="Training.num(\'life\',this)"></label>'
      + '<label>応援 <input id="trMana" type="number" inputmode="numeric" min="0" max="20" value="' + sd.mana + '" onchange="Training.num(\'mana\',this)"></label>'
      + '<button type="button" class="tr-mini" onclick="Training.clear()">この盤面を空に</button></div>';
    h += '<div id="trZones">' + zonesHTML() + '</div><div id="trTarget" class="tr-target" style="display:none"></div><div id="trMsg" class="tr-msg"></div>';
    h += '<div class="tr-row"><input id="trQ" type="text" placeholder="カード名で探す" value="' + query.replace(/[&<>"]/g, '') + '" oninput="Training.search(this.value)"></div>';
    h += '<div class="tr-row" id="trKinds" style="' + (zone === 'field' ? 'display:none' : '') + '">' + seg(kind, [['all', '全部'], ['creature', 'キャラ'], ['support', 'サポート'], ['enchantment', 'エンチャント']], 'kind') + '</div>';
    h += '<div id="trList" class="tr-list">' + listHTML() + '</div>';
    h += '<div class="tr-row tr-slots">' + [0, 1, 2, 3, 4].slice(0, SLOTS).map(function (i) { var has = !!get(SLOT_KEY + i); return '<span class="tr-slot">保存' + (i + 1) + '<br><button type="button" class="tr-mini" onclick="Training.save(' + i + ')">保存</button>' + (has ? '<button type="button" class="tr-mini load" onclick="Training.load(' + i + ')">読込</button>' : '') + '</span>'; }).join('') + '</div>';
    h += '<div class="tr-note">山札は今のデッキ（シャッフル）。戦績には残りません。</div>';
    h += '<div class="qm-menu"><button class="qm-btn cyan" onclick="Training.start()">スタート</button></div><div class="tr-back"><button class="qm-back" onclick="showQuestSelect()">戻る</button></div></div>';
    showModal(h, 'pop');
    refresh();
  }

  var T = window.Training = {
    open: function () { if (!st) st = normalize(get(DRAFT_KEY)); render(); },
    opp: function (v) { st.opp = v; keep(); render(); },
    side: function (v) { side = v; target = -1; render(); },
    zone: function (v) { if (zone === 'field' && v === 'field' && target >= 0) target = -1; zone = v; if (v !== 'field') target = -1; msg(''); refresh(); },
    pick: function (i) { target = (zone === 'field' && target === i) ? -1 : i; zone = 'field'; query = ''; var q = document.getElementById('trQ'); if (q) q.value = ''; msg(''); refresh(); },
    removeEn: function (i, n) { st[side].field[i].en.splice(n, 1); msg(''); refresh(); },
    kind: function (v) { kind = v; render(); },
    search: function (v) { query = v; var l = document.getElementById('trList'); if (l) l.innerHTML = listHTML(); },
    num: function (k, el) { var n = parseInt(el.value, 10); if (isNaN(n)) n = st[side][k]; n = Math.min(LIM[k][1], Math.max(LIM[k][0], n)); st[side][k] = n; el.value = n; keep(); },
    add: function (id) {
      var f = zone === 'field' && target >= 0 ? st[side].field[target] : null;
      var w = !usable(id) ? 'このカードはまだ使えません' : f ? whyNotEn(f, id) : whyNot(st[side], zone, id);
      msg(w); if (w) return;
      if (f) f.en.push(id); else st[side][zone].push(zone === 'field' ? { id: id, en: [] } : id);
      refresh();
    },
    remove: function (z, i) { st[side][z].splice(i, 1); if (z === 'field') target = -1; msg(''); refresh(); },
    clear: function () { var b = blank()[side]; st[side] = b; target = -1; keep(); render(); },
    save: function (i) { if (get(SLOT_KEY + i) && !confirm('保存' + (i + 1) + 'を上書きしますか？')) return; var ok = put(SLOT_KEY + i, st); render(); msg(ok ? '保存' + (i + 1) + 'に保存しました' : '保存できませんでした'); },
    load: function (i) { st = normalize(get(SLOT_KEY + i)); target = -1; keep(); render(); msg('保存' + (i + 1) + 'を読み込みました'); },
    start: function () {
      ['life', 'mana'].forEach(function (k) { var el = document.getElementById(k === 'life' ? 'trLife' : 'trMana'); if (el) T.num(k, el); });
      closeModal(); T.send();
    },
    send: function () {
      socket.emit('trainingMatch', { name: getDisplayName(), deck: getMyDeckDef(), playerId: getPlayerId(), setup: st });
      var s = document.getElementById('lobbyStatus'); if (s) s.textContent = 'トレーニング開始...';
    },
    // 対戦中のメニューから: 同じ盤面でやり直す / 盤面を組み直す(どちらも再読込して始める)
    retry: function () { try { sessionStorage.setItem(AUTO_KEY, 'start'); } catch (e) {} location.reload(); },
    edit: function () { try { sessionStorage.setItem(AUTO_KEY, 'edit'); } catch (e) {} location.reload(); },
    // 再読込後に続きを始める(index.html の起動処理から呼ぶ)。始めた時は true
    afterReload: function () {
      var v = null; try { v = sessionStorage.getItem(AUTO_KEY); sessionStorage.removeItem(AUTO_KEY); } catch (e) {}
      if (v !== 'start' && v !== 'edit') return false;
      // 解除情報を読み終えてから(読む前だと、報酬カード・公開スイッチ付きのカードが盤面から外れてしまう)。
      // 読み込み中は待ち、失敗していたら読み直す。約10秒待っても読めない時は、下書きに触らずにやめる(Codex指摘: 決まった時間だけ待つと、遅い回線でカードが外れる)
      var n = 0;
      var go = function () {
        if (_unlocked) { st = normalize(get(DRAFT_KEY)); if (v === 'start') T.send(); else render(); return; }
        if (n++ >= 20) { showModal('<div style="text-align:center;"><h3>カード情報を読み込めませんでした</h3><p>通信の良い所で、もう一度お試しください。盤面はそのまま残っています。</p><button onclick="Training.' + (v === 'start' ? 'retry' : 'edit') + '()">もう一度</button> <button onclick="closeModal()">閉じる</button></div>'); return; }
        if (!_unlockLoading) loadUnlocks();
        setTimeout(go, 500);
      };
      go();
      return true;
    },
    resultHTML: function (youWin, reason) {
      var t = reason === 'surrender' ? 'トレーニングを終わりました' : youWin ? '相手のLPを0にした' : '自分のLPが0になった';
      return '<div style="text-align:center;"><h3>' + t + '</h3>'
        + '<button onclick="Training.retry()">もう一度</button> <button onclick="Training.edit()">盤面を組み直す</button> <button onclick="location.reload()">ロビーに戻る</button></div>';
    }
  };
})();
