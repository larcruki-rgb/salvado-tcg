■ V トークンの絵の「どこを映すか」を PSD の枠で決める道具（2026-11-23）

ケーさんが Photoshop で枠を動かす → その PSD を読んで shared/cards.js の寄せ方に入れる、という流れ。
PSD の置き場所: ~/Desktop/Vトークン_枠調整/（Vトークン_枠調整_かとりーな.psd / _けゔぃん.psd / 使い方.txt）

■ 必要なもの
・python: fukidashi-tool の .venv（Pillow と psd-tools が入っている）
・node の ag-psd と pngjs: fukidashi-tool/node_modules を借りる

■ PSD を作り直す（枠は cards.js の今の寄せ方の位置から始まる。START を今の値に直してから）
  FK="/Users/kannokeigo/Desktop/新しいカーソル/fukidashi-tool"
  "$FK/.venv/bin/python" tools/vtoken_frames/vtoken_frames.py make <作業フォルダ>
  node tools/vtoken_frames/write_psd.mjs "$FK" <作業フォルダ>/katorina <保存先>
  node tools/vtoken_frames/write_psd.mjs "$FK" <作業フォルダ>/kevin <保存先>
  ※ 保存先にケーさんが調整済みの PSD がある時は上書きしない（別のフォルダに作る）

■ ケーさんが動かした PSD を読む
  "$FK/.venv/bin/python" tools/vtoken_frames/vtoken_frames.py read ~/Desktop/Vトークン_枠調整 [書き出すjson]
  場所ごとに「絵のどの範囲か・倍率・寄せ位置(x% y%)・赤い所に入っていないか」が出る。

■ 読んだ数字の意味と、cards.js への入れ方
  枠(絵 790x518 の上の 横l 縦t 幅w 高さh)を、箱いっぱいに映すには:
    倍率 = 518 / h
    寄せ x% = l / (790 - w)、寄せ y% = t / (518 - h)
    CSS: object-position: x% 50%; transform: scale(倍率); transform-origin: x% y%;
  object-position が要るのは、絵が箱より横長で、そのままだと真ん中しか箱に入らないから
  （これが無いと、絵の左右の端のほうへ枠を動かしても映せない）。
  ブロック選びの小さい絵(.blk-atk>img)は外側に切り取る箱が無いので、同じ値に加えて
    clip-path: inset(上 右 下 左)  上=y×k 右=(100-x)×k 下=(100-y)×k 左=x×k  (k = 1 - 1/倍率)
  スマホ横の場のカードは body に is-landscape が付くので、
    .is-landscape .mini-card .mc-art img[src*="token_v_…"] で別の値を当てる。
  入れた後は tests/token_v_art.test.js の T4 を新しい形に合わせて直し、実画面を撮って確かめる
  （撮り方は dev-recipe.md の「V トークンの絵」）。

■ 確認済み（11/23）
・作った PSD は Photoshop 2025 で開ける。絵と赤のレイヤーは位置の鍵が効く
・Photoshop で枠を動かして縮めて保存した PSD を read で読めた
■ 未確認
・object-position を足した形の CSS を実画面で見ること（今の cards.js は transform だけ）
