// ロビー掲示板(第1段階) — client.js / account.js の後に読み込む
(function(){
  // タブはサーバー(/board/topics)が正。取得できない時だけこの既定を使う
  var TOPICS = [
    { key: 'recruit', label: '対戦募集', icon: 'img/lobby_icon_room.png' },
    { key: 'deck',    label: 'デッキ・質問', icon: 'img/lobby_icon_deck.png' },
    { key: 'chat',    label: '雑談', icon: 'img/lobby_icon_cards.png' },
  ];
  var pickedCard = null; // 添付するカードID
  var PRESETS = ['初心者歓迎！ゆっくり対戦しよう', '誰でも歓迎', '新しいデッキを試したい', 'ガチ対戦しよう']; // 募集の定型文(タップで入る)
  var BODY_MAX = 200;
  var RULES = '掲示板のルール\n\n・誰かを傷つける言葉、差別的な言葉は書かない\n・URL、LINEやSNSのID、電話番号などの連絡先は書かない\n・個人情報(本名・学校・住所など)は書かない\n・宣伝・勧誘はしない\n\n違反した投稿は運営が削除し、繰り返す場合は投稿できなくなります。\n困った投稿を見つけたら「通報」で教えてください。';
  var LS_RULES = 'salvado_board_rules_ok', LS_AVATAR = 'salvado_board_avatar', LS_TOPIC = 'salvado_board_topic', LS_TPL = 'salvado_recruit_tpl';
  function myTpl(){ try { return (localStorage.getItem(LS_TPL) || '').slice(0, BODY_MAX); } catch(e){ return ''; } } // 自分の定型文(前回出した募集文を覚えておく)
  var cur = null, loading = false, pollTimer = null, recruitPending = false, lastList = [], canMod = false, curNotice = null;
  var lastData = null, replyOpen = null, replyDraft = '', expandedReplies = {}; // 返信の入力欄(1つだけ開く)と下書き、返信の全件表示

  function $(id){ return document.getElementById(id); }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function base(){ return (typeof API_BASE !== 'undefined' && API_BASE) ? API_BASE : ''; }
  function token(){ try { return localStorage.getItem('salvado_auth_token'); } catch(e){ return null; } }
  function loggedIn(){ return !!(window.SalvadoAccount && window.SalvadoAccount.isLoggedIn && window.SalvadoAccount.isLoggedIn()); }
  function myId(){ try { return localStorage.getItem('salvado_player_id'); } catch(e){ return null; } }
  function avatar(){ var a = parseInt(localStorage.getItem(LS_AVATAR)) || 1; return (a >= 1 && a <= 4) ? a : 1; }
  function api(path, opts){
    opts = opts || {};
    var h = { 'Content-Type': 'application/json' };
    if (token()) h['Authorization'] = 'Bearer ' + token();
    return fetch(base() + path, { method: opts.method || 'GET', headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function(r){ return r.json().then(function(j){ if (!r.ok) throw new Error(j && j.error || 'エラー'); return j; }); });
  }
  function ago(iso){
    var d = (Date.now() - new Date(iso).getTime()) / 1000;
    if (d < 60) return 'たった今'; if (d < 3600) return Math.floor(d/60) + '分前'; if (d < 86400) return Math.floor(d/3600) + '時間前';
    var t = new Date(iso); return (t.getMonth()+1) + '/' + t.getDate();
  }

  // ---- 描画 ----
  function renderTabs(){
    var el = $('boardTabs'); if (!el) return;
    el.innerHTML = TOPICS.map(function(t){ return '<button data-topic="' + t.key + '" class="' + (t.key === cur ? 'on' : '') + '"><img class="lb-chip-ic" src="' + t.icon + '" alt=""> ' + t.label + '</button>'; }).join('');
    Array.prototype.forEach.call(el.querySelectorAll('button'), function(b){ b.onclick = function(){ setTopic(b.getAttribute('data-topic')); }; });
  }
  function renderCompose(){
    var el = $('boardCompose'); if (!el) return;
    var draft = $('boardText') ? $('boardText').value : '', noticeDraft = $('boardNoticeText') ? $('boardNoticeText').value : ''; // 再描画で入力中の文章を消さない
    if (!loggedIn()) {
      el.innerHTML = '<div class="board-guest">投稿するにはアカウント登録（無料）が必要です<br><button type="button" class="acct-btn primary" id="boardLoginBtn">アカウント登録 / ログイン</button></div>';
      var b = $('boardLoginBtn'); if (b) b.onclick = function(){ if (window.SalvadoAccount) window.SalvadoAccount.openLogin(); };
      return;
    }
    var recruit = cur === 'recruit';
    var modBox = canMod ? '<div class="board-modbox"><b>運営メニュー</b>' + (curNotice ? '<div class="board-notice"><b>いまロビーに出ているお知らせ</b><div>' + esc(curNotice.body).replace(/\n/g,'<br>') + '</div><button type="button" class="board-noticedel" data-id="' + curNotice.id + '">お知らせを消す</button></div>' : '<div class="board-avnote">いまロビーに出ているお知らせはありません</div>') + '<textarea id="boardNoticeText" rows="2" maxlength="500" placeholder="運営からのお知らせ（ロビーの上に1件だけ表示されます）"></textarea><div class="board-compose-row"><span class="board-avnote">あなたはモデレーターです。全投稿の削除・復活ができます</span><button type="button" class="lb-sub" id="boardNoticeBtn">お知らせを投稿</button></div></div>' : '';
    el.innerHTML = modBox +
      '<div class="board-avatars">' + [1,2,3,4].map(function(i){ return '<img src="img/nyanko/p' + i + '.png" data-av="' + i + '" class="' + (i === avatar() ? 'on' : '') + '" alt="アイコン' + i + '">'; }).join('') + '<span class="board-avnote">アイコン</span></div>' +
      (recruit ? '<div class="board-presets">' + (myTpl() && PRESETS.indexOf(myTpl()) < 0 ? '<button type="button" class="board-preset mine" data-t="' + esc(myTpl()) + '" title="前回の募集文">★ ' + esc(myTpl().length > 18 ? myTpl().slice(0, 18) + '…' : myTpl()) + '</button>' : '') + PRESETS.map(function(t){ return '<button type="button" class="board-preset" data-t="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>' : '') +
      '<textarea id="boardText" maxlength="' + BODY_MAX + '" rows="2" placeholder="' + (recruit ? '募集メッセージ（上のボタンで入れてもOK）' : 'メッセージを入力（' + BODY_MAX + '文字まで）') + '"></textarea>' +
      '<div class="board-cardrow"><button type="button" class="board-cardbtn" id="boardCardBtn">🃏 カードを添付</button><span id="boardCardChip" class="board-cardchip"></span></div>' +
      '<div id="boardCardPicker" class="board-cardpicker" hidden></div>' +
      '<div class="board-compose-row"><span id="boardCount" class="board-count">0/' + BODY_MAX + '</span>' +
      (recruit ? '<button type="button" class="lb-sub gold" id="boardRecruitBtn">ルームを作って募集</button>' : '<button type="button" class="lb-sub gold" id="boardPostBtn">投稿する</button>') +
      '</div><div id="boardMsg" class="board-msg"></div>' +
      '<div class="board-blocks"><a href="#" id="boardBlocksLink">ブロック中のユーザーを見る</a><div id="boardBlocksList"></div></div>';
    Array.prototype.forEach.call(el.querySelectorAll('.board-avatars img'), function(img){ img.onclick = function(){ localStorage.setItem(LS_AVATAR, img.getAttribute('data-av')); renderCompose(); }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-preset'), function(b){ b.onclick = function(){ var ta = $('boardText'); if (!ta) return; ta.value = b.getAttribute('data-t'); if ($('boardCount')) $('boardCount').textContent = ta.value.length + '/' + BODY_MAX; ta.focus(); }; });
    var ta = $('boardText'); ta.oninput = function(){ $('boardCount').textContent = [...ta.value].length + '/' + BODY_MAX; };
    if (draft) { ta.value = draft; ta.oninput(); }
    else if (recruit && myTpl()) { ta.value = myTpl(); ta.oninput(); } // 前回の募集文を最初から入れておく(消して書き直してもよい)
    if (noticeDraft && $('boardNoticeText')) $('boardNoticeText').value = noticeDraft;
    if ($('boardPostBtn')) $('boardPostBtn').onclick = function(){ submit(null); };
    var cb = $('boardCardBtn'); if (cb) cb.onclick = togglePicker; renderCardChip();
    var bl = $('boardBlocksLink'); if (bl) bl.onclick = function(e){ e.preventDefault(); showBlocks(); };
    Array.prototype.forEach.call(el.querySelectorAll('.board-noticedel'), function(b){ b.onclick = function(){ if (!confirm('ロビーのお知らせを消しますか？')) return; api('/board/notice/' + b.getAttribute('data-id'), { method: 'DELETE' }).then(function(){ curNotice = null; renderCompose(); load(); if (window.SalvadoLobby) window.SalvadoLobby.refresh(); }).catch(function(e){ alert(e.message); }); }; });
    var nb = $('boardNoticeBtn'); if (nb) nb.onclick = function(){ var t = $('boardNoticeText'); var body = t && t.value.trim(); if (!body) { msg('お知らせの本文を入力してください'); return; } if (!confirm('この内容を「運営からのお知らせ」としてロビーの上に出しますか？（前のお知らせは消えます）')) return; api('/board/notice', { method: 'POST', body: { body: body } }).then(function(){ t.value = ''; msg('お知らせを出しました', true); load(); }).catch(function(e){ msg(e.message); }); };
    if ($('boardRecruitBtn')) $('boardRecruitBtn').onclick = startRecruit;
  }
  function renderList(data){
    var el = $('boardList'); if (!el || !data) return;
    lastData = data;
    // 入力中の返信欄があれば、描き直した後にフォーカスと文字位置を戻す(30秒ごとの自動更新で入力が途切れないように)
    var act = document.activeElement, caret = null;
    if (act && act.classList && act.classList.contains('board-replytext')) caret = { s: act.selectionStart, e: act.selectionEnd, top: act.scrollTop };
    var h = '';
    // 運営お知らせはロビー上部の猫耳パネルに出す(掲示板には出さない)。運営が消す操作は運営メニューに置く
    var prevNotice = curNotice; curNotice = data.notice || null; if (canMod && String(prevNotice && prevNotice.id) !== String(curNotice && curNotice.id)) renderCompose();
    if (!data.posts.length) h += '<div class="board-empty">' + (cur === 'recruit' ? 'いま募集はありません。「ルームを作って募集」で最初の1人になろう！' : 'まだ投稿がありません。最初の1件を書いてみよう！') + '</div>';
    // 投稿1件(トップレベルも返信も同じ部品。返信は小さめで親の下にぶら下がる)
    function postHtml(p, isReply){
      var badge = (!isReply && p.roomId) ? (p.roomOpen ? '<button type="button" class="board-join" data-room="' + esc(p.roomId) + '">参加する</button>' : '<span class="board-closed">募集終了</span>') : '';
      var modBadges = canMod ? ((p.hidden ? '<span class="board-badge hidden">非表示中</span>' : '') + (p.reports ? '<span class="board-badge report">通報' + p.reports + '</span>' : '')) : '';
      var canReply = !isReply && p.topic !== 'recruit' && loggedIn() && !p.hidden;
      var html = '<div class="board-post' + (isReply ? ' reply' : '') + (p.topic === 'recruit' ? ' recruit' : '') + (p.hidden ? ' is-hidden' : '') + '" data-id="' + p.id + '">' +
        '<img class="board-av" src="img/nyanko/p' + (p.avatar || 1) + '.png" alt="">' +
        '<div class="board-main"><div class="board-head"><span class="board-name">' + esc(p.name) + '</span>' + modBadges + '<span class="board-time">' + ago(p.createdAt) + '</span></div>' +
        '<div class="board-body">' + esc(p.body).replace(/\n/g,'<br>') + '</div>' +
        (p.card ? '<div class="board-card" data-cid="' + esc(p.card.id) + '">' + (p.card.art ? '<img src="' + esc(p.card.art) + '" style="' + esc(p.card.artStyle || '') + '" alt="">' : '') + '<span>' + esc(p.card.name) + '</span></div>' : '') +
        '<div class="board-actions">' +
          '<button type="button" class="board-like' + (p.liked ? ' on' : '') + '" data-id="' + p.id + '">♥ <span>' + p.likes + '</span></button>' + badge +
          (canReply ? '<button type="button" class="board-replybtn" data-id="' + p.id + '">返信' + (p.replyCount ? ' ' + p.replyCount : '') + '</button>' : '') +
          (p.mine ? '<button type="button" class="board-del" data-id="' + p.id + '">削除</button>' :
            '<button type="button" class="board-report" data-id="' + p.id + '">通報</button><button type="button" class="board-block" data-uid="' + esc(p.userId) + '" data-name="' + esc(p.name) + '">ブロック</button>' +
            (canMod ? (p.hidden ? '<button type="button" class="board-restore" data-id="' + p.id + '">復活</button>' : '<button type="button" class="board-del mod" data-id="' + p.id + '">運営削除</button>') : '')) +
        '</div>';
      if (!isReply) {
        var reps = p.replies || [];
        var collapsed = reps.length > 3 && !expandedReplies[p.id];
        var shown = collapsed ? reps.slice(reps.length - 3) : reps;
        var blockedN = parseInt(p.blockedReplies) || 0; // ブロック中の人の返信の数(中身は来ない)
        if (reps.length || replyOpen === p.id || blockedN > 0) {
          html += '<div class="board-replies">' +
            (collapsed ? '<button type="button" class="board-replymore" data-id="' + p.id + '">前の ' + (reps.length - 3) + ' 件の返信を表示</button>' : '') +
            shown.map(function(r){ return postHtml(r, true); }).join('') +
            (blockedN > 0 ? '<div class="board-blockednote">ブロック中の人の返信が ' + blockedN + ' 件あります（表示していません）<button type="button" class="board-blockedopen">ブロック中のユーザーを見る</button></div>' : '') +
            (replyOpen === p.id ? '<div class="board-replybox"><textarea class="board-replytext" maxlength="' + BODY_MAX + '" rows="2" placeholder="返信を入力（' + BODY_MAX + '文字まで）">' + esc(replyDraft) + '</textarea><div class="board-compose-row"><button type="button" class="board-replycancel">やめる</button><button type="button" class="lb-sub gold board-replysend" data-id="' + p.id + '">返信する</button></div><div class="board-msg board-replymsg"></div></div>' : '') +
          '</div>';
        }
      }
      return html + '</div></div>';
    }
    data.posts.forEach(function(p){ h += postHtml(p, false); });
    el.innerHTML = h;
    if (caret) { var ta2 = el.querySelector('.board-replytext'); if (ta2) { try { ta2.focus({ preventScroll: true }); ta2.setSelectionRange(caret.s, caret.e); ta2.scrollTop = caret.top; } catch(e){} } }
    Array.prototype.forEach.call(el.querySelectorAll('.board-like'), function(b){ b.onclick = function(){ like(b); }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-report'), function(b){ b.onclick = function(){ report(b.getAttribute('data-id')); }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-block'), function(b){ b.onclick = function(){ block(b.getAttribute('data-uid'), b.getAttribute('data-name')); }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-del'), function(b){ b.onclick = function(){ del(b.getAttribute('data-id')); }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-join'), function(b){ b.onclick = function(){ joinRecruit(b.getAttribute('data-room')); }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-card'), function(b){ b.onclick = function(){ showCardBig(b.getAttribute('data-cid')); }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-replybtn'), function(b){ b.onclick = function(){ var id = parseInt(b.getAttribute('data-id')); if (replyOpen !== id) replyDraft = ''; replyOpen = id; renderList(lastData); var ta = el.querySelector('.board-replytext'); if (ta) ta.focus(); }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-blockedopen'), function(b){ b.onclick = function(){ var box = $('boardBlocksList'); if (!box) return; showBlocks(); try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch(e){ try { box.scrollIntoView(); } catch(e2){} } }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-replymore'), function(b){ b.onclick = function(){ expandedReplies[b.getAttribute('data-id')] = true; renderList(lastData); }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-replycancel'), function(b){ b.onclick = function(){ replyOpen = null; replyDraft = ''; renderList(lastData); }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-replytext'), function(t){ t.oninput = function(){ replyDraft = t.value; }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-replysend'), function(b){ b.onclick = function(){ sendReply(parseInt(b.getAttribute('data-id')), b); }; });
    Array.prototype.forEach.call(el.querySelectorAll('.board-restore'), function(b){ b.onclick = function(){ if (!confirm('この投稿を表示に戻しますか？（通報もリセットされます）')) return; api('/board/posts/' + b.getAttribute('data-id') + '/restore', { method: 'POST' }).then(load).catch(function(e){ alert(e.message); }); }; });
  }
  function msg(text, ok){ var m = $('boardMsg'); if (m) { m.textContent = text || ''; m.className = 'board-msg' + (ok ? ' ok' : ''); } }

  // ---- データ ----
  var loadSeq = 0;
  function load(){
    if (!cur) return;
    var topic = cur, seq = ++loadSeq; // 取得中にタブが切り替わった古い応答は捨てる
    api('/board/posts?topic=' + topic).then(function(d){ if (seq !== loadSeq || topic !== cur) return; lastList = d.posts; var wasMod = canMod; canMod = !!d.canMod; if (canMod !== wasMod) renderCompose(); renderList(d); }).catch(function(e){ if (seq !== loadSeq || topic !== cur) return; var el = $('boardList'); if (el) el.innerHTML = '<div class="board-empty">読み込みに失敗しました（' + esc(e.message) + '）</div>'; });
  }
  function setTopic(t){ cur = t; try { localStorage.setItem(LS_TOPIC, t); } catch(e){} renderTabs(); renderCompose(); var el = $('boardList'); if (el) el.innerHTML = '<div class="board-empty">読み込み中...</div>'; load(); }
  function ensureRules(){
    if (localStorage.getItem(LS_RULES) === '1') return true;
    if (confirm(RULES + '\n\n上のルールに同意して投稿しますか？')) { localStorage.setItem(LS_RULES, '1'); return true; }
    return false;
  }
  var submitting = false;
  function setBusy(on){ submitting = on; var b = $('boardPostBtn') || $('boardRecruitBtn'); if (b) b.disabled = on; }
  function submit(roomId){
    var ta = $('boardText'); if (!ta || submitting) return;
    var body = ta.value.trim(); if (!body) { msg('メッセージを入力してください'); return; }
    if (!ensureRules()) return;
    setBusy(true); msg('送信中...');
    var sentCard = pickedCard; // 送信中に別のカードを選び直した場合は、その新しい選択を消さない
    api('/board/posts', { method: 'POST', body: { topic: cur, body: body, avatar: avatar(), roomId: roomId || undefined, cardId: sentCard || undefined } })
      .then(function(){
        if (roomId) {
          try { localStorage.setItem(LS_TPL, body); } catch(e){} // 次回の定型文として覚える
          // この待機部屋を「席を外しても残す」募集にする(CPU対戦やクエストをしながら待てる。相手が来たら自動で切り替わる)
          if (typeof socket !== 'undefined') { try { socket.emit('recruitHold', { roomId: roomId }); } catch(e){} }
        }
        ta.value = ''; if ($('boardCount')) $('boardCount').textContent = '0/' + BODY_MAX; if (pickedCard === sentCard) { pickedCard = null; renderCardChip(); } msg(roomId ? '募集を出しました。相手が来たら自動で対戦が始まります（CPU対戦やクエストをしながら待てます）' : '投稿しました', true); load(); if (roomId) renderCompose(); })
      .catch(function(e){
        msg(e.message + (roomId ? '（募集は出ていません。もう一度「ルームを作って募集」からやり直してください）' : ''));
        // 募集の投稿に失敗したら、先に作った部屋は閉じる(誰にも見えない部屋で待ち続けないように)
        if (roomId && typeof socket !== 'undefined') { try { socket.emit('leaveRoom', { roomId: roomId }); } catch (e2) {} var st = $('lobbyStatus'); if (st && st.textContent.indexOf(roomId) >= 0) st.textContent = ''; } // roomId付き: その待機部屋にまだ居る時だけ抜ける(別の対戦に移っていたら何もしない)
      })
      .then(function(){ setBusy(false); });
  }
  // 対戦募集: まず自分のルームを作り(既存の createRoom)、waiting が返ってきたらそのルームIDで投稿する
  function startRecruit(){
    var ta = $('boardText'); if (!ta || !ta.value.trim()) { msg('募集メッセージを入力してください'); return; }
    if (!ensureRules()) return;
    if (typeof socket === 'undefined' || typeof getDisplayName !== 'function') { msg('準備中です'); return; }
    if (recruitPending || submitting) return; // 連打で部屋を作り直さない
    recruitPending = true; setBusy(true); msg('ルームを作成中...');
    socket.emit('createRoom', { name: getDisplayName(), deck: (typeof getMyDeckDef === 'function' ? getMyDeckDef() : undefined), playerId: (typeof getPlayerId === 'function' ? getPlayerId() : myId()) });
    setTimeout(function(){ if (recruitPending) { recruitPending = false; setBusy(false); msg('ルームを作れませんでした（デッキが60枚か確認してください）'); } }, 6000);
  }
  if (typeof socket !== 'undefined') {
    socket.on('waiting', function(d){ if (recruitPending && d && d.roomId) { recruitPending = false; setBusy(false); submit(d.roomId); } });
    socket.on('boardPost', function(d){ if (!cur) return; if (!d || !d.topic || d.topic === cur || d.topic === 'notice' || d.removed) { clearTimeout(pollTimer); pollTimer = setTimeout(load, 500); } });
  }
  function joinRecruit(roomId){
    if (typeof socket === 'undefined') return;
    if (!confirm('この募集に参加して対戦を始めますか？')) return;
    socket.emit('joinRoom', { roomId: roomId, name: getDisplayName(), deck: (typeof getMyDeckDef === 'function' ? getMyDeckDef() : undefined), playerId: (typeof getPlayerId === 'function' ? getPlayerId() : myId()) });
    var st = $('lobbyStatus'); if (st) st.textContent = 'ルーム ' + roomId + ' に参加中...';
  }
  // 返信を送る(親投稿のIDを付けて投稿。トピックは親に合わせてサーバーが決める)
  var replySending = false;
  function sendReply(parentId, btn){
    var box = btn && btn.closest('.board-replybox'); var ta = box && box.querySelector('.board-replytext'); var m = box && box.querySelector('.board-replymsg');
    var body = ta ? ta.value.trim() : ''; if (!body) { if (m) m.textContent = '返信を入力してください'; return; }
    if (!ensureRules() || replySending) return;
    replySending = true; if (btn) btn.disabled = true; if (m) m.textContent = '送信中...';
    api('/board/posts', { method: 'POST', body: { parentId: parentId, body: body, avatar: avatar() } })
      .then(function(){ if (replyOpen === parentId) { replyOpen = null; replyDraft = ''; } expandedReplies[parentId] = true; msg('返信しました', true); load(); }) // 送信中に別の投稿の返信欄を開いていたら、その下書きは消さない
      .catch(function(e){ if (m) m.textContent = e.message; })
      .then(function(){ replySending = false; if (btn) btn.disabled = false; });
  }
  function like(btn){
    if (!loggedIn()) { msg('いいねにはログインが必要です'); if (window.SalvadoAccount) window.SalvadoAccount.openLogin(); return; }
    api('/board/posts/' + btn.getAttribute('data-id') + '/like', { method: 'POST' }).then(function(r){ btn.classList.toggle('on', r.liked); btn.querySelector('span').textContent = r.likes; }).catch(function(e){ msg(e.message); });
  }
  function report(id){
    if (!loggedIn()) { msg('通報にはログインが必要です'); return; }
    var reason = prompt('通報の理由を選んでください（番号でOK）\n1: 暴言・いやがらせ\n2: 連絡先・個人情報\n3: 宣伝・スパム\n4: その他');
    if (reason === null) return;
    api('/board/posts/' + id + '/report', { method: 'POST', body: { reason: reason } }).then(function(){ alert('通報しました。運営が確認します。'); load(); }).catch(function(e){ alert(e.message); });
  }
  function block(uid, name){
    if (!loggedIn()) { msg('ブロックにはログインが必要です'); return; }
    if (!confirm((name || 'この人') + ' の投稿を今後表示しないようにしますか？（掲示板の「ブロック中のユーザーを見る」から解除できます）')) return;
    api('/board/block', { method: 'POST', body: { userId: uid } }).then(function(){ load(); }).catch(function(e){ alert(e.message); });
  }
  function showBlocks(){
    var box = $('boardBlocksList'); if (!box) return;
    box.innerHTML = '読み込み中...';
    api('/board/blocks').then(function(r){
      if (!r.blocked.length) { box.innerHTML = '<span class="board-avnote">ブロック中のユーザーはいません</span>'; return; }
      box.innerHTML = r.blocked.map(function(u){ return '<div class="board-blockrow"><span>' + esc(u.name) + '</span><button type="button" data-uid="' + esc(u.userId) + '">解除</button></div>'; }).join('');
      Array.prototype.forEach.call(box.querySelectorAll('button'), function(b){ b.onclick = function(){ api('/board/block/' + encodeURIComponent(b.getAttribute('data-uid')), { method: 'DELETE' }).then(function(){ showBlocks(); load(); }).catch(function(e){ alert(e.message); }); }; });
    }).catch(function(e){ box.innerHTML = '<span class="board-msg">' + esc(e.message) + '</span>'; });
  }
  function del(id){
    if (!confirm('この投稿を削除しますか？')) return;
    api('/board/posts/' + id, { method: 'DELETE' }).then(function(){ load(); }).catch(function(e){ alert(e.message); });
  }

  // ---- カード添付 ----
  // 公開前のカード(公開スイッチが閉じているグループ・未公開の報酬カード)は一覧に出さない
  function cards(){ return (typeof CARD_DB !== 'undefined' && Array.isArray(CARD_DB)) ? CARD_DB.filter(function(c){ return c && c.id && c.name && !(typeof isHiddenNewCard === 'function' && isHiddenNewCard(c.id)); }) : []; }
  function renderCardChip(){
    var chip = $('boardCardChip'); if (!chip) return;
    if (!pickedCard) { chip.innerHTML = ''; return; }
    var c = cards().filter(function(x){ return x.id === pickedCard; })[0];
    chip.innerHTML = c ? '<span>添付: ' + esc(c.name) + '</span><button type="button" id="boardCardClear" aria-label="添付を外す">×</button>' : '';
    var x = $('boardCardClear'); if (x) x.onclick = function(){ pickedCard = null; renderCardChip(); };
  }
  function togglePicker(){
    var pk = $('boardCardPicker'); if (!pk) return;
    if (!pk.hidden) { pk.hidden = true; return; }
    var list = cards();
    if (!list.length) { msg('カード一覧を読み込めませんでした'); return; }
    pk.innerHTML = '<input type="search" id="boardCardSearch" placeholder="カード名で探す"><div class="board-cardgrid" id="boardCardGrid"></div>';
    var grid = $('boardCardGrid');
    function draw(q){
      var qq = (q || '').trim().toLowerCase();
      grid.innerHTML = list.filter(function(c){ return !qq || c.name.toLowerCase().indexOf(qq) >= 0; }).map(function(c){
        return '<button type="button" class="board-cardcell' + (c.id === pickedCard ? ' on' : '') + '" data-cid="' + esc(c.id) + '">' + (c.art ? '<img src="' + esc(c.art) + '" style="' + esc(c.artStyle || '') + '" alt="" loading="lazy">' : '') + '<span>' + esc(c.name) + '</span></button>';
      }).join('') || '<div class="board-empty">見つかりません</div>';
      Array.prototype.forEach.call(grid.querySelectorAll('.board-cardcell'), function(b){ b.onclick = function(){ pickedCard = b.getAttribute('data-cid'); renderCardChip(); pk.hidden = true; }; });
    }
    draw(''); $('boardCardSearch').oninput = function(e){ draw(e.target.value); };
    pk.hidden = false;
  }
  function showCardBig(cid){
    var c = cards().filter(function(x){ return x.id === cid; })[0]; if (!c) return;
    var ov = document.createElement('div'); ov.className = 'board-cardbig';
    ov.innerHTML = '<div class="board-cardbig-box">' + (c.art ? '<img src="' + esc(c.art) + '" style="' + esc(c.artStyle || '') + '" alt="">' : '') + '<div class="board-cardbig-name">' + esc(c.name) + '</div>' + (c.text ? '<div class="board-cardbig-text">' + esc(c.text) + '</div>' : '') + '<button type="button" class="qm-back">閉じる</button></div>';
    ov.onclick = function(e){ if (e.target === ov || e.target.tagName === 'BUTTON') ov.remove(); };
    document.body.appendChild(ov);
  }

  // ---- 初期化 ----
  function init(){
    if (!$('boardPanel')) return;
    var saved = null; try { saved = localStorage.getItem(LS_TOPIC); } catch(e){}
    cur = TOPICS.some(function(t){ return t.key === saved; }) ? saved : 'recruit';
    renderTabs(); renderCompose(); load();
    // タブの正はサーバー。取れたら差し替える(現在のタブが無くなっていたら先頭へ)
    api('/board/topics').then(function(r){ if (r && Array.isArray(r.list) && r.list.length) { TOPICS = r.list; if (!TOPICS.some(function(t){ return t.key === cur; })) { setTopic(TOPICS[0].key); } else { renderTabs(); } } }).catch(function(){});
    setInterval(function(){ var lb = $('lobbyScreen'); if (lb && lb.classList.contains('active') && !document.hidden) load(); }, 30000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.SalvadoBoard = { reload: load, setTopic: setTopic, joinRecruit: joinRecruit, focusCompose: function(){ var ta = $('boardText'); if (ta) ta.focus(); } };
})();
