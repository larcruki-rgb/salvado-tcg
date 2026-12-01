// ロビー上部: 運営お知らせ(猫耳パネル) / 参加できる募集 / オンライン人数 / 各パネルの「i」説明 — board.js の後に読み込む
(function(){
  var LS_DISMISS = 'salvado_notice_dismissed';
  var REFRESH_MS = 20000;
  var help = null, helpLoading = null, lastData = null, timer = null, openPop = null, seq = 0, popSeq = 0;

  function $(id){ return document.getElementById(id); }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function base(){ return (typeof API_BASE !== 'undefined' && API_BASE) ? API_BASE : ''; }
  function token(){ try { return localStorage.getItem('salvado_auth_token'); } catch(e){ return null; } }
  function get(path){
    var h = {}; var t = token(); if (t) h['Authorization'] = 'Bearer ' + t;
    return fetch(base() + path, { headers: h }).then(function(r){ return r.json().then(function(d){ if (!r.ok) throw new Error(d.error || '通信に失敗しました'); return d; }); });
  }
  function lobbyActive(){ var lb = $('lobbyScreen'); return !!(lb && lb.classList.contains('active')) && !document.hidden; }
  function fmtDate(iso){ var d = new Date(iso); if (isNaN(d)) return ''; return (d.getMonth() + 1) + '/' + d.getDate(); }

  // ---- 運営からのお知らせ ----
  function renderNotice(n){
    var box = $('lobbyNotice'); if (!box) return;
    var dismissed = null; try { dismissed = localStorage.getItem(LS_DISMISS); } catch(e){}
    if (!n || String(n.id) === dismissed) { box.hidden = true; return; }
    box.hidden = false; box.classList.remove('open');
    $('lobbyNoticeBody').textContent = n.body;
    $('lobbyNoticeDate').textContent = fmtDate(n.createdAt);
    var more = $('lobbyNoticeMore');
    // 2行に収まっていれば「全文を読む」は出さない
    var body = $('lobbyNoticeBody');
    more.hidden = !(body.scrollHeight > body.clientHeight + 2);
    more.textContent = '全文を読む ▼';
    $('lobbyNoticeClose').onclick = function(){ try { localStorage.setItem(LS_DISMISS, String(n.id)); } catch(e){} box.hidden = true; };
    more.onclick = function(){ var o = box.classList.toggle('open'); more.textContent = o ? '閉じる ▲' : '全文を読む ▼'; };
  }

  // ---- 対戦会のカウントダウン(帯) ----
  var DOW = ['日','月','火','水','木','金','土'];
  var meet = null, meetTimer = null;
  function pad2(n){ return (n < 10 ? '0' : '') + n; }
  function jstHM(iso, withDate){ var d = new Date(new Date(iso).getTime() + 9 * 3600000); var t = d.getUTCHours() + ':' + pad2(d.getUTCMinutes()); return withDate ? (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + '(' + DOW[d.getUTCDay()] + ') ' + t : t; }
  function fmtLeft(ms){
    var m = Math.ceil(ms / 60000); if (m < 60) return 'あと' + Math.max(1, m) + '分';
    var h = Math.floor(ms / 3600000); if (h < 24) return 'あと' + h + '時間' + (m - h * 60 > 0 ? (m - h * 60) + '分' : '');
    var dd = Math.floor(h / 24); return 'あと' + dd + '日' + (h - dd * 24 > 0 ? (h - dd * 24) + '時間' : '');
  }
  function renderMeet(m){
    var box = $('lobbyMeet'); if (!box) return;
    meet = m || null; clearTimeout(meetTimer);
    var qm = document.querySelector('#lobbyScreen button[onclick="quickMatch()"]');
    if (!meet || (!meet.nextStart && !meet.active)) { box.hidden = true; if (qm) qm.classList.remove('qm-meet'); return; }
    var now = Date.now(); var label = esc(meet.label || '対戦会');
    var slotsText = (meet.slots || []).map(function(s){ return DOW[s.dow] + ' ' + s.h + ':' + pad2(s.m || 0) + '〜' + Math.floor((s.h * 60 + (s.m || 0) + (s.len || 30)) / 60) + ':' + pad2((s.h * 60 + (s.m || 0) + (s.len || 30)) % 60); }).join(' / ');
    var active = meet.active && meet.end && new Date(meet.end).getTime() > now;
    if (!active && meet.start && meet.end && new Date(meet.start).getTime() <= now && now < new Date(meet.end).getTime()) active = true;
    if (!active && meet.nextStart && new Date(meet.nextStart).getTime() <= now && (!meet.nextEnd || now < new Date(meet.nextEnd).getTime())) active = true; // サーバーの応答が古いまま開始時刻を過ぎた
    var h;
    if (active) {
      var end = meet.end || meet.nextEnd;
      h = '<span class="lb-meet-title">🎉 みんなで集まって対戦中！</span><span class="lb-meet-live">開催中！</span> ' + label + ' ' + (end ? jstHM(end) + 'まで' : '') + '<span class="lb-meet-sub">クイックマッチでも掲示板の募集でも。いまなら相手が見つかりやすいよ</span>';
      box.className = 'lb-meet live';
      if (qm) qm.classList.add('qm-meet');
    } else {
      var ns = new Date(meet.nextStart).getTime();
      if (meet.notStarted) {
        // まだ1回も開いていない: 「毎週 日・木」だけだと、初回より前の木曜にもあるように読めるので「初回は〜。以降は毎週〜」にする
        h = '<span class="lb-meet-title">⚔️ みんなで集まって対戦しよう</span><span class="lb-meet-next">第1回 ' + label + '</span> ' + esc(jstHM(meet.nextStart, true)) + ' <b>' + fmtLeft(ns - now) + '</b><span class="lb-meet-sub">初回は ' + esc(jstHM(meet.nextStart, true)) + ' から。以降は毎週 ' + esc(slotsText) + '（30分）</span>';
      } else {
        h = '<span class="lb-meet-title">⚔️ みんなで集まって対戦しよう</span><span class="lb-meet-next">次の' + label + '</span> ' + esc(jstHM(meet.nextStart, true)) + ' <b>' + fmtLeft(ns - now) + '</b><span class="lb-meet-sub">毎週 ' + esc(slotsText) + '（30分）</span>';
      }
      box.className = 'lb-meet';
      if (qm) qm.classList.remove('qm-meet');
    }
    box.innerHTML = h; box.hidden = false;
    // 残り時間は手元で進める(1分ごと。開始・終了をまたいだら取り直す)
    meetTimer = setTimeout(function(){
      var t = Date.now(); var crossed = (meet.nextStart && new Date(meet.nextStart).getTime() <= t) || (meet.end && new Date(meet.end).getTime() <= t);
      if (crossed) { if (lobbyActive()) refresh(); else renderMeet(meet); } else renderMeet(meet);
    }, 60000);
  }

  // ---- 新カードの予告/登場パネル ----
  var NEWCARDS = [
    { id: 'kawauso', name: 'かわうそ', img: 'img/kawauso.jpg', pos: 'center' },
    { id: 'kawauso_kawauso', name: 'かわうそかわうそ', img: 'img/kawauso_kawauso.jpg', pos: 'center' },
    { id: 'kawauso_kawaiso', name: 'かわうそかわいそ', img: 'img/kawauso_kawaiso.jpg', pos: 'center' }
  ];
  // サーバーが送ったパネル(題・説明・カード)をそのまま描く。次の予告に替える時、アプリの更新が要らない(server/lobby_teaser.json)
  function renderPanel(box, p){
    var cards = (p.cards || []).map(function(c){ return '<div class="lb-nc-card"><div class="lb-nc-art"><img src="' + esc(c.img) + '" data-img="' + esc(c.img) + '" alt="" style="object-position:' + esc(c.pos || 'center') + '"></div><div class="lb-nc-name">' + esc(c.name) + '</div></div>'; }).join('');
    box.innerHTML = '<div class="lb-nc-head"><span class="lb-nc-badge' + (p.released ? ' live' : '') + '">' + (p.released ? 'NEW' : '予告') + '</span><span class="lb-nc-title">' + esc(p.title) + '</span><span class="lb-nc-sub">' + esc(p.sub) + '</span></div><div class="lb-nc-cards lb-nc-wrap' + ((p.cards || []).length > 3 ? ' lb-nc-many' : '') + '">' + cards + '</div>';
    // アプリに同梱していない絵(次の次の新カードなど)は、サーバーから読み直す
    var b = base();
    if (b) [].forEach.call(box.querySelectorAll('.lb-nc-art img'), function(im){ im.addEventListener('error', function(){ if (im.getAttribute('data-retried')) return; im.setAttribute('data-retried', '1'); im.src = b + '/' + im.getAttribute('data-img'); }); });
    box.className = 'lb-newcards' + (p.released ? ' live' : '');
    box.hidden = false;
  }
  function renderNewCards(nc){
    var box = $('lobbyNewCards'); if (!box) return;
    if (!nc) { box.hidden = true; return; }
    if (nc.panel && nc.panel.title && nc.panel.cards && nc.panel.cards.length) { renderPanel(box, nc.panel); return; }
    // ここから下は、panel を返さない古いサーバー向け(かわうそ3枚で固定)
    var t = nc.teaser || nc; // teaser = かわうそ用の公開状態(古いサーバーなら無い)
    var head = t.released
      ? '<span class="lb-nc-badge live">NEW</span><span class="lb-nc-title">新カード3枚 登場！</span><span class="lb-nc-sub">「かわうそ」3枚が追加。報酬クエスト「かわうそ本当にかわいそ」をクリアすると使える</span>'
      : '<span class="lb-nc-badge">予告</span><span class="lb-nc-title">新カード3枚 ' + esc(t.when || '近日') + ' 登場！</span><span class="lb-nc-sub">次の新カードは「かわうそ」。トークンを並べて、まとめて…かわうそ～。報酬クエストをクリアして手に入れよう</span>';
    var cards = NEWCARDS.map(function(c){ return '<div class="lb-nc-card"><div class="lb-nc-art"><img src="' + c.img + '" alt="" style="object-position:' + c.pos + '"></div><div class="lb-nc-name">' + esc(c.name) + '</div></div>'; }).join('');
    box.innerHTML = '<div class="lb-nc-head">' + head + '</div><div class="lb-nc-cards">' + cards + '</div>';
    box.className = 'lb-newcards' + (t.released ? ' live' : '');
    box.hidden = false;
  }

  // ---- クイックマッチで待っている人がいる時の印(ボタンの上) ----
  function renderQuickWaiting(n){
    var qm = document.querySelector('#lobbyScreen button[onclick="quickMatch()"]'); if (!qm) return;
    var tag = qm.querySelector('.qm-waiting-tag');
    var show = (n > 0) && !qm.classList.contains('qm-waiting'); // 自分が待っている時は出さない
    if (show && !tag) { tag = document.createElement('span'); tag.className = 'qm-waiting-tag'; tag.textContent = 'いま相手が待ってる！ 押せばすぐ対戦'; qm.appendChild(tag); }
    if (!show && tag) tag.remove();
    qm.classList.toggle('qm-has-wait', show);
    qm.classList.toggle('qm-both', show && !!qm.querySelector('.qm-recruit-tag'));
  }

  // クイックマッチのボタンに「掲示板に募集あり」の印(掲示板の要望 10/21: 募集があることをもっと強く)。
  // 自分が待っている時と、クイックマッチで誰かが待っている時(赤い印)が優先
  function renderRecruitTag(n){
    var qm = document.querySelector('#lobbyScreen button[onclick="quickMatch()"]'); if (!qm) return;
    var tag = qm.querySelector('.qm-recruit-tag');
    var show = (n > 0) && !qm.classList.contains('qm-waiting'); // 赤い印(クイックで相手が待ってる)と同時でも出す(重ねる。ケーさん 10/26)。件数は出さない
    if (show && !tag) { tag = document.createElement('span'); tag.className = 'qm-recruit-tag'; qm.appendChild(tag); }
    if (tag) tag.textContent = '掲示板に募集あり ↓';
    qm.classList.toggle('qm-both', show && !!qm.querySelector('.qm-waiting-tag')); // 両方ある時は赤を上・橙を下に並べる
    if (!show && tag) tag.remove();
    qm.classList.toggle('qm-has-recruit', show);
    var rp = $('lobbyRecruit'); if (rp) rp.classList.toggle('has-recruit', n > 0);
  }
  // ---- 掲示板の募集 ----
  function renderRecruit(d){
    var list = $('lobbyRecruitList'), cnt = $('lobbyRecruitCount'), on = $('lobbyOnline'); if (!list) return;
    var items = d.recruits || [];
    cnt.textContent = (d.recruitCount || 0) > 0 ? d.recruitCount + '件' : ''; // 0件は出さない(「クイックマッチも0人」と読まれるため)
    renderQuickWaiting(d.quickWaiting);
    renderRecruitTag(d.recruitCount || 0);
    if (d.showPlayed && typeof d.playedToday === 'number') { on.textContent = '今日遊んだ人 ' + d.playedToday + '人'; on.hidden = false; } // 「いまオンライン」の代わり(正直で大きい数字)
    else if (typeof d.online === 'number' && d.online > 0) { on.textContent = 'いまオンライン ' + d.online + '人'; on.hidden = false; } else { on.hidden = true; }
    if (typeof setNewUi167 === 'function') setNewUi167(!!d.newUi167); // client v167 の新しい画面(CPUのデッキ・ランキングの「旧」)を出すか
    if (window.Spectate && window.Spectate.renderLive) window.Spectate.renderLive(d.live, !!d.newUi167); // いま対戦中(観戦)。同じスイッチが開いている時だけ出す
    if (d.starterDeck) { try { localStorage.setItem('salvado_starter_deck', d.starterDeck); } catch(e){} } // 初期デッキの種類(次回起動の初期化で使う)
    var h = '';
    if (d.mine) h += '<div class="lb-recruit-item mine"><span class="lb-recruit-name">あなたの募集</span><span class="lb-recruit-msg">' + esc(d.mine.body) + '</span><span class="lb-recruit-wait">相手を待っています…</span></div>';
    items.slice(0, 2).forEach(function(p){
      h += '<div class="lb-recruit-item" data-room="' + esc(p.roomId) + '"><img class="lb-recruit-av" src="img/nyanko/p' + (p.avatar >= 1 && p.avatar <= 4 ? p.avatar : 1) + '.png" alt=""><span class="lb-recruit-name">' + esc(p.name) + '</span><span class="lb-recruit-msg">' + esc(p.body) + '</span><button type="button" class="lb-sub gold lb-recruit-join">参加する</button></div>';
    });
    if (!items.length && !d.mine) h = '<div class="lb-recruit-empty">掲示板に募集はいまありません（相手を探すなら上の<b>クイックマッチ</b>。待っている人がいればすぐ始まり、いなければ来るまで自動で待ちます）。一言つきで募集するなら「募集を出す」。</div>';
    list.innerHTML = h;
    Array.prototype.forEach.call(list.querySelectorAll('.lb-recruit-join'), function(b){
      b.onclick = function(){ var rid = b.parentNode.getAttribute('data-room'); if (window.SalvadoBoard && window.SalvadoBoard.joinRecruit) window.SalvadoBoard.joinRecruit(rid); };
    });
  }
  function goBoard(compose){
    if (window.SalvadoBoard && window.SalvadoBoard.setTopic) window.SalvadoBoard.setTopic('recruit');
    var p = $('boardPanel'); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (compose) setTimeout(function(){ if (window.SalvadoBoard && window.SalvadoBoard.focusCompose) window.SalvadoBoard.focusCompose(); }, 500);
  }

  function refresh(){
    if (!$('lobbyRecruit')) return;
    var my = ++seq; // 先に出した古い応答が、後から来て新しい表示を上書きしないように
    get('/board/lobby').then(function(d){ if (my !== seq) return; lastData = d; setStale(false); renderNotice(d.notice); renderRecruit(d); renderMeet(d.meet); renderNewCards(d.newcards); })
      .catch(function(){ if (my !== seq) return; setStale(true); if (!lastData) { var l = $('lobbyRecruitList'); if (l) l.innerHTML = '<div class="lb-recruit-empty">募集を読み込めませんでした</div>'; } }); // 失敗を「0件」と見せない
  }
  // 取得に失敗した時: 件数を「-」にして注記を出す(前回の一覧は残すが、最新ではないと分かるように)
  function setStale(on){
    var cnt = $('lobbyRecruitCount'), box = $('lobbyRecruit'); if (!cnt || !box) return;
    var note = $('lobbyRecruitStale');
    if (on) { cnt.textContent = '-'; if (!note) { note = document.createElement('div'); note.id = 'lobbyRecruitStale'; note.className = 'lb-recruit-stale'; note.textContent = '最新の状態を取得できませんでした（通信を確認してください）'; box.insertBefore(note, $('lobbyRecruitList')); } }
    else if (note) note.remove();
  }
  function schedule(){ clearTimeout(timer); timer = setTimeout(function(){ if (lobbyActive()) refresh(); schedule(); }, REFRESH_MS); }
  var soonTimer = null;
  // 直近の更新をまとめる。連続で呼ばれても最初の予約(600ms後)は動かさない(他人のイベント連打で更新が永遠に先延ばしにならないように)
  function soon(){ if (soonTimer) return; soonTimer = setTimeout(function(){ soonTimer = null; if (lobbyActive()) refresh(); schedule(); }, 600); }

  // ---- 「i」説明 ----
  function closePop(){ popSeq++; if (openPop) { openPop.pop.remove(); openPop.btn.classList.remove('open'); openPop = null; } } // 読み込み中の吹き出しも取り消す(Escや外タップの後に遅れて開かない)
  function loadHelp(){
    if (help) return Promise.resolve(help);
    if (!helpLoading) helpLoading = get('/board/help').then(function(d){ help = d || {}; return help; }).catch(function(){ helpLoading = null; return {}; });
    return helpLoading;
  }
  function showPop(btn){
    var key = btn.getAttribute('data-help');
    if (openPop && openPop.btn === btn) { closePop(); return; }
    closePop();
    var my = popSeq; // 読み込み中に連打・Esc・外タップがあれば popSeq が進み、この応答は捨てる
    loadHelp().then(function(h){
      if (my !== popSeq) return;
      var t = h && h[key]; if (!t) { t = { title: '説明', lines: ['説明を読み込めませんでした'] }; }
      var pop = document.createElement('div'); pop.className = 'lb-info-pop' + (btn.classList.contains('sm') ? ' gold' : '');
      pop.innerHTML = '<b>' + esc(t.title) + '</b>' + (t.lines || []).map(function(l){ return '<div>' + String(l).replace(/<(?!\/?b>)[^>]*>/g, '') + '</div>'; }).join('');
      if (btn.classList.contains('sm')) btn.parentNode.parentNode.insertBefore(pop, btn.parentNode.nextSibling); // 募集枠: 見出しの下に差し込む
      else btn.parentNode.appendChild(pop); // パネル: 右上のボタンの下
      btn.classList.add('open'); openPop = { btn: btn, pop: pop };
    });
  }
  function initHelp(){
    Array.prototype.forEach.call(document.querySelectorAll('#lobbyScreen .lb-info'), function(b){ b.onclick = function(e){ e.stopPropagation(); showPop(b); }; });
    document.addEventListener('click', function(e){ if (!openPop || !openPop.pop.contains(e.target)) closePop(); }); // 読み込み中(openPop無し)の外タップも取り消す
    document.addEventListener('keydown', function(e){ if (e.key === 'Escape') closePop(); });
  }

  function init(){
    if (!$('lobbyScreen')) return;
    initHelp();
    var pb = $('lobbyRecruitPost'); if (pb) pb.onclick = function(){ goBoard(true); };
    var mb = $('lobbyRecruitMore'); if (mb) mb.onclick = function(){ goBoard(false); };
    refresh(); schedule();
    document.addEventListener('visibilitychange', function(){ if (!document.hidden) soon(); });
    if (typeof socket !== 'undefined') {
      socket.on('boardPost', soon);      // 投稿・削除・お知らせ
      socket.on('lobbyRooms', soon);     // 募集が埋まった／取り消された
      socket.on('connect', soon);
      socket.on('recruitCancelled', soon);
      socket.on('waiting', soon);
    }
    // ログイン/ログアウトで自分の募集の見え方が変わる
    window.addEventListener('salvado-auth-changed', soon);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.SalvadoLobby = { refresh: refresh };
})();
