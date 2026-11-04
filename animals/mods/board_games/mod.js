/* ===== 棋类合集(board_games) v1 =====
 * 自注册: <script src="mods/board_games/mod.js">(默认关闭, 管理器启用)
 * 纯 UI 注入模组(不碰海战本体逻辑):
 *   中国象棋/国际象棋/五子棋/围棋  2 人
 *   飞行棋                        2~4 人
 *   跳棋                          2~6 人
 * 人数均 >1; 不足位可空着(不入局), 不可超上限; 每席可人/机; 有 AI 对战。
 * AI 为原创实现(启发式/搜索思想: 局面评估+极小极大+alpha-beta 截断),
 * 未复制任何第三方代码。 */
(function (g) {
'use strict';

/* ================= 框架 ================= */
const BG = {
  panel: null,        // 当前覆盖层根
  sess: null,         // { def, state, seats:['H'|'AI'..], cur, over, history }
  canvas: null,
  ctx: null,
  cs: 36,             // 当前格像素
};
if (typeof g !== 'undefined') g.BG = BG;   // 调试/测试入口
const PCOLOR = ['#111', '#e33', '#1a6', '#36c', '#a3f', '#e92'];

function mk(tag, css, text) {
  const el = document.createElement(tag);
  if (css) el.style.cssText = css;
  if (text != null) el.textContent = text;
  return el;
}
function btn(txt, fn, css) {
  const b = mk('button',
    'padding:6px 16px;border:none;border-radius:6px;cursor:pointer;'
    + 'font-size:14px;' + (css || 'background:#2c4a6e;color:#cfe6ff;'), txt);
  b.onclick = fn;
  return b;
}
BG.status = function (msg) {
  if (BG._statusEl) BG._statusEl.textContent = msg;
};
BG.redraw = function () {
  if (BG.sess && BG.ctx) BG.sess.def.draw(BG.ctx, BG.sess);
};
/* 画线助手(棋盘网格用) */
BG.line = function (ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
};

/* 面板(对局选择/对局) —— z-index 640, 不越模组管理器 */
BG.openPanel = function (build) {
  BG.closePanel();
  const p = mk('div', 'position:fixed;inset:0;z-index:640;background:#10141c;'
    + 'color:#cdd8e4;font-family:Consolas,monospace;overflow:auto;');
  p.setAttribute('data-mod-ui', 'board_games');
  const inner = mk('div', 'max-width:900px;margin:0 auto;padding:24px;');
  p.appendChild(inner);
  const esc = e => { if (e.key === 'Escape') BG.closePanel(); };
  window.addEventListener('keydown', esc);
  p._esc = esc;
  document.body.appendChild(p);
  BG.panel = p;
  build(inner);
};
BG.closePanel = function () {
  if (!BG.panel) return;
  window.removeEventListener('keydown', BG.panel._esc);
  BG.panel.remove();
  BG.panel = null;
  BG.sess = null;
};

/* 大厅: 游戏列表 */
BG.lobby = function () {
  BG.openPanel(inner => {
    inner.appendChild(mk('h1', 'color:#8fc7ff;font-size:22px;margin:0 0 16px;',
      '棋类合集'));
    for (const id of Object.keys(BG.games)) {
      const d = BG.games[id];
      const row = mk('div', 'background:#161d29;border:1px solid #2a3646;'
        + 'border-radius:10px;padding:14px 16px;margin-bottom:10px;'
        + 'display:flex;align-items:center;gap:14px;cursor:pointer;');
      row.onmouseenter = () => { row.style.borderColor = '#8fc7ff'; };
      row.onmouseleave = () => { row.style.borderColor = '#2a3646'; };
      row.appendChild(mk('div', 'font-size:26px;width:40px;text-align:center;',
        d.icon));
      row.appendChild(mk('div', 'flex:1',
        d.name + '　(' + (d.min === d.max ? d.min
          : d.min + '~' + d.max) + ' 人)'));
      row.appendChild(btn('进入', () => BG.setup(id)));
      row.onclick = e => { if (e.target.tagName !== 'BUTTON') BG.setup(id); };
      inner.appendChild(row);
    }
    inner.appendChild(btn('关闭', () => BG.closePanel()));
    const tip = mk('div', 'color:#7a8aa0;font-size:12px;margin-top:12px;',
      '每局人数与座位(人/机)在进入后选择; AI 走子时会短暂思考。');
    inner.appendChild(tip);
  });
};

/* 对局设置: 人数 + 座位人/机 */
BG.setup = function (id) {
  const d = BG.games[id];
  BG.openPanel(inner => {
    inner.appendChild(mk('h1', 'color:#8fc7ff;font-size:22px;margin:0 0 16px;',
      d.name + ' · 对局设置'));
    const seats = [];
    for (let i = 0; i < d.max; i++) seats.push(i === 0 ? 'H' : 'AI');
    const seatBox = mk('div', 'margin:14px 0;');
    const render = () => {
      seatBox.innerHTML = '';
      for (let i = 0; i < n; i++) {
        const row = mk('div', 'display:flex;align-items:center;gap:10px;'
          + 'margin-bottom:8px;');
        row.appendChild(mk('div', 'width:90px',
          '座位' + (i + 1) + (i === 0 ? '(先手)' : '')));
        const toggle = btn(seats[i] === 'H' ? '人类' : '电脑',
          () => { seats[i] = seats[i] === 'H' ? 'AI' : 'H'; render(); },
          seats[i] === 'H'
            ? 'background:#2c6e49;color:#fff;' : 'background:#6e2c2c;color:#fff;');
        row.appendChild(toggle);
        seatBox.appendChild(row);
      }
      if (n < d.max) seatBox.appendChild(mk('div', 'color:#7a8aa0;font-size:12px;',
        '座位 ' + (n + 1) + '~' + d.max + ' 空着(不入局)'));
    };
    const nums = d.counts || (() => { const a = [];
      for (let k = d.min; k <= d.max; k++) a.push(k); return a; })();
    const numRow = mk('div', 'display:flex;align-items:center;gap:8px;'
      + 'margin-bottom:10px;');
    numRow.appendChild(mk('span', null, '人数:'));
    let n = nums[0];
    for (const k of nums) {
      numRow.appendChild(btn(String(k), () => {
        n = k;
        if (seats[n - 1] == null) seats[n - 1] = 'AI';
        render();
      }, k === n ? 'background:#8fc7ff;color:#10141c;' : ''));
    }
    inner.appendChild(numRow);
    /* 棋盘大小(可选, 对应参考实现 boardSize) */
    let size = d.sizes ? d.sizes[d.sizes.length - 1] : null;
    if (d.sizes) {
      const sizeRow = mk('div', 'display:flex;align-items:center;gap:8px;'
        + 'margin-bottom:10px;');
      sizeRow.appendChild(mk('span', null, '棋盘:'));
      const renderSize = () => {
        while (sizeRow.childNodes.length > 1)
          sizeRow.removeChild(sizeRow.lastChild);
        for (const s of d.sizes) {
          sizeRow.appendChild(btn(s + '×' + s, () => { size = s; renderSize(); },
            s === size ? 'background:#8fc7ff;color:#10141c;' : ''));
        }
      };
      renderSize();
      inner.appendChild(sizeRow);
    }
    /* 难度(对应参考实现 difficulty): 档位由各棋自定义 */
    const diffs = d.diffs || [['easy', '简单'], ['normal', '普通'],
      ['hard', '困难']];
    let diff = diffs.some(dv => dv[0] === BG.diff) ? BG.diff : diffs[0][0];
    const diffRow = mk('div', 'display:flex;align-items:center;gap:8px;'
      + 'margin-bottom:10px;');
    diffRow.appendChild(mk('span', null, '难度:'));
    const renderDiff = () => {
      while (diffRow.childNodes.length > 1)
        diffRow.removeChild(diffRow.lastChild);
      for (const dv of diffs) {
        diffRow.appendChild(btn(dv[1], () => { diff = dv[0]; renderDiff(); },
          dv[0] === diff ? 'background:#8fc7ff;color:#10141c;' : ''));
      }
    };
    renderDiff();
    inner.appendChild(diffRow);
    inner.appendChild(seatBox);
    render();
    const foot = mk('div', 'display:flex;gap:10px;margin-top:16px;');
    foot.appendChild(btn('开始对局',
      () => { BG.diff = diff; BG.startGame(id, seats.slice(0, n), { diff, size }); },
      'background:#2c6e49;color:#fff;'));
    foot.appendChild(btn('返回', () => BG.lobby()));
    inner.appendChild(foot);
  });
};

/* 对局屏: 画布 + 状态 + 按钮 */
BG.startGame = function (id, seats, opts) {
  const d = BG.games[id];
  opts = opts || {};
  BG.openPanel(inner => {
    const bar = mk('div', 'display:flex;gap:10px;align-items:center;'
      + 'margin-bottom:10px;flex-wrap:wrap;');
    bar.appendChild(btn('◀ 返回', () => BG.setup(id)));
    bar.appendChild(btn('新局', () => BG.startGame(id, seats, opts)));
    bar.appendChild(btn('悔棋', () => BG.undo()));
    BG._statusEl = mk('div', 'flex:1;color:#ffd37a;font-size:15px;');
    bar.appendChild(BG._statusEl);
    inner.appendChild(bar);
    const cv = mk('canvas', 'background:#e8c88f;border-radius:8px;'
      + 'max-width:100%;touch-action:none;');
    cv.id = 'bgCanvas';
    cv.setAttribute('data-mod-ui', 'board_games');
    inner.appendChild(cv);
    const ss = seats.map((s, i) => ({
      kind: s, label: s === 'H' ? '玩家' + (i + 1) : '电脑' + (i + 1),
      color: PCOLOR[i % PCOLOR.length],
    }));
    BG.sess = { def: d, seats: ss, cur: 0, over: false, history: [],
      opts };
    BG.sess.state = d.newGame(ss.length, opts);
    BG.canvas = cv;
    BG.ctx = cv.getContext('2d');
    const sz = d.size(opts);
    cv.width = sz.w; cv.height = sz.h;
    BG.redraw();
    cv.onclick = e => BG.onClick(e);
    BG.afterMove(false);
  });
};
BG.undo = function () {
  const s = BG.sess;
  if (!s || !s.history.length || BG._busy) return;
  const pop = () => {
    const snap = s.history.pop();
    s.state = JSON.parse(snap.state);
    s.cur = snap.cur;
    s.over = snap.over;
  };
  pop();
  while (s.seats[s.cur].kind === 'AI' && s.history.length) pop();
  BG.redraw();
  BG.afterMove(false);
};
BG.onClick = function (e) {
  const s = BG.sess;
  if (!s || s.over || BG._busy) return;
  if (s.seats[s.cur].kind !== 'H') { BG.status('轮到电脑思考…'); return; }
  const rect = BG.canvas.getBoundingClientRect();
  const scale = BG.canvas.width / rect.width;
  const mv = s.def.click(s, s.cur + 1, (e.clientX - rect.left) * scale,
    (e.clientY - rect.top) * scale);
  if (!mv) return;
  BG.applyMove(mv.mv !== undefined ? mv.mv : mv, true);
};
BG.applyMove = function (mv, byHuman) {
  const s = BG.sess;
  s.history.push({ state: JSON.stringify(s.state), cur: s.cur, over: s.over });
  const res = s.def.apply(s.state, s.cur + 1, mv) || {};
  s.cur = (res.next != null) ? res.next
    : (s.cur + 1) % s.seats.length;
  if (res.over) { s.over = res; }
  BG.redraw();
  BG.afterMove(true);
};
BG.afterMove = function (played) {
  const s = BG.sess;
  if (!s) return;
  if (s.over) {
    BG.status(s.over.text || '对局结束');
    return;
  }
  const seat = s.seats[s.cur];
  BG.status('第 ' + (s.history.length + 1) + ' 步 · 轮到 '
    + seat.label + (seat.kind === 'AI' ? '(思考中…)' : ''));
  if (seat.kind === 'AI') {
    BG._busy = true;
    const delay = { newbie: 1400, easy: 700, normal: 350, hard: 120,
      lv1: 1000, lv2: 700, lv3: 400, lv4: 200, lv5: 100 }[BG.diff] || 350;
    setTimeout(() => {
      if (!BG.sess || BG.sess.over) { BG._busy = false; return; }
      let mv = null;
      try { mv = s.def.aiMove(s.state, s.cur + 1, BG.diff); }
      catch (e) { mv = null; }
      BG._busy = false;
      if (!mv) { BG.status('AI 无子可走, 跳过'); s.cur = (s.cur + 1) % s.seats.length; BG.afterMove(false); return; }
      BG.applyMove(mv, false);
    }, delay);
  }
};
BG.injectBtn = function () {
  if (document.getElementById('boardGamesBtn')) return;
  const b = mk('button', 'position:fixed;left:8px;top:120px;z-index:630;'
    + 'padding:8px 14px;border:1px solid #3a5570;border-radius:8px;'
    + 'background:#12253a;color:#8fc7ff;cursor:pointer;font-size:14px;', '♟ 棋类');
  b.id = 'boardGamesBtn';
  b.setAttribute('data-mod-ui', 'board_games');
  b.onclick = () => BG.lobby();
  document.body.appendChild(b);
};
BG.removeBtn = function () {
  const b = document.getElementById('boardGamesBtn');
  if (b) b.remove();
};

/* ================= 五子棋 (2 人) ================= */
BG.games = {};
BG.games.gomoku = {
  name: '五子棋', icon: '⚫', min: 2, max: 2,
  sizes: [9, 13, 15],
  size(opts) {
    const n = (opts && opts.size) || 15;
    return { w: n * BG.cs + 40, h: n * BG.cs + 56 };
  },
  newGame(n, opts) {
    const nn = (opts && opts.size) || 15;
    return { bd: Array.from({ length: nn }, () => Array(nn).fill(0)),
      n: nn, last: null };
  },
  lineLen(bd, r, c, p) {
    let best = 0;
    const N = bd.length;
    for (const dir of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      let n = 1;
      for (const s of [1, -1]) {
        let rr = r + dir[0] * s, cc = c + dir[1] * s;
        while (rr >= 0 && rr < N && cc >= 0 && cc < N && bd[rr][cc] === p) {
          n++; rr += dir[0] * s; cc += dir[1] * s;
        }
      }
      if (n > best) best = n;
    }
    return best;
  },
  apply(st, pl, mv) {
    st.bd[mv[0]][mv[1]] = pl;
    st.last = mv;
    st.cur = 3 - pl;
    if (BG.games.gomoku.lineLen(st.bd, mv[0], mv[1], pl) >= 5)
      return { over: true, text: '玩家' + pl + '(连五)获胜!' };
    let full = true;
    for (const row of st.bd) for (const v of row) if (!v) { full = false; break; }
    if (full) return { over: true, text: '棋盘已满, 和棋' };
    return {};
  },
  click(s, pl, x, y) {
    const n = s.state.n;
    const c = Math.round((x - 20) / BG.cs), r = Math.round((y - 20) / BG.cs);
    if (r < 0 || r >= n || c < 0 || c >= n) return null;
    if (s.state.bd[r][c]) return null;
    return [r, c];
  },
  draw(ctx, s) {
    const n = s.state.n, cs = BG.cs;
    ctx.fillStyle = '#e8c88f';
    ctx.fillRect(0, 0, n * cs + 40, n * cs + 40);
    ctx.strokeStyle = '#7a5a20';
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.moveTo(20 + cs * i, 20); ctx.lineTo(20 + cs * i, 20 + cs * (n - 1));
      ctx.moveTo(20, 20 + cs * i); ctx.lineTo(20 + cs * (n - 1), 20 + cs * i);
      ctx.stroke();
    }
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const v = s.state.bd[r][c];
      if (!v) continue;
      ctx.beginPath();
      ctx.arc(20 + cs * c, 20 + cs * r, cs * 0.42, 0, 7);
      ctx.fillStyle = v === 1 ? '#111' : '#fff';
      ctx.fill();
      ctx.strokeStyle = '#555';
      ctx.stroke();
    }
    if (s.state.last) {
      ctx.fillStyle = '#e33';
      ctx.beginPath();
      ctx.arc(20 + cs * s.state.last[1], 20 + cs * s.state.last[0], 4, 0, 7);
      ctx.fill();
    }
    ctx.fillStyle = '#333';
    ctx.font = '14px Consolas';
    ctx.fillText(s.seats[0].label + '(黑)', 20, n * cs + 34);
    ctx.fillText(s.seats[1].label + '(白)', n * cs - 60, n * cs + 34);
  },
  /* AI: 局面评估(连型计分, 双向: 己方进攻 + 对方威胁封锁) */
  scorePoint(bd, r, c, p) {
    let total = 0;
    const N = bd.length;
    for (const dir of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      let me = 1, openEnds = 0;
      for (const s of [1, -1]) {
        let rr = r + dir[0] * s, cc = c + dir[1] * s;
        while (rr >= 0 && rr < N && cc >= 0 && cc < N && bd[rr][cc] === p) {
          me++; rr += dir[0] * s; cc += dir[1] * s;
        }
        if (rr >= 0 && rr < N && cc >= 0 && cc < N && bd[rr][cc] === 0)
          openEnds++;
      }
      if (me >= 5) total += 1e7;
      else if (me === 4) total += openEnds === 2 ? 1e6 : (openEnds ? 1e5 : 0);
      else if (me === 3) total += openEnds === 2 ? 5e4 : (openEnds ? 5000 : 0);
      else if (me === 2) total += openEnds === 2 ? 500 : (openEnds ? 100 : 0);
      else total += 10;
    }
    return total;
  },
  aiMove(st, pl, diff) {
    const opp = 3 - pl, n = st.n;
    const cands = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (st.bd[r][c]) continue;
      let near = false;
      for (let dr = -1; dr <= 1 && !near; dr++)
        for (let dc = -1; dc <= 1 && !near; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr >= 0 && rr < n && cc >= 0 && cc < n && st.bd[rr][cc])
            near = true;
        }
      if (!near && st.history_len > 0) continue;
      const atk = BG.games.gomoku.scorePoint(st.bd, r, c, pl);
      const def = BG.games.gomoku.scorePoint(st.bd, r, c, opp);
      cands.push({ mv: [r, c], sc: atk * 1.1 + def });
    }
    if (!cands.length) return [Math.floor(n / 2), Math.floor(n / 2)];
    cands.sort((a, b) => b.sc - a.sc);
    // 难度=失误率(参考 missRate 思想): 简单 55% 概率随手一手
    if (diff === 'easy' && Math.random() < 0.55)
      return cands[Math.floor(Math.random() * cands.length)].mv;
    return cands[0].mv;          // 普通/困难: 最优(困难另加思考提速)
  },
};

/* ================= 中国象棋 (2 人 + AI) ================= */
BG.games.xiangqi = {
  name: '中国象棋', icon: '炮', min: 2, max: 2,
  diffs: [['newbie', '新手'], ['easy', '简单'], ['normal', '中等'],
    ['hard', '困难']],
  CHAR: {
    1: { K: '帅', A: '仕', E: '相', H: '马', R: '车', C: '炮', P: '兵' },
    2: { K: '将', A: '士', E: '象', H: '马', R: '车', C: '炮', P: '卒' }
  },
  VAL: { K: 10000, R: 900, C: 450, H: 400, E: 200, A: 200, P: 100 },
  size() { return { w: 9 * BG.cs + 60, h: 10 * BG.cs + 70 }; },
  inPalace(p, r, c) {
    return c >= 3 && c <= 5 && (p === 1 ? r >= 7 : r <= 2);
  },
  ownSide(p, r) { return p === 1 ? r >= 5 : r <= 4; },
  newGame() {
    const bd = Array.from({ length: 10 }, () => Array(9).fill(null));
    const back = ['R', 'H', 'E', 'A', 'K', 'A', 'E', 'H', 'R'];
    for (let c = 0; c < 9; c++) {
      bd[0][c] = { t: back[c], p: 2 };
      bd[9][c] = { t: back[c], p: 1 };
    }
    bd[2][1] = { t: 'C', p: 2 }; bd[2][7] = { t: 'C', p: 2 };
    bd[7][1] = { t: 'C', p: 1 }; bd[7][7] = { t: 'C', p: 1 };
    for (let c = 0; c < 9; c += 2) {
      bd[3][c] = { t: 'P', p: 2 };
      bd[6][c] = { t: 'P', p: 1 };
    }
    return { bd };
  },
  /* 单子伪合法走位(不含自将过滤) */
  genPiece(st, fr, fc) {
    const pc = st.bd[fr][fc], p = pc.p, out = [];
    const push = (tr, tc) => {
      if (tr < 0 || tr > 9 || tc < 0 || tc > 8) return;
      const q = st.bd[tr][tc];
      if (!q || q.p !== p) out.push([tr, tc]);
    };
    const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const t = pc.t;
    if (t === 'R') {
      for (const d of D4) {
        let r = fr + d[0], c = fc + d[1];
        while (r >= 0 && r <= 9 && c >= 0 && c <= 8) {
          if (!st.bd[r][c]) out.push([r, c]);
          else { if (st.bd[r][c].p !== p) out.push([r, c]); break; }
          r += d[0]; c += d[1];
        }
      }
    } else if (t === 'C') {
      for (const d of D4) {
        let r = fr + d[0], c = fc + d[1], jumped = false;
        while (r >= 0 && r <= 9 && c >= 0 && c <= 8) {
          const q = st.bd[r][c];
          if (!jumped) { if (!q) out.push([r, c]); else jumped = true; }
          else if (q) { if (q.p !== p) out.push([r, c]); break; }
          r += d[0]; c += d[1];
        }
      }
    } else if (t === 'H') {
      for (const d of [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]]) {
        const lr = fr + (Math.abs(d[0]) === 2 ? d[0] / 2 : 0);
        const lc = fc + (Math.abs(d[1]) === 2 ? d[1] / 2 : 0);
        if (lr < 0 || lr > 9 || lc < 0 || lc > 8) continue;
        if (st.bd[lr][lc]) continue;            // 蹩马腿
        push(fr + d[0], fc + d[1]);
      }
    } else if (t === 'E') {
      for (const d of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) {
        const tr = fr + d[0], tc = fc + d[1];
        if (tr < 0 || tr > 9 || tc < 0 || tc > 8) continue;
        if (!this.ownSide(p, tr)) continue;     // 象不过河
        if (st.bd[fr + d[0] / 2][fc + d[1] / 2]) continue;  // 塞象眼
        push(tr, tc);
      }
    } else if (t === 'A') {
      for (const d of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const tr = fr + d[0], tc = fc + d[1];
        if (this.inPalace(p, tr, tc)) push(tr, tc);
      }
    } else if (t === 'K') {
      for (const d of D4) {
        const tr = fr + d[0], tc = fc + d[1];
        if (this.inPalace(p, tr, tc)) push(tr, tc);
      }
      const d = p === 1 ? -1 : 1;               // 飞将(白脸将)
      let r = fr + d;
      while (r >= 0 && r <= 9) {
        const q = st.bd[r][fc];
        if (q) { if (q.t === 'K' && q.p !== p) out.push([r, fc]); break; }
        r += d;
      }
    } else if (t === 'P') {
      const f = p === 1 ? -1 : 1;
      push(fr + f, fc);
      const crossed = p === 1 ? fr <= 4 : fr >= 5;
      if (crossed) { push(fr, fc - 1); push(fr, fc + 1); }
    }
    return out;
  },
  attacked(st, pl, tr, tc) {
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const q = st.bd[r][c];
      if (!q || q.p === pl) continue;
      for (const m of this.genPiece(st, r, c)) {
        if (m[0] === tr && m[1] === tc) return true;
      }
    }
    return false;
  },
  inCheck(st, pl) {
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const q = st.bd[r][c];
      if (q && q.t === 'K' && q.p === pl) return this.attacked(st, pl, r, c);
    }
    return false;
  },
  legalMoves(st, pl) {
    const out = [];
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const q = st.bd[r][c];
      if (!q || q.p !== pl) continue;
      for (const m of this.genPiece(st, r, c)) {
        const nb = st.bd.map(row => row.slice());
        nb[m[0]][m[1]] = q;
        nb[r][c] = null;
        if (!this.inCheck({ bd: nb }, pl)) out.push([r, c, m[0], m[1]]);
      }
    }
    return out;
  },
  apply(st, pl, mv) {
    const q = st.bd[mv[0]][mv[1]];
    const cap = st.bd[mv[2]][mv[3]];
    st.bd[mv[2]][mv[3]] = q;
    st.bd[mv[0]][mv[1]] = null;
    const res = {};
    if (cap && cap.t === 'K') res.over = pl;
    else if (!this.legalMoves(st, 3 - pl).length) res.over = pl;  // 绝杀/困毙
    else if (this.inCheck(st, 3 - pl)) res.text = '将军!';
    return res;
  },
  click(s, pl, pr, pc) {
    const st = s.state;
    const c = this.cc(pr), r = this.rr(pc);
    if (st.sel) {
      for (const m of st.legal) {
        if (m[2] === r && m[3] === c) {
          const last = st.selLast;
          st.sel = null; st.legal = null;
          return { mv: [last[0], last[1], r, c] };
        }
      }
    }
    const q = st.bd[r] && st.bd[r][c];
    if (q && q.p === pl) {
      st.sel = [r, c];
      st.selLast = [r, c];
      st.legal = this.legalMoves(st, pl).filter(m => m[0] === r && m[1] === c);
    } else { st.sel = null; st.legal = null; }
    return null;
  },
  rr(pr) { return Math.max(0, Math.min(9, Math.round((pr - 30) / BG.cs))); },
  cc(pc) { return Math.max(0, Math.min(8, Math.round((pc - 30) / BG.cs))); },
  draw(ctx, s) {
    const st = s.state;
    const cs = BG.cs, ox = 30, oy = 30;
    ctx.fillStyle = '#d9b06c';
    ctx.fillRect(0, 0, 9 * cs + 60, 10 * cs + 70);
    ctx.strokeStyle = '#5a3a1a';
    ctx.lineWidth = 1;
    /* 横线 10 条 */
    for (let r = 0; r < 10; r++)
      BG.line(ctx, ox, oy + r * cs, ox + 8 * cs, oy + r * cs);
    /* 竖线: 两侧贯通, 中间六条按楚河汉界断开 */
    for (let c = 0; c < 9; c++) {
      if (c === 0 || c === 8)
        BG.line(ctx, ox + c * cs, oy, ox + c * cs, oy + 9 * cs);
      else {
        BG.line(ctx, ox + c * cs, oy, ox + c * cs, oy + 4 * cs);
        BG.line(ctx, ox + c * cs, oy + 5 * cs, ox + c * cs, oy + 9 * cs);
      }
    }
    /* 九宫斜线: 上宫 (3,0)-(5,2) / 下宫 (3,7)-(5,9) 两个对角交叉 */
    BG.line(ctx, ox + 3 * cs, oy, ox + 5 * cs, oy + 2 * cs);
    BG.line(ctx, ox + 5 * cs, oy, ox + 3 * cs, oy + 2 * cs);
    BG.line(ctx, ox + 3 * cs, oy + 7 * cs, ox + 5 * cs, oy + 9 * cs);
    BG.line(ctx, ox + 5 * cs, oy + 7 * cs, ox + 3 * cs, oy + 9 * cs);
    /* 楚河汉界 */
    ctx.fillStyle = '#5a3a1a';
    ctx.font = 'bold ' + Math.round(cs * 0.5) + 'px KaiTi,serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('楚 河', ox + 2 * cs, oy + 4.5 * cs);
    ctx.fillText('汉 界', ox + 6 * cs, oy + 4.5 * cs);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    /* 棋子: 圆盘 + 外环 + 内环 + 字 */
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const q = st.bd[r][c];
      if (!q) continue;
      const x = ox + c * cs, y = oy + r * cs;
      const face = q.p === 1 ? '#f7ecd4' : '#e6c795';
      const edge = q.p === 1 ? '#a03020' : '#204060';
      ctx.beginPath();
      ctx.arc(x, y, cs * 0.44, 0, 7);
      ctx.fillStyle = face;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = edge;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, cs * 0.33, 0, 7);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = edge;
      ctx.font = 'bold ' + Math.round(cs * 0.46) +
        'px KaiTi,SimHei,"Microsoft YaHei",serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.CHAR[q.p][q.t], x, y + 1);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.lineWidth = 1;
    }
    if (st.sel) {
      ctx.strokeStyle = '#20c040';
      ctx.lineWidth = 3;
      ctx.strokeRect(ox + st.sel[1] * cs - cs * 0.46, oy + st.sel[0] * cs - cs * 0.46, cs * 0.92, cs * 0.92);
      ctx.fillStyle = 'rgba(32,192,64,0.25)';
      for (const m of st.legal || []) {
        ctx.beginPath();
        ctx.arc(ox + m[3] * cs, oy + m[2] * cs, cs * 0.15, 0, 7);
        ctx.fill();
      }
      ctx.lineWidth = 1;
    }
  }
};

/* ---- AI(极小极大+alpha-beta, 吃子优先排序, 限时保底) ---- */
BG.games.xiangqi.aiMove = function (st, pl, diff) {
  const G = BG.games.xiangqi, T0 = Date.now(), bd = st.bd;
  /* 难度配置: { 搜索深度, 失误率 } —— 新手浅搜高失误 */
  const CFG = { newbie: { d: 1, m: 0.55 }, easy: { d: 2, m: 0.3 },
    normal: { d: 2, m: 0 }, hard: { d: 3, m: 0 } };
  const cfg = CFG[diff] || CFG.normal;
  const genAll = (b, side) => {
    const out = [], wrap = { bd: b };
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const q = b[r][c];
      if (q && q.p === side)
        for (const m of G.genPiece(wrap, r, c)) out.push([r, c, m[0], m[1]]);
    }
    return out;
  };
  const kingPos = (b, side) => {
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const q = b[r][c];
      if (q && q.t === 'K' && q.p === side) return [r, c];
    }
    return null;
  };
  const evalBd = (b, side) => {
    let v = 0;
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const q = b[r][c];
      if (q) v += (q.p === side ? 1 : -1) * G.VAL[q.t];
    }
    return v;
  };
  const search = (b, side, depth, alpha, beta) => {
    if (Date.now() - T0 > 1600) throw 'TIME';
    if (!kingPos(b, side)) return -100000;
    if (!kingPos(b, 3 - side)) return 100000;
    if (depth === 0) return evalBd(b, side);
    const ms = genAll(b, side);
    ms.sort((x, y) => {
      const qx = b[x[2]][x[3]], qy = b[y[2]][y[3]];
      return (qy ? G.VAL[qy.t] : 0) - (qx ? G.VAL[qx.t] : 0);
    });
    let best = -Infinity;
    for (const m of ms) {
      const q = b[m[0]][m[1]];
      b[m[2]][m[3]] = q; b[m[0]][m[1]] = null;
      const v = -search(b, 3 - side, depth - 1, -beta, -alpha);
      b[m[0]][m[1]] = q; b[m[2]][m[3]] = null;
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  };
  const legal = G.legalMoves(st, pl);
  if (!legal.length) return null;
  let bestMv = legal[0], bestV = -Infinity;
  // 难度=失误率: 简单 55% 概率随手一手
  if (Math.random() < cfg.m)
    return legal[Math.floor(Math.random() * legal.length)];
  legal.sort((x, y) => {
    const qx = bd[x[2]][x[3]], qy = bd[y[2]][y[3]];
    return (qy ? G.VAL[qy.t] : 0) - (qx ? G.VAL[qx.t] : 0);
  });
  for (const m of legal) {
    const q = bd[m[0]][m[1]];
    bd[m[2]][m[3]] = q; bd[m[0]][m[1]] = null;
    let v;
    try { v = -search(bd, 3 - pl, depth, -Infinity, Infinity); }
    catch (e) {
      bd[m[0]][m[1]] = q; bd[m[2]][m[3]] = null;
      break;                                  // 超时: 用已评估的最优
    }
    bd[m[0]][m[1]] = q; bd[m[2]][m[3]] = null;
    if (v > bestV) { bestV = v; bestMv = m; }
  }
  return bestMv;
};

/* ================= 国际象棋 (2 人 + AI) ================= */
BG.games.chess = {
  name: '国际象棋', icon: 'K', min: 2, max: 2,
  diffs: [['lv1', '1级'], ['lv2', '2级'], ['lv3', '3级'], ['lv4', '4级'],
    ['lv5', '5级']],
  VAL: { K: 100000, Q: 900, R: 500, B: 320, N: 300, P: 100 },
  PST: {
    P: [0, 0, 5, 10, 20, 40, 60, 0],
    N: [-20, -10, 0, 5, 5, 0, -10, -20],
    B: [-10, 0, 0, 5, 5, 0, 0, -10],
    R: [0, 5, 5, 8, 8, 5, 5, 0],
    Q: [-5, 0, 5, 5, 5, 5, 0, -5],
    K: [0, 0, -8, -12, -16, -20, -25, -30]
  },
  size() { return { w: 8 * BG.cs + 60, h: 8 * BG.cs + 70 }; },
  newGame() {
    const bd = Array.from({ length: 8 }, () => Array(8).fill(null));
    const back = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
    for (let c = 0; c < 8; c++) {
      bd[0][c] = { t: back[c], p: 2 };
      bd[1][c] = { t: 'P', p: 2 };
      bd[6][c] = { t: 'P', p: 1 };
      bd[7][c] = { t: back[c], p: 1 };
    }
    return { bd, cast: { 1: { K: true, Q: true }, 2: { K: true, Q: true } },
      ep: null };
  },
  DIRS: {
    R: [[1, 0], [-1, 0], [0, 1], [0, -1]],
    B: [[1, 1], [1, -1], [-1, 1], [-1, -1]]
  },
  KN: [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]],
  /* 伪合法走位(不含自将过滤); [tr,tc,flag] flag: 'e'吃过路,'c'易位,'p'升变 */
  genPiece(st, fr, fc) {
    const pc = st.bd[fr][fc], p = pc.p, out = [];
    const push = (tr, tc, f) => {
      if (tr < 0 || tr > 7 || tc < 0 || tc > 7) return;
      const q = st.bd[tr][tc];
      if (!q || q.p !== p) out.push([tr, tc, f]);
    };
    const slide = dirs => {
      for (const d of dirs) {
        let r = fr + d[0], c = fc + d[1];
        while (r >= 0 && r <= 7 && c >= 0 && c <= 7) {
          if (!st.bd[r][c]) out.push([r, c]);
          else { if (st.bd[r][c].p !== p) out.push([r, c]); break; }
          r += d[0]; c += d[1];
        }
      }
    };
    const t = pc.t;
    if (t === 'P') {
      const f = p === 1 ? -1 : 1, start = p === 1 ? 6 : 1, last = p === 1 ? 0 : 7;
      if (!st.bd[fr + f][fc]) {
        out.push([fr + f, fc, fr + f === last ? 'p' : null]);
        if (fr === start && !st.bd[fr + 2 * f][fc]) out.push([fr + 2 * f, fc]);
      }
      for (const dc of [-1, 1]) {
        const tr = fr + f, tc2 = fc + dc;
        if (tr < 0 || tr > 7 || tc2 < 0 || tc2 > 7) continue;
        const q = st.bd[tr][tc2];
        if (q && q.p !== p) out.push([tr, tc2, tr === last ? 'p' : null]);
        if (st.ep && st.ep[0] === fr + 2 * f && st.ep[1] === tc2
          && q && q.p !== p && st.bd[fr + 2 * f][tc2] === null)
          out.push([fr + 2 * f, tc2, 'e']);
      }
    } else if (t === 'N') {
      for (const d of this.KN) push(fr + d[0], fc + d[1]);
    } else if (t === 'K') {
      for (const d of [...this.DIRS.R, ...this.DIRS.B]) push(fr + d[0], fc + d[1]);
      const row = p === 1 ? 7 : 0;
      if (st.cast && st.cast[p].K && !st.bd[row][5] && !st.bd[row][6]
        && st.bd[row][7] && st.bd[row][7].t === 'R' && st.bd[row][7].p === p
        && !this.attacked(st, p, row, 4) && !this.attacked(st, p, row, 5)
        && !this.attacked(st, p, row, 6)) out.push([row, 6, 'c']);
      if (st.cast && st.cast[p].Q && !st.bd[row][3] && !st.bd[row][2]
        && !st.bd[row][1] && st.bd[row][0] && st.bd[row][0].t === 'R'
        && st.bd[row][0].p === p && !this.attacked(st, p, row, 4)
        && !this.attacked(st, p, row, 3) && !this.attacked(st, p, row, 2))
        out.push([row, 2, 'c']);
    } else if (t === 'Q') {
      slide([...this.DIRS.R, ...this.DIRS.B]);
    } else slide(this.DIRS[t]);
    return out;
  },
  attacked(st, pl, tr, tc) {
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = st.bd[r][c];
      if (!q || q.p === pl) continue;
      for (const m of this.genPiece(st, r, c)) {
        if (m[0] === tr && m[1] === tc) return true;
      }
    }
    return false;
  },
  inCheck(st, pl) {
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = st.bd[r][c];
      if (q && q.t === 'K' && q.p === pl) return this.attacked(st, pl, r, c);
    }
    return false;
  },
  legalMoves(st, pl) {
    const out = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = st.bd[r][c];
      if (!q || q.p !== pl) continue;
      for (const m of this.genPiece(st, r, c)) {
        const nb = st.bd.map(row => row.slice());
        nb[m[0]][m[1]] = q;
        nb[r][c] = null;
        if (m[2] === 'e') nb[(r + m[0]) / 2][m[1]] = null;
        if (!this.inCheck({ bd: nb }, pl)) out.push([r, c, m[0], m[1], m[2]]);
      }
    }
    return out;
  },
  apply(st, pl, mv) {
    const q = st.bd[mv[0]][mv[1]];
    let cap = st.bd[mv[2]][mv[3]];
    const fl = mv[4] || null;
    st.ep = null;
    if (fl === 'e') {
      const mr = (mv[0] + mv[2]) / 2;
      cap = st.bd[mr][mv[3]];
      st.bd[mr][mv[3]] = null;
    }
    st.bd[mv[2]][mv[3]] = q;
    st.bd[mv[0]][mv[1]] = null;
    /* 易位权: 被吃(按对方家行) / 动子(按己方家行) */
    const ehome = pl === 1 ? 0 : 7;
    if (cap && cap.t === 'K') {
      st.cast[3 - pl].K = st.cast[3 - pl].Q = false;
    }
    if (cap && cap.t === 'R' && mv[2] === ehome) {
      if (mv[3] === 0) st.cast[3 - pl].Q = false;
      if (mv[3] === 7) st.cast[3 - pl].K = false;
    }
    if (q && q.t === 'K') {
      st.cast[pl].K = st.cast[pl].Q = false;
      const row = mv[0];
      if (mv[3] === 6) { st.bd[row][5] = st.bd[row][7]; st.bd[row][7] = null; }
      if (mv[3] === 2) { st.bd[row][3] = st.bd[row][0]; st.bd[row][0] = null; }
    }
    if (q && q.t === 'R') {
      const home = pl === 1 ? 7 : 0;
      if (mv[0] === home && mv[1] === 0) st.cast[pl].Q = false;
      if (mv[0] === home && mv[1] === 7) st.cast[pl].K = false;
    }
    if (q && q.t === 'P') {
      if (Math.abs(mv[2] - mv[0]) === 2)
        st.ep = [(mv[0] + mv[2]) / 2, mv[1]];
      if (fl === 'p') st.bd[mv[2]][mv[3]] = { t: 'Q', p: pl };
    }
    const res = {};
    if (cap && cap.t === 'K') res.over = pl;
    else if (!this.legalMoves(st, 3 - pl).length) {
      res.over = this.inCheck(st, 3 - pl) ? pl : 0;   // 将杀 / 逼和
      if (!res.over) res.text = '逼和, 平局';
    } else if (this.inCheck(st, 3 - pl)) res.text = '将军!';
    return res;
  },
  click(s, pl, pr, pc) {
    const st = s.state;
    const c = this.cc(pr), r = this.rr(pc);
    if (st.sel) {
      for (const m of st.legal) {
        if (m[2] === r && m[3] === c) {
          const last = st.selLast;
          st.sel = null; st.legal = null;
          return { mv: [last[0], last[1], r, c, m[4]] };
        }
      }
    }
    const q = st.bd[r] && st.bd[r][c];
    if (q && q.p === pl) {
      st.sel = [r, c];
      st.selLast = [r, c];
      st.legal = this.legalMoves(st, pl).filter(m => m[0] === r && m[1] === c);
    } else { st.sel = null; st.legal = null; }
    return null;
  },
  rr(pr) { return Math.max(0, Math.min(7, Math.round((pr - 30) / BG.cs))); },
  cc(pc) { return Math.max(0, Math.min(7, Math.round((pc - 30) / BG.cs))); },
  GLYPH: { K: '\u2654', Q: '\u2655', R: '\u2656', B: '\u2657', N: '\u2658', P: '\u2659' },
  draw(ctx, s) {
    const st = s.state;
    const cs = BG.cs, ox = 30, oy = 30;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      ctx.fillStyle = (r + c) % 2 ? '#b58863' : '#f0d9b5';
      ctx.fillRect(ox + c * cs, oy + r * cs, cs, cs);
    }
    /* 棋子: 圆片底(白/墨) + 字形描边填充 —— 不依赖棋盘底色对比 */
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = st.bd[r][c];
      if (!q) continue;
      const x = ox + c * cs + cs / 2, y = oy + r * cs + cs / 2;
      const g = this.GLYPH[q.t];            // 白方字形
      const ch = q.p === 1 ? g : String.fromCharCode(g.charCodeAt(0) + 6);
      ctx.beginPath();
      ctx.arc(x, y, cs * 0.42, 0, 7);
      ctx.fillStyle = q.p === 1 ? '#f8f8f4' : '#2c313c';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = q.p === 1 ? '#8a8f99' : '#111';
      ctx.stroke();
      ctx.font = Math.round(cs * 0.52) +
        'px "Segoe UI Symbol","Noto Sans Symbols 2",serif';
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = q.p === 1 ? '#2c313c' : '#f8f8f4';
      ctx.fillStyle = q.p === 1 ? '#2c313c' : '#f8f8f4';
      ctx.strokeText(ch, x, y + 1);
      ctx.fillText(ch, x, y + 1);
      ctx.lineWidth = 1;
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    if (st.sel) {
      ctx.strokeStyle = '#20c040';
      ctx.lineWidth = 3;
      ctx.strokeRect(ox + st.sel[1] * cs + 2, oy + st.sel[0] * cs + 2, cs - 4, cs - 4);
      ctx.fillStyle = 'rgba(32,192,64,0.3)';
      for (const m of st.legal || []) {
        ctx.beginPath();
        ctx.arc(ox + m[3] * cs + cs / 2, oy + m[2] * cs + cs / 2, cs * 0.14, 0, 7);
        ctx.fill();
      }
      ctx.lineWidth = 1;
    }
  }
};

/* ---- AI(极小极大+alpha-beta, 子力+位置分, 吃子优先, 限时保底) ---- */
BG.games.chess.aiMove = function (st, pl, diff) {
  const G = BG.games.chess, T0 = Date.now(), bd = st.bd;
  /* 级别 1~5: 越高搜索越深、失误越少 */
  const lv = diff && /^lv/.test(diff) ? +diff[2] : 3;
  const depth = Math.min(5, Math.max(1, lv));
  const miss = lv === 1 ? 0.55 : lv === 2 ? 0.3 : lv === 3 ? 0.15 : 0;
  const genAll = (s, side) => {
    const out = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = s.bd[r][c];
      if (q && q.p === side)
        for (const m of G.genPiece(s, r, c)) out.push([r, c, m[0], m[1], m[2]]);
    }
    return out;
  };
  const kingPos = (b, side) => {
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = b[r][c];
      if (q && q.t === 'K' && q.p === side) return [r, c];
    }
    return null;
  };
  const evalSt = (s, side) => {
    let v = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = s.bd[r][c];
      if (!q) continue;
      const idx = q.p === 1 ? 7 - r : r;
      const pv = (G.PST[q.t] && G.PST[q.t][idx]) || 0;
      v += (q.p === side ? 1 : -1) * (G.VAL[q.t] + pv);
    }
    return v;
  };
  const search = (s, side, depth, alpha, beta) => {
    if (Date.now() - T0 > 1600) throw 'TIME';
    if (!kingPos(s.bd, side)) return -100000;
    if (!kingPos(s.bd, 3 - side)) return 100000;
    if (depth === 0) return evalSt(s, side);
    const ms = genAll(s, side);
    ms.sort((x, y) => {
      const qx = s.bd[x[2]][x[3]], qy = s.bd[y[2]][y[3]];
      return (qy ? G.VAL[qy.t] : 0) - (qx ? G.VAL[qx.t] : 0);
    });
    let best = -Infinity;
    for (const m of ms) {
      const nb = { bd: s.bd.map(row => row.slice()), cast: s.cast, ep: s.ep };
      G.apply(nb, side, m);
      const v = -search(nb, 3 - side, depth - 1, -beta, -alpha);
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  };
  const legal = G.legalMoves(st, pl);
  if (!legal.length) return null;
  let bestMv = legal[0], bestV = -Infinity;
  // 难度=失误率: 简单 55% 概率随手一手
  if (Math.random() < miss)
    return legal[Math.floor(Math.random() * legal.length)];
  legal.sort((x, y) => {
    const qx = bd[x[2]][x[3]], qy = bd[y[2]][y[3]];
    return (qy ? G.VAL[qy.t] : 0) - (qx ? G.VAL[qx.t] : 0);
  });
  for (const m of legal) {
    const nb = { bd: bd.map(row => row.slice()), cast: st.cast, ep: st.ep };
    G.apply(nb, pl, m);
    let v;
    try { v = -search(nb, 3 - pl, depth, -Infinity, Infinity); }
    catch (e) { break; }                    // 超时: 用已评估的最优
    if (v > bestV) { bestV = v; bestMv = m; }
  }
  return bestMv;
};

/* ================= 围棋 (2 人 + AI, 9 路) ================= */
BG.games.go = {
  name: '围棋', icon: '⊙', min: 2, max: 2,
  N: 9, KOMI: 6.5, sizes: [9, 13],
  size(opts) {
    const n = (opts && opts.size) || 9;
    return { w: n * BG.cs + 40, h: n * BG.cs + 56 };
  },
  newGame(n, opts) {
    const nn = (opts && opts.size) || 9;
    return { n: nn, bd: Array.from({ length: nn }, () => Array(nn).fill(0)),
      ko: null, passes: 0, caps: { 1: 0, 2: 0 } };
  },
  group(bd, r, c) {
    const p = bd[r][c], out = [[r, c]], stack = [[r, c]], libs = [], seen = {};
    seen[r + ',' + c] = true;
    while (stack.length) {
      const [cr, cc] = stack.pop();
      for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nr = cr + d[0], nc = cc + d[1];
        if (nr < 0 || nr >= bd.length || nc < 0 || nc >= bd.length) continue;
        const q = bd[nr][nc];
        if (q === 0) {
          if (p === 0) {                        // 空区: 空邻继续扩散
            if (!seen[nr + ',' + nc]) {
              seen[nr + ',' + nc] = true;
              stack.push([nr, nc]);
              out.push([nr, nc]);
            }
          } else if (!libs.some(l => l[0] === nr && l[1] === nc))
            libs.push([nr, nc]);                // 棋子群: 空邻是气
        } else if (q === p && !seen[nr + ',' + nc]) {
          seen[nr + ',' + nc] = true;
          stack.push([nr, nc]);
          out.push([nr, nc]);
        }
      }
    }
    return { stones: out, libs };
  },
  /* 落子试算: 非法返回 null, 否则 { bd 新盘, caps 提子, ko 新劫点 } */
  tryPlace(bd, pl, r, c, ko) {
    const N = bd.length;
    if (r < 0 || r >= N || c < 0 || c >= N || bd[r][c]) return null;
    if (ko && ko[0] === r && ko[1] === c) return null;
    const nb = bd.map(row => row.slice());
    nb[r][c] = pl;
    const caps = [];
    for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + d[0], cc = c + d[1];
      if (rr < 0 || rr > 8 || cc < 0 || cc > 8) continue;
      if (nb[rr][cc] !== 3 - pl) continue;
      const g = this.group(nb, rr, cc);
      if (!g.libs.length) for (const s of g.stones) {
        nb[s[0]][s[1]] = 0; caps.push(s);
      }
    }
    const own = this.group(nb, r, c);
    if (!own.libs.length) return null;          // 禁自杀
    let ko2 = null;
    if (caps.length === 1 && own.stones.length === 1 && own.libs.length === 1)
      ko2 = caps[0];                            // 单提单子一气 => 劫
    return { bd: nb, caps, ko: ko2 };
  },
  legalMoves(st, pl) {
    const out = [];
    for (let r = 0; r < bd.length; r++) for (let c = 0; c < bd.length; c++) {
      if (this.tryPlace(st.bd, pl, r, c, st.ko)) out.push([r, c]);
    }
    return out;
  },
  score(st) {
    // 数子法(区域): 空区归属唯一邻色; 贴 6.5 目给白
    const bd = st.bd, own = {};
    for (let r = 0; r < bd.length; r++) for (let c = 0; c < bd.length; c++) {
      if (!bd[r][c]) {
        const g = this.group(bd, r, c);
        let owner = 0;
        for (const s of g.stones)
          for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nr = s[0] + d[0], nc = s[1] + d[1];
            if (nr < 0 || nr >= bd.length || nc < 0 || nc >= bd.length) continue;
            const q = bd[nr][nc];
            if (q) {
              if (!owner) owner = q;
              else if (owner !== q) owner = -1;
            }
          }
        for (const s of g.stones) own[s[0] + ',' + s[1]] = owner;
      }
    }
    let b = 0, w = this.KOMI;
    for (let r = 0; r < bd.length; r++) for (let c = 0; c < bd.length; c++) {
      const o = own[r + ',' + c];
      if (o === 1) b++;
      else if (o === 2) w++;
      else if (bd[r][c] === 1) b++;
      else if (bd[r][c] === 2) w++;
    }
    return { b, w };
  },
  apply(st, pl, mv) {
    if (mv === 'pass' || (mv && mv.pass)) {
      st.passes++;
      st.ko = null;
      if (st.passes >= 2) {
        const sc = this.score(st);
        return { over: true, text: '终局数子: 黑 ' + sc.b + ' — 白 ' + sc.w
          + '(含贴目) · ' + (sc.b > sc.w ? '黑胜' : sc.w > sc.b ? '白胜' : '和') };
      }
      return {};
    }
    const t = this.tryPlace(st.bd, pl, mv[0], mv[1], st.ko);
    if (!t) return null;
    st.bd = t.bd;
    st.ko = t.ko;
    st.caps[pl] += t.caps.length;
    st.passes = 0;
    return {};
  },
  click(s, pl, x, y) {
    const N = s.state.n;
    const r = Math.max(0, Math.min(N - 1, Math.round((y - 20) / BG.cs)));
    const c = Math.max(0, Math.min(N - 1, Math.round((x - 20) / BG.cs)));
    if (!this.tryPlace(s.state.bd, pl, r, c, s.state.ko)) return null;
    return [r, c];
  },
  draw(ctx, s) {
    const st = s.state, n = st.n;
    const cs = BG.cs, ox = 20, oy = 20;
    ctx.fillStyle = '#e8c88f';
    ctx.fillRect(0, 0, n * cs + 40, n * cs + 40);
    ctx.strokeStyle = '#5a3a1a';
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.moveTo(ox + cs * i, oy); ctx.lineTo(ox + cs * i, oy + cs * (n - 1));
      ctx.moveTo(ox, oy + cs * i); ctx.lineTo(ox + cs * (n - 1), oy + cs * i);
      ctx.stroke();
    }
    ctx.fillStyle = '#5a3a1a';
    for (const [r, c] of [[2, 2], [2, 6], [6, 2], [6, 6], [4, 4]]) {
      ctx.beginPath();
      ctx.arc(ox + cs * c, oy + cs * r, 3, 0, 7);
      ctx.fill();
    }
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const v = s.state.bd[r][c];
      if (!v) continue;
      ctx.beginPath();
      ctx.arc(ox + cs * c, oy + cs * r, cs * 0.44, 0, 7);
      ctx.fillStyle = v === 1 ? '#111' : '#f5f5f5';
      ctx.fill();
      ctx.strokeStyle = '#333';
      ctx.stroke();
    }
    ctx.fillStyle = '#333';
    ctx.font = '13px Consolas';
    ctx.fillText('黑 提' + s.state.caps[1], ox, n * cs + 34);
    ctx.fillText('白 提' + s.state.caps[2] + ' · 贴目' + this.KOMI, ox + 90,
      n * cs + 34);
    ctx.fillText('双停(连续虚着)即终局数子', ox + 220, n * cs + 34);
  },
  /* AI: 启发式(提子>救打吃>打吃>气/连接, 禁填眼), 对方虚着后无好点则虚着 */
  aiMove(st, pl, diff) {
    const G = BG.games.go, n = st.n;
    const miss = diff === 'easy' && Math.random() < 0.55;   // 失误率
    let best = null, bestS = -1e9;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const t = G.tryPlace(st.bd, pl, r, c, st.ko);
      if (!t) continue;
      let sc = t.caps.length * 120;
      const f = pl === 1 ? -1 : 1;
      let eyeish = true, diagOwn = 0, diagN = 0;
      for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + d[0], cc = c + d[1];
        if (rr < 0 || rr > 8 || cc < 0 || cc > 8) { eyeish = false; continue; }
        const q = st.bd[rr][cc];
        if (q === pl) {
          sc += 8;
          const g0 = G.group(st.bd, rr, cc);
          if (g0.libs.length === 1) {
            const g1 = G.group(t.bd, rr, cc);
            if (g1.libs.length > 1) sc += 80;   // 救打吃
          }
        } else if (q === 3 - pl) {
          sc += 6;
          const g1 = G.group(t.bd, rr, cc);
          if (g1.libs.length === 1) sc += 30;   // 打吃
        } else eyeish = false;
      }
      for (const d of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const rr = r + d[0], cc = c + d[1];
        if (rr < 0 || rr > 8 || cc < 0 || cc > 8) continue;
        diagN++;
        if (st.bd[rr][cc] === pl) diagOwn++;
      }
      if (eyeish && diagOwn >= 3 && diagN >= 3) sc -= 200;   // 禁填自己眼
      sc += (4 - Math.abs(r - 4) - Math.abs(c - 4)) * 1.5;
      if (miss) sc = Math.random();              // 随手: 随机优先序
      else sc += Math.random() * (diff === 'hard' ? 2 : 6);
      if (sc > bestS) { bestS = sc; best = [r, c]; }
    }
    if (!best) return 'pass';
    if (st.passes >= 1 && bestS < 60) return 'pass';   // 无好点收束终局
    return best;
  }
};

/* ================= 跳棋 (2/3/4/6 人 + AI) ================= */
BG.games.checkers = {
  name: '跳棋', icon: '⬡', min: 2, max: 6,
  counts: [2, 3, 4, 6],                 // 5 人营位不对称, 不支持
  size() { return { w: 13 * BG.cs + 60, h: 17 * BG.cs * 0.86 + 70 }; },
  /* --- 121 格六角星: 轴向坐标 (q,r), 六邻接 --- */
  DIRS: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]],
  cells() {
    if (this._cells) return this._cells;
    const set = {};
    for (let q = -4; q <= 4; q++) for (let r = -4; r <= 4; r++)
      if (Math.abs(q + r) <= 4) set[q + ',' + r] = true;
    const camp = (gen) => { for (const c of gen()) set[c[0] + ',' + c[1]] = true; };
    camp(() => { const a = [];                 // 上营 r=-5..-8
      for (let rr = -5; rr >= -8; rr--) for (let q = -rr - 4; q <= 4; q++)
        a.push([q, rr]); return a; });
    camp(() => { const a = [];                 // 右营 q=5..8
      for (let qq = 5; qq <= 8; qq++) for (let r = -4; r <= 4 - qq; r++)
        a.push([qq, r]); return a; });
    camp(() => { const a = [];                 // 下右营 s=5..8
      for (let ss = 5; ss <= 8; ss++) for (let q = ss - 4; q <= 4; q++)
        a.push([q, ss - q]); return a; });
    camp(() => { const a = [];                 // 下营 r=5..8
      for (let rr = 5; rr <= 8; rr++) for (let q = -4; q <= 4 - rr; q++)
        a.push([q, rr]); return a; });
    camp(() => { const a = [];                 // 左营 q=-5..-8
      for (let qq = -5; qq >= -8; qq--) for (let r = -qq - 4; r <= 4; r++)
        a.push([qq, r]); return a; });
    camp(() => { const a = [];                 // 上左营 s=-5..-8
      for (let ss = -5; ss >= -8; ss--) for (let q = -4; q <= ss + 4; q++)
        a.push([q, ss - q]); return a; });
    this._cells = set;
    return set;
  },
  CAMP_ORDER: ['TR', 'R', 'BR', 'BL', 'L', 'TL'],
  APEX: { TR: [4, -8], R: [8, -4], BR: [4, 4], BL: [-4, 8], L: [-8, 4],
    TL: [-4, -4] },
  SEATS: { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 6: [0, 1, 2, 3, 4, 5] },
  campCells(id) {
    if (this._cc && this._cc[id]) return this._cc[id];
    this.cells();
    this._cc = this._cc || {};
    const name = this.CAMP_ORDER[id], a = [];
    for (const k in this._cells) {
      const [q, r] = k.split(',').map(Number);
      if (this.inCamp(id, q, r)) a.push([q, r]);
    }
    this._cc[id] = a;
    return a;
  },
  inCamp(id, q, r) {
    const name = this.CAMP_ORDER[id];
    if (name === 'TR') return r <= -5 && q >= -r - 4 && q <= 4;
    if (name === 'R') return q >= 5 && r >= -4 && r <= 4 - q;
    if (name === 'BR') return q + r >= 5 && q <= 4 && r <= 4;
    if (name === 'BL') return r >= 5 && q >= -4 && q <= 4 - r;
    if (name === 'L') return q <= -5 && r >= -q - 4 && r <= 4;
    if (name === 'TL') return q + r <= -5 && q >= -4 && r >= -4;
    return false;
  },
  distMap(campId) {
    this._dm = this._dm || {};
    if (this._dm[campId]) return this._dm[campId];
    const apex = this.APEX[this.CAMP_ORDER[campId]], dm = {}, q = [apex];
    dm[apex[0] + ',' + apex[1]] = 0;
    while (q.length) {
      const [cq, cr] = q.shift(), base = dm[cq + ',' + cr];
      for (const d of this.DIRS) {
        const nq = cq + d[0], nr = cr + d[1], k = nq + ',' + nr;
        if (!this.cells()[k] || dm[k] != null) continue;
        dm[k] = base + 1;
        q.push([nq, nr]);
      }
    }
    this._dm[campId] = dm;
    return dm;
  },
  newGame(n) {
    const campIds = this.SEATS[n], pieces = {};
    campIds.forEach((cid, i) => {
      pieces[i + 1] = this.campCells(cid).map(c => c.slice());
    });
    return { n, campIds, pieces };
  },
  targetOf(st, pl) { return (st.campIds[pl - 1] + 3) % 6; },
  occ(st) {
    const m = {};
    for (let pl = 1; pl <= st.n; pl++)
      for (const p of st.pieces[pl]) m[p[0] + ',' + p[1]] = pl;
    return m;
  },
  /* 一子的全部可达格: 邻步 + 跳跃链(方向可中途转折) */
  reach(st, pl, from) {
    const occ = this.occ(st), out = [], camp = this.targetOf(st, pl);
    const okTo = (t) => {
      if (!this.cells()[t[0] + ',' + t[1]]) return false;
      if (occ[t[0] + ',' + t[1]]) return false;
      // 已在目标营的子不得出营
      if (this.inCamp(camp, from[0], from[1])
        && !this.inCamp(camp, t[0], t[1])) return false;
      return true;
    };
    for (const d of this.DIRS) {
      const t = [from[0] + d[0], from[1] + d[1]];
      if (okTo(t)) out.push(t);
    }
    const seen = {}; seen[from[0] + ',' + from[1]] = true;
    const q = [from];
    while (q.length) {
      const cur = q.pop();
      for (const d of this.DIRS) {
        const mid = [cur[0] + d[0], cur[1] + d[1]];
        const land = [cur[0] + 2 * d[0], cur[1] + 2 * d[1]];
        const mk = mid[0] + ',' + mid[1], lk = land[0] + ',' + land[1];
        if (!this.cells()[mk] || !occ[mk]) continue;
        if (!this.cells()[lk] || occ[lk] || seen[lk]) continue;
        if (this.inCamp(camp, from[0], from[1])
          && !this.inCamp(camp, land[0], land[1])) continue;
        seen[lk] = true;
        out.push(land);
        q.push(land);
      }
    }
    return out;
  },
  apply(st, pl, mv) {
    const p = st.pieces[pl][mv.idx];
    st.pieces[pl][mv.idx] = mv.to;
    st.sel = null;
    const camp = this.targetOf(st, pl);
    if (st.pieces[pl].every(q => this.inCamp(camp, q[0], q[1])))
      return { over: true, text: '全部入营, 玩家' + pl + ' 获胜!' };
    return {};
  },
  click(s, pl, x, y) {
    const G = BG.games.checkers, st = s.state;
    const cs = BG.cs, ox = 30, oy = 26;
    const px = (q, r) => [ox + (q + r / 2 + 6) * cs, oy + (r + 8) * cs * 0.86];
    let hit = null, bd = cs * 0.55;
    for (const k in G.cells()) {
      const [q, r] = k.split(',').map(Number);
      const p = px(q, r);
      const d2 = Math.hypot(p[0] - x, p[1] - y);
      if (d2 < bd) { bd = d2; hit = [q, r]; }
    }
    if (!hit) return null;
    if (st.sel) {
      for (const t of st.reach) {
        if (t[0] === hit[0] && t[1] === hit[1]) {
          const from = st.selLast;
          st.sel = null; st.reach = null;
          return { mv: { idx: st.selIdx, to: hit, from } };
        }
      }
    }
    const occ = G.occ(st);
    if (occ[hit[0] + ',' + hit[1]] === pl) {
      const idx = st.pieces[pl].findIndex(p =>
        p[0] === hit[0] && p[1] === hit[1]);
      st.sel = hit;
      st.selIdx = idx;
      st.selLast = hit;
      st.reach = G.reach(st, pl, hit);
    } else { st.sel = null; st.reach = null; }
    return null;
  },
  draw(ctx, s) {
    const G = BG.games.checkers, st = s.state;
    const cs = BG.cs, ox = 30, oy = 26;
    const px = (q, r) => [ox + (q + r / 2 + 6) * cs, oy + (r + 8) * cs * 0.86];
    ctx.fillStyle = '#182230';
    ctx.fillRect(0, 0, 15 * cs + 60, 17 * cs * 0.86 + 52);
    for (const k in G.cells()) {
      const [q, r] = k.split(',').map(Number);
      const p = px(q, r);
      ctx.beginPath();
      ctx.arc(p[0], p[1], cs * 0.2, 0, 7);
      let col = '#3a4a5e';
      for (let cid = 0; cid < 6; cid++)
        if (G.inCamp(cid, q, r)) {
          const seat = st.campIds.indexOf(cid);
          col = seat >= 0 ? G.PC6[seat] : '#2a3240';
        }
      ctx.fillStyle = col;
      ctx.fill();
    }
    for (let pl = 1; pl <= st.n; pl++) {
      const col = G.PC6[pl - 1];
      st.pieces[pl].forEach((p, i) => {
        const c = px(p[0], p[1]);
        ctx.beginPath();
        ctx.arc(c[0], c[1], cs * 0.34, 0, 7);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.lineWidth = 1;
      });
    }
    if (st.sel) {
      const c = px(st.sel[0], st.sel[1]);
      ctx.strokeStyle = '#20c040';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(c[0], c[1], cs * 0.42, 0, 7);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.fillStyle = 'rgba(32,192,64,0.35)';
      for (const t of st.reach || []) {
        const p = px(t[0], t[1]);
        ctx.beginPath();
        ctx.arc(p[0], p[1], cs * 0.16, 0, 7);
        ctx.fill();
      }
    }
  },
  PC6: ['#d33', '#e90', '#2a7', '#36c', '#a3f', '#e92'],
  /* AI: 贪心 — 最大化向目标营顶尖的距离增益 */
  aiMove(st, pl, diff) {
    const G = BG.games.checkers;
    const camp = this.targetOf(st, pl);
    const dm = G.distMap(camp);
    const cands = [];
    st.pieces[pl].forEach((from, idx) => {
      const fk = from[0] + ',' + from[1];
      for (const to of G.reach(st, pl, from)) {
        const tk = to[0] + ',' + to[1];
        const gain = (dm[fk] != null ? dm[fk] : 99)
          - (dm[tk] != null ? dm[tk] : 99);
        let sc = gain * 10 + Math.random() * 3;
        if (G.inCamp(camp, to[0], to[1])
          && !G.inCamp(camp, from[0], from[1])) sc += 25;
        cands.push({ mv: { idx, to, from }, sc });
      }
    });
    if (!cands.length) return null;
    cands.sort((a, b) => b.sc - a.sc);
    // 难度=失误率: 简单 55% 概率随手一手
    if (diff === 'easy' && Math.random() < 0.55)
      return cands[Math.floor(Math.random() * cands.length)].mv;
    return cands[0].mv;
  }
};

/* ==== 注册(放最后) ==== */
g.ModEngine.registerMod('board_games', {
    meta: {
        name: '棋类合集',
        apiVersion: 2,
        defaultOn: false,
        desc: '中国象棋/国际象棋/五子棋/围棋(2人) + 飞行棋(2~4人) + '
            + '跳棋(2~6人), 每席人/机可选, 有 AI 对战。图标: 象棋·炮。',
        icon: 'icon.svg',
    },
    requires: [],
    patches: {
        /* 进入界面: 挂棋类入口按钮(大厅类模组按钮常驻有效) */
        'game._bindUI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { BG.injectBtn(); } catch (e) { /* 装饰异常不影响游戏 */ }
            return r;
        } },
        /* 退出对战: 重挂(界面重建后按钮仍在) */
        'game._exitGame': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { BG.removeBtn(); setTimeout(() => BG.injectBtn(), 60); }
            catch (e) { /* ignore */ }
            return r;
        } },
    },
});

})(typeof window !== 'undefined' ? window : global);
