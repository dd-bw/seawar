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
function btn(txt, fn, css, title) {
  const b = mk('button',
    'padding:6px 16px;border:none;border-radius:6px;cursor:pointer;'
    + 'font-size:14px;' + (css || 'background:#2c4a6e;color:#cfe6ff;'), txt);
  b.onclick = fn;
  if (title) b.title = title;
  return b;
}
BG.status = function (msg) {
  if (BG._statusEl) BG._statusEl.textContent = msg;
};
BG.colorName = function (hex) {
  return ({ '#d33': '红', '#f80': '橙', '#2a7': '绿', '#36c': '蓝',
    '#a3f': '紫', '#ec3': '黄' })[hex] || hex;
};
BG.statusHTML = function (html, color) {
  if (!BG._statusEl) return;
  BG._statusEl.innerHTML = '<span style="color:' + (color || '#ffd37a')
    + ';font-weight:600">' + html + '</span>';
};
BG.redraw = function (over) {
  if (!BG.sess || !BG.ctx) return;
  BG.sess.def.draw(BG.ctx, over
    ? Object.assign({}, BG.sess, { state: over }) : BG.sess);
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
/* 棋盘自适应: 按视口等比把格子放到最大 */
BG.fitCanvas = function () {
  const s = BG.sess;
  if (!s || !BG.canvas) return;
  const u = s.def.gridUnits ? s.def.gridUnits(s.opts || {}) : null;
  if (!u) return;
  const vw = Math.max(320, window.innerWidth - 48);
  const vh = Math.max(320, window.innerHeight - 200);
  const cs = Math.max(18, Math.min(72,
    Math.floor(Math.min(vw / u.w, vh / u.h))));
  if (cs === BG.cs) return;
  BG.cs = cs;
  const sz = s.def.size(s.opts || {});
  BG.canvas.width = sz.w;
  BG.canvas.height = sz.h;
  BG.redraw();
};
BG.closePanel = function () {
  if (!BG.panel) return;
  window.removeEventListener('keydown', BG.panel._esc);
  window.removeEventListener('resize', BG._fit);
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
    /* 座位/难度/棋规: 重开面板预填上次设置(BG._lastSetup) */
    const last = (BG._lastSetup && BG._lastSetup[id]) || {};
    const seats = [];
    for (let i = 0; i < d.max; i++)
      seats.push((last.seats && last.seats[i]) || (i === 0 ? 'H' : 'AI'));
    const diffsOf = (sz) => typeof d.diffs === 'function'
      ? d.diffs(typeof sz === 'number' ? sz : (d.sizes && d.sizes[0]) || 9)
      : (d.diffs || [['easy', '简单'], ['normal', '普通'], ['hard', '困难']]);
    const seatDiffs = [];
    for (let i = 0; i < d.max; i++)
      seatDiffs.push((last.seatDiffs && last.seatDiffs[i])
        || (diffsOf()[0] && diffsOf()[0][0]) || 'normal');
    const seatBox = mk('div', 'margin:14px 0;');
    const render = () => {
      seatBox.innerHTML = '';
      for (let i = 0; i < n; i++) {
        const row = mk('div', 'display:flex;align-items:center;gap:10px;'
          + 'margin-bottom:8px;');
        row.appendChild(mk('div', 'width:90px',
          '玩家' + (i + 1) + (i === 0 ? '(先手)' : '')));
        if (d.PC6) {                         // 跳棋: 列出该席颜色
          row.appendChild(mk('span', 'display:inline-block;width:14px;'
            + 'height:14px;border-radius:50%;background:' + d.PC6[i]
            + ';border:1px solid #10141c;vertical-align:middle;'));
          row.appendChild(mk('span', 'color:#cdd8e4;font-size:13px;width:30px',
            BG.colorName(d.PC6[i])));
        }
        const toggle = btn(seats[i] === 'H' ? '人类' : '电脑',
          () => { seats[i] = seats[i] === 'H' ? 'AI' : 'H'; render(); },
          seats[i] === 'H'
            ? 'background:#2c6e49;color:#fff;' : 'background:#6e2c2c;color:#fff;');
        row.appendChild(toggle);
        if (seats[i] === 'AI') {             // 电脑座位右侧: 难度一溜按钮
          const list = diffsOf(size);
          for (const dv of list) {
            const sel = dv[0] === seatDiffs[i];
            const db = btn(dv[1], () => {
              seatDiffs[i] = dv[0];
              render();
            }, sel ? 'background:#8fc7ff;color:#10141c;'
              : 'background:#33415c;color:#cdd8e4;', dv[2]);
            row.appendChild(db);
          }
        }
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
    /* 棋盘大小(可选, 对应参考实现 boardSize); 重开预填上次选择 */
    let size = (last.size && d.sizes && d.sizes.includes(last.size))
      ? last.size : (d.sizes ? d.sizes[d.sizes.length - 1] : null);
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
    /* AI 难度不在此处显示 —— 电脑座位右侧各自设置(见 seatBox render) */
    /* 棋规选项(可选, 各棋自定义: 先手禁手等); 重开预填上次勾选 */
    const ruleState = {};
    if (d.rules && d.rules.length) {
      const ruleBox = mk('div', 'display:flex;align-items:center;gap:8px;'
        + 'flex-wrap:wrap;margin-bottom:10px;');
      ruleBox.appendChild(mk('span', null, '棋规:'));
      d.rules.forEach(rl => {
        ruleState[rl.key] = (last.rules && last.rules[rl.key]) != null
          ? !!last.rules[rl.key] : !!rl.def;   // 重开预填上次勾选
        const paint = () => {                  // 颜色与打勾状态同步
          b.style.cssText = 'padding:6px 16px;border:none;border-radius:6px;'
            + 'cursor:pointer;font-size:14px;background:'
            + (ruleState[rl.key]
              ? '#2c6e49;color:#fff;' : '#33415c;color:#cdd8e4;');
        };
        const b = btn((ruleState[rl.key] ? '☑ ' : '☐ ') + rl.label, () => {
          ruleState[rl.key] = !ruleState[rl.key];
          b.textContent = (ruleState[rl.key] ? '☑ ' : '☐ ') + rl.label;
          paint();
        }, 'background:' + (ruleState[rl.key]
          ? '#2c6e49;color:#fff;' : '#33415c;color:#cdd8e4;'));
        paint();
        ruleBox.appendChild(b);
      });
      inner.appendChild(ruleBox);
    }
    inner.appendChild(seatBox);
    render();
    const foot = mk('div', 'display:flex;gap:10px;margin-top:16px;');
    foot.appendChild(btn('开始对局', () => {
      /* 保存本局设置(重开预填) + 各座位难度随 opts 传入 */
      BG._lastSetup = BG._lastSetup || {};
      BG._lastSetup[id] = {
        seats: seats.slice(0, n),
        seatDiffs: seatDiffs.slice(0, n),
        size: typeof size === 'number' ? size : undefined,
        rules: Object.assign({}, ruleState),
      };
      BG.startGame(id, seats.slice(0, n), {
        size: typeof size === 'number' ? size : undefined,
        rules: Object.assign({}, ruleState),
        seatDiffs: seatDiffs.slice(0, n),
      });
    }, 'background:#2c6e49;color:#fff;'));
    foot.appendChild(btn('返回', () => BG.lobby()));
    inner.appendChild(foot);
  });
};

/* 对局屏: 画布 + 状态 + 按钮 */
BG.startGame = function (id, seats, opts, seed) {
  const d = BG.games[id];
  opts = opts || {};
  BG._seatDiffs = opts.seatDiffs || [];   // 每座位 AI 难度(玩家1 起)
  BG.openPanel(inner => {
    const bar = mk('div', 'display:flex;gap:10px;align-items:center;'
      + 'margin-bottom:10px;flex-wrap:wrap;');
    bar.appendChild(btn('◀ 返回', () => BG.setup(id)));
    bar.appendChild(btn('新局', () => BG.startGame(id, seats, opts)));
    bar.appendChild(btn('悔棋', () => BG.undo()));
    if (d.passBtn) bar.appendChild(btn('停手', () => {   // 围棋: 虚着一手
      if (BG.sess && !BG.sess.over && !BG._busy && !BG.replay)
        BG.applyMove('pass', true);
    }, 'background:#6e532c;color:#ffe9c9;'));
    bar.appendChild(btn('动画:' + (BG.animOn === false ? '关' : '开'),
      function () {
        BG.animOn = BG.animOn === false;
        this.textContent = '动画:' + (BG.animOn === false ? '关' : '开');
      }));
    bar.appendChild(btn('导出棋谱', () => BG.exportRec()));
    bar.appendChild(btn('回放', () => { if (BG.sess && BG.sess.rec) BG.replayOpen(BG.sess.rec); }));
    bar.appendChild(btn('导入棋谱', () => BG.importRec()));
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
    if (seed) {                            // 分支: 继承盘面, 落子入分支段
      BG.sess.state = JSON.parse(JSON.stringify(seed.state));
      BG.sess.cur = seed.cur;
      BG.sess.over = seed.over || false;
      BG.sess.rec = seed.branch;
      BG.sess.branch = seed.branch;
      BG.sess.seed = seed;
    } else BG.sess.rec = BG.recNew(id, ss.length, seats, opts);
    BG.canvas = cv;
    BG.ctx = cv.getContext('2d');
    const sz = d.size(opts);
    cv.width = sz.w; cv.height = sz.h;
    window.removeEventListener('resize', BG._fit);
    BG._fit = BG.fitCanvas;
    window.addEventListener('resize', BG._fit);
    BG.fitCanvas();                          // 开局即按视口撑满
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
    const sink = s.branch || s.rec;        // 悔棋: 记谱同步回退
    if (sink && sink.moves.length) sink.moves.pop();
  };
  pop();
  while (s.seats[s.cur].kind === 'AI' && s.history.length) pop();
  BG.redraw();
  BG.afterMove(false);
};
BG.onClick = function (e) {
  const s = BG.sess;
  if (!s || s.over || BG._busy || s._replay) return;
  if (s.seats[s.cur].kind !== 'H') { BG.status('轮到电脑思考…'); return; }
  const rect = BG.canvas.getBoundingClientRect();
  const scale = BG.canvas.width / rect.width;
  const mv = s.def.click(s, s.cur + 1, (e.clientX - rect.left) * scale,
    (e.clientY - rect.top) * scale);
  if (!mv) { BG.redraw(); return; }   // 选中/换选/取消: 立即重绘出点位
  BG.applyMove(mv.mv !== undefined ? mv.mv : mv, true);
};
BG.applyMove = function (mv, byHuman) {
  const s = BG.sess;
  s.history.push({ state: JSON.stringify(s.state), cur: s.cur, over: s.over });
  const mover = s.cur + 1;
  /* 重复局面禁着(repEnabled: 围棋/跳棋; 象棋/国象各自内部处理):
   * 同形第 5 次 → 玩家侧拒绝并冒泡提示, AI 侧已在选点时滤除 */
  if (s.def.repEnabled && mv !== 'pass' && !(mv && mv.pass)
    && !s._replay && !s.over
    && BG.repViolation(s.state, mover, mv, s.def.apply.bind(s.def))) {
    BG.bubble('重复局面: 同形第 5 次禁着');
    return;
  }
  const sink = s.branch || s.rec;          // 分支优先, 否则主录制
  if (sink) sink.moves.push({ p: mover, mv: JSON.parse(JSON.stringify(mv)) });
  /* 状态变化延后到动画播完: 动画期间盘面仍是走子前,
     由 pxAt.draw 画移动中的棋子本身 —— 不会出现两个棋子/吞子 */
  const finish = () => {
    const res = s.def.apply(s.state, mover, mv) || {};
    s.cur = (res.next != null) ? res.next
      : (s.cur + 1) % s.seats.length;
    if (s.def.repEnabled) BG.repBump(s.state, s.cur + 1);   // 同形计数
    if (res.over) { s.over = res; }
    BG._busy = false;
    BG.redraw();
    BG.afterMove(true);
  };
  const anim = BG.animOn === false ? null
    : (s.def.pxAt ? s.def.pxAt(s.state, mv, mover) : null);
  if (anim && anim.to && anim.draw && BG.ctx && !s.over) {
    BG._busy = true;                       // 动画期间锁输入
    BG.flyPiece(anim, BG.hiddenState(s, mv), finish);
  } else finish();
};
/* 动画期盘面: 原位置棋子消失(克隆盘上隐藏), 落子由 finish 时出现 */
BG.hiddenState = function (s, mv) {
  const from = Array.isArray(mv) ? [mv[0], mv[1]] : mv.from;
  if (!from) return s.state;
  const st = Object.assign({}, s.state);
  if (s.state.bd) {
    st.bd = s.state.bd.map(row => row.slice());
    if (st.bd[from[0]]) st.bd[from[0]][from[1]] = null;
  }
  if (s.state.pieces) {                    // 跳棋: 子移出画外
    const pl = s.cur + 1;
    st.pieces = {};
    for (const k in s.state.pieces)
      st.pieces[k] = s.state.pieces[k].slice();
    const idx = st.pieces[pl].findIndex(p =>
      p[0] === from[0] && p[1] === from[1]);
    if (idx >= 0) st.pieces[pl][idx] = [-99, -99];
  }
  return st;
};
/* 先慢后快最后慢(三次缓入缓出)的棋子动画 —— 画棋子本身 */
BG.easeInOut = t =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
BG.flyPiece = function (anim, hideState, done) {
  const ctx = BG.ctx;
  if (!ctx) { done(); return; }
  const T0 = Date.now(), DUR = anim.dur || 380;
  const step = () => {
    if (!BG.sess) { done(); return; }      // 面板被关/换局即止
    const t = Math.min(1, (Date.now() - T0) / DUR);
    const e = BG.easeInOut(t);
    BG.redraw(hideState);                  // 原位置棋子已消失
    ctx.save();
    if (anim.path && anim.path.length > 1) { // 航点路径: 按弧长推进
      const segs = [];
      let total = 0;
      for (let i = 1; i < anim.path.length; i++) {
        const L = Math.hypot(anim.path[i][0] - anim.path[i - 1][0],
          anim.path[i][1] - anim.path[i - 1][1]);
        segs.push(L); total += L;
      }
      let dist = total * e, i = 0;
      while (i < segs.length - 1 && dist > segs[i]) { dist -= segs[i]; i++; }
      const t = segs[i] ? dist / segs[i] : 0;
      anim.draw(ctx, anim.path[i][0] + (anim.path[i + 1][0]
        - anim.path[i][0]) * t,
        anim.path[i][1] + (anim.path[i + 1][1] - anim.path[i][1]) * t, 1);
    } else if (anim.from) {                  // 滑行: 起点->终点
      const gx = anim.from[0] + (anim.to[0] - anim.from[0]) * e;
      const gy = anim.from[1] + (anim.to[1] - anim.from[1]) * e;
      anim.draw(ctx, gx, gy, 1);
    } else {                                 // 落子: 原位淡入+缩到位
      ctx.globalAlpha = e;
      anim.draw(ctx, anim.to[0], anim.to[1], 1 + 0.3 * (1 - e));
    }
    ctx.restore();
    if (t < 1) setTimeout(step, 16);
    else done();
  };
  step();
};
/* 胜利奖杯动画(DOM 覆盖层, 轮战同款飞奖杯风格) */
BG.trophy = function () {
  const cv = BG.canvas;
  if (!cv || typeof document === 'undefined') return;
  const r = cv.getBoundingClientRect();
  const el = document.createElement('div');
  el.setAttribute('data-mod-ui', 'board_games');
  el.style.cssText = 'position:fixed;z-index:1500;font-size:64px;'
    + 'pointer-events:none;left:' + (r.left + r.width / 2 - 32) + 'px;'
    + 'top:' + (r.top + r.height / 2 - 40) + 'px;'
    + 'transition:transform 1.2s cubic-bezier(.2,.8,.3,1),opacity 1.2s;';
  el.textContent = '🏆';
  document.body.appendChild(el);
  const up = () => {
    el.style.transform = 'translateY(-120px) scale(1.4) rotate(8deg)';
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(up);
  else setTimeout(up, 30);
  setTimeout(() => { el.style.opacity = '0'; }, 1500);
  setTimeout(() => el.remove(), 3000);
};
BG.afterMove = function (played) {
  const s = BG.sess;
  if (!s) return;
  if (s.over) {
    const t = s.over.text || '对局结束';
    let col = '';
    const mw = /玩家(\d+)/.exec(t);
    const wpl = mw ? +mw[1]
      : (/黑胜/.test(t) ? 1 : /白胜/.test(t) ? 2
        : /红胜/.test(t) ? 1 : 0);
    if (wpl && s.def && s.def.winColor) col = s.def.winColor(wpl);
    else if (mw && s.seats[wpl - 1] && s.seats[wpl - 1].color)
      col = s.seats[wpl - 1].color;
    if (!col) col = /平|和棋|和局/.test(t) ? '#9aa7b5' : '#ffd37a';
    BG.statusHTML('对局结束 · ' + t, col);
    if (s.over.over) BG.trophy();          // 胜利: 奖杯动画
    return;
  }
  const seat = s.seats[s.cur];
  const cname = s.def.PC6
    ? '(' + BG.colorName(s.def.PC6[s.cur]) + ')' : '';
  BG.status('第 ' + (s.history.length + 1) + ' 步 · 轮到 '
    + seat.label + cname + (seat.kind === 'AI' ? '(思考中…)' : ''));
  if (seat.kind === 'AI' && !BG.replay) {
    BG._busy = true;
    const run = () => {
      if (!BG.sess || BG.sess.over) { BG._busy = false; return; }
      let mv = null;
      const seatDiff = (BG._seatDiffs && BG._seatDiffs[s.cur]) || (() => {
        try {
          const dd = typeof s.def.diffs === 'function'
            ? s.def.diffs(s.state.n || 9) : (s.def.diffs || []);
          return dd[0] && dd[0][0];
        } catch (e) { return 'normal'; }
      })();
      try { mv = s.def.aiMove(s.state, s.cur + 1, seatDiff); }
      catch (e) { mv = null; }
      BG._busy = false;
      if (!mv) { BG.status('AI 无子可走, 跳过'); s.cur = (s.cur + 1) % s.seats.length; BG.afterMove(false); return; }
      BG.applyMove(mv, false);
    };
    // 全 AI 对局同样逐手延时: 每手动画完整播放后再走下一手,
    // 修复全 AI 时上一手动画被下一手立即覆盖(播放不完全)的 bug;
    // 动画关: 零冷却立即出结果(0ms 异步, 防同步深递归爆栈)
    if (BG._aiTO) clearTimeout(BG._aiTO);
    BG._aiTO = setTimeout(run, BG.animOn === false ? 0 : 420);
  }
};
/* ---- 对局录制 / 回放 / 分支 ---- */
BG.recNew = function (id, n, seats, opts) {
  return { v: 1, game: id, n,
    seats: seats.slice(),
    opts: JSON.parse(JSON.stringify(opts || {})),
    moves: [], branches: [] };
};
/* 重放前 upto 步得到盘面(主录制; 分支各自成段) */
BG.replayState = function (rec, upto) {
  const d = BG.games[rec.game];
  const st = d.newGame(rec.n, rec.opts);
  let cur = 0, over = null;
  for (let i = 0; i < upto && i < rec.moves.length; i++) {
    const m = rec.moves[i];
    if (m.p !== cur + 1) break;            // 顺序不符(异构段): 停
    const r = d.apply(st, m.p, m.mv) || {};
    if (r.over) { over = r; break; }
    cur = (cur + 1) % rec.n;
  }
  return { state: st, cur, over };
};
BG.replayOpen = function (rec) {
  BG.replay = { rec, i: 0 };
  BG.replayDraw();
};
BG.replayDraw = function () {
  const R = BG.replay;
  if (!R) return;
  BG.openPanel(inner => {
    const bar = mk('div', 'display:flex;gap:8px;flex-wrap:wrap;'
      + 'align-items:center;margin-bottom:10px;');
    bar.appendChild(btn('◀ 返回', () => { BG.replay = null; BG.setup(R.rec.game); }));
    bar.appendChild(btn('⏮', () => { R.i = 0; BG.replayDraw(); }));
    bar.appendChild(btn('◀', () => { if (R.i > 0) R.i--; BG.replayDraw(); }));
    bar.appendChild(btn('▶ 动画', () => BG.replayStep(true)));
    bar.appendChild(btn('▶', () => BG.replayStep(false)));
    bar.appendChild(btn('⏩', () => { R.i = R.rec.moves.length; BG.replayDraw(); }));
    bar.appendChild(btn('加分支', () => BG.replayBranch()));
    // 分支席位: 每席 人/机 可切(接管某方, 其余席可分别指定)
    R.rec.seats.forEach((k, i) => {
      bar.appendChild(btn('P' + (i + 1) + (k === 'H' ? '人' : '机'), () => {
        const ns = R.rec.seats.slice();
        ns[i] = ns[i] === 'H' ? 'AI' : 'H';
        BG.branchStart(R.rec, R.i, ns);
      }));
    });
    /* 步数状态: 可点击 -> 输入框 + 转到(0~m, 回车/按钮跳转) */
    const stWrap = mk('div', 'flex:1;display:flex;align-items:center;gap:6px;');
    const stTxt = mk('span', 'color:#ffd37a;font-size:15px;cursor:pointer;',
      '回放');
    stTxt.title = '点击输入步数跳转';
    stWrap.appendChild(stTxt);
    const gotoRow = mk('span', 'display:none;align-items:center;gap:4px;');
    const inp = mk('input', 'width:72px;background:#0d1826;'
      + 'border:1px solid #3a5570;border-radius:6px;color:#cdd8e4;'
      + 'padding:2px 6px;font-size:14px;');
    inp.type = 'number';
    inp.min = 0;
    const goBtn = btn('转到', () => {
      const v = parseInt(inp.value, 10);
      if (isNaN(v)) return;
      R.i = Math.max(0, Math.min(R.rec.moves.length, v));
      stTxt.style.display = '';
      gotoRow.style.display = 'none';
      BG.replayPaint();
    });
    gotoRow.appendChild(inp);
    gotoRow.appendChild(goBtn);
    stWrap.appendChild(gotoRow);
    stTxt.onclick = () => {
      stTxt.style.display = 'none';
      gotoRow.style.display = 'flex';
      inp.value = String(R.i);
      inp.focus();
    };
    inp.onkeydown = e => {
      e.stopPropagation();
      if (e.key === 'Enter') goBtn.onclick();
      else if (e.key === 'Escape') {
        stTxt.style.display = '';
        gotoRow.style.display = 'none';
      }
    };
    bar.appendChild(stWrap);
    BG._statusEl = stTxt;
    inner.appendChild(bar);
    const cv = mk('canvas', 'background:#e8c88f;border-radius:8px;'
      + 'max-width:100%;touch-action:none;');
    cv.id = 'bgCanvas';
    cv.setAttribute('data-mod-ui', 'board_games');
    inner.appendChild(cv);
    BG.canvas = cv;
    BG.ctx = cv.getContext('2d');
    const d = BG.games[R.rec.game];
    const sz = d.size(R.rec.opts);
    cv.width = sz.w; cv.height = sz.h;
    BG.fitCanvas();
    BG.replayPaint();
    /* 快捷键: ←/→ 单步, 空格=动画步进, Ctrl+←/→ 首末, Esc 返回 */
    window.removeEventListener('keydown', BG.panel._esc);
    const key = e => {
      if (!BG.replay) return;
      if (e.key === 'ArrowLeft' && e.ctrlKey) {
        R.i = 0; BG.replayPaint(); e.preventDefault();
      } else if (e.key === 'ArrowRight' && e.ctrlKey) {
        R.i = R.rec.moves.length; BG.replayPaint(); e.preventDefault();
      } else if (e.key === 'ArrowLeft') {
        if (R.i > 0) R.i--; BG.replayPaint(); e.preventDefault();
      } else if (e.key === 'ArrowRight') {
        if (R.i < R.rec.moves.length) R.i++; BG.replayPaint();
        e.preventDefault();
      } else if (e.key === ' ') {
        BG.replayStep(true); e.preventDefault();
      } else if (e.key === 'Escape') {
        window.removeEventListener('keydown', key);
        BG.replay = null;
        BG.setup(R.rec.game);
      }
    };
    window.addEventListener('keydown', key);
    BG.panel._esc = key;                   // closePanel 摘监听走同一句柄
  });
};
BG.replayPaint = function () {
  const R = BG.replay;
  if (!R) return;
  const r = BG.replayState(R.rec, R.i);
  const d = BG.games[R.rec.game];
  const ss = R.rec.seats.map((k, i) => ({
    kind: k, label: k === 'H' ? '玩家' + (i + 1) : '电脑' + (i + 1),
    color: PCOLOR[i % PCOLOR.length] }));
  BG.sess = { def: d, seats: ss, cur: r.cur, over: r.over,
    state: r.state, history: [], opts: R.rec.opts, _replay: true };
  BG.redraw();
  const tail = r.over ? ' · ' + (r.over.text || '已结束') : '';
  BG.statusHTML('回放 ' + R.i + '/' + R.rec.moves.length + ' 步' + tail,
    r.over ? '#9aa7b5' : '#ffd37a');
};
BG.replayStep = function (animated) {
  const R = BG.replay;
  if (!R || R.i >= R.rec.moves.length) return;
  const m = R.rec.moves[R.i];
  const pre = BG.replayState(R.rec, R.i);
  R.i++;
  /* 回放"▶ 动画"永远有动画, 不受动画开关影响(开关只管对局走子) */
  if (animated && BG.ctx) {
    const d = BG.games[R.rec.game];
    const anim = d.pxAt(pre.state, m.mv, m.p);
    if (anim && anim.draw) {
      BG.flyPiece(anim, BG.hiddenState(BG.sess, m.mv), () => BG.replayPaint());
      return;
    }
  }
  BG.replayPaint();
};
/* 分支: 从回放第 i 步接管续走(默认全员手动, 可逐席切人/机) */
BG.replayBranch = function () {
  const R = BG.replay;
  if (!R) return;
  BG.branchStart(R.rec, R.i, R.rec.seats.map(() => 'H'));
};
BG.branchStart = function (rec, atMove, seats) {
  const r = BG.replayState(rec, atMove);
  const b = BG.recBranch(rec, atMove);
  BG.replay = null;
  BG.startGame(rec.game, seats, rec.opts,
    { state: r.state, cur: r.cur, over: r.over, branch: b });
};
BG.recBranch = function (rec, atMove) {
  const b = { atMove, moves: [] };
  rec.branches.push(b);
  Object.defineProperty(b, 'parent', { value: rec, enumerable: false });
  return b;
};
BG.exportRec = function () {
  const s = BG.sess;
  if (!s || !s.rec) { BG.status('无录制'); return; }
  const top = s.rec.parent || s.rec;       // 分支中也导出顶层(含全部分支)
  const data = JSON.stringify(top);
  if (typeof document === 'undefined' || !document.createElement) {
    BG.status('棋谱: ' + data);
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = s.rec.game + '-' + Date.now() + '.rec.json';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 200);
  BG.status('已导出 ' + s.rec.moves.length + ' 步');
};
BG.importRec = function () {
  if (typeof document === 'undefined' || !document.createElement) return;
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try { BG.replayOpen(JSON.parse(rd.result)); }
      catch (e) { BG.status('导入失败: ' + e.message); }
    };
    rd.readAsText(f);
  };
  document.body.appendChild(inp);
  inp.click();
  setTimeout(() => inp.remove(), 500);
};

BG.injectBtn = function () {
  if (document.getElementById('boardGamesBtn')) { BG.updateBtnVis(); return; }
  const b = mk('button', 'position:fixed;left:8px;top:120px;z-index:630;'
    + 'padding:8px 14px;border:1px solid #3a5570;border-radius:8px;'
    + 'background:#12253a;color:#8fc7ff;cursor:pointer;font-size:14px;', '♟ 棋类');
  b.id = 'boardGamesBtn';
  b.setAttribute('data-mod-ui', 'board_games');
  b.onclick = () => BG.lobby();
  document.body.appendChild(b);
  BG.updateBtnVis();
};
/* 仅主界面显示: 对战部署/进行中隐藏, 返回主界面恢复 */
BG.updateBtnVis = function () {
  const b = document.getElementById('boardGamesBtn');
  if (!b) return;
  const inMenu = !window.game || !window.game.phase
    || window.game.phase === 'menu';
  b.style.display = inMenu ? '' : 'none';
};
BG.removeBtn = function () {
  const b = document.getElementById('boardGamesBtn');
  if (b) b.remove();
};

/* ================= 五子棋 (2 人) ================= */
BG.games = {};
/* ---- 局面重复(俩象棋共用): 哈希计数, 第 5 次相同局面禁着 ----
 * 键 = 盘面+行棋方(+国象易位权/过路兵), djb2 → 36 进制串;
 * 计数存 st.rep(随历史/悔棋序列化), apply 走后该局面 +1 */
BG.posKey = function (st, pl) {
  let s = pl + '|';
  if (st.pieces) {                       // 跳棋: 席位子集(无盘面矩阵)
    for (const k of Object.keys(st.pieces).sort())
      s += k + ':' + st.pieces[k].map(p => p.join(',')).sort().join(';')
        + '|';
  } else if (st.bd) {
    for (const row of st.bd)
      for (const q of row)
        s += q == null ? '.' : typeof q === 'object' ? q.p + q.t
          : (q === 0 ? '.' : q);         // 棋子对象 / 数值盘(围棋)
  }
  if (st.ep) s += '|e' + st.ep[0] + ',' + st.ep[1];
  if (st.cast) s += '|c' + (st.cast[1].K ? 1 : 0) + (st.cast[1].Q ? 1 : 0)
    + (st.cast[2].K ? 1 : 0) + (st.cast[2].Q ? 1 : 0);
  let h = 5381;
  for (let i = 0; i < s.length; i++)
    h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return 'h' + (h >>> 0).toString(36);
};
BG.repBump = function (st, pl) {
  if (!st.rep) st.rep = {};
  const k = BG.posKey(st, pl);
  st.rep[k] = (st.rep[k] || 0) + 1;
  return st.rep[k];
};
BG.repSimCount = function (st, pl, mv, applyFn) {
  /* 试走(克隆完整状态, 剥离计数表)后, 该局面将出现的次数 */
  const st2 = JSON.parse(JSON.stringify(st));
  delete st2.rep;
  applyFn(st2, pl, mv);
  return (st.rep && st.rep[BG.posKey(st2, 3 - pl)] || 0) + 1;
};
BG.repViolation = function (st, pl, mv, applyFn) {
  return BG.repSimCount(st, pl, mv, applyFn) >= 5;   // 第 5 次 → 禁着
};
/* 犯规气泡(棋盘上方浮字, 自动消失) */
BG.bubble = function (text) {
  const cv = BG.canvas;
  if (!cv || typeof document === 'undefined') return;
  const r = cv.getBoundingClientRect();
  const el = document.createElement('div');
  el.setAttribute('data-mod-ui', 'board_games');
  el.style.cssText = 'position:fixed;z-index:1600;pointer-events:none;'
    + 'left:' + Math.round(r.left + r.width / 2) + 'px;top:'
    + Math.round(r.top + 8) + 'px;transform:translate(-50%,0);'
    + 'background:rgba(20,26,36,.92);color:#ffd37a;font-size:14px;'
    + 'padding:8px 14px;border-radius:16px;border:1px solid #8fc7ff;'
    + 'transition:opacity .4s;white-space:nowrap;';
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; }, 1400);
  setTimeout(() => el.remove(), 1900);
};

BG.games.gomoku = {
  name: '五子棋', icon: '⚫', min: 2, max: 2,
  winColor(pl) { return pl === 1 ? '#c9d4dc' : '#ffffff'; },
  sizes: [9, 13, 15],
  rules: [
    { key: 'r33', label: '先手禁33(双三)', def: false },
    { key: 'r44', label: '先手禁44(双四)', def: false },
  ],
  gridUnits(o) {
    const n = (o && o.size) || 15;
    return { w: n + 1.2, h: n + 1.6 };
  },
  size(opts) {
    const n = (opts && opts.size) || 15;
    return { w: n * BG.cs + 40, h: n * BG.cs + 56 };
  },
  newGame(n, opts) {
    const nn = (opts && opts.size) || 15;
    const rs = (opts && opts.rules) || {};
    return { bd: Array.from({ length: nn }, () => Array(nn).fill(0)),
      n: nn, last: null, r33: !!rs.r33, r44: !!rs.r44 };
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
  pxAt(st, mv, pl) {
    const cs = BG.cs, x = 20 + mv[1] * cs, y = 20 + mv[0] * cs;
    const p = pl || 1;
    return { to: [x, y], dur: 100,   // 落子动画 0.1 秒
      draw: (ctx, dx, dy) => {
        ctx.beginPath();
        ctx.arc(dx, dy, cs * 0.42, 0, 7);
        ctx.fillStyle = p === 1 ? '#111' : '#fff';
        ctx.fill();
        ctx.strokeStyle = '#555';
        ctx.stroke();
      } };                              // 无 from: 原位淡入缩放
  },
  /* 先手禁手检测(仅玩家1/黑): 落子后统计 活三方向数 与 四方向数
   * (四=存在含此点的 5 窗口恰 4 黑 1 空, 连四/嵌四都算)。
   * 禁33: ≥2 个活三(双三); 禁44: ≥2 个四(双四); 连五永不禁 */
  forbiddenAt(st, r, c) {
    if (!st.r33 && !st.r44) return null;
    const bd = st.bd, N = st.n;
    if (bd[r][c]) return null;
    const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
    let d3 = 0, d4 = 0;
    bd[r][c] = 1;
    try {
      if (this.lineLen(bd, r, c, 1) >= 5) return null;   // 连五: 不禁
      for (const [dr, dc] of dirs) {
        let run = 1, fr = r, fc = c, br = r, bc = c;
        while (bd[fr - dr] && bd[fr - dr][fc - dc] === 1) {
          fr -= dr; fc -= dc; run++;
        }
        while (bd[br + dr] && bd[br + dr][bc + dc] === 1) {
          br += dr; bc += dc; run++;
        }
        const openA = !!(bd[fr - dr] && bd[fr - dr][fc - dc] === 0);
        const openB = !!(bd[br + dr] && bd[br + dr][bc + dc] === 0);
        if (run === 3 && openA && openB) d3++;           // 活三
        let has4 = false;                                 // 四(连四/嵌四)
        for (let k = 0; k < 5 && !has4; k++) {
          const wr = r - dr * k, wc = c - dc * k;
          let ones = 0, empty = 0, okWin = true;
          for (let t = 0; t < 5; t++) {
            const rr = wr + dr * t, cc = wc + dc * t;
            const v = (rr >= 0 && rr < N && cc >= 0 && cc < N)
              ? bd[rr][cc] : 9;
            if (v === 1) ones++;
            else if (v === 0) empty++;
            else { okWin = false; break; }
          }
          if (okWin && ones === 4 && empty === 1) has4 = true;
        }
        if (has4) d4++;
      }
    } finally { bd[r][c] = 0; }
    if (st.r44 && d4 >= 2) return '双四';
    if (st.r33 && d3 >= 2) return '双三';
    return null;
  },
  click(s, pl, x, y) {
    const n = s.state.n;
    const c = Math.round((x - 20) / BG.cs), r = Math.round((y - 20) / BG.cs);
    if (r < 0 || r >= n || c < 0 || c >= n) return null;
    if (s.state.bd[r][c]) return null;
    if (pl === 1 && (s.state.r33 || s.state.r44)) {
      const f = this.forbiddenAt(s.state, r, c);
      if (f) {                            // 先手禁手: 玩家禁点
        BG.status('先手禁手(' + f + '): 此点不可落子');
        return null;
      }
    }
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
    /* 空盘先手: 落天元(不进评分排序, 避免平分取到左上角) */
    let any = false;
    for (const row of st.bd) for (const v of row) if (v) { any = true; break; }
    if (!any) return [Math.floor(n / 2), Math.floor(n / 2)];
    const cands = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (st.bd[r][c]) continue;
      if (pl === 1 && (st.r33 || st.r44)
        && BG.games.gomoku.forbiddenAt(st, r, c)) continue;   // 先手禁手
      let near = false;
      for (let dr = -1; dr <= 1 && !near; dr++)
        for (let dc = -1; dc <= 1 && !near; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr >= 0 && rr < n && cc >= 0 && cc < n && st.bd[rr][cc])
            near = true;
        }
      if (!near) continue;                        // 只在接触区行棋
      const atk = BG.games.gomoku.scorePoint(st.bd, r, c, pl);
      const def = BG.games.gomoku.scorePoint(st.bd, r, c, opp);
      cands.push({ mv: [r, c], sc: atk * 1.1 + def });
    }
    if (!cands.length) return [Math.floor(n / 2), Math.floor(n / 2)];
    cands.sort((a, b) => b.sc - a.sc);
    /* missRate 阶梯(照抄参考 gomokuAI.worker): .55/.25/0 */
    const miss = diff === 'easy' ? 0.55 : diff === 'normal' ? 0.25 : 0;
    if (Math.random() < miss)
      return cands[Math.floor(Math.random() * cands.length)].mv;
    return cands[0].mv;          // 普通/困难: 最优(困难另加思考提速)
  },
};

/* ================= 中国象棋 (2 人 + AI) ================= */
BG.games.xiangqi = {
  name: '中国象棋', icon: '炮', min: 2, max: 2,
  winColor(pl) { return pl === 1 ? '#ff7a6b' : '#c9d4dc'; },
  diffs: [['newbie', '新手'], ['easy', '简单'], ['normal', '中等'],
    ['hard', '困难']],
  gridUnits() { return { w: 9 + 1.7, h: 10 + 2 }; },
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
  /* ---- 长将/长捉犯规(默认开, AI 与玩家同源) ----
   * 长将: 连续两步将军后, 本方再走将军着 = 犯规禁着;
   * 长捉: 连续两步捉同一敌子(移动子攻击其最大价值敌子)后,
   *       再走攻击同一目标的着 = 犯规禁着;
   * 将军步会重置本方捉计数(将军优先计将)。 */
  chaseTarget(st, pl, mv) {
    /* mv 走完后: 移动子(mv[2],mv[3])攻击的敌子中价值最高者的坐标 */
    const q = st.bd[mv[2]][mv[3]];
    if (!q) return null;
    let best = null, bv = -1;
    for (const m of this.genPiece(st, mv[2], mv[3])) {
      const t = st.bd[m[0]][m[1]];
      if (t && t.p !== pl && t.t !== 'K'
        && this.VAL[t.t] > bv) { bv = this.VAL[t.t]; best = [m[0], m[1]]; }
    }
    return best;
  },
  ruleViolation(st, pl, m) {
    if (!st.rule) return false;
    const nb = st.bd.map(row => row.slice());
    const q = nb[m[0]][m[1]];
    if (!q) return false;
    nb[m[2]][m[3]] = q;
    nb[m[0]][m[1]] = null;
    const nxt = { bd: nb };
    if (this.inCheck(nxt, 3 - pl))
      return st.rule.chk[pl] >= 2;      // 已两连将: 本步再将军=长将
    const tg = this.chaseTarget(nxt, pl, m);
    const ch = st.rule.chase[pl];
    return !!(tg && ch && ch.n >= 2 && ch.t
      && tg[0] === ch.t[0] && tg[1] === ch.t[1]);   // 已两连捉同目标=长捉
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
    st.last = { from: [mv[0], mv[1]], to: [mv[2], mv[3]] };
    const res = {};
    if (cap && cap.t === 'K') res.over = pl;
    else if (!this.legalMoves(st, 3 - pl).length) res.over = pl;  // 绝杀/困毙
    else if (this.inCheck(st, 3 - pl)) res.text = '将军!';
    st.checkInfo = this.inCheck(st, 3 - pl)
      ? this.checkInfo(st, 3 - pl) : null;
    /* 长将/长捉计数(走后更新): 将军累计; 捉=移动子攻击的最大价值敌子,
     * 连续捉同一目标累计; 将军步重置捉计数(将军优先计将) */
    if (!st.rule) st.rule = { chk: { 1: 0, 2: 0 },
      chase: { 1: { t: null, n: 0 }, 2: { t: null, n: 0 } } };
    if (this.inCheck(st, 3 - pl)) {
      st.rule.chk[pl]++;
      st.rule.chase[pl] = { t: null, n: 0 };
    } else {
      st.rule.chk[pl] = 0;
      const tg = this.chaseTarget(st, pl, mv);
      const prev = st.rule.chase[pl];
      if (tg && prev.t && tg[0] === prev.t[0] && tg[1] === prev.t[1])
        prev.n++;
      else st.rule.chase[pl] = tg ? { t: tg, n: 1 } : { t: null, n: 0 };
    }
    BG.repBump(st, 3 - pl);              // 重复局面计数(键含行棋方)
    return res;
  },
  /* 将军信息: 被将军方的王 + 所有正在将军的子(描红边用) */
  checkInfo(st, side) {
    let kr = -1, kc = -1;
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const q = st.bd[r][c];
      if (q && q.t === 'K' && q.p === side) { kr = r; kc = c; }
    }
    if (kr < 0) return null;
    const attackers = [];
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const q = st.bd[r][c];
      if (!q || q.p === side) continue;
      for (const m of this.genPiece(st, r, c))
        if (m[0] === kr && m[1] === kc) { attackers.push([r, c]); break; }
    }
    return attackers.length ? { king: [kr, kc], attackers } : null;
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
      if (st.legalAll) {                 // 命中原始着但被犯规过滤 → 气泡提示
        for (const m of st.legalAll) {
          if (m[2] === r && m[3] === c) {
            BG.bubble(BG.repViolation(st, pl, m, this.apply.bind(this))
              ? '重复局面犯规: 此着将造成第5次相同局面'
              : '犯规禁着: 长将/长捉(已连续两步), 此着不可走');
            return null;
          }
        }
      }
    }
    const q = st.bd[r] && st.bd[r][c];
    if (q && q.p === pl) {
      st.sel = [r, c];
      st.selLast = [r, c];
      const all = this.legalMoves(st, pl)
        .filter(m => m[0] === r && m[1] === c);
      st.legalAll = all;
      st.legal = all.filter(m => !this.ruleViolation(st, pl, m)
        && !BG.repViolation(st, pl, m, this.apply.bind(this)));
      if (!st.legal.length && all.length)
        BG.bubble('犯规: 该子所有着法均属长将/长捉/重复局面, 请换子');
    } else { st.sel = null; st.legal = null; }
    return null;
  },
  pxAt(st, mv, pl) {
    const cs = BG.cs, ox = 30, oy = 30, G = BG.games.xiangqi;
    const q = st.bd[mv[0]][mv[1]];         // 走子前: 子在起点
    if (!q) return null;
    const edge = q.p === 1 ? '#a03020' : '#2b2b2b';
    return {
      dur: 100,                            // 动画 0.1 秒
      from: [ox + mv[1] * cs, oy + mv[0] * cs],
      to: [ox + mv[3] * cs, oy + mv[2] * cs],
      draw: (ctx, x, y) => {
        ctx.beginPath();
        ctx.arc(x, y, cs * 0.44, 0, 7);
        ctx.fillStyle = q.p === 1 ? '#f7ecd4' : '#e6c795';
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
        ctx.fillText(G.CHAR[q.p][q.t], x, y + 1);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.lineWidth = 1;
      }
    };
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
      const edge = q.p === 1 ? '#a03020' : '#2b2b2b';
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
    if (st.last) {                          // 上一步: 终点银边+起点白点
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(ox + st.last.from[1] * cs, oy + st.last.from[0] * cs,
        cs * 0.13, 0, 7);
      ctx.fill();
      ctx.strokeStyle = '#c9cdd6';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ox + st.last.to[1] * cs, oy + st.last.to[0] * cs,
        cs * 0.4, 0, 7);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    if (st.checkInfo) {                     // 将军: 王+所有将军子描红边
      ctx.strokeStyle = '#e6392e';
      ctx.lineWidth = 3;
      for (const p of [st.checkInfo.king, ...st.checkInfo.attackers]) {
        ctx.beginPath();
        ctx.arc(ox + p[1] * cs, oy + p[0] * cs, cs * 0.5, 0, 7);
        ctx.stroke();
      }
      ctx.lineWidth = 1;
    }
    if (st.sel) {
      ctx.strokeStyle = '#20c040';
      ctx.lineWidth = 3;
      ctx.strokeRect(ox + st.sel[1] * cs - cs * 0.46, oy + st.sel[0] * cs - cs * 0.46, cs * 0.92, cs * 0.92);
      ctx.fillStyle = 'rgba(32,192,64,0.25)';
      for (const m of st.legal || []) {
        const cap = st.bd[m[2]][m[3]];
        if (cap) {                            // 可吃: 红框
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = '#e6392e';
          ctx.strokeRect(ox + m[3] * cs - cs * 0.46,
            oy + m[2] * cs - cs * 0.46, cs * 0.92, cs * 0.92);
          ctx.lineWidth = 1;
        } else {                              // 空位: 白点绿圈
          ctx.beginPath();
          ctx.arc(ox + m[3] * cs, oy + m[2] * cs, cs * 0.18, 0, 7);
          ctx.fillStyle = 'rgba(240,255,240,0.9)';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#20a040';
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      }
      ctx.lineWidth = 1;
    }
  }
};

/* ---- AI(极小极大+alpha-beta, 吃子优先排序, 限时保底) ---- */
/* ---- 象棋 AI(照抄参考引擎架构: 迭代加深 negamax+静态搜+杀手/历史排序+PST, 自有变量) ---- */
BG.games.xiangqi.aiMove = function (st, pl, diff) {
  const G = BG.games.xiangqi, T0 = Date.now();
  /* 难度配置(照抄参考 ut 表): { maxDepth, timeoutMs, missRate } */
  const CFG = { newbie: { d: 1, t: 80, m: 0.55 },
    easy: { d: 2, t: 150, m: 0 }, normal: { d: 4, t: 400, m: 0 },
    hard: { d: 8, t: 1000, m: 0 } };
  const cfg = CFG[diff] || CFG.normal;
  const legal = G.legalMoves(st, pl);
  if (!legal.length) return null;
  {   // 长将/长捉犯规滤着(与玩家同源); 若全部犯规则放行, 避免无着可走
    const ok = legal.filter(m => !G.ruleViolation(st, pl, m)
      && !BG.repViolation(st, pl, m, G.apply.bind(G)));
    if (ok.length) legal.splice(0, legal.length, ...ok);
  }
  if (cfg.m > 0 && Math.random() < cfg.m)          // missRate: 随手一手
    return legal[Math.floor(Math.random() * legal.length)];
  const bd = st.bd.map(row => row.slice());        // 克隆盘搜索
  /* 子力与位置分(参考同源数值) */
  const BASE = { K: 10000, A: 200, E: 200, H: 400, R: 900, C: 450, P: 100 };
  const posBonus = (q, r, c) => {
    if (q.t === 'P') {
      const adv = q.p === 1 ? (4 - r) : (r - 5);   // 过河越深越好
      return (adv > 0 ? 30 + adv * 20 : -10)
        + (c >= 3 && c <= 5 ? 10 : 0);
    }
    if (q.t === 'H' || q.t === 'C')
      return 20 - Math.abs(c - 4) * 4 - Math.abs(r - 4.5) * 3;
    if (q.t === 'R') return 10 - Math.abs(c - 4) * 3;
    return 0;
  };
  const evalBd = () => {
    let v = 0;
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const q = bd[r][c];
      if (!q) continue;
      const s = BASE[q.t] + posBonus(q, r, c);
      v += q.p === pl ? s : -s;
    }
    return v;
  };
  const inCheck = side => G.inCheck({ bd }, side);
  /* 生成 side 的伪合法着(吃王即终局由评分处理) */
  const genSide = side => {
    const out = [];
    for (let r = 0; r < 10; r++) for (let c = 0; c < 9; c++) {
      const q = bd[r][c];
      if (q && q.p === side)
        for (const t of G.genPiece({ bd }, r, c)) out.push([r, c, t[0], t[1]]);
    }
    return out;
  };
  const capVal = m => bd[m[2]][m[3]] ? BASE[bd[m[2]][m[3]].t] : 0;
  const sortMoves = (ms, depth, hist, killers) => {
    const key = m => {
      const k = m.join(',');
      if (killers[depth]) {
        if (killers[depth][0] && killers[depth][0].join() === k) return 5e6;
        if (killers[depth][1] && killers[depth][1].join() === k) return 4e6;
      }
      return capVal(m) * 100 - (bd[m[0]][m[1]]
        ? BASE[bd[m[0]][m[1]].t] / 10 : 0) + (hist[k] || 0);
    };
    ms.sort((a, b) => key(b) - key(a));
    return ms;
  };
  const doMv = m => {
    const q = bd[m[0]][m[1]], cap = bd[m[2]][m[3]];
    bd[m[2]][m[3]] = q; bd[m[0]][m[1]] = null;
    return cap;
  };
  const undoMv = (m, cap) => {
    bd[m[0]][m[1]] = bd[m[2]][m[3]];
    bd[m[2]][m[3]] = cap;
  };
  /* 静态搜: 只延伸吃子, 站稳分先 */
  const quiesce = (alpha, beta, side) => {
    const stand = side === pl ? evalBd() : -evalBd();
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    const caps = sortMoves(genSide(side).filter(m => bd[m[2]][m[3]]), 0, {}, []);
    for (const m of caps) {
      const cap = doMv(m);
      const v = -quiesce(-beta, -alpha, 3 - side);
      undoMv(m, cap);
      if (v >= beta) return beta;
      if (v > alpha) alpha = v;
    }
    return alpha;
  };
  const killers = [], hist = {};
  const negamax = (depth, alpha, beta, side, ply) => {
    if (Date.now() - T0 > cfg.t) throw 'TIME';
    if (!bd.some(row => row.some(q => q && q.t === 'K' && q.p === side)))
      return -100000 + ply;                       // 被吃王
    if (depth === 0) return quiesce(alpha, beta, side);
    const ms = sortMoves(genSide(side), ply, hist, killers);
    let best = -Infinity;
    for (const m of ms) {
      const cap = doMv(m);
      const v = -negamax(depth - 1, -beta, -alpha, 3 - side, ply + 1);
      undoMv(m, cap);
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) {                        // 截断: 记杀手/历史
        if (!cap) {
          killers[ply] = killers[ply] || [null, null];
          if (!killers[ply][0] || killers[ply][0].join() !== m.join()) {
            killers[ply][1] = killers[ply][0]; killers[ply][0] = m;
          }
          const k = m.join(',');
          hist[k] = (hist[k] || 0) + depth * depth;
        }
        break;
      }
    }
    return best;
  };
  /* 迭代加深: 逐层搜, 超时保留上一完整层最优 */
  let bestMv = legal[0];
  sortMoves(legal, 0, hist, killers);
  try {
    for (let d = 1; d <= cfg.d; d++) {
      let alpha = -Infinity, bestThis = null;
      for (const m of legal) {
        const cap = doMv(m);
        const v = -negamax(d - 1, -Infinity, -alpha, 3 - pl, 1);
        undoMv(m, cap);
        if (v > alpha) { alpha = v; bestThis = m; }
      }
      if (bestThis) bestMv = bestThis;            // 该层完整才算数
      /* 上层最优排前, 加速下层 */
      legal.sort((a, b) => (a === bestMv ? -1 : 0) - (b === bestMv ? -1 : 0));
    }
  } catch (e) { if (e !== 'TIME') throw e; }      // 超时: 用上一完整层
  return bestMv;
};

/* ================= 国际象棋 (2 人 + AI) ================= */
BG.games.chess = {
  name: '国际象棋', icon: 'K', min: 2, max: 2,
  winColor(pl) { return pl === 1 ? '#ffffff' : '#c9d4dc'; },
  diffs: [['lv1', '1级'], ['lv2', '2级'], ['lv3', '3级'], ['lv4', '4级'],
    ['lv5', '5级']],
  gridUnits() { return { w: 8 + 1.7, h: 8 + 1.7 }; },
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
      if (!st._noCastle && st.cast && st.cast[p].K && !st.bd[row][5] && !st.bd[row][6]
        && st.bd[row][7] && st.bd[row][7].t === 'R' && st.bd[row][7].p === p
        && !this.attacked(st, p, row, 4) && !this.attacked(st, p, row, 5)
        && !this.attacked(st, p, row, 6)) out.push([row, 6, 'c']);
      if (!st._noCastle && st.cast && st.cast[p].Q && !st.bd[row][3] && !st.bd[row][2]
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
    const probe = st._noCastle ? st
      : Object.assign({}, st, { _noCastle: true });   // 断易位互递归
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = st.bd[r][c];
      if (!q || q.p === pl) continue;
      for (const m of this.genPiece(probe, r, c)) {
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
    st.last = { from: [mv[0], mv[1]], to: [mv[2], mv[3]] };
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
    st.checkInfo = this.inCheck(st, 3 - pl)
      ? this.checkInfo(st, 3 - pl) : null;
    BG.repBump(st, 3 - pl);              // 重复局面计数(键含行棋方/易位权/过路兵)
    return res;
  },
  /* 将军信息: 被将军方的王 + 所有正在将军的子(描红边用) */
  checkInfo(st, side) {
    let kr = -1, kc = -1;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = st.bd[r][c];
      if (q && q.t === 'K' && q.p === side) { kr = r; kc = c; }
    }
    if (kr < 0) return null;
    const attackers = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = st.bd[r][c];
      if (!q || q.p === side) continue;
      for (const m of this.genPiece(st, r, c))
        if (m[0] === kr && m[1] === kc) { attackers.push([r, c]); break; }
    }
    return attackers.length ? { king: [kr, kc], attackers } : null;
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
      if (st.legalAll) {                 // 命中原始着但被犯规过滤 → 气泡提示
        for (const m of st.legalAll) {
          if (m[2] === r && m[3] === c) {
            BG.bubble('重复局面犯规: 此着将造成第5次相同局面');
            return null;
          }
        }
      }
    }
    const q = st.bd[r] && st.bd[r][c];
    if (q && q.p === pl) {
      st.sel = [r, c];
      st.selLast = [r, c];
      const all = this.legalMoves(st, pl)
        .filter(m => m[0] === r && m[1] === c);
      st.legalAll = all;
      st.legal = all.filter(m =>
        !BG.repViolation(st, pl, m, this.apply.bind(this)));
      if (!st.legal.length && all.length)
        BG.bubble('犯规: 该子所有着法都会造成第5次相同局面, 请换子');
    } else { st.sel = null; st.legal = null; }
    return null;
  },
  pxAt(st, mv, pl) {
    const cs = BG.cs, ox = 30, oy = 30;
    const q = st.bd[mv[0]][mv[1]];         // 走子前: 子在起点
    if (!q) return null;
    const ch = q.p === 1 ? this.GLYPH[q.t]
      : String.fromCharCode(this.GLYPH[q.t].charCodeAt(0) + 6);
    return {
      dur: 100,                            // 动画 0.1 秒
      from: [ox + mv[1] * cs + cs / 2, oy + mv[0] * cs + cs / 2],
      to: [ox + mv[3] * cs + cs / 2, oy + mv[2] * cs + cs / 2],
      draw: (ctx, x, y) => {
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
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeText(ch, x, y + 1);
        ctx.fillText(ch, x, y + 1);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.lineWidth = 1;
      }
    };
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
    if (st.last) {                          // 上一步: 终点银边+起点白点
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(ox + st.last.from[1] * cs + cs / 2,
        oy + st.last.from[0] * cs + cs / 2, cs * 0.13, 0, 7);
      ctx.fill();
      ctx.strokeStyle = '#c9cdd6';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ox + st.last.to[1] * cs + cs / 2,
        oy + st.last.to[0] * cs + cs / 2, cs * 0.4, 0, 7);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    if (st.checkInfo) {                     // 将军: 王+所有将军子描红边
      ctx.strokeStyle = '#e6392e';
      ctx.lineWidth = 3;
      for (const p of [st.checkInfo.king, ...st.checkInfo.attackers]) {
        ctx.beginPath();
        ctx.arc(ox + p[1] * cs + cs / 2, oy + p[0] * cs + cs / 2,
          cs * 0.48, 0, 7);
        ctx.stroke();
      }
      ctx.lineWidth = 1;
    }
    if (st.sel) {
      ctx.strokeStyle = '#20c040';
      ctx.lineWidth = 3;
      ctx.strokeRect(ox + st.sel[1] * cs + 2, oy + st.sel[0] * cs + 2, cs - 4, cs - 4);
      ctx.fillStyle = 'rgba(32,192,64,0.3)';
      for (const m of st.legal || []) {
        const cap = st.bd[m[2]][m[3]];
        if (cap) {                            // 可吃: 红框
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = '#e6392e';
          ctx.strokeRect(ox + m[3] * cs + 2, oy + m[2] * cs + 2,
            cs - 4, cs - 4);
          ctx.lineWidth = 1;
        } else {                              // 空位: 白点绿圈
          ctx.beginPath();
          ctx.arc(ox + m[3] * cs + cs / 2, oy + m[2] * cs + cs / 2,
            cs * 0.18, 0, 7);
          ctx.fillStyle = 'rgba(240,255,240,0.9)';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#20a040';
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      }
      ctx.lineWidth = 1;
    }
  }
};

/* ---- AI(极小极大+alpha-beta, 子力+位置分, 吃子优先, 限时保底) ---- */
/* ---- 国象 AI(照抄参考架构: 迭代加深 negamax+静态搜+杀手/历史+MVV 排序, 自有变量) ---- */
BG.games.chess.aiMove = function (st, pl, diff) {
  const G = BG.games.chess, T0 = Date.now();
  /* 难度配置(照抄参考 chessAI.worker):
     { jceLevel, timeoutMs, missRate }, 1~5 级 */
  const CFG = { lv1: { d: 1, t: 120, m: 0.45 },
    lv2: { d: 2, t: 250, m: 0 }, lv3: { d: 3, t: 600, m: 0 },
    lv4: { d: 4, t: 1000, m: 0 }, lv5: { d: 4, t: 1000, m: 0 } };
  const cfg = CFG[diff] || CFG.lv3;
  const legal = G.legalMoves(st, pl);
  if (!legal.length) return null;
  {   // 重复局面滤着(第5次相同局面禁着); 全部犯规则放行避免无着
    const ok = legal.filter(m =>
      !BG.repViolation(st, pl, m, G.apply.bind(G)));
    if (ok.length) legal.splice(0, legal.length, ...ok);
  }
  if (cfg.m > 0 && Math.random() < cfg.m)          // missRate: 随手一手
    return legal[Math.floor(Math.random() * legal.length)];
  const bd = st.bd.map(row => row.slice());        // 克隆盘搜索
  let cast = JSON.parse(JSON.stringify(st.cast ||
    { 1: { K: false, Q: false }, 2: { K: false, Q: false } }));
  let ep = st.ep ? st.ep.slice() : null;
  const VAL = G.VAL, PST = G.PST;
  const evalBd = () => {
    let v = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = bd[r][c];
      if (!q) continue;
      const tbl = PST[q.t];
      const s = VAL[q.t] + (tbl ? tbl[q.p === 1 ? r : 7 - r] : 0);
      v += q.p === pl ? s : -s;
    }
    return v;
  };
  const genSide = side => {
    const out = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const q = bd[r][c];
      if (q && q.p === side)
        for (const t of G.genPiece({ bd, cast, ep }, r, c))
          out.push([r, c, t[0], t[1], t[2] || null]);
    }
    return out;
  };
  const capVal = m => bd[m[2]][m[3]] ? VAL[bd[m[2]][m[3]].t]
    : (m[4] === 'e' ? VAL.P : 0);
  const sortMoves = (ms, ply, hist, killers) => {
    const key = m => {
      const k = m.join(',');
      if (killers[ply]) {
        if (killers[ply][0] && killers[ply][0].join() === k) return 5e6;
        if (killers[ply][1] && killers[ply][1].join() === k) return 4e6;
      }
      return capVal(m) * 100 - (bd[m[0]][m[1]]
        ? VAL[bd[m[0]][m[1]].t] / 10 : 0) + (hist[k] || 0);
    };
    ms.sort((a, b) => key(b) - key(a));
    return ms;
  };
  const doMv = m => {
    const q = bd[m[0]][m[1]];
    if (!q) return null;                       // 防御: 空起点跳过
    let cap = bd[m[2]][m[3]], capSq = [m[2], m[3]];
    const prevEp = ep;
    if (m[4] === 'e') {                          // 吃过路兵
      const mr = (m[0] + m[2]) / 2;
      cap = bd[mr][m[3]]; capSq = [mr, m[3]];
      bd[mr][m[3]] = null;
    }
    bd[m[2]][m[3]] = m[4] === 'p' ? { t: 'Q', p: q.p } : q;
    bd[m[0]][m[1]] = null;
    let rookFrom = null, rookTo = null;
    if (m[4] === 'c') {                          // 王车易位: 挪车
      if (m[3] === 6) { rookFrom = [m[0], 7]; rookTo = [m[0], 5]; }
      else { rookFrom = [m[0], 0]; rookTo = [m[0], 3]; }
      bd[rookTo[0]][rookTo[1]] = bd[rookFrom[0]][rookFrom[1]];
      bd[rookFrom[0]][rookFrom[1]] = null;
    }
    ep = (q.t === 'P' && Math.abs(m[2] - m[0]) === 2)
      ? [(m[0] + m[2]) / 2, m[1]] : null;        // 双步设过路兵
    return { q, cap, capSq, rookFrom, rookTo, prevEp };
  };
  const undoMv = (m, u) => {
    ep = u.prevEp;
    if (u.rookFrom) {
      bd[u.rookFrom[0]][u.rookFrom[1]] = bd[u.rookTo[0]][u.rookTo[1]];
      bd[u.rookTo[0]][u.rookTo[1]] = null;
    }
    bd[m[0]][m[1]] = u.q;
    bd[u.capSq[0]][u.capSq[1]] = u.cap;
    if (u.capSq[0] !== m[2] || u.capSq[1] !== m[3])
      bd[m[2]][m[3]] = null;                     // 过路兵: 终点需清空
  };
  /* 静态搜(qMax 4): 站稳分 + 只延伸吃子 */
  const quiesce = (alpha, beta, side, qd) => {
    const stand = side === pl ? evalBd() : -evalBd();
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    if (qd <= 0) return alpha;
    const caps = genSide(side)
      .filter(m => bd[m[2]][m[3]] || m[4] === 'e');
    caps.sort((a, b) => capVal(b) - capVal(a));
    for (const m of caps) {
      const u = doMv(m);
      if (!u) continue;
      const v = -quiesce(-beta, -alpha, 3 - side, qd - 1);
      undoMv(m, u);
      if (v >= beta) return beta;
      if (v > alpha) alpha = v;
    }
    return alpha;
  };
  const killers = [], hist = {};
  const negamax = (depth, alpha, beta, side, ply) => {
    if (Date.now() - T0 > cfg.t) throw 'TIME';
    if (!bd.some(row => row.some(q => q && q.t === 'K' && q.p === side)))
      return -100000 + ply;                      // 被吃王
    if (depth === 0) return quiesce(alpha, beta, side, 4);
    const ms = sortMoves(genSide(side), ply, hist, killers);
    let best = -Infinity;
    for (const m of ms) {
      const u = doMv(m);
      if (!u) continue;
      const v = -negamax(depth - 1, -beta, -alpha, 3 - side, ply + 1);
      undoMv(m, u);
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) {                       // 截断: 记杀手/历史
        if (!u.cap) {
          killers[ply] = killers[ply] || [null, null];
          if (!killers[ply][0] || killers[ply][0].join() !== m.join()) {
            killers[ply][1] = killers[ply][0]; killers[ply][0] = m;
          }
          const k = m.join(',');
          hist[k] = (hist[k] || 0) + depth * depth;
        }
        break;
      }
    }
    return best;
  };
  /* 迭代加深: 逐层搜, 超时保留上一完整层最优 */
  let bestMv = legal[0];
  sortMoves(legal, 0, hist, killers);
  try {
    for (let d = 1; d <= cfg.d; d++) {
      let alpha = -Infinity, bestThis = null;
      for (const m of legal) {
        const u = doMv(m);
        if (!u) continue;
        const v = -negamax(d - 1, -Infinity, -alpha, 3 - pl, 1);
        undoMv(m, u);
        if (v > alpha) { alpha = v; bestThis = m; }
      }
      if (bestThis) bestMv = bestThis;           // 该层完整才算数
      legal.sort((a, b) =>
        (a === bestMv ? -1 : 0) - (b === bestMv ? -1 : 0));
    }
  } catch (e) { if (e !== 'TIME') throw e; }     // 超时: 用上一完整层
  return bestMv;
};

/* ================= 围棋 (2 人 + AI, 9 路) ================= */
BG.games.go = {
  name: '围棋', icon: '⊙', min: 2, max: 2, passBtn: true, repEnabled: true,
  winColor(pl) { return pl === 1 ? '#c9d4dc' : '#ffffff'; },
  N: 9, KOMI: 6.5, sizes: [9, 13, 19],
  /* 难度×棋盘参数表: [fieldOfView 候选视野, timeBudgetMs 时限, maxSims
   * 模拟上限] —— 档位名中文, "约n级"只进悬浮提示 */
  DIFFT: {
    easy:   { 9: [5, 800, 1200], 13: [5, 1500, 1500], 19: [5, 3000, 2000] },
    medium: { 9: [10, 4500, 20000], 13: [14, 7000, 10000],
      19: [20, 10000, 6000] },
    hard:   { 9: [18, 7000, 40000], 13: [32, 11000, 20000],
      19: [50, 15000, 12000] },
    expert: { 9: [30, 7000, 40000], 13: [48, 11000, 20000],
      19: [120, 15000, 12000] },
    master: { 9: [0, 7000, 40000], 13: [0, 11000, 20000],
      19: [0, 15000, 12000] },
  },
  diffs(size) {
    return [['easy', '新手', '约23级'], ['medium', '入门', '约18级'],
      ['hard', '进阶', '约13级'], ['expert', '中级', '约8级'],
      ['master', '高手', '业余初段']];
  },
  gridUnits(o) {
    const n = (o && o.size) || 9;
    return { w: n + 1.2, h: n + 1.6 };
  },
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
      if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;   // 按盘长判界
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
    for (let r = 0; r < st.n; r++) for (let c = 0; c < st.n; c++) {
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
    st.last = [mv[0], mv[1]];            // 落子红点标记用
    return {};
  },
  pxAt(st, mv, pl) {
    return null;                         // 落子即现, 不做淡入动画
  },
  click(s, pl, x, y) {
    const N = s.state.n;
    const r = Math.max(0, Math.min(N - 1, Math.round((y - 20) / BG.cs)));
    const c = Math.max(0, Math.min(N - 1, Math.round((x - 20) / BG.cs)));
    if (!this.tryPlace(s.state.bd, pl, r, c, s.state.ko)) return null;
    return [r, c];
  },
  /* 星位按尺寸计算: 小盘(9)边距 2, 大盘(≥13)边距 3;
   * 奇数盘加天元, ≥13 再加 4 个边星 —— 硬编码 [2,2] 组只对 9×9 正确 */
  starPoints(n) {
    const e = n >= 13 ? 3 : 2;
    const m = (n - 1) / 2;
    const pts = [[e, e], [e, n - 1 - e], [n - 1 - e, e], [n - 1 - e, n - 1 - e]];
    if (n % 2 === 1) {                  // 奇数盘才有天元/边星(中点为整格)
      pts.push([m, m]);                              // 天元
      if (n >= 13)
        pts.push([e, m], [n - 1 - e, m], [m, e], [m, n - 1 - e]);
    }
    return pts;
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
      ctx.moveTo(ox, oy + cs * i); ctx.lineTo(ox, oy + cs * (n - 1));
      ctx.moveTo(ox, oy + cs * i); ctx.lineTo(ox + cs * (n - 1), oy + cs * i);
      ctx.stroke();
    }
    ctx.fillStyle = '#5a3a1a';
    for (const [r, c] of this.starPoints(n)) {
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
    if (st.last) {                       // 新落子: 红点标记
      ctx.fillStyle = '#e6392e';
      ctx.beginPath();
      ctx.arc(ox + cs * st.last[1], oy + cs * st.last[0], 4, 0, 7);
      ctx.fill();
    }
    ctx.fillStyle = '#333';
    ctx.font = '13px Consolas';
    ctx.fillText('黑 提' + s.state.caps[1], ox, n * cs + 34);
    ctx.fillText('白 提' + s.state.caps[2] + ' · 贴目' + this.KOMI, ox + 90,
      n * cs + 34);
    ctx.fillText('双停(连续虚着)即终局数子', ox + 220, n * cs + 34);
  },
  /* ---- AI(参考围棋引擎决策管线同逻辑, 自有命名) ----
   * 合法点(避自眼) → 策略分+虚着分 → softmax 概率 → fieldOfView
   * 随机视野限制(部分洗牌取前 fov 个) → 限制集内取最优;
   * 策略分为确定性启发(参考引擎此处为神经网络 logits, 权重不可复制);
   * 全程局面种子伪随机 —— 同局面必同应答 */
  nbrsOf(idx, n) {
    const c = idx % n, r = (idx / n) | 0, out = [];
    if (c > 0) out.push(idx - 1);
    if (c < n - 1) out.push(idx + 1);
    if (r > 0) out.push(idx - n);
    if (r < n - 1) out.push(idx + n);
    return out;
  },
  libsOfFlat(bd, idx, n) {
    const color = bd[idx], seenG = {}, seenL = {}, stack = [idx];
    let libs = 0;
    seenG[idx] = true;
    while (stack.length) {
      const cur = stack.pop();
      for (const nb of this.nbrsOf(cur, n)) {
        if (bd[nb] === 0) {
          if (!seenL[nb]) { seenL[nb] = true; libs++; }
        } else if (bd[nb] === color && !seenG[nb]) {
          seenG[nb] = true; stack.push(nb);
        }
      }
    }
    return libs;
  },
  canPlaceFlat(bd, idx, toMove, koIdx, n) {
    if (bd[idx] !== 0 || idx === koIdx) return false;
    const foe = 3 - toMove;
    let hasEmpty = false, capsFoe = false, joinsOwn = false;
    for (const nb of this.nbrsOf(idx, n)) {
      if (bd[nb] === 0) hasEmpty = true;
      else if (bd[nb] === foe && this.libsOfFlat(bd, nb, n) === 1) capsFoe = true;
      else if (bd[nb] === toMove && this.libsOfFlat(bd, nb, n) > 1) joinsOwn = true;
    }
    return hasEmpty || capsFoe || joinsOwn;
  },
  ownEyeFlat(bd, idx, toMove, n) {
    for (const nb of this.nbrsOf(idx, n))
      if (bd[nb] !== toMove) return false;
    return true;
  },
  _seedOf(bd, pl, n) {
    let h = 5381;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
      h = ((h << 5) + h + bd[r][c] * 7 + pl) | 0;
    return h >>> 0;
  },
  _rand: 0,
  _rnd() {
    let t = this._rand += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  },
  _areaLead(bd, pl, n) {
    let mine = 0, foe = 0;
    const seen = {};
    for (let i = 0; i < n * n; i++) {
      const r = (i / n) | 0, c = i % n;
      if (bd[r][c] === 1) mine++;
      else if (bd[r][c] === 2) foe++;
      else if (!seen[i]) {
        const stack = [i], reg = [i];
        seen[i] = true;
        let touch = 0;
        while (stack.length) {
          const cur = stack.pop();
          for (const nb of this.nbrsOf(cur, n)) {
            const q = bd[(nb / n) | 0][nb % n];
            if (q === 0) {
              if (!seen[nb]) { seen[nb] = true; stack.push(nb); reg.push(nb); }
            } else touch |= q;
          }
        }
        if (touch === 1) mine += reg.length;
        else if (touch === 2) foe += reg.length;
      }
    }
    return (pl === 1 ? mine - foe : foe - mine) - this.KOMI;
  },
  _playout(bd0, cur, n) {
    let bd = bd0, passes = 0, ko = null;
    const cap = n * n * 2;
    for (let mv = 0; mv < cap && passes < 2; mv++) {
      let placed = null, tries = 0;
      while (tries < 4 && passes === 0) {
        const r = Math.floor(this._rnd() * n), c = Math.floor(this._rnd() * n);
        const t = this.tryPlace(bd, cur, r, c, ko);
        if (t) {
          if (t.caps.length) { placed = t; break; }   // 采样内优先提子
          if (!placed) placed = t;
        }
        tries++;
      }
      if (!placed) { passes++; cur = 3 - cur; continue; }
      bd = placed.bd; ko = placed.ko; passes = 0; cur = 3 - cur;
    }
    let b = 0, w = 0;
    const seen = {};
    for (let i = 0; i < n * n; i++) {
      const r = (i / n) | 0, c = i % n;
      if (bd[r][c] === 1) b++;
      else if (bd[r][c] === 2) w++;
      else if (!seen[i]) {
        const stack = [i], reg = [i];
        seen[i] = true;
        let touch = 0;
        while (stack.length) {
          const curI = stack.pop();
          for (const nb of this.nbrsOf(curI, n)) {
            const q = bd[(nb / n) | 0][nb % n];
            if (q === 0) {
              if (!seen[nb]) { seen[nb] = true; stack.push(nb); reg.push(nb); }
            } else touch |= q;
          }
        }
        if (touch === 1) b += reg.length;
        else if (touch === 2) w += reg.length;
      }
    }
    return (b - w - this.KOMI) > 0 ? 1 : 2;
  },
  aiMove(st, pl, diff) {
    const G = this, n = st.n;
    const P = (this.DIFFT[diff] && this.DIFFT[diff][n]) || [0, 1000, 2000];
    const fov = P[0], tMs = P[1], maxSims = P[2];
    this._rand = this._seedOf(st.bd, pl, n);   // 局面种子 → 确定性
    const bd = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) bd.push(st.bd[r][c]);
    const koIdx = st.ko ? st.ko[0] * n + st.ko[1] : -1;
    const opp = 3 - pl;
    const cand = [];
    for (let idx = 0; idx < n * n; idx++) {
      if (!G.canPlaceFlat(bd, idx, pl, koIdx, n)) continue;
      if (G.ownEyeFlat(bd, idx, pl, n)) continue;
      cand.push(idx);
    }
    if (st.passes >= 1 && G._areaLead(bd, pl, n) > 0) return 'pass';
    if (!cand.length) return 'pass';
    const logits = cand.map(idx => {
      const r = (idx / n) | 0, c = idx % n;
      const t = G.tryPlace(st.bd, pl, r, c, st.ko);
      let lg = 0;
      if (t) {
        if (t.caps.length) lg += 40 + 20 * t.caps.length;
        const g = G.group(t.bd, r, c);
        if (g.libs.length === 1) lg -= 30;
        else if (g.libs.length === 2) lg -= 6;
        for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const rr = r + d[0], cc = c + d[1];
          if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
          if (st.bd[rr][cc] === opp) {
            const ge = G.group(st.bd, rr, cc);
            if (ge.libs.length === 1) lg += 24;
            else if (ge.libs.length === 2) lg += 8;
          }
        }
      }
      return lg;
    });
    const passLg = -8;
    const all = logits.concat([passLg]);
    const mx = Math.max.apply(null, all);
    let sum = 0;
    const soft = all.map(v => { const e = Math.exp(v - mx); sum += e; return e; });
    // fieldOfView: 先验分排序 → 窗口内随机取样 fov 个
    // (等价参考在引擎排序候选上限视野; 保证强候选大概率入池)
    let pool = cand.map((idx, i) => ({ idx, lg: logits[i] }))
      .sort((a, b) => b.lg - a.lg).map(r => r.idx);
    if (fov > 0 && fov < pool.length) {
      pool = pool.slice(0, Math.min(pool.length,
        Math.max(fov * 4, fov + 12)));
      for (let w = 0; w < fov; w++) {
        const S = w + Math.floor(this._rnd() * (pool.length - w));
        const x = pool[w]; pool[w] = pool[S]; pool[S] = x;
      }
      pool = pool.slice(0, fov);
    }
    /* 重复局面禁着: 同形第 5 次的点不选 */
    pool = pool.filter(idx => !BG.repViolation(st, pl,
      [(idx / n) | 0, idx % n], G.apply.bind(G)));
    if (!pool.length) return 'pass';
    const T0 = Date.now();
    let sims = 0, bestIdx = null, bestW = -1;
    for (const idx of pool) {
      const r = (idx / n) | 0, c = idx % n;
      const t0 = G.tryPlace(st.bd, pl, r, c, st.ko);
      if (!t0) continue;
      let w = 0, tot = 0;
      while (tot < 6 && sims < maxSims && Date.now() - T0 < tMs) {
        if (G._playout(t0.bd, opp, n) === pl) w++;
        tot++; sims++;
      }
      if (!tot) continue;
      const pr = soft[cand.indexOf(idx)] / sum;      // 先验微调(平分破缺)
      let wr = w / tot + pr * 0.01;
      if (t0.caps.length) wr += 0.5;                 // 能提必提(优先提子)
      if (wr > bestW) { bestW = wr; bestIdx = idx; }
      if (sims >= maxSims || Date.now() - T0 >= tMs) break;
    }
    if (bestIdx == null) return 'pass';
    return [(bestIdx / n) | 0, bestIdx % n];
  }
};

/* ================= 跳棋 (2/3/4/6 人 + AI) ================= */
BG.games.checkers = {
  name: '跳棋', icon: '⬡', min: 2, max: 6, repEnabled: true,
  winColor(pl) { return (this.PC6 && this.PC6[pl - 1]) || '#ffd37a'; },
  counts: [2, 3, 4, 6],                 // 5 人营位不对称, 不支持
  gridUnits() { return { w: 13 + 1.7, h: 17 * 0.86 + 2 }; },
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
  SEATS: { 2: [3, 0], 3: [0, 2, 4], 4: [0, 1, 3, 4], 6: [0, 1, 2, 3, 4, 5] },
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
  /* 连跳航点: BFS 还原 from->to 的逐跳路径(邻步返回两点) */
  hopPath(st, pl, from, to) {
    const occ = this.occ(st);
    const prev = {};
    prev[from[0] + ',' + from[1]] = null;
    const q = [from.slice()];
    while (q.length) {
      const cur = q.shift();
      if (cur[0] === to[0] && cur[1] === to[1]) break;
      for (const d of this.DIRS) {
        const mid = [cur[0] + d[0], cur[1] + d[1]];
        const land = [cur[0] + 2 * d[0], cur[1] + 2 * d[1]];
        const mk = mid[0] + ',' + mid[1], lk = land[0] + ',' + land[1];
        if (!this.cells()[mk] || !occ[mk]) continue;
        if (!this.cells()[lk] || occ[lk] || lk in prev) continue;
        prev[lk] = cur.join(',');
        q.push(land);
      }
    }
    const path = [];
    let k = to[0] + ',' + to[1];
    while (k) {
      path.unshift(k.split(',').map(Number));
      const p = prev[k];
      k = p === undefined ? null : p;
    }
    return path.length > 1 ? path : [from.slice(), to.slice()];
  },
  /* 可达点(照说明): 邻步一步 + 同一直线隔一子跳(跳板不限色),
     连跳直至无可跳; 循环路径中任意已达点均可停 */
  reach(st, pl, from) {
    const occ = this.occ(st), out = [];
    const okTo = t => !!(this.cells()[t[0] + ',' + t[1]]
      && !occ[t[0] + ',' + t[1]]);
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
        if (!this.cells()[mk] || !occ[mk]) continue;   // 跳板: 相邻有子
        if (!this.cells()[lk] || occ[lk] || seen[lk]) continue;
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
    st.last = { from: p.slice(), to: mv.to.slice() };   // 银边/白点标记用
    const camp = this.targetOf(st, pl);
    if (st.pieces[pl].every(q => this.inCamp(camp, q[0], q[1])))
      return { over: true, text: '全部入营, 玩家' + pl + ' 获胜!' };
    return {};
  },
  pxAt(st, mv, pl) {
    const G = BG.games.checkers, cs = BG.cs, ox = 30, oy = 26;
    const px = (q, r) => [ox + (q + r / 2 + 6) * cs,
      oy + (r + 8) * cs * 0.86];
    const path = G.hopPath(st, pl, mv.from, mv.to).map(p => px(p[0], p[1]));
    return {
      from: path[0],
      to: path[path.length - 1],
      path,                                  // 沿跳跃路径逐段飞
      draw: (ctx, x, y) => {
        ctx.beginPath();
        ctx.arc(x, y, cs * 0.34, 0, 7);
        ctx.fillStyle = G.PC6[(pl || 1) - 1];
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#10141c';
        ctx.stroke();
        ctx.lineWidth = 1;
      }
    };
  },
  click(s, pl, x, y) {
    const G = BG.games.checkers, st = s.state;
    const cs = BG.cs, ox = 30, oy = 26;
    const px = (q, r) => [ox + (q + r / 2 + 6) * cs, oy + (r + 8) * cs * 0.86];
    let hit = null, bd = cs * 0.7;           // 命中半径加大到 0.7 格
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
    /* 当前玩家(人)的棋子描浅环, 提示该点谁 */
    if (s.cur < s.seats.length && s.seats[s.cur].kind === 'H') {
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 1.5;
      for (const p of st.pieces[s.cur + 1]) {
        const c = px(p[0], p[1]);
        ctx.beginPath();
        ctx.arc(c[0], c[1], cs * 0.42, 0, 7);
        ctx.stroke();
      }
      ctx.lineWidth = 1;
    }
    if (st.last) {                         // 上一步: 终点银边+起点白点
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(px(st.last.from[0], st.last.from[1])[0],
        px(st.last.from[0], st.last.from[1])[1], cs * 0.13, 0, 7);
      ctx.fill();
      const c2 = px(st.last.to[0], st.last.to[1]);
      ctx.strokeStyle = '#c9cdd6';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(c2[0], c2[1], cs * 0.4, 0, 7);
      ctx.stroke();
      ctx.lineWidth = 1;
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
  PC6: ['#d33', '#f80', '#2a7', '#36c', '#a3f', '#ec3'],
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
        /* 重复局面禁着: 同形第 5 次的步不选 */
        if (BG.repViolation(st, pl, { idx, to, from },
          G.apply.bind(G))) continue;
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
            + '跳棋(2~6人), 每席人/机可选, 有 AI 对战。',
        icon: 'icon.svg',
    },
    requires: [],
    patches: {
        /* 进入界面: 挂棋类入口按钮(仅主界面显示) */
        'game._bindUI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { BG.injectBtn(); } catch (e) { /* 装饰异常不影响游戏 */ }
            return r;
        } },
        /* 进入对战(部署/进行): 隐藏按钮 */
        'game._enterDeploy': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { BG.updateBtnVis(); } catch (e) { /* ignore */ }
            return r;
        } },
        'game.startAI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { BG.updateBtnVis(); } catch (e) { /* ignore */ }
            return r;
        } },
        /* 返回主界面: 恢复显示 */
        'game._backToMenu': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { BG.injectBtn(); } catch (e) { /* ignore */ }
            return r;
        } },
    },
});

})(typeof window !== 'undefined' ? window : global);
