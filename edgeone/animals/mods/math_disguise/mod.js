/* ===== 数学伪装模组 — 界面整体伪装成数学练习卷(纯视觉, 玩法零改动) =====
 * 自注册: <script src="mods/math_disguise/mod.js">(默认关闭, 管理器启用)
 * 附属: 标准海战(mode_default); 兼容但不依赖苍蝇系等其它模组。
 * 只做显示层包装, 不碰任何判定/回合/数据:
 *   1. 卷面: 练习卷抬头(无姓名学号栏); 标题字样(联机动物/标签页)替换;
 *   2. 模组图标条(#modsBar)/人数输入(#hsCount)/昵称房间输入框隐藏;
 *   3. 所有按钮无边框无文字, 居中一点(可按区域不变; 管理器面板不受影响);
 *   4. 大厅人数位放 b 拖动条(2~5), 主界面大坐标系画 y=√3x+b 并标注解析式;
 *   5. 棋盘: 地形格不显示, 每格虚线描边 + 网格线 + 中央平面直角坐标系;
 *   6. 圈/叉标记 -> 圆点(叉=靠下, 圈=靠上);
 *   7. 物体(含物体坞) -> 带阴影几何图形(适应尺寸): 猴=半圆挖方孔
 *      火=半椭圆 树=///斜线 章=正方形 鱿=折线连点; 未知物体透传原图。
 * 卸载/热应用: 核心第 9 步统一清 data-mod-ui 元素并还原改名。 */
(function (g) {
'use strict';

/* emoji 环 -> 数学符号(仅映射已知集合, 其余透传不影响亡语图环) */
const RING_MAP = {
    '\u2694\uFE0F': '\u2211',   // ⚔️ 当前操作者 -> ∑
    '\uD83D\uDCA3': '\u222B',   // 💣 可被攻击 -> ∫
    '\uD83D\uDC80': '\u03C0',   // 💀 出局 -> π
    '\uD83E\uDEB0': '\u03B4',   // 🪰 苍蝇 -> δ
};

let qN = 3 + Math.floor(Math.random() * 40);   // 题号(每次载入随机起步)
let BVAL = 2;   // y=√3x+b 的 b(拖动条控制)

g.ModEngine.registerMod('math_disguise', {
    meta: {
        name: '数学伪装',
        apiVersion: 2,
        icon: 'icon.png',   // 封面: 平面直角坐标系(xy 轴/原点/两轴单位刻度)
        defaultOn: false,
        desc: '界面整体伪装成数学练习卷(纯显示层, 玩法与判定零改动, 卸载零残留)。'
            + '功能: ① 主菜单大坐标系 + y=√3x+b 直线(b 拖动条, 对局中自动隐藏); '
            + '② 轮战人数 = b 向下取整(2~5 人); '
            + '③ 棋盘海陆格虚线边框, 陆地格中心+四角圆点、海洋无点, 每板中央坐标系; '
            + '④ 物体/物体坞/拖拽预览改带阴影几何图形: 猴=拱门 火=半椭圆 '
            + '树=5段斜线 章=方块 鱿=折线 苍蝇=圆圈; '
            + '⑤ 打击点黑色小点: 叉(命中)大且靠下, 圈(未中)小且靠上; '
            + '⑥ 所有按钮变圆点(可按区域不变, 管理器不受影响); '
            + '⑦ 交接页=全背景坐标系+(n,0)玩家点+y=ax²+bx+c 三滑条'
            + '(a=0,c=0,b=10 确认), 左上退出点; '
            + '⑧ 无动画(含亡语炮即时结算)/无 emoji 环/无文字提示。',
    },
    requires: ['mode_default'],

    patches: {
        /* ---- 卷面装配: 改名 + 抬头 + 样式 + 大坐标系(构造必经) ---- */
        'game._bindUI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try {
                disguiseUI();
                /* 亡语模组已装: _dsBlast 动画改即时结算(运行时条件接管) */
                const GP = g.Game && g.Game.prototype;
                const C2 = g.Core;
                if (GP && typeof GP._dsBlast === 'function' && C2
                    && C2.__patched && !C2.__patched.has('_dsBlast')) {
                    C2.__patched.add('_dsBlast');
                    GP._dsBlast = instantBlast;
                }
            } catch (e) { /* 装饰异常不影响游戏 */ }
            return r;
        } },

        /* ---- 状态栏 -> 习题化文案(信息原样, 仅加题号前缀) ---- */
        'game.setStatus': { wrap: prev => function (msg) {
            qN++;
            const r = prev.call(this, '【例' + qN + '】' + (msg || ''));
            try { syncBigCS(); } catch (e) {}
            return r;
        } },

        /* ---- emoji 环完全移除 ---- */
        'game._setRing': function () {},

        /* ---- 棋盘: 陆地格=虚线描边+中心/四角点, 海洋不画 ---- */
        'game._terrainCell': { wrap: prev => function (ctx, r, c) {
            try {
                const land = this.terrain && this.terrain[r]
                  && !!this.terrain[r][c];
                const cell = CELL0();
                const x = c * cell, y = r * cell;
                /* 虚线框: 海陆都画 */
                ctx.strokeStyle = '#dbe4ef';
                ctx.lineWidth = 1;
                ctx.setLineDash([3, 3]);
                ctx.strokeRect(x + 1.5, y + 1.5, cell - 3, cell - 3);
                ctx.setLineDash([]);
                if (!land) return;   // 海洋: 无点
                ctx.fillStyle = '#9fb2cc';
                ctx.beginPath();
                ctx.arc(x + cell / 2, y + cell / 2,
                  Math.max(1.5, cell * 0.06), 0, 7);
                ctx.fill();
                for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
                    ctx.beginPath();
                    ctx.arc(x + dx * cell, y + dy * cell,
                      Math.max(1.2, cell * 0.045), 0, 7);
                    ctx.fill();
                }
                return;
            } catch (e) { /* 绘制层异常退回原实现 */ }
            return prev.apply(this, arguments);
        } },

        /* ---- 圈/叉 -> 圆点(叉=靠下, 圈=靠上) ---- */
        'game._drawMarks': { wrap: prev => function (ctx, moves, skip) {
            try { dotMarks(ctx, moves, skip); return; }
            catch (e) { /* 演出层异常退回原实现 */ }
            return prev.apply(this, arguments);
        } },

        /* ---- 物体 -> 带阴影几何图形(棋盘; 未知物体透传原图) ---- */
        'game._drawObjImg': { wrap: prev => function (ctx, key, rot, mir,
            r0, c0, alpha) {
            try {
                if (geoBoard(ctx, key, rot, mir, r0, c0, alpha)) return;
            } catch (e) { /* 绘制层异常退回原图 */ }
            return prev.apply(this, arguments);
        } },

        /* ---- 物体坞: 完全接管(不显示真实图片, 全部几何形状) ---- */
        'game._drawDock': { wrap: prev => function () {
            try { dockGeo(this); return; }
            catch (e) { /* 绘制层异常退回原实现 */ }
            return prev.apply(this, arguments);
        } },

        /* ---- 拖拽幽灵缩略图 -> 几何形状(未知物体退回原图) ---- */
        'game._makeGhost': { wrap: prev => function (o) {
            try {
                this._removeGhost();
                const cells = (typeof transformCells === 'function')
                  ? transformCells(o.base, o.rot, o.mirror) : o.base;
                if (!cells || !cells.length)
                    return prev.apply(this, arguments);
                const cell = CELL0();
                const S = 3 * cell;
                const div = document.createElement('canvas');
                div.width = S; div.height = S;
                div.id = 'dragGhost';
                div.style.cssText = 'position:fixed;z-index:99;'
                  + 'pointer-events:none;opacity:0.85;'
                  + 'transform:translate(-50%,-50%);left:-999px;top:-999px;';
                const g2 = div.getContext('2d');
                const minc = Math.min(...cells.map(p => p[1]));
                const minr = Math.min(...cells.map(p => p[0]));
                const bw = (Math.max(...cells.map(p => p[1])) - minc + 1)
                  * cell;
                const bh = (Math.max(...cells.map(p => p[0])) - minr + 1)
                  * cell;
                const okShape = shapeAt(g2, o.key, cells,
                  (S - bw) / 2, (S - bh) / 2, cell);
                if (!okShape) {   // 未知物体: 退回原实现画真实图片
                    div.remove();
                    return prev.apply(this, arguments);
                }
                document.body.appendChild(div);
                this._ghostEl = div;
                return;
            } catch (e) { /* 异常退回原实现 */ }
            return prev.apply(this, arguments);
        } },

        /* ---- 轮战人数 = b 滑条向下取整(2~5 人) ---- */
        'game.startHotseat': { wrap: prev => function (n) {
            const cnt = Math.max(2, Math.min(8, Math.floor(BVAL) || 2));
            return prev.call(this, cnt);
        } },

        /* ---- 不写"玩家n"、去"轮到谁"横幅(标题留空) ---- */
        'game._hsSyncTurnUI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try {
                if (typeof document === 'undefined') return r;
                const bn = document.getElementById('hsBanner');
                if (bn) { bn.style.display = 'none'; bn.textContent = ''; }
                if (this.hs && this.hs.boards)
                    for (const b of this.hs.boards) {
                        if (b.t) b.t.textContent = '';
                        b.t.style.color = '';
                    }
            } catch (e) {}
            return r;
        } },

        /* ---- 所有动画删除(结算回调立即触发, 对局流程不变) ---- */
        'game._battleFlash': function () {},   // 开战 ⚔️ 闪现
        'game._execAnim': function (cv, cb) {  // 处决扫爆
            if (typeof cb === 'function') cb();
        },
        'game._shellAnim': function (cv, r, c, kind, cb) {   // 弹道
            if (typeof cb === 'function') cb();
        },
        'game._crossShellAnim': function (tcv, r, c, cb) {   // 跨板弹道
            if (typeof cb === 'function') cb();
        },
        'game._boomFx': function () {},        // 落点爆炸闪光
        'game._drawTilted': { wrap: prev => function (ctx, o) {
            try {   // 火车摇晃动画删除: 直接画几何形状
                return this._drawObjImg(ctx, o.key, o.rot, o.mirror,
                  o.r, o.c);
            } catch (e) { return prev.apply(this, arguments); }
        } },

        /* ---- 交接页: 部署页同款背景, 去按钮, 退出点(左上), abc 滑条确认 ---- */
        'game._hsHandoff': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { handoffMask(this); } catch (e) {}
            return r;
        } },

        /* ---- 棋盘叠加中央坐标系(我方/热座各板/敌方板) ---- */
        'game.drawMine': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { boardCS(this.mineC); } catch (e) {}
            return r;
        } },
        'game._hsBoard': { wrap: prev => function (cv, P) {
            try {
                if (!cv || !cv.getContext || !P || !P.terrain)
                    return prev.apply(this, arguments);
                const ctx = cv.getContext('2d');
                ctx.clearRect(0, 0, cv.width, cv.height);
                /* 陆地格: 虚线描边+中心/四角点; 海洋不画 —— 同我方海图 */
                const cell = CELL0();
                for (let r = 0; r < P.terrain.length; r++)
                  for (let c = 0; c < (P.terrain[r] || []).length; c++) {
                    if (!P.terrain[r][c]) {
                        /* 海洋: 仅虚线框 */
                        const x2 = c * cell, y2 = r * cell;
                        ctx.strokeStyle = '#dbe4ef';
                        ctx.lineWidth = 1;
                        ctx.setLineDash([3, 3]);
                        ctx.strokeRect(x2 + 1.5, y2 + 1.5,
                          cell - 3, cell - 3);
                        ctx.setLineDash([]);
                        continue;
                    }
                    const x = c * cell, y = r * cell;
                    ctx.strokeStyle = '#dbe4ef';
                    ctx.lineWidth = 1;
                    ctx.setLineDash([3, 3]);
                    ctx.strokeRect(x + 1.5, y + 1.5, cell - 3, cell - 3);
                    ctx.setLineDash([]);
                    ctx.fillStyle = '#9fb2cc';
                    ctx.beginPath();
                    ctx.arc(x + cell / 2, y + cell / 2,
                      Math.max(1.5, cell * 0.06), 0, 7);
                    ctx.fill();
                    for (const [dx, dy] of
                        [[0, 0], [1, 0], [0, 1], [1, 1]]) {
                        ctx.beginPath();
                        ctx.arc(x + dx * cell, y + dy * cell,
                          Math.max(1.2, cell * 0.045), 0, 7);
                        ctx.fill();
                    }
                  }
                /* 战败即亮/终局亮盘: 物体(几何形状)与苍蝇(圆圈) */
                if (this.phase === 'over' || P.alive === false) {
                    for (const o of P.objs)
                        if (o.placed) this._drawObjImg(ctx, o.key,
                          o.rot, o.mirror, o.r, o.c);
                    if (this.flyOn && P.fly)
                        this._drawObjImg(ctx, 'fly', 0, 0,
                          P.fly.r, P.fly.c);
                }
                /* 击沉图像 + 圆点标记 */
                const recs = ((this._sunkByTarget || {})[P.uid] || [])
                  .filter(q => q.key);
                for (const q of recs)
                    this._drawObjImg(ctx, q.key, q.rot, q.mirror,
                      q.r, q.c, 1);
                const skip = (typeof _sunkSkip === 'function')
                  ? _sunkSkip(recs) : null;
                this._drawMarks(ctx, P.moves, skip);
                boardCS(cv);
                return;
            } catch (e) { /* 绘制层异常退回原实现 */ }
            return prev.apply(this, arguments);
        } },
        'game._drawEnemyBoard': { wrap: prev => function (uid) {
            const r = prev.apply(this, arguments);
            try {
                boardCS(typeof this._enemyCanvas === 'function'
                  ? this._enemyCanvas(uid) : null);
            } catch (e) {}
            return r;
        } },
    },
});

/* ---------- 卷面: 改名(记录原值供还原) + 抬头 + 样式 ---------- */
function ren(id, txt) {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.dataset.origLabel === undefined)
        el.dataset.origLabel = el.textContent;
    el.textContent = txt;
}

function disguiseUI() {
    if (typeof document === 'undefined') return;
    if (document.body) {
        if (document.body.dataset.origTitle === undefined)
            document.body.dataset.origTitle = document.title;
        document.title = '数学练习  平面直角坐标系与函数';
    }
    /* 先还原再伪装(防热应用叠加) */
    for (const el of document.querySelectorAll('[data-orig-label]'))
        el.textContent = el.dataset.origLabel;
    ren('btnJoin', '提交作业');
    ren('btnLanJoin', '联机提交');
    ren('btnAi', '自动演算');
    ren('btnHs', '小组练习');
    ren('btnMods', '教具');
    ren('exitBtn', '上交试卷');
    ren('revealBtn', '参考答案');
    ren('mineTitle', '图 3-1 平面直角坐标系（作业区）');
    const h3 = document.querySelector('#lobby h3');
    if (h3) {
        if (h3.dataset.origLabel === undefined)
            h3.dataset.origLabel = h3.textContent;
        h3.textContent = '第三章 平面直角坐标系  练习三';
    }
    /* 卷头文字已按要求移除 */
    const oldHead = document.getElementById('mathMaskHead');
    if (oldHead) oldHead.remove();
    /* 卷面样式: 素白无图案; #app 透出背后大坐标系; 藏图标条/输入框/
     * 人数输入/标题字样; 按钮变点(区域不变) */
    if (!document.getElementById('mathMaskStyle')) {
        const st = document.createElement('style');
        st.id = 'mathMaskStyle';
        st.setAttribute('data-mod-ui', 'math_disguise');
        st.textContent = 'body{background:#fbfcfe !important}'
            + '#app{background:transparent !important}'
            + '#modsBar{display:none !important}'
            + '#status{display:none !important}'
            + '#inName,#inRoom,#hsCount{display:none !important}'
            + '#app b{display:none !important}'
            + '#app button{border:none !important;background:transparent '
            + '!important;box-shadow:none !important;color:transparent '
            + '!important;font-size:0 !important;position:relative}'
            + '#app button::after{content:"\\2022";position:absolute;'
            + 'left:50%;top:50%;transform:translate(-50%,-50%);'
            + 'font-size:17px;color:#4a5b73;pointer-events:none;}';
        document.head.appendChild(st);
    }
    /* b 拖动条(2~5): 替代轮战人数输入位置(hsCount 前) */
    const lobby = document.getElementById('lobby');
    const hsC = document.getElementById('hsCount');
    if (lobby && hsC && !document.getElementById('mathMaskB')) {
        const row = document.createElement('span');
        row.id = 'mathMaskB';
        row.setAttribute('data-mod-ui', 'math_disguise');
        row.style.cssText = 'display:inline-flex;align-items:center;'
            + 'gap:8px;font-size:13px;color:#345;vertical-align:middle;';
        row.innerHTML = '<span id="mathMaskBLab">b=' + BVAL.toFixed(1)
          + '</span>';
        const sl = document.createElement('input');
        sl.type = 'range'; sl.min = '2'; sl.max = '5'; sl.step = '0.1';
        sl.value = String(BVAL);
        sl.style.cssText = 'width:150px;cursor:pointer;vertical-align:middle;';
        sl.oninput = () => {
            BVAL = parseFloat(sl.value) || 2;
            const lab = document.getElementById('mathMaskBLab');
            if (lab) lab.textContent = 'b=' + BVAL.toFixed(1);
            drawBigCS();
        };
        row.appendChild(sl);
        lobby.insertBefore(row, hsC);
    }
    /* 主界面大坐标系(整页背景层, 始终绘制 y=√3x+b) */
    let big = document.getElementById('mathMaskCS');
    if (!big) {
        big = document.createElement('canvas');
        big.id = 'mathMaskCS';
        big.setAttribute('data-mod-ui', 'math_disguise');
        big.style.cssText = 'position:fixed;inset:0;z-index:0;'
            + 'pointer-events:none;';
        if (document.body)
            document.body.insertBefore(big, document.body.firstChild);
    }
    big.width = window.innerWidth;
    big.height = window.innerHeight;
    drawBigCS();
    if (!big.dataset.boundResize) {
        big.dataset.boundResize = '1';
        window.addEventListener('resize', () => {
            const b = document.getElementById('mathMaskCS');
            if (!b) return;
            b.width = window.innerWidth;
            b.height = window.innerHeight;
            drawBigCS();
        });
    }
}

/* ---------- 大坐标系显隐: 对局中隐藏(干扰), 仅主菜单显示 ---------- */
function syncBigCS() {
    if (typeof document === 'undefined') return;
    const big = document.getElementById('mathMaskCS');
    if (!big) return;
    const inGame = g.game && g.game.phase && g.game.phase !== 'menu';
    big.style.display = inGame ? 'none' : '';
}

/* ---------- 主界面大坐标系 + y=√3x+b ---------- */
function drawBigCS() {
    if (typeof document === 'undefined') return;
    syncBigCS();
    const big = document.getElementById('mathMaskCS');
    if (!big || !big.getContext) return;
    const ctx = big.getContext('2d');
    const W = big.width, H = big.height;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    /* 细网格 */
    ctx.strokeStyle = '#e2e8f2';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 40) { ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, H); }
    for (let y = 0; y <= H; y += 40) { ctx.moveTo(0, y + .5); ctx.lineTo(W, y + .5); }
    ctx.stroke();
    /* 中央坐标轴 + 刻度 */
    const cx = W / 2, cy = H / 2;
    ctx.strokeStyle = '#8fa3bd';
    ctx.fillStyle = '#8fa3bd';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(14, cy); ctx.lineTo(W - 8, cy);
    ctx.moveTo(cx, H - 14); ctx.lineTo(cx, 8);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W - 8, cy); ctx.lineTo(W - 16, cy - 4);
    ctx.lineTo(W - 16, cy + 4); ctx.closePath();
    ctx.moveTo(cx, 8); ctx.lineTo(cx - 4, 16);
    ctx.lineTo(cx + 4, 16); ctx.closePath();
    ctx.fill();
    ctx.font = '12px sans-serif';
    ctx.fillText('x', W - 22, cy - 8);
    ctx.fillText('y', cx + 8, 18);
    ctx.font = '10px sans-serif';
    for (let i = -6; i <= 6; i++) {
        if (!i) continue;
        ctx.fillText(String(i), cx + i * 40 - 4, cy + 12);
        ctx.fillText(String(i), cx + 5, cy - i * 40 + 3);
    }
    /* y=√3x+b 直线 + 解析式标注 */
    const k = Math.sqrt(3);
    const yOf = x => cy - k * (x - cx) - BVAL * 40;
    ctx.strokeStyle = '#35619e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, yOf(0));
    ctx.lineTo(W, yOf(W));
    ctx.stroke();
    ctx.fillStyle = '#35619e';
    ctx.font = 'bold 13px sans-serif';
    const lx = Math.min(W - 190, cx + 60);
    ctx.fillText('y=√3x+b　(b=' + BVAL.toFixed(1) + ')', lx, yOf(lx) - 8);
    ctx.restore();
}

/* ---------- 棋盘: 中央平面直角坐标系 ---------- */
function boardCS(cv) {
    if (!cv || !cv.getContext) return;
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    ctx.save();
    ctx.strokeStyle = '#8fa3bd';
    ctx.fillStyle = '#8fa3bd';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(10, H / 2); ctx.lineTo(W - 6, H / 2);
    ctx.moveTo(W / 2, H - 10); ctx.lineTo(W / 2, 6);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W - 6, H / 2); ctx.lineTo(W - 13, H / 2 - 4);
    ctx.lineTo(W - 13, H / 2 + 4); ctx.closePath();
    ctx.moveTo(W / 2, 6); ctx.lineTo(W / 2 - 4, 13);
    ctx.lineTo(W / 2 + 4, 13); ctx.closePath();
    ctx.fill();
    ctx.font = '11px sans-serif';
    ctx.fillText('x', W - 14, H / 2 - 6);
    ctx.fillText('y', W / 2 + 6, 14);
    ctx.fillText('O', W / 2 + 4, H / 2 + 12);
    ctx.restore();
}

/* ---------- 陆地格圆点: 中心 + 四角(海洋无) ---------- */
function landDots(ctx, terrain) {
    if (!terrain || !terrain.length) return;
    const cell = CELL0();
    ctx.save();
    ctx.fillStyle = '#9fb2cc';
    for (let r = 0; r < terrain.length; r++)
      for (let c = 0; c < (terrain[r] || []).length; c++) {
        if (!terrain[r][c]) continue;   // 海洋: 不画
        const x = c * cell, y = r * cell;
        ctx.beginPath();
        ctx.arc(x + cell / 2, y + cell / 2,
          Math.max(1.5, cell * 0.06), 0, 7);
        ctx.fill();
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            ctx.beginPath();
            ctx.arc(x + dx * cell, y + dy * cell,
              Math.max(1.2, cell * 0.045), 0, 7);
            ctx.fill();
        }
      }
    ctx.restore();
}

/* ---------- 圈/叉 -> 圆点(叉=靠下, 圈=靠上) ---------- */
function dotMarks(ctx, moves, skip) {
    ctx.save();
    for (const [key, res] of Object.entries(moves || {})) {
        if (skip && skip.has(key)) continue;
        const [r, c] = key.split(',').map(Number);
        const cell = CELL0();
        const x = c * cell, y = r * cell;
        /* 叉(命中)靠下且点更大, 圈(未中)靠上且点更小 */
        ctx.fillStyle = '#1a1a1a';
        ctx.beginPath();
        ctx.arc(x + cell / 2,
          y + (res === 'hit' ? cell * 0.66 : cell * 0.32),
          Math.max(2, cell * (res === 'hit' ? 0.13 : 0.06)), 0, 7);
        ctx.fill();
    }
    ctx.restore();
}

/* ---------- 几何形状绘制(共用): cells 为变换后格子, x0/y0 为
 * (minCol,minRow) 格的左上像素, cellPx 每格像素 ---------- */
function shapeAt(ctx, key, cells, x0, y0, cellPx, alpha) {
    if (!cells || !cells.length) return false;
    const minc = Math.min(...cells.map(p => p[1]));
    const minr = Math.min(...cells.map(p => p[0]));
    const w = (Math.max(...cells.map(p => p[1])) - minc + 1) * cellPx;
    const h = (Math.max(...cells.map(p => p[0])) - minr + 1) * cellPx;
    ctx.save();
    if (alpha !== undefined && alpha !== null)
        ctx.globalAlpha = alpha;
    ctx.shadowColor = 'rgba(40,60,90,.4)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#7f97b3';
    ctx.strokeStyle = '#3d5878';
    ctx.lineWidth = 1.5;
    const cx = x0 + w / 2, by = y0 + h;   // 水平中心 / 底边
    if (key === 'monkey') {
        /* 半圆(平边在下)中间挖掉正方形 */
        const R = Math.min(w, h * 2) / 2;
        ctx.beginPath();
        ctx.arc(cx, by, R, Math.PI, 0);
        ctx.closePath();
        const s = R * 0.55;
        ctx.rect(cx - s / 2, by - s, s, s);   // 方孔锚定底边(拱门)
        ctx.fill('evenodd');
        ctx.shadowColor = 'transparent';
        ctx.stroke();
    } else if (key === 'train') {
        /* 半椭圆(平边在下) */
        ctx.beginPath();
        ctx.ellipse(cx, by, w / 2, h, 0, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.stroke();
    } else if (key === 'tree') {
        /* 每格一段 '/' 斜线(5 格 5 段; 逐格独立, 旋转/镜像不乱) */
        ctx.strokeStyle = '#54749c';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        for (const [rr, cc] of cells) {
            const px = x0 + (cc - minc) * cellPx;
            const py = y0 + (rr - minr) * cellPx;
            ctx.beginPath();
            ctx.moveTo(px + cellPx * 0.72, py + cellPx * 0.82);
            ctx.lineTo(px + cellPx * 0.28, py + cellPx * 0.18);
            ctx.stroke();
        }
    } else if (key === 'octopus') {
        /* 正方形 */
        const s = Math.min(w, h) * 0.92;
        ctx.fillRect(cx - s / 2, y0 + h / 2 - s / 2, s, s);
        ctx.shadowColor = 'transparent';
        ctx.strokeRect(cx - s / 2, y0 + h / 2 - s / 2, s, s);
    } else if (key === 'squid') {
        /* 折线: 四点按序连接 —— 树干(左下)起, 沿顶行从左到右 */
        const topR = Math.min(...cells.map(p => p[0]));
        const top = cells.filter(p => p[0] === topR)
          .sort((a, b) => a[1] - b[1]);
        const rest = cells.filter(p => p[0] > topR)
          .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
        const pts = rest.concat(top).map(([rr, cc]) =>
          [x0 + (cc - minc + 0.5) * cellPx,
            y0 + (rr - minr + 0.5) * cellPx]);
        ctx.strokeStyle = '#54749c';
        ctx.lineWidth = 2.5;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        pts.forEach(([px, py], i) =>
          i ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
        ctx.stroke();
        ctx.fillStyle = '#54749c';
        for (const [px, py] of pts) {
            ctx.beginPath(); ctx.arc(px, py, 2.5, 0, 7); ctx.fill();
        }
    } else {
        ctx.restore();
        return false;   // 未知物体(drone/fly 等)透传原图
    }
    ctx.restore();
    return true;
}

/* 物体基准形状(cells): 从 OBJECTS 定义取并按 rot/mirror 变换 */
function baseCells(key) {
    try {
        const d = (typeof OBJECTS !== 'undefined' ? OBJECTS : [])
          .find(o => o.key === key);
        if (!d) return null;
        return (typeof transformCells === 'function')
          ? transformCells(d.cells, arguments.length > 1 ? arguments[1] : 0,
              arguments.length > 2 ? arguments[2] : 0)
          : d.cells;
    } catch (e) { return null; }
}

/* 棋盘上的物体: r0=行 y, c0=列 x(与 _drawObjImg 同约定) */
function geoBoard(ctx, key, rot, mirror, r0, c0, alpha) {
    if (key === 'fly') {   // 苍蝇 -> 圆圈
        const cell = CELL0();
        ctx.save();
        if (alpha !== undefined && alpha !== null)
            ctx.globalAlpha = alpha;
        ctx.shadowColor = 'rgba(40,60,90,.4)';
        ctx.shadowBlur = 7;
        ctx.strokeStyle = '#54749c';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(c0 * cell + cell / 2, r0 * cell + cell / 2,
          cell * 0.32, 0, 7);
        ctx.stroke();
        ctx.restore();
        return true;
    }
    const cells = transformCells(baseCells(key), rot ? rot : 0,
      mirror ? 1 : 0);
    if (!cells) return false;
    const cell = CELL0();
    const minc = Math.min(...cells.map(p => p[1]));
    const minr = Math.min(...cells.map(p => p[0]));
    return shapeAt(ctx, key, cells, (c0 + minc) * cell, (r0 + minr) * cell,
      cell, alpha);
}

/* 物体坞: bbox 居中的缩略几何形状(完全接管, 不画真实图片) */
function dockGeo(game) {
    if (!game || !game._dockIcons) return;
    game._dockIcons.forEach((cv, i) => {
        const d = (typeof OBJECTS !== 'undefined' ? OBJECTS : [])[i];
        if (!d || !cv || !cv.getContext) return;
        const ctx = cv.getContext('2d');
        ctx.clearRect(0, 0, cv.width, cv.height);
        const o = game.myObjs && game.myObjs.find(x => x.key === d.key);
        const alpha = o && o.placed ? 0.25 : 1;
        const cells = (typeof transformCells === 'function')
          ? transformCells(d.cells, o ? o.rot : 0, o ? (o.mirror ? 1 : 0) : 0)
          : d.cells;
        const s = Math.min(cv.width / 3, cv.height / 3);
        const minc = Math.min(...cells.map(p => p[1]));
        const minr = Math.min(...cells.map(p => p[0]));
        const bw = (Math.max(...cells.map(p => p[1])) - minc + 1) * s;
        const bh = (Math.max(...cells.map(p => p[0])) - minr + 1) * s;
        shapeAt(ctx, d.key, cells, (cv.width - bw) / 2, (cv.height - bh) / 2,
          s, alpha);
    });
}

/* ---------- 交接页重构: 部署页同款背景; 原按钮隐藏; 退出点(左上);
 * 确认 = 坐标系 y=ax^2+bx+c 三滑条(a=c=0 且 b=10) ---------- */
function handoffMask(game) {
    if (typeof document === 'undefined') return;
    const ov = document.getElementById('hsOv');
    if (!ov || ov.style.display === 'none') return;
    ov.style.background = '#fbfcfe';   // 部署页同款素白背景
    ov.style.color = '#345';
    ov.style.backdropFilter = 'none';
    /* 文字提示("请把设备交给…"等)全部隐藏 */
    for (const el of [...ov.children]) {
        if (el.tagName === 'DIV' && (el.textContent || '')
            .indexOf('请把设备交给') >= 0)
            el.style.display = 'none';
    }
    /* 原按钮(确认/退出)全部隐藏 */
    const btns = [...ov.querySelectorAll('button')];
    const okBtn = btns.find(b =>
      (b.textContent || '').indexOf('开始部署') >= 0);
    for (const b of btns) b.style.display = 'none';
    /* 退出点(左上角) */
    if (!ov.querySelector('#hsExitDot')) {
        const d = document.createElement('button');
        d.id = 'hsExitDot';
        d.style.cssText = 'position:absolute;left:10px;top:10px;width:26px;'
            + 'height:26px;padding:0;border:none;cursor:pointer;'
            + 'border-radius:50%;background:radial-gradient(circle,'
            + '#4a5b73 40%,transparent 42%);z-index:2;';
        d.onclick = () => { try { game._exitGame(); } catch (e) {} };
        ov.appendChild(d);
    }
    /* 全背景大坐标系: 标 (n,0) 点 —— n = 第 n 号玩家 */
    const V = { a: 1, b: 0, c: 1 };   // 初始 a=1,b=0,c=1(非确认组合)
    let bg = ov.querySelector('#hsHandoffCS');
    if (!bg) {
        bg = document.createElement('canvas');
        bg.id = 'hsHandoffCS';
        bg.setAttribute('data-mod-ui', 'math_disguise');
        bg.style.cssText = 'position:absolute;inset:0;width:100%;'
            + 'height:100%;z-index:0;pointer-events:none;';
        ov.appendChild(bg);
    }
    const drawH = () => {
        bg.width = ov.clientWidth || window.innerWidth;
        bg.height = ov.clientHeight || window.innerHeight;
        const ctx = bg.getContext('2d');
        const W = bg.width, H = bg.height;
        ctx.clearRect(0, 0, W, H);
        ctx.strokeStyle = '#e2e8f2'; ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = 0; x <= W; x += 40) {
            ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, H);
        }
        for (let y = 0; y <= H; y += 40) {
            ctx.moveTo(0, y + .5); ctx.lineTo(W, y + .5);
        }
        ctx.stroke();
        const cx = W / 2, cy = H / 2;
        ctx.strokeStyle = '#8fa3bd'; ctx.fillStyle = '#8fa3bd';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(14, cy); ctx.lineTo(W - 8, cy);
        ctx.moveTo(cx, H - 14); ctx.lineTo(cx, 8);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(W - 8, cy); ctx.lineTo(W - 16, cy - 4);
        ctx.lineTo(W - 16, cy + 4); ctx.closePath();
        ctx.moveTo(cx, 8); ctx.lineTo(cx - 4, 16);
        ctx.lineTo(cx + 4, 16); ctx.closePath();
        ctx.fill();
        ctx.font = '12px sans-serif';
        ctx.fillText('x', W - 22, cy - 8);
        ctx.fillText('y', cx + 8, 18);
        /* (n,0) 点: n = 第 n 号玩家(hs.idx 从 0 计) */
        const n = (game.hs && typeof game.hs.idx === 'number')
          ? game.hs.idx + 1 : 1;
        const px = cx + n * 40;
        ctx.fillStyle = '#c2452e';
        ctx.beginPath();
        ctx.arc(px, cy, 6, 0, 7);
        ctx.fill();
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText('(' + n + ',0)', px - 14, cy - 12);
        /* y = ax^2 + bx + c 抛物线(全背景) + 解析式(右上) */
        ctx.strokeStyle = '#35619e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        let first = true;
        for (let px2 = 0; px2 <= W; px2 += 3) {
            const xx = (px2 - cx) / 40;
            const yy = V.a * xx * xx + V.b * xx + V.c;
            const py = cy - yy * 20;
            if (py < -40 || py > H + 40) { first = true; continue; }
            if (first) { ctx.moveTo(px2, py); first = false; }
            else ctx.lineTo(px2, py);
        }
        ctx.stroke();
        ctx.fillStyle = '#35619e';
        ctx.fillText('y=' + V.a.toFixed(1) + 'x²+' + V.b.toFixed(1)
          + 'x+' + V.c.toFixed(1), W - 230, 30);
    };
    drawH();
    /* 确认方案: 坐标系 + y=ax^2+bx+c 三滑条; a=0,c=0,b=10 即确认 */
    if (ov.querySelector('#hsAbc')) return;
    const w = document.createElement('div');
    w.id = 'hsAbc';
    /* 下移让出 x 轴: a 行约在 y=-1(轴下一格), b/c 依次向下 */
    w.style.cssText = 'position:absolute;left:50%;top:calc(50% + 34px);'
        + 'transform:translateX(-50%);z-index:1;display:flex;'
        + 'flex-direction:column;align-items:center;gap:8px;';
    const mk = (label) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:8px;'
            + 'font-size:13px;color:#345;';
        const lab = document.createElement('span');
        lab.textContent = label + '=' + V[label].toFixed(1);
        const sl = document.createElement('input');
        sl.type = 'range'; sl.min = '0'; sl.max = '10'; sl.step = '0.1';
        sl.value = String(V[label]);
        sl.style.cssText = 'width:150px;cursor:pointer;';
        sl.oninput = () => {
            V[label] = parseFloat(sl.value) || 0;
            lab.textContent = label + '=' + V[label].toFixed(1);
            sync();
        };
        row.append(lab, sl);
        w.appendChild(row);
    };
    const sync = () => {
        if (Math.abs(V.a) < 1e-9 && Math.abs(V.c) < 1e-9
            && Math.abs(V.b - 10) < 1e-9) {
            if (okBtn) { try { okBtn.click(); } catch (e) {} }
            return;
        }
        drawH();
    };
    mk('a'); mk('b'); mk('c');
    ov.appendChild(w);
}

/* ---------- 亡语炮即时结算(动画删除): 逐格应用+收尾 ---------- */
function instantBlast(P, r, c, me) {
    const gg = this;
    if (!gg._ds) return;
    gg._ds._pushed = gg._ds._pushed || new Set();
    const N = (g.Core && g.Core.config && g.Core.config.boardSize) || 10;
    const offs = [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0],
      [1, 1], [-1, -1], [1, -1], [-1, 1]];
    for (const [dr, dc] of offs) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
        const key = rr + ',' + cc;
        if (P.moves[key]) continue;
        if (P.fly && P.fly.r === rr && P.fly.c === cc) {
            gg._dsApplyCell(P, { rr, cc, key, kind: 'fly' });
            continue;
        }
        const covers = (P.objs || []).filter(o => o.placed
          && o.cells().some(([a, b]) => a === rr && b === cc));
        const aliveO = covers.filter(o => !o.sunk());
        gg._dsApplyCell(P, { rr, cc, key,
          kind: aliveO.length ? 'hit' : 'miss', covers, aliveO });
    }
    gg._dsFinal(P, r, c, me);
}

/* 每格像素(兼容 Core 配置) */
function CELL0() {
    return (g.Core && g.Core.config && g.Core.config.cell)
      || (typeof CELL !== 'undefined' && CELL) || 36;
}
})(typeof window !== 'undefined' ? window : global);
