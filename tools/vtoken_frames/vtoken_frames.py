# V トークンの絵の「どこを映すか」を、ケーさんが Photoshop で枠を動かして決めるための道具
#   make: 絵＋赤(描かれていない所)＋動かせる枠3つ のレイヤー画像と配置表を作る(このあと write_psd.mjs が PSD にする)
#   read: ケーさんが枠を動かした PSD を読んで、cards.js に入れる数字を出す
# 使い方は同じフォルダの README.txt
import sys, os, json

W, H = 790, 518                 # 絵のサイズ(client/img/token_v_*.jpg)
EAR_MAX, BOTTOM = 83, 513       # 枠の猫耳が隠す最大の深さ、縁が隠し始める下端
WHO = [("katorina", "かとりーな"), ("kevin", "けゔぃん")]
# 画面上の箱(実画面で測った値 2026-11-23)。枠の形(横÷縦)はここから決まる。
# 場のカードは奥に傾けて表示されている(rotateX)ので、傾ける前の箱で測ること。傾いた後の見た目(縦 80.3x61.7・横 61.2x70.1)で
# 測ると形がずれる(最初の PSD はこの間違った形で作った。Codex の指摘で直した)
PLACES = [
    ("field_l", "枠_場のカード_スマホ横", 63.0, 75.0, (0, 160, 70)),
    ("field", "枠_場のカード_スマホ縦", 83.0, 65.0, (40, 110, 255)),
    ("attack", "枠_攻撃の瞬間", 106.0, 102.2, (255, 120, 0)),
]
BLOCK_ASPECT = 64 / 48.0        # ブロック選びの小さい絵。枠は作らず「場のカード_スマホ縦」の枠に合わせる
# 枠の最初の位置(current.json が無い時だけ使う。2026-11-23 にケーさんが調整する前の寄せ方: 倍率, 軸x, 軸y)
START = {"katorina": (1.25, 0.5, 0.946), "kevin": (1.25, 0.0, 0.87)}
FONT = "/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc"


def ear_edge(repo):
    """列ごとに、カード枠の猫耳が絵を上から何 px 隠すか"""
    from PIL import Image
    frame = Image.open(os.path.join(repo, "client/img/card_frame.png")).convert("RGBA")
    fa = frame.getchannel("A").load()
    bx0, by0, bw, bh = 18, 98, 524, 344
    edge = []
    for x in range(W):
        fx = min(bx0 + int(x * bw / float(W)), frame.size[0] - 1)
        yv = None
        for fy in range(by0, by0 + bh):
            if fa[fx, fy] < 128:
                yv = fy
                break
        edge.append(0 if yv is None else (yv - by0) * H / float(bh))
    return edge


def start_rect(bw, bh, z, ox, oy):
    a = bw / float(bh)
    w0 = H * a
    l0 = (W - w0) / 2.0
    return [int(round(l0 + ox * (1 - 1 / z) * w0)), int(round(oy * (1 - 1 / z) * H)), int(round(w0 / z)), int(round(H / z))]


def make(repo, outdir):
    from PIL import Image, ImageDraw, ImageFont
    edge = ear_edge(repo)
    cur_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "current.json")
    cur = json.load(open(cur_path, encoding="utf8")) if os.path.exists(cur_path) else None
    for who, jp in WHO:
        d = os.path.join(outdir, who)
        os.makedirs(d, exist_ok=True)
        art = Image.open(os.path.join(repo, "client/img/token_v_%s.jpg" % who)).convert("RGBA")
        assert art.size == (W, H), art.size
        art.save(os.path.join(d, "art.png"))
        red = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        rd = ImageDraw.Draw(red)
        for x in range(W):
            rd.line([(x, 0), (x, edge[x])], fill=(255, 0, 0, 110))
        rd.rectangle([0, BOTTOM, W, H], fill=(255, 0, 0, 110))
        red.save(os.path.join(d, "red.png"))
        layers = [
            {"name": "絵（動かさない）", "png": "art.png", "left": 0, "top": 0, "lock": True},
            {"name": "赤＝描かれていない所（動かさない）", "png": "red.png", "left": 0, "top": 0, "lock": True},
        ]
        comp = Image.alpha_composite(art, red)
        start = {}
        for key, name, bw, bh, col in PLACES:
            l, t, w, h = start_rect(bw, bh, *START[who])
            if cur and key in cur.get(who, {}):  # 前回ケーさんが決めた枠(current.json)があれば、そこから始める
                l, t, w, h = [int(round(n)) for n in cur[who][key]["rect"]]
            start[key] = [l, t, w, h]
            im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
            dr = ImageDraw.Draw(im)
            for k in range(5):
                dr.rectangle([k, k, w - 1 - k, h - 1 - k], outline=col + (255,))
            label = name.replace("枠_", "").replace("_", "・")
            f = ImageFont.truetype(FONT, 20)
            tw = int(dr.textlength(label, font=f))
            dr.rectangle([5, 5, 5 + tw + 16, 5 + 32], fill=col + (255,))
            dr.text((13, 9), label, font=f, fill=(255, 255, 255, 255))
            im.save(os.path.join(d, key + ".png"))
            layers.append({"name": name, "png": key + ".png", "left": l, "top": t, "lock": False})
            big = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            big.paste(im, (l, t))
            comp = Image.alpha_composite(comp, big)
        comp.save(os.path.join(d, "composite.png"))
        json.dump({"width": W, "height": H, "composite": "composite.png", "layers": layers, "start": start, "out": "Vトークン_枠調整_%s.psd" % jp},
                  open(os.path.join(d, "layout.json"), "w", encoding="utf8"), ensure_ascii=False, indent=1)
        print("OK", who, start)


def solve(l, t, w, h, aspect, notes, label):
    """枠(絵の上の px) → 画面の箱(横÷縦=aspect)にその範囲がぴったり映る 倍率・寄せ位置"""
    # 形が変わっていたら、枠の中心はそのままで、枠の内側に収まる正しい形に直す
    if abs(w - h * aspect) > 3:
        nh = min(h, w / aspect)
        nw = nh * aspect
        notes.append("%s: 枠の形が変わっていた(横%d×縦%d)。中心はそのままで 横%.0f×縦%.0f として読んだ" % (label, w, h, nw, nh))
        l, t, w, h = l + (w - nw) / 2.0, t + (h - nh) / 2.0, nw, nh
    else:
        w = h * aspect
    if h > H:
        notes.append("%s: 枠が絵より大きい。絵いっぱいに縮めて読んだ" % label)
        h = float(H); w = h * aspect
    if w > W:
        notes.append("%s: 枠が絵の横幅より広い。横いっぱいに縮めて読んだ" % label)
        w = float(W); h = w / aspect
    l = max(0.0, min(l, W - w)); t = max(0.0, min(t, H - h))
    z = H / float(h)
    px = 50.0 if W - w < 0.5 else 100.0 * l / (W - w)
    py = 0.0 if H - h < 0.5 else 100.0 * t / (H - h)
    return {"rect": [round(l, 1), round(t, 1), round(w, 1), round(h, 1)], "zoom": round(z, 4), "x": round(px, 2), "y": round(py, 2)}


def read(repo, psd_dir, out_json=None):
    from psd_tools import PSDImage
    edge = ear_edge(repo)
    result, notes = {}, []
    for who, jp in WHO:
        p = os.path.join(psd_dir, "Vトークン_枠調整_%s.psd" % jp)
        psd = PSDImage.open(p)
        if (psd.width, psd.height) != (W, H):
            raise SystemExit("NG %s: キャンバスの大きさが変わっている %dx%d(元は %dx%d)" % (jp, psd.width, psd.height, W, H))
        by_name = {l.name: l for l in psd.descendants()}
        art = by_name.get("絵（動かさない）")
        if art is not None and tuple(art.bbox) != (0, 0, W, H):
            notes.append("%s: 絵のレイヤーが動いている %s。絵は動いていない前提で読んだ" % (jp, (art.bbox,)))
        result[who] = {}
        for key, name, bw, bh, col in PLACES:
            lay = by_name.get(name)
            if lay is None:
                raise SystemExit("NG %s: レイヤー「%s」が見つからない" % (jp, name))
            l, t, r, b = lay.bbox
            v = solve(l, t, r - l, b - t, bw / float(bh), notes, "%s %s" % (jp, name))
            result[who][key] = v
            if key == "field":  # ブロック選びの小さい絵は、同じ中心・同じ縦で形だけ 4:3 にする
                rl, rt, rw, rh = v["rect"]
                bwid = rh * BLOCK_ASPECT
                result[who]["block"] = solve(rl + (rw - bwid) / 2.0, rt, bwid, rh, BLOCK_ASPECT, notes, "%s ブロック選び" % jp)
        for key, v in result[who].items():
            l, t, w, h = v["rect"]
            deep = max(edge[int(max(0, l)):int(min(W, l + w))] or [0])
            warn = []
            if t < deep - 0.5:
                warn.append("上が、猫耳に隠れる所(描かれていない所)に %.0fpx 入っている" % (deep - t))
            if t + h > BOTTOM + 0.5:
                warn.append("下が、縁に隠れる所に %.0fpx 入っている" % (t + h - BOTTOM))
            v["warn"] = warn
            print("%s %-8s 横%4.0f〜%4.0f 縦%4.0f〜%4.0f  倍率%.3f 寄せ %.1f%% %.1f%%  %s" % (jp, key, l, l + w, t, t + h, v["zoom"], v["x"], v["y"], " / ".join(warn)))
    for n in notes:
        print("注意:", n)
    if out_json:
        json.dump(result, open(out_json, "w", encoding="utf8"), ensure_ascii=False, indent=1)
        print("書き出し:", out_json)
    return result


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    repo = os.path.normpath(os.path.join(here, "..", ".."))
    if len(sys.argv) >= 3 and sys.argv[1] == "make":
        make(repo, sys.argv[2])
    elif len(sys.argv) >= 3 and sys.argv[1] == "read":
        read(repo, sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
    else:
        print("usage: vtoken_frames.py make <作業フォルダ> | read <PSDのあるフォルダ> [書き出すjson]")
        sys.exit(1)
