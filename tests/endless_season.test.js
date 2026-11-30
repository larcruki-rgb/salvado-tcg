// 無限ボスラッシュのランキングを版で分ける(2026-11-30)。実行: node tests/endless_season.test.js
const path = require('path'); const { buildEndlessRanking, ENDLESS_SEASON } = require(path.join(__dirname, '..', 'server/Ranking.js'));
let fails = 0; const ok = (c, l) => { console.log((c ? 'PASS ' : 'FAIL ') + l); if (!c) fails++; };
const rows = [['a', 'A', '9', '2026-11-01T00:00:00Z'], ['b', 'B', '4', '2026-11-02T00:00:00Z', ''], ['a', 'A', '3', '2026-12-05T00:00:00Z', '2'], ['c', 'C', '5', '2026-12-01T00:00:00Z', 2], ['a', 'A', '2', '2026-12-06T00:00:00Z', '2']];
const f = r => r.map(x => x.playerId + x.stage).join(',');
ok(ENDLESS_SEASON === 2, 'S0) 今の版は2');
ok(f(buildEndlessRanking(rows, 2, null)) === 'c5,a3', 'S1) 新版: 旧版の高い記録は混ざらない');
ok(f(buildEndlessRanking(rows, 1, null)) === 'a9,b4', 'S2) 旧版: E列が無い・空の行だけ');
ok(f(buildEndlessRanking(rows, 2, new Date('2026-12-03T00:00:00Z'))) === 'a3', 'S3) 期間の絞り込みは版の中で効く');
console.log('RESULT: ' + (fails ? 'FAIL (' + fails + ')' : 'PASS')); process.exit(fails ? 1 : 0);
