'use strict';
/* 中国象棋模组 headless 验证: 棋规/AI/对局推进 */
global.window = global;
global.document = {
  createElement: () => ({ style: {}, appendChild() {}, setAttribute() {},
    addEventListener() {}, textContent: '' }),
  body: { appendChild() {} }
};
global.ModEngine = { registerMod() {} };
require('../animals/mods/board_games/mod.js');

const X = window.BG.games.xiangqi;
let fail = 0;
const ok = (cond, msg) => { if (!cond) { console.error('FAIL: ' + msg); fail++; }
  else console.log('ok  : ' + msg); };

/* 1. 初始局面 */
const st = { bd: X.newGame().bd };
let n = 0;
for (const row of st.bd) for (const q of row) if (q) n++;
ok(n === 32, '初始 32 子, 实际 ' + n);

/* 2. 开局合法走法 = 44 */
const lm = X.legalMoves(st, 1);
ok(lm.length === 44, '开局红方合法走法 44, 实际 ' + lm.length);

/* 3. 马腿/象眼/过河约束 */
const horse = lm.filter(m => m[0] === 9 && m[1] === 1);
ok(horse.length === 2, '开局马(9,1) 两跳(7,0)(7,2), 实际 ' + horse.length);
const eleph = lm.filter(m => m[0] === 9 && m[1] === 2);
ok(eleph.every(m => m[2] === 7), '象不过河');
ok(!lm.some(m => m[0] < 5), '红子不移出己方半区(过河前)');

/* 4. 将帅照面 = 非法(飞将吃子走法由 genPiece 产生, 但帅不能送将) */
st.bd[1][4] = { t: 'K', p: 2 };   // 黑帅压到(1,4), 与红帅(9,4)同列
st.bd[0][4] = null;
const lm2 = X.legalMoves(st, 1);
ok(!lm2.some(m => m[0] === 9 && m[1] === 4 && m[2] === 1 && m[3] === 4),
  '帅不能送照面(自将过滤)');

/* 5. AI 出子并推进 3 手 AI 对 AI */
let cur = 1, over = null, steps = 0;
const st2 = { bd: st.bd.map(r => r.slice()) };
while (!over && steps < 3) {
  const mv = X.aiMove(st2, cur);
  ok(mv && Array.isArray(mv) && mv.length === 4, 'AI 第' + (steps + 1) + '手返回合法走法');
  const res = X.apply(st2, cur, mv);
  if (res.over) over = res.over;
  cur = 3 - cur; steps++;
}
ok(!over || over === 1 || over === 2, '对局推进无异常');

/* 6. 困毙检测: 黑方仅剩将(0,4), 且 (0,3)(0,5)(1,4) 全被红兵控死 */
const st3 = { bd: Array.from({ length: 10 }, () => Array(9).fill(null)) };
st3.bd[0][4] = { t: 'K', p: 2 };
st3.bd[9][4] = { t: 'K', p: 1 };
st3.bd[1][3] = { t: 'P', p: 1 };
st3.bd[1][4] = { t: 'P', p: 1 };
st3.bd[1][5] = { t: 'P', p: 1 };
st3.bd[2][4] = { t: 'P', p: 1 };
st3.bd[5][0] = { t: 'R', p: 1 };
const res3 = X.apply(st3, 1, [5, 0, 5, 1]);   // 红车平移一步
ok(res3.over === 1, '黑方无合法走法 => 判负(绝杀/困毙)');

console.log(fail ? ('FAILED ' + fail) : 'ALL_PASS');
process.exit(fail ? 1 : 0);
