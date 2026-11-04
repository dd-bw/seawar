'use strict';
/* 围棋模组 headless 验证: 提子/禁自杀/劫/终局数子/AI */
global.window = global;
global.document = {
  createElement: () => ({ style: {}, appendChild() {}, setAttribute() {},
    addEventListener() {}, textContent: '' }),
  body: { appendChild() {} }
};
global.ModEngine = { registerMod() {} };
require('../animals/mods/board_games/mod.js');

const GO = window.BG.games.go;
let fail = 0;
const ok = (cond, msg) => { if (!cond) { console.error('FAIL: ' + msg); fail++; }
  else console.log('ok  : ' + msg); };

/* 1. 提子: 白(0,0) 被 黑(0,1)+(1,0) 提 */
let st = GO.newGame();
st.bd[0][0] = 2; st.bd[0][1] = 1;
const t1 = GO.tryPlace(st.bd, 1, 1, 0, null);
ok(!!t1 && t1.caps.length === 1 && t1.bd[0][0] === 0, '黑提白(0,0)一子');

/* 2. 禁自杀: 空点被敌围且提不到子 */
st = GO.newGame();
st.bd[0][1] = 1; st.bd[1][0] = 1; st.bd[1][1] = 1;   // 黑围 (0,0)
ok(GO.tryPlace(st.bd, 2, 0, 0, null) === null, '白入 (0,0) 自杀被禁');
st.bd[0][0] = 2;                                      // 白已有子
ok(GO.tryPlace(st.bd, 2, 0, 0, null) === null, '占位不能再落');

/* 3. 劫: 单提单子一气 -> 立即回提被禁, 他处一手后解禁 */
st = GO.newGame();
st.bd[4][4] = 1; st.bd[5][3] = 1; st.bd[5][5] = 1;   // 黑围白上三面
st.bd[5][4] = 2;                                      // 白单子, 唯一气 (6,4)
st.bd[7][4] = 2; st.bd[6][3] = 2; st.bd[6][5] = 2;   // 白封黑(6,4)其余三面
const tk = GO.tryPlace(st.bd, 1, 6, 4, null);         // 黑提白(5,4)
ok(!!tk && tk.caps.length === 1 && tk.ko && tk.ko[0] === 5 && tk.ko[1] === 4,
  '单提形成劫点 (5,4)');
ok(GO.tryPlace(tk.bd, 2, 5, 4, tk.ko) === null, '白立即回提被劫规禁止');
const tk2 = GO.tryPlace(tk.bd, 2, 0, 8, tk.ko);       // 白他处落子
ok(!!tk2 && tk2.ko === null, '他处落子后劫点解除');

/* 4. 双停终局数子: 黑一子(4,4) 空盘全归黑 */
st = GO.newGame();
st.bd[4][4] = 1;
GO.apply(st, 1, 'pass');
const r2 = GO.apply(st, 2, 'pass');
ok(r2 && r2.over === true && r2.text.indexOf('终局数子') >= 0, '双停即终局');
ok(r2.text.indexOf('黑 81') >= 0 && r2.text.indexOf('黑胜') >= 0,
  '数子: 81 点(1 子 + 80 空) 黑胜: ' + r2.text);

/* 5. AI: 能提必提 */
st = GO.newGame();
st.bd[0][0] = 2; st.bd[0][1] = 1;
const mv = GO.aiMove(st, 1);
ok(Array.isArray(mv) && mv[0] === 1 && mv[1] === 0, 'AI 一手提子: ' + JSON.stringify(mv));

/* 6. AI: 合法性(100 手不越界不填己眼导致自杀) */
st = GO.newGame();
let bad = 0;
for (let i = 0; i < 60; i++) {
  const pl = i % 2 + 1;
  const m = GO.aiMove(st, pl);
  if (m === 'pass') { GO.apply(st, pl, 'pass'); continue; }
  const t = GO.tryPlace(st.bd, pl, m[0], m[1], st.ko);
  if (!t) { bad++; break; }
  GO.apply(st, pl, m);
}
ok(bad === 0, 'AI 连续 60 手全部合法');

console.log(fail ? ('FAILED ' + fail) : 'ALL_PASS');
process.exit(fail ? 1 : 0);
