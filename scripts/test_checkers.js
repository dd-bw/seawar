'use strict';
/* 跳棋模组 headless 验证: 棋盘/邻接/跳链/营规/胜利/AI */
global.window = global;
global.document = {
  createElement: () => ({ style: {}, appendChild() {}, setAttribute() {},
    addEventListener() {}, textContent: '' }),
  body: { appendChild() {} }
};
global.ModEngine = { registerMod() {} };
require('../animals/mods/board_games/mod.js');

const CK = window.BG.games.checkers;
let fail = 0;
const ok = (cond, msg) => { if (!cond) { console.error('FAIL: ' + msg); fail++; }
  else console.log('ok  : ' + msg); };

/* 1. 棋盘 121 格 */
const cells = CK.cells();
ok(Object.keys(cells).length === 121, '棋盘 121 格, 实际 ' +
  Object.keys(cells).length);

/* 2. 六营各 10 格, 互不重叠 */
let total = 0, dup = 0, seen = {};
for (let cid = 0; cid < 6; cid++) {
  const cc = CK.campCells(cid);
  total += cc.length;
  for (const c of cc) {
    const k = c[0] + ',' + c[1];
    if (seen[k]) dup++;
    seen[k] = true;
  }
}
ok(total === 60 && dup === 0, '六营 60 格无重叠: ' + total + ' dup=' + dup);
ok(CK.campCells(0).length === 10, '上右营 10 格');

/* 3. 新局: 摆位在自家营, 全在棋盘内且不重叠 */
const st2 = CK.newGame(2);
ok(st2.n === 2 && st2.pieces[1].length === 10 && st2.pieces[2].length === 10,
  '2 人各 10 子');
const occAll = CK.occ(st2);
ok(Object.keys(occAll).length === 20, '摆位无重叠: ' + Object.keys(occAll).length);
ok(st2.pieces[1].every(p => CK.inCamp(st2.campIds[0], p[0], p[1])), '玩家1 全在自家营');

/* 4. 跳链: 连跳可达 (构造: 直线上隔一子连空) */
const st3 = { n: 2, campIds: [0, 3],
  pieces: { 1: [[0, 0], [2, 0], [4, 0], [6, 0], [8, -8], [0, -7], [1, -7],
    [0, -6], [1, -6], [0, -5]],
    2: Array.from({ length: 10 }, () => [-99, -99]) } };
// 玩家1 子在 (0,0),(2,0),(4,0) —— 但 (2,0),(4,0) 不一定都在棋盘, 用中心带重摆
const st4 = CK.newGame(2);
// 清空玩家1, 摆一条跳链: (0,-4)->(1,-4)->(2,-4) 中间有子
st4.pieces[1] = [[0, -4], [1, -4], [-4, 0], [-4, 1], [-4, 2], [-4, 3], [-4, 4],
  [-3, 1], [-2, 2], [-1, 3]];
st4.pieces[2] = [[4, 0], [3, 1], [2, 2], [1, 3], [0, 4], [4, -4], [3, -3],
  [2, -2], [1, -1], [4, -3]];
const reach = CK.reach(st4, 1, [0, -4]);
// (0,-4) 邻步应含 (0,-3)? 占用无 -> 邻步若干; 跳过 (1,-4) 落 (2,-4) 若空
ok(Array.isArray(reach), 'reach 返回数组');
ok(!reach.some(t => t[0] === 0 && t[1] === -4), '不自落原地');
const r2set = CK.reach(st4, 2, [4, 0]);
ok(Array.isArray(r2set), '玩家2 reach 正常');

/* 5. 跳法(照说明): 直线隔子跳+连跳+营内子可动 */
const st5 = CK.newGame(2);
// 玩家1 目标营 = targetOf = campIds[0]+3 = 0 (上营); 玩家1 在下营(3)
st5.pieces[2] = CK.campCells(3).map(c => c.slice());   // 对方在下营
st5.pieces[1] = CK.campCells(0).map(c => c.slice());   // 我方在上营
const up = CK.campCells(0);
const r5 = CK.reach(st5, 1, [up[0][0], up[0][1]]);
ok(Array.isArray(r5), '营内子可动(照说明无禁出限制): ' + r5.length + ' 个落点');
// 直线隔子跳: 我子(0,-4), 跳板(1,-4), 落(2,-4)
const st5b = { n: 2, campIds: [0, 3],
  pieces: { 1: [[0, -4], [-4, 0], [-4, 1], [-4, 2], [-4, 3], [-4, 4],
    [-3, 1], [-2, 2], [-1, 3], [-1, -4]],
    2: [[1, -4], [4, 0], [3, 1], [2, 2], [1, 3], [0, 4], [4, -3],
      [2, -2], [1, -1], [3, -3]] } };
ok(CK.reach(st5b, 1, [0, -4]).some(t => t[0] === 2 && t[1] === -4),
  '直线隔子跳(跳板不限色)');
// 连跳: 加跳板 (3,-4) -> 可达 (4,-4)
st5b.pieces[2][9] = [3, -4];
ok(CK.reach(st5b, 1, [0, -4]).some(t => t[0] === 4 && t[1] === -4),
  '连跳第二段');

/* 6. 胜利检测: 全部入目标营(玩家1 目标 = 0 上营) */
const st6 = CK.newGame(2);
st6.pieces[1] = CK.campCells(0).map(c => c.slice());
const r6 = CK.apply(st6, 1, { idx: 0, to: st6.pieces[1][0], from: st6.pieces[1][0] });
ok(r6.over === true && r6.text.indexOf('玩家1') >= 0, '全部入营判胜');

/* 7. AI: 每手朝各自目标营推进(距离单调不增) */
const st7 = CK.newGame(2);
let cur = 1, bad7 = 0, moves7 = 0;
for (let i = 0; i < 30; i++) {
  const mv = CK.aiMove(st7, cur);
  if (!mv) break;
  const dm = CK.distMap(CK.targetOf(st7, cur));
  const dm0 = dm[mv.from[0] + ',' + mv.from[1]], dm1 = dm[mv.to[0] + ',' + mv.to[1]];
  if (dm1 > dm0) { bad7++; break; }
  CK.apply(st7, cur, mv);
  moves7++;
  cur = 3 - cur;
}
ok(bad7 === 0 && moves7 === 30, 'AI 30 手全部向目标推进');

/* 8. 3/4/6 人新局营数 */
for (const n of [3, 4, 6]) {
  const s = CK.newGame(n);
  ok(s.pieces[1] && s.pieces[n] && CK.SEATS[n].length === n,
    n + ' 人局 ' + n + ' 家摆位');
}

console.log(fail ? ('FAILED ' + fail) : 'ALL_PASS');
process.exit(fail ? 1 : 0);
