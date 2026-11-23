// V トークンの絵(2026-11-22): かとりーなが出す2体は、1体目=かとりーな、2体目=けゔぃん の絵。id・強さは今までどおり
// 絵はアプリに同梱していないので、既定ではサーバーの絶対URLを指す(ART_HOST='' で相対に戻せる)
// 実行: node tests/token_v_art.test.js
const path = require('path'); const fs = require('fs');
const ROOT = path.join(__dirname, '..');
delete process.env.ART_HOST;
const GameState = require(path.join(ROOT, 'server/GameState.js'));
const { CARD_DB, TOKEN_V, TOKEN_V_ARTS, TOKEN_V_MINI_CSS, makeCard, cardArt } = require(path.join(ROOT, 'shared/cards.js'));
const mc = id => makeCard(CARD_DB.find(c => c.id === id));
let fails = 0; const ok = (c, l) => { console.log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; };
const _log = console.log; const quiet = fn => { console.log = () => {}; try { return fn(); } finally { console.log = _log; } };

function setup() {
  const gs = new GameState('t'); const prompts = []; gs.on('prompt', d => prompts.push(d)); gs.toast = () => {};
  gs.logLines = []; gs.log = m => gs.logLines.push(m);
  gs.on('resolveResults', () => { setImmediate(() => { gs.handleAckResolve(0); gs.handleAckResolve(1); }); });
  for (const P of gs.G.players) { for (let i = 0; i < 9; i++) { const m = mc('kaera'); m.manaTapped = false; P.mana.push(m); } P.deck = []; P.hand = []; P.life = 2000; }
  gs.G.cp = 0; gs.G.phase = 'main'; gs.G.turn = 3;
  return { gs, prompts };
}
async function settle(gs, prompts) {
  let idle = 0;
  console.log = () => {};
  try {
    for (let i = 0; i < 400 && idle < 6; i++) {
      await new Promise(r => setImmediate(r));
      const idx = prompts.findIndex(p => p && !p._done);
      if (idx < 0) { idle++; continue; }
      idle = 0; const p = prompts[idx]; p._done = true; const s = p.player;
      if (!gs.pendingPrompt[s] || gs.pendingPrompt[s].type !== p.type) continue;
      gs.handlePromptResponse(s, (p.type === 'regen_confirm') ? { accept: true } : (p.type === 'block' ? { assignments: {} } : { action: 'pass' }));
    }
  } finally { console.log = _log; }
}

(async () => {
  // T1) 定義: 絵は2枚、サーバーの絶対URL、ファイルは client/img にある
  ok(Array.isArray(TOKEN_V_ARTS) && TOKEN_V_ARTS.length === 2 && TOKEN_V_ARTS[0] !== TOKEN_V_ARTS[1], 'T1) V トークンの絵は2種類');
  ok(TOKEN_V_ARTS.every(a => a.indexOf('https://game.sarubedo.jp/img/') === 0), 'T1) 絵はサーバーの絶対URL(同梱していないアプリでも出る): ' + TOKEN_V_ARTS.join(' , '));
  ok(TOKEN_V_ARTS.every(a => fs.existsSync(path.join(ROOT, 'client', a.replace('https://game.sarubedo.jp/', '')))), 'T1) 絵のファイルが client/img にある');
  ok(TOKEN_V.id === 'token_v' && TOKEN_V.name === 'V' && TOKEN_V.power === 200 && TOKEN_V.toughness === 200 && TOKEN_V.art === TOKEN_V_ARTS[0], 'T1) id・名前・200/200 は今までどおり。既定の絵は1枚目(かとりーな)');

  // T2) かとりーな: 2体出て、1体目=かとりーな、2体目=けゔぃん
  { const { gs, prompts } = setup(); gs.G.players[0].hand.push(mc('katorina'));
    quiet(() => gs.playCard(0, 0)); await settle(gs, prompts);
    const tk = gs.G.players[0].field.filter(c => c.id === 'token_v');
    ok(tk.length === 2 && tk.every(t => t.isToken && t.summonSick && gs.getP(t, 0) === 200 && gs.getT(t, 0) === 200), 'T2) V トークン(200/200)が2体、召喚酔いで出る');
    ok(tk.length === 2 && tk[0].art === TOKEN_V_ARTS[0] && tk[1].art === TOKEN_V_ARTS[1], 'T2) 1体目=かとりーな、2体目=けゔぃん の絵');
    ok(tk.length === 2 && tk[0].uid !== tk[1].uid && tk[0].name === 'V' && tk[1].name === 'V', 'T2) 名前はどちらも V、別々のカードとして扱われる');
    // 画面へ送る状態にも絵が入っている(自分側・相手側)
    const me = gs.getStateForPlayer(0).me.field.filter(c => c.id === 'token_v').map(c => c.art);
    const opp = gs.getStateForPlayer(1).opp.field.filter(c => c.id === 'token_v').map(c => c.art);
    ok(me.join() === TOKEN_V_ARTS.join() && opp.join() === TOKEN_V_ARTS.join(), 'T2) 自分にも相手にも、2体の絵が別々に届く');
    ok(cardArt(tk[1]) === TOKEN_V_ARTS[1], 'T2) 画面が絵を選ぶ関数(cardArt)も2体目の絵を返す');
    ok(TOKEN_V.art === TOKEN_V_ARTS[0], 'T2) 元の定義は書き換わっていない'); }

  // T3) ART_HOST='' なら相対パス(手元の確認用)
  { const out = require('child_process').execFileSync(process.execPath, ['-e', "const c=require(process.argv[1]);console.log(c.TOKEN_V_ARTS.join(','))", path.join(ROOT, 'shared/cards.js')], { env: Object.assign({}, process.env, { ART_HOST: '' }) }).toString().trim();
    ok(out === 'img/token_v_katorina.jpg,img/token_v_kevin.jpg', "T3) ART_HOST='' で相対パスになる: " + out); }

  // T4) 枠なしで絵が出る所(場の小さいカード・攻撃の瞬間の演出・ブロック選びの小さい絵)だけ絵を寄せる指定。
  //     猫耳に隠れるはずの、描かれていない所を外に出す。拡大カード(.card-frame-art)には掛けない
  { const css = String(TOKEN_V_MINI_CSS || '');
    const rules = css.split('}').filter(x => x.trim()).map(x => ({ sels: x.split('{')[0].split(',').map(y => y.trim()), body: x.split('{')[1] || '' }));
    const ALLOWED = ['.mini-card .mc-art img[', '.combat-card-img img[', '.blk-atk>img['];
    const allSels = [].concat.apply([], rules.map(r => r.sels));
    ok(allSels.length === 6 && allSels.every(x => ALLOWED.some(a => x.indexOf(a) === 0)) && css.indexOf('card-frame') < 0, 'T4) 指定は枠なしで絵が出る3か所だけに掛かる: ' + allSels.join(' / '));
    // 絵は 790x518。拡大カードの枠は、猫耳が上から最大 83px、縁が下 5px を隠す。そこは描かれていないので、見える縦の範囲はその内側に収める
    const EAR_MAX = 83, H = 518, BOTTOM = 513;
    for (const who of ['katorina', 'kevin']) {
      for (const place of ALLOWED) {
        const r = rules.filter(x => x.sels.some(y => y === place + 'src*="token_v_' + who + '"]'))[0];
        const m = r && r.body.match(/transform:scale\(([0-9.]+)\);transform-origin:([0-9.]+)% ([0-9.]+)%;/);
        const z = m ? parseFloat(m[1]) : 0, ox = m ? parseFloat(m[2]) / 100 : 0, oy = m ? parseFloat(m[3]) / 100 : 0;
        const top = oy * (1 - 1 / z) * H, bottom = top + H / z;
        ok(!!m && top >= EAR_MAX + 5 && bottom <= BOTTOM, 'T4) ' + who + ' ' + place + ' 見える縦の範囲 ' + Math.round(top) + '〜' + Math.round(bottom) + ' が、猫耳(83)より下・縁(513)より上に収まる');
        if (place === '.blk-atk>img[') {
          // 外側に切り取る箱が無いので、clip-path が寄せ方と同じ範囲を切っていること(ずれると絵がはみ出すか欠ける)
          const c = r && r.body.match(/clip-path:inset\(([0-9.]+)% ([0-9.]+)% ([0-9.]+)% ([0-9.]+)%/);
          const k = (1 - 1 / z) * 100, want = [oy * k, (1 - ox) * k, (1 - oy) * k, ox * k];
          ok(!!c && want.every((w, n) => Math.abs(w - parseFloat(c[n + 1])) < 0.05), 'T4) ' + who + ' ブロック選びの絵: 切り取る範囲が寄せ方と合っている ' + (c ? c.slice(1, 5).join(' ') : 'なし'));
          // 縁(client.js が要素に直接書く 1px)が残ると、絵の入る範囲が縁の内側にずれて上の計算と合わなくなる
          ok(/border:0!important;/.test(r ? r.body : ''), 'T4) ' + who + ' ブロック選びの絵: 縁を無くして、絵の入る範囲を箱と一致させている');
        }
      }
    } }

  console.log('RESULT ' + (fails ? 'FAIL ' + fails : 'ALL PASS'));
  process.exit(fails ? 1 : 0);
})();
