'use strict';
/* 国际象棋模组 headless 验证: 规则/特殊走法/AI */
global.window = global;
global.document = {
  createElement: () => ({ style: {}, appendChild() {}, setAttribute() {},
    addEventListener() {}, textContent: '' }),
  body: { appendChild() {} }
};
global.ModEngine = { registerMod() {} };
require('../animals/mods/board_games/mod.js');

const C = window.BG.games.chess;
let fail = 0;
const ok = (cond, msg) => { if (!cond) { console.error('FAIL: ' + msg); fail++; }
  else console.log('ok  : ' + msg); };

/* 1. 初始局面 20 个合法走法 */
let st = C.newGame();
ok(C.legalMoves(st, 1).length === 20, '白方初始 20 合法走法, 实际 ' +
  C.legalMoves(st, 1).length);

/* 2. 吃过路兵 */
st = C.newGame();
st.bd[4][4] = st.bd[6][4]; st.bd[6][4] = null;      // 白兵 e4
st.bd[3][3] = st.bd[1][3]; st.bd[1][3] = null;      // 黑兵 d5(刚长步)
st.ep = [2, 3];                                      // 越过格 d6
const epMoves = C.legalMoves(st, 1).filter(m => m[4] === 'e');
ok(epMoves.length === 1 && epMoves[0][2] === 2 && epMoves[0][3] === 3,
  '吃过路兵走法存在(目标 d6)');
C.apply(st, 1, epMoves[0]);
ok(st.bd[2][3] && st.bd[2][3].t === 'P' && st.bd[2][3].p === 1, '白兵落 d6');
ok(st.bd[3][3] === null, '黑 d5 兵被吃');

/* 3. 易位 */
st = C.newGame();
st.bd[7][5] = null; st.bd[7][6] = null;               // 清 f1/g1 的马
ok(C.legalMoves(st, 1).some(m => m[0] === 7 && m[1] === 4 && m[3] === 6 && m[4] === 'c'),
  '王翼易位可用(清 f1/g1 后)');

/* 4. 升变 */
st = C.newGame();
st.bd = st.bd.map(row => row.slice());
st.bd = Array.from({ length: 8 }, () => Array(8).fill(null));
st.bd[7][4] = { t: 'K', p: 1 };
st.bd[0][0] = { t: 'K', p: 2 };
st.bd[1][4] = { t: 'P', p: 1 };
st.ep = null;
const promo = C.legalMoves(st, 1).filter(m => m[4] === 'p');
ok(promo.length === 1, '升变走法存在');
C.apply(st, 1, promo[0]);
ok(st.bd[0][4] && st.bd[0][4].t === 'Q', '兵升变为后');

/* 5. 将杀(双车闷杀) */
st = { bd: Array.from({ length: 8 }, () => Array(8).fill(null)),
  cast: { 1: { K: false, Q: false }, 2: { K: false, Q: false } }, ep: null };
st.bd[0][4] = { t: 'K', p: 2 };
st.bd[7][4] = { t: 'K', p: 1 };
st.bd[0][0] = { t: 'R', p: 1 };    // 车已横封第 0 行
st.bd[7][0] = { t: 'R', p: 1 };    // 另一车将平到 (1,0) 封第 1 行
const resMate = C.apply(st, 1, [7, 0, 1, 0]);
ok(resMate.over === 1, '双车将杀判胜');

/* 6. 逼和: 黑王(0,4) 全逃格被封但未被将军 */
st = { bd: Array.from({ length: 8 }, () => Array(8).fill(null)),
  cast: { 1: { K: false, Q: false }, 2: { K: false, Q: false } }, ep: null };
st.bd[0][4] = { t: 'K', p: 2 };
st.bd[7][4] = { t: 'K', p: 1 };
st.bd[2][3] = { t: 'Q', p: 1 };    // 后 c3: 控 (0,3)(0,5)(1,3)(1,4)
st.bd[3][5] = { t: 'Q', p: 1 };    // 后 f4: 控 (1,5)
ok(!C.inCheck(st, 2), '当前局面不将军(逼和前提)');
const resStale = C.apply(st, 1, [7, 4, 7, 3]);
ok(resStale.over === 0, '逼和判平局');

/* 7. AI 连续 4 手不崩 */
st = C.newGame();
let cur = 1, over = null;
for (let i = 0; i < 4 && !over; i++) {
  const mv = C.aiMove(st, cur);
  ok(mv && mv.length >= 4, 'AI 第' + (i + 1) + '手返回走法');
  const r = C.apply(st, cur, mv);
  if (r.over) over = r.over;
  cur = 3 - cur;
}
console.log(fail ? ('FAILED ' + fail) : 'ALL_PASS');
process.exit(fail ? 1 : 0);
