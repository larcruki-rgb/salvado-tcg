■ V トークンの絵の「どこを映すか」を PSD の枠で決める道具（2026-11-23）

ケーさんが Photoshop で枠を動かす → その PSD を読んで shared/cards.js の TOKEN_V_VIEWS に入れる、という流れ。
PSD の置き場所: ~/Desktop/Vトークン_枠調整/（Vトークン_枠調整_かとりーな.psd / _けゔぃん.psd / 使い方.txt）
今ゲームに入っている枠: このフォルダの current.json（11/23 にケーさんが決めた値。read の書き出しそのまま）

■ 必要なもの
・python: fukidashi-tool の .venv（Pillow と psd-tools が入っている）
・node の ag-psd と pngjs: fukidashi-tool/node_modules を借りる

■ ケーさんが動かした PSD を読んで、ゲームに入れる
  FK="/Users/kannokeigo/Desktop/新しいカーソル/fukidashi-tool"
  1. "$FK/.venv/bin/python" tools/vtoken_frames/vtoken_frames.py read ~/Desktop/Vトークン_枠調整 <書き出すjson>
     場所ごとに「絵のどの範囲か・倍率・寄せ位置(x% y%)・赤い所に入っていないか」が出る。
     「注意:」が出たら（枠の形が変わっていた、赤に入っている等）ケーさんに伝える。
  2. json の zoom・x・y を shared/cards.js の TOKEN_V_VIEWS に写す
     （field=枠_場のカード_スマホ縦 / fieldL=枠_場のカード_スマホ横 / attack=枠_攻撃の瞬間 / block=read が field から作る値）
  3. json を tools/vtoken_frames/current.json に上書きする
  4. node tests/token_v_art.test.js（T4 が、映る範囲が描かれている所に収まるかと、CSS が値どおりかを見る）
  5. 実画面を撮って、映っている範囲が PSD の枠と合うか確かめる（撮り方は dev-recipe.md の「V トークンの絵」）

■ 数字の意味
  枠(絵 790x518 の上の 横l 縦t 幅w 高さh)を、箱いっぱいに映すには:
    倍率 = 518 / h
    寄せ x% = l / (790 - w)、寄せ y% = t / (518 - h)
    CSS: object-position: x% 50%; transform: scale(倍率); transform-origin: x% y%;
  object-position が要るのは、絵が箱より横長で、そのままだと真ん中しか箱に入らないから
  （これが無いと、絵の左右の端のほうへ枠を動かしても映せない）。
  ブロック選びの小さい絵(.blk-atk>img)は外側に切り取る箱が無いので、同じ値に加えて
    clip-path: inset(上 右 下 左)  上=y×k 右=(100-x)×k 下=(100-y)×k 左=x×k  (k = 1 - 1/倍率)
  スマホ横の場のカードは body に is-landscape が付くので、.is-landscape を頭に付けた指定で別の値を当てる。
  CSS は cards.js の tokenVCss() が TOKEN_V_VIEWS から組み立てる（手で CSS を書かない）。

■ PSD を作り直す（枠は current.json の位置から始まる）
  "$FK/.venv/bin/python" tools/vtoken_frames/vtoken_frames.py make <作業フォルダ>
  node tools/vtoken_frames/write_psd.mjs "$FK" <作業フォルダ>/katorina <保存先>
  node tools/vtoken_frames/write_psd.mjs "$FK" <作業フォルダ>/kevin <保存先>
  ※ 保存先にケーさんが調整済みの PSD がある時は上書きしない（別のフォルダに作る）

■ 11/23 の PSD について（知っておくこと）
  ケーさんが調整した 11/23 の PSD は、場のカードの枠(青・緑)の形が少し横に広い
  （傾いた後の見た目 80.3x61.7・61.2x70.1 で作ってしまった。本当の箱は 83x65・63x75）。
  read は「枠の中心と縦はそのまま、横だけ正しい形に狭めて」読むので、read に「枠の形が変わっていた」と
  4行出るのは正常（横が左右 5〜8px ずつ狭くなる）。攻撃の瞬間の枠(橙)は最初から正しい形。
  PSD を作り直せば、枠は正しい形で出る。

■ 確認済み（11/23）
・作った PSD は Photoshop 2025 で開ける。絵と赤のレイヤーは位置の鍵が効く
・ケーさんが枠を動かして保存した PSD を read で読めた
・入れた後、実画面（スマホ縦・横、場のカード・攻撃の瞬間）で映っている範囲が PSD の枠と 1px 以内で合った
■ 未確認
・実機のアプリでの見え方
