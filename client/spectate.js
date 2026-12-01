// 観戦(見るだけ): ロビーの「いま対戦中」・観戦中の画面・設定「観戦で自分の名前を出す」。サーバー側は server/spectate.js
// client.js の socket / _sockAuth / _playerNames / showModal / closeModal / showScreen / render / renderCard / getCardDB / applyPlayerNames / _assignNyanko を使う
// 決まり(オーナー): 手札は両者とも伏せる・操作はできない・名前は本人が出す設定にした時だけ(それ以外は「プレイヤーA／B」)
(function () {
  var PREF_KEY = 'salvado_spec_name';
  var lastId = null;      // 見ている対戦の合言葉(切れた時に見直すため)
  var watchCount = 0;     // 見ている人の数(自分を含む)
  var sizeCache = {};     // 手札1枚の大きさ(画面の向き・幅ごと)

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pref() { try { return localStorage.getItem(PREF_KEY) === '1'; } catch (e) { return false; } }
  // 席0=手前、席1=奥。名前はサーバーが決めたもの(出していない人は「プレイヤーA／B」)
  function nameOf(seat) { var n = (typeof _playerNames !== 'undefined' && _playerNames) ? _playerNames[seat] : null; return n || (seat === 0 ? 'プレイヤーA' : 'プレイヤーB'); }
  function short(n) { n = String(n); return n.length > 8 ? n.slice(0, 8) + '…' : n; }

  // ---- ロビー: いま対戦中 ----
  function renderLive(live, enabled) {
    var box = $('lobbyWatch'); if (!box) return;
    box.hidden = !enabled; if (!enabled) return;
    var chk = $('specNameChk'); if (chk) chk.checked = pref();
    var list = $('lobbyWatchList'), cnt = $('lobbyWatchCount'); if (!list) return;
    var items = (live && Array.isArray(live.list)) ? live.list : [];
    var total = (live && typeof live.count === 'number') ? live.count : items.length;
    if (cnt) cnt.textContent = total > 0 ? total + '件' : '';
    var h = '';
    items.forEach(function (m) {
      var w = parseInt(m.watchers, 10) || 0;
      h += '<div class="lb-recruit-item lb-watch-item"><span class="lb-watch-main"><span class="lb-watch-vs">' + esc(m.a) + ' <i>vs</i> ' + esc(m.b) + '</span>'
        + '<span class="lb-watch-sub">' + (parseInt(m.turn, 10) || 1) + 'ターン目' + (w > 0 ? '　👀 見ている人 ' + w : '') + '</span></span>'
        + '<button type="button" class="lb-sub gold lb-watch-go" data-watch="' + esc(m.id) + '">観戦する</button></div>';
    });
    if (!items.length) h = '<div class="lb-recruit-empty">いま対戦中の試合はありません。</div>';
    list.innerHTML = h;
    Array.prototype.forEach.call(list.querySelectorAll('.lb-watch-go'), function (b) { b.onclick = function () { watch(b.getAttribute('data-watch')); }; });
  }
  function watch(id) {
    if (!id) return;
    lastId = id;
    var s = $('lobbyStatus'); if (s) s.textContent = '観戦を始めます...';
    socket.emit('spectate', { id: id });
  }
  // 設定: 観戦している人に自分の名前を出す(既定はオフ。大会に出る時はオンにしてもらう)
  function setShowName(on) {
    on = !!on;
    try { localStorage.setItem(PREF_KEY, on ? '1' : '0'); } catch (e) {}
    try { _sockAuth.specName = on; } catch (e) {} // つなぎ直した時にも同じ設定が届くように
    socket.emit('specPref', { showName: on });
    var chk = $('specNameChk'); if (chk) chk.checked = on;
  }

  // ---- 観戦中の画面 ----
  function ensureChrome() {
    var g = $('gameScreen'); if (!g) return;
    g.classList.add('spectating');
    if (!$('specPill')) { var p = document.createElement('div'); p.id = 'specPill'; g.appendChild(p); }
    if (!$('specLeaveBtn')) { var b = document.createElement('button'); b.id = 'specLeaveBtn'; b.type = 'button'; b.textContent = '← 観戦をやめる'; b.onclick = leave; g.appendChild(b); }
    updatePill();
  }
  function updatePill() { var p = $('specPill'); if (p) p.innerHTML = '👀 観戦中' + (watchCount > 0 ? ' <span>見ている人 ' + watchCount + '</span>' : ''); }
  function onJoined() {
    try { closeModal(); } catch (e) {}
    try { _assignNyanko(); } catch (e) {} // 途中から見始めた時も、直接攻撃の演出が出せるように
    watchCount = 0;
    showScreen('gameScreen');
    ensureChrome();
  }
  // 手札1枚の大きさを、本物のカードを1枚だけ試しに描いて測る(裏向きの手札を、ふだんの手札と同じ大きさにするため)
  function measure(zone) {
    var key = zone.id + '|' + window.innerWidth + 'x' + window.innerHeight + '|' + document.body.className;
    if (sizeCache[key]) return sizeCache[key];
    var size = null;
    try {
      var c = getCardDB('kaera');
      if (c) {
        var keep = zone.innerHTML;
        zone.innerHTML = renderCard(Object.assign({ uid: 'spec_probe' }, c), 'hand', 0, false);
        var el = zone.querySelector('.mini-card');
        if (el && el.offsetWidth > 0 && el.offsetHeight > 0) size = { w: el.offsetWidth, h: el.offsetHeight };
        zone.innerHTML = keep;
      }
    } catch (e) {}
    if (size) sizeCache[key] = size;
    return size;
  }
  function fillHand(zone, n, label) {
    if (!zone) return null;
    var size = measure(zone);
    var st = size ? ' style="width:' + size.w + 'px;height:' + size.h + 'px;"' : '';
    var h = '<span class="label">' + esc(label) + '</span>';
    for (var i = 0; i < n; i++) h += '<div class="mini-card spec-back"' + st + '></div>';
    zone.innerHTML = h;
    return size;
  }
  // client.js の render() の最後に呼ばれる: 観戦している人向けに、名前・手札・操作ボタンを直す
  function afterRender(s) {
    if (!s) return;
    ensureChrome();
    var a = nameOf(0), b = nameOf(1), n = (s.me && typeof s.me.handCount === 'number') ? s.me.handCount : 0;
    var ph = $('phaseInfo'); if (ph) ph.textContent = ph.textContent.replace(/ \[(自分|相手)\]$/, ' [' + short(s.cp === 0 ? a : b) + 'の番]');
    var mi = $('myInfo'); if (mi) mi.textContent = mi.textContent + ' 手札' + n;
    var ol = document.querySelector('#oppMana .label'); if (ol) ol.textContent = ol.textContent.replace(/^相手の視聴者/, short(b) + 'の視聴者');
    var ml = document.querySelector('#myMana .label'); if (ml) ml.textContent = short(a) + 'の' + ml.textContent;
    var label = short(a) + 'の手札(' + n + ')';
    fillHand($('myHand'), n, label);
    fillHand($('myHandMobile'), n, label);
    var ctl = $('controls'); if (ctl) ctl.innerHTML = '';
    var arc = $('ctrlArc'); if (arc) arc.innerHTML = '';
    var sb = $('surrenderBtn'); if (sb) sb.style.display = 'none';
  }
  function turnBannerHTML(currentPlayer, turn) {
    return '<div class="turn-banner-text">' + esc(nameOf(currentPlayer === 1 ? 1 : 0)) + ' のターン</div><div class="turn-banner-turn">Turn ' + (parseInt(turn, 10) || 1) + '</div>';
  }
  function resultHTML(winner, reason) {
    var w = winner === 1 ? 1 : 0, l = 1 - w;
    var why = { life: esc(nameOf(l)) + ' のLPが0になりました', deckout: esc(nameOf(l)) + ' がデッキ切れでLP0になりました', surrender: esc(nameOf(l)) + ' が降参しました',
      afk: esc(nameOf(l)) + ' は時間切れ（操作なし）が続きました', prompt_timeout: esc(nameOf(l)) + ' は選択に応答しませんでした', disconnect: esc(nameOf(l)) + ' の接続が切れました' }[reason] || '';
    return '<div style="text-align:center;"><h3>対戦が終わりました</h3><div style="font-size:18px;font-weight:800;margin:6px 0;">' + esc(nameOf(w)) + ' の勝ち</div>'
      + (why ? '<div style="font-size:13px;color:#c0a860;margin:0 0 10px;">' + why + '</div>' : '')
      + '<button onclick="Spectate.leave()">ロビーに戻る</button></div>';
  }
  // 観戦をやめて、ふつうの対戦・待機に移る時: 観戦用の表示を外す(残ると操作ボタンが隠れたままになる)
  function cleanup() {
    lastId = null; watchCount = 0;
    var g = $('gameScreen'); if (g) g.classList.remove('spectating');
    ['specPill', 'specLeaveBtn'].forEach(function (id) { var e = $(id); if (e && e.parentNode) e.parentNode.removeChild(e); });
  }
  function leave() { try { socket.emit('stopSpectate'); } catch (e) {} lastId = null; location.reload(); }
  // 通信が切れてつながり直した: 席は無いので、同じ対戦を見直す
  function reconnect() { if (lastId) socket.emit('spectate', { id: lastId }); else location.reload(); }

  socket.on('watchInfo', function (d) { watchCount = (d && parseInt(d.count, 10)) || 0; updatePill(); });
  socket.on('specNames', function (d) {
    if (!window._isSpectator || !d || !Array.isArray(d.names)) return;
    _playerNames = d.names.slice(0, 2); applyPlayerNames(); render();
  });
  socket.on('spectateFailed', function (d) {
    var msg = (d && d.msg) || '観戦できませんでした';
    lastId = null;
    var s = $('lobbyStatus'); if (s) s.textContent = msg;
    if (window._isSpectator) { showModal('<h3>' + esc(msg) + '</h3><button onclick="location.reload()">ロビーに戻る</button>'); return; } // 見直そうとしたら終わっていた
    showModal('<h3>' + esc(msg) + '</h3><button onclick="closeModal()">OK</button>');
    if (window.SalvadoLobby && window.SalvadoLobby.refresh) window.SalvadoLobby.refresh();
  });

  window.Spectate = { renderLive: renderLive, watch: watch, setShowName: setShowName, onJoined: onJoined, afterRender: afterRender, turnBannerHTML: turnBannerHTML, resultHTML: resultHTML, leave: leave, cleanup: cleanup, reconnect: reconnect, nameOf: nameOf };
})();
