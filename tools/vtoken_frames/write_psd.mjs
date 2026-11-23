// vtoken_frames.py make が作ったレイヤー画像と配置表(layout.json)から、枠を動かせる PSD を書き出す
// usage: node write_psd.mjs <ag-psd と pngjs が入っている node_modules のあるフォルダ> <make の作業フォルダ/キャラ名> <PSD の保存先フォルダ>
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';

const [modDir, workDir, outDir] = process.argv.slice(2);
if (!modDir || !workDir || !outDir) { console.error('usage: node write_psd.mjs <node_modules の親> <作業フォルダ/キャラ名> <保存先>'); process.exit(1); }
const require = createRequire(path.join(path.resolve(modDir), 'package.json'));
const { writePsdBuffer } = require('ag-psd');
const { PNG } = require('pngjs');

const layout = JSON.parse(fs.readFileSync(path.join(workDir, 'layout.json'), 'utf8'));
const img = f => { const p = PNG.sync.read(fs.readFileSync(path.join(workDir, f))); return { width: p.width, height: p.height, data: new Uint8ClampedArray(p.data) }; };

// children は下のレイヤーから順
const children = layout.layers.map(l => {
  const o = { name: l.name, left: l.left, top: l.top, imageData: img(l.png) };
  if (l.lock) o.protected = { position: true, transparency: false, composite: false };
  return o;
});
const buf = writePsdBuffer({ width: layout.width, height: layout.height, imageData: img(layout.composite), children });
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, layout.out);
fs.writeFileSync(out, buf);
console.log('OK', out, buf.length + 'バイト', 'レイヤー ' + children.map(c => c.name).join(' / '));
