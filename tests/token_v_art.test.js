// V トークンの絵(2026-11-22): かとりーなが出す2体は、1体目=かとりーな、2体目=けゔぃん の絵。id・強さは今までどおり
// 絵はアプリに同梱していないので、既定ではサーバーの絶対URLを指す(ART_HOST='' で相対に戻せる)
// 実行: node tests/token_v_art.test.js
const path = require('path'); const fs = require('fs');
const ROOT = path.join(__dirname, '..');
delete process.env.ART_HOST;
const GameState = require(path.join(ROOT, 'server/GameState.js'));
const { CARD_DB, TOKEN_V, TOKEN_V_ARTS, TOKEN_V_MINI_CSS, TOKEN_V_VIEWS, makeCard, cardArt } = require(path.join(ROOT, 'shared/cards.js'));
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

  // T4) 枠なしで絵が出る所(場の小さいカード 縦/横・攻撃の瞬間の演出・ブロック選びの小さい絵)だけ絵を寄せる指定。
  //     どこを映すかはケーさんが PSD の枠で決めた値(TOKEN_V_VIEWS)。拡大カード(.card-frame-art)には掛けない
  { const css = String(TOKEN_V_MINI_CSS || '');
    const rules = css.split('}').filter(x => x.trim()).map(x => ({ sel: x.split('{')[0].trim(), body: x.split('{')[1] || '' }));
    // 箱の 横÷縦(実画面で測った値。場のカードは奥に傾けて表示されるので、傾ける前の箱)。絵は 790x518
    const PLACES = { field: ['.mini-card .mc-art img[', 83 / 65], fieldL: ['.is-landscape .mini-card .mc-art img[', 63 / 75], attack: ['.combat-card-img img[', 106 / 102.2], block: ['.blk-atk>img[', 64 / 48] };
    const W = 790, H = 518;
    // ケーさんの枠が通る横の範囲(51〜691)では、猫耳は上から 78.3px まで隠す(絵の端のほうでは最大 83)。縁は 513 から下を隠す
    const EAR = 78.3, BOTTOM = 513;
    ok(rules.length === 8 && rules.every(r => Object.keys(PLACES).some(k => r.sel.indexOf(PLACES[k][0]) === 0)) && css.indexOf('card-frame') < 0, 'T4) 指定は枠なしで絵が出る所だけに掛かる(2人×4か所=' + rules.length + ')');
    for (const who of ['katorina', 'kevin']) {
      for (const key of Object.keys(PLACES)) {
        const v = (TOKEN_V_VIEWS[who] || {})[key] || [0, 0, 0], z = v[0], px = v[1], py = v[2];
        const h = H / z, w = h * PLACES[key][1], l = px / 100 * (W - w), t = py / 100 * (H - h);
        ok(z >= 1 && t >= EAR + 2 && t + h <= BOTTOM && l >= 0 && l + w <= W + 0.5, 'T4) ' + who + ' ' + key + ': 映る範囲 横' + Math.round(l) + '〜' + Math.round(l + w) + ' 縦' + Math.round(t) + '〜' + Math.round(t + h) + ' が、描かれている範囲(猫耳より下・縁より上)に収まる');
        const r = rules.filter(x => x.sel === PLACES[key][0] + 'src*="token_v_' + who + '"]')[0];
        const want = 'object-position:' + px + '% 50%;transform:scale(' + z + ');transform-origin:' + px + '% ' + py + '%;';
        ok(!!r && r.body.indexOf(want) === 0, 'T4) ' + who + ' ' + key + ': 指定が値どおりに作られている');
        if (key === 'block') {
          // 外側に切り取る箱が無いので、clip-path が寄せ方と同じ範囲を切っていること(ずれると絵がはみ出すか欠ける)。縁が残ると 1px ずれる
          const c = r && r.body.match(/clip-path:inset\(([0-9.]+)% ([0-9.]+)% ([0-9.]+)% ([0-9.]+)% round 3px\);border:0!important;$/);
          const k = 1 - 1 / z, exp = [py * k, (100 - px) * k, (100 - py) * k, px * k];
          ok(!!c && exp.every((e, n) => Math.abs(e - parseFloat(c[n + 1])) < 0.01), 'T4) ' + who + ' ブロック選びの絵: 切り取る範囲が寄せ方と合っていて、縁を無くしている ' + (c ? c.slice(1, 5).join(' ') : 'なし'));
        }
      }
    } }

  console.log('RESULT ' + (fails ? 'FAIL ' + fails : 'ALL PASS'));
  process.exit(fails ? 1 : 0);
})();
