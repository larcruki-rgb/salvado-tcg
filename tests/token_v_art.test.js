// V トークンの絵(2026-11-22): かとりーなが出す2体は、1体目=かとりーな、2体目=けゔぃん の絵。id・強さは今までどおり
// 絵はアプリに同梱していないので、既定ではサーバーの絶対URLを指す(ART_HOST='' で相対に戻せる)
// 実行: node tests/token_v_art.test.js
const path = require('path'); const fs = require('fs');
const ROOT = path.join(__dirname, '..');
delete process.env.ART_HOST;
const GameState = require(path.join(ROOT, 'server/GameState.js'));
const { CARD_DB, TOKEN_V, TOKEN_V_ARTS, TOKEN_V_ART_STYLES, TOKEN_V_MINI_CSS, makeCard, cardArt } = require(path.join(ROOT, 'shared/cards.js'));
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

  // T4) 場の小さいカードだけ絵を寄せる指定(猫耳に隠れるはずの、描かれていない所を外に出す)。拡大カード(.card-frame-art)には掛けない
  { const css = String(TOKEN_V_MINI_CSS || '');
    ok(TOKEN_V_ARTS.every(a => css.indexOf('img[src*="' + a.split('/').pop().replace('.jpg', '') + '"]') >= 0), 'T4) 2枚とも、絵のファイル名で寄せる指定がある');
    const sels = css.split('}').filter(x => x.trim()).map(x => x.split('{')[0].trim());
    ok(sels.length === 2 && sels.every(x => x.indexOf('.mini-card .mc-art img[') === 0) && css.indexOf('card-frame') < 0, 'T4) 指定は小さいカードの絵だけに掛かる: ' + sels.join(' / '));
    const m = css.match(/token_v_katorina"\]\{transform:scale\(([0-9.]+)\);transform-origin:50% 100%;\}/);
    ok(!!m && (1 - 1 / parseFloat(m[1])) * 518 >= 84 + 6, 'T4) かとりーな: 下を軸に寄せて、左のリボンの端(絵の上から84pxまで)が外に出る'); }

  // T5) けゔぃんの絵は上に広く切ってあるので、拡大カードでは下に合わせる指定が付く(かとりーなは指定なし)。画面へ送る状態にも入る
  { const { gs, prompts } = setup(); gs.G.players[0].hand.push(mc('katorina'));
    quiet(() => gs.playCard(0, 0)); await settle(gs, prompts);
    const st = gs.getStateForPlayer(1).opp.field.filter(c => c.id === 'token_v').map(c => c.artStyle || '');
    ok(st.length === 2 && st[0] === '' && st[1] === 'object-position:50% 100%;' && st[1] === TOKEN_V_ART_STYLES[1], 'T5) 2体目(けゔぃん)だけ、下に合わせる指定が相手の画面にも届く: ' + JSON.stringify(st)); }

  console.log('RESULT ' + (fails ? 'FAIL ' + fails : 'ALL PASS'));
  process.exit(fails ? 1 : 0);
})();
