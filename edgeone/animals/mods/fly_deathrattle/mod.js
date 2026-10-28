/* ===== 苍蝇亡语模组 — 附属于苍蝇机制(v2) =====
 * 玩家苍蝇被击中: 立即暂停正常回合, 开启该玩家的"亡语回合" ——
 *   1) 被击中者的海图淡入半透明苍蝇巨影(苍蝇格子图放大占满全图,
 *      覆盖层挂在棋盘盒内, 随页面滚动而滚动),
 *      亡语开火者外沿挂苍蝇图片环, 可攻击的敌方海图挂 💀 骷髅环;
 *   2) 该玩家点击任意敌方海图一格: 大苍蝇上飞出 9 只小苍蝇,
 *      旋转着错时飞向 3×3 各格, 逐格落地爆炸并打出圈叉/击沉
 *      (每一格不同时; 已打过的格不再飞);
 *   3) 亡语炮开完, 该玩家立即战败(部署随即亮出), 苍蝇巨影淡出;
 *      自己海图的全盘爆炸等链毕回到正常轮转时才放(不阻塞对局);
 *   4) 若 3×3 炸中别人的苍蝇 —— 连锁亡语: 被炸者的亡语回合依次插入,
 *      全部亡语(含连锁)结束后, 所有战败者的海图一起全盘爆炸;
 *   5) 亡语链结束先回正常轮转(苍蝇被击中不构成连击, 按原顺序换下
 *      一位, 跳过战败者), 战败者海图的全盘爆炸随后作为纯演出齐放。
 * 仅轮战(热座)模式生效; 联机模式由服务器权威判定, 不受本模组影响。
 * 自注册: <script src="mods/fly_deathrattle/mod.js"> */
(function (g) {
'use strict';
g.ModEngine.registerMod('fly_deathrattle', {
    meta: {
        name: '苍蝇亡语',
        apiVersion: 2,
        defaultOn: false,   // 需在模组管理器手动启用(附属于苍蝇机制)
        desc: '苍蝇被击中: 立即暂停正常回合开启亡语回合 —— 半透明苍蝇'
            + '巨影盖住被击中者海图(随滚动), 9 只小苍蝇旋转飞向 3×3 逐格'
            + '爆炸; 开完战败, 炸中别人的苍蝇则连锁亡语。要求前置: 苍蝇'
            + '机制。仅轮战模式生效。',
    },
    requires: ['fly_mod'],

    /* 声明: 亡语机制开启(记录用, 行为由下方 patches 实现) */
    rules: { fly: { deathrattle: true } },

    patches: {
        /* ---- 苍蝇被击中: 不立即出局, 立即暂停正常回合转入亡语回合 ----
         * 不走全板处决动画(那是战败时的仪式), 直接开亡语回合 */
        'game._hsResolve': { wrap: prev => function (P, r, c, me) {
            const g = this;
            if (!g.hs || !g.flyOn) return prev.call(g, P, r, c, me);
            if (P.fly && P.fly.r === r && P.fly.c === c && !P._dsDoomed) {
                P.moves[r + ',' + c] = 'hit';
                P._dsDoomed = true;
                if (!g._ds) g._ds = { queue: [], shooter: me, cur: null };
                g._ds.queue.push(P.uid);
                g.setStatus('打中 ' + P.name + ' 的苍蝇！正常回合暂停 —— '
                  + P.name + ' 的亡语回合: 点击任意敌方海图开最后一炮(3×3)');
                g._dsNext();   // 立即开启亡语回合(巨影淡入 + 图片/骷髅环)
                return;
            }
            return prev.call(g, P, r, c, me);
        } },

        /* ---- 亡语回合中: 点击即亡语炮(9 苍蝇动画在 _dsBlast 内) ----
         * 无效目标(自己/已出局)只提示不吞点击, cur 保留可重选;
         * 有效目标清空 cur 后开炮: 动画中二次点击落回 prev 被 busy 拦截 */
        'game._hsClick': { wrap: prev => function (P, r, c) {
            const g = this;
            if (g.phase === 'battle' && g._ds && g._ds.cur && g.hs) {
                const me = g.hs.order.find(q => q.uid === g._ds.cur);
                if (!me) return;
                if (P === me) {
                    g.setStatus('亡语炮不能打自己的海图，请点敌方海图');
                    return;
                }
                if (!P.alive) {
                    g.setStatus(P.name + ' 已出局，请点其他敌方海图');
                    return;
                }
                g._ds.cur = null;
                g._dsBlast(P, r, c, me);
                return;
            }
            return prev.call(g, P, r, c);
        } },

        /* ---- 对局收尾: 清亡语覆盖层与状态(防残留) ---- */
        'game._hsCleanup': { wrap: prev => function () {
            this._dsOverlayHide(true); this._ds = null;
            return prev.call(this);
        } },
        'game._endGame': { wrap: prev => function () {
            const g = this;
            if (g._ds) { g._dsOverlayHide(); g._ds = null; }
            return prev.apply(g, arguments);   // 透传(含赢家参数)
        } },

        /* ---- 图片环: 复用 _setRing 的 8 span 结构塞图片/骷髅 ----
         * kind: 'fly'=苍蝇图片(亡语开火者) 'skull'=💀(可攻击目标) */
        'game._dsRing': function (box, kind) {
            const g = this;
            if (!box) return;
            if (!kind || !g._setRing) {   // 复位: 交还常规 emoji 环
                if (g._setRing) g._setRing(box, '');
                return;
            }
            g._setRing(box, '\u00A0');   // 触发 span 建立/尺寸刷新
            const ring = box._ring;
            if (!ring || !ring._spans) return;
            ring._mark = 'dsimg:' + kind;   // 自定义记号防被去重跳过
            let html;
            if (kind === 'fly') {
                const fsrc = (typeof IMG !== 'undefined' && IMG.fly)
                  ? IMG.fly.src : '';
                html = fsrc
                  ? '<img src="' + fsrc + '" style="width:20px;height:20px;'
                    + 'object-fit:contain;vertical-align:middle;'
                    + 'filter:drop-shadow(0 0 4px rgba(0,0,0,.8));">'
                  : '\uD83E\uDEB0';
            } else html = '\uD83D\uDC80';   // 💀 骷髅头
            for (const s of ring._spans) s.innerHTML = html;
        },

        /* ---- 新增方法: 亡语链调度 ----
         * 队列非空: 开启下一位的亡语回合(巨影淡入+图片/骷髅环, 等其点击);
         * 队列空: 亡语链结束, 回到正常轮转 —— 苍蝇被击中不构成连击,
         * 与普通苍蝇命中一致换下一位(跳过战败者) */
        'game._dsNext': function () {
            const g = this;
            if (!g._ds || !g.hs || g.phase !== 'battle') {
                if (g._dsOverlayHide) g._dsOverlayHide(true);
                g._ds = null; return;
            }
            while (g._ds.queue.length) {
                /* 先出队再查找: find 的谓词会对每个元素执行一遍,
                 * shift 写在谓词里会被第一次比较就消耗掉(后续玩家全跳过) */
                const uid = g._ds.queue.shift();
                const P = g.hs.order.find(q => q.uid === uid);
                /* 只看 _dsDoomed(苍蝇被打): 同一炮即使打沉其全部舰队,
                 * 苍蝇亡语仍触发(遗言优先) —— 入队即已标记, 不会漏 */
                if (!P || !P._dsDoomed) continue;
                /* 无存活敌人可打: 亡语落空, 直接判负(防空等软锁)
                 * 不阻塞: 记入待爆炸名单, 链毕与其它战败者一起炸 */
                if (!g.hs.order.some(q => q !== P && q.alive)) {
                    P.alive = false;
                    g._ds.cur = null;
                    (g._ds.booms = g._ds.booms || []).push(P.uid);
                    g.setStatus('☠ ' + P.name
                      + ' 已无可打击的存活敌人 —— 亡语落空，判负');
                    g._dsNext();
                    return;
                }
                g._ds.cur = P.uid;
                g.busy = true;
                g._dsOverlayShow(P);   // 苍蝇巨影淡入覆盖其海图
                g._hsDrawAll();        // 先常规重绘(会重置各板环)
                /* 亡语回合环: 开火者=苍蝇图片环, 可攻击目标=💀 骷髅环 */
                const hb = g.hs.boards.find(q => q.P === P);
                if (hb) g._dsRing(hb.box, 'fly');
                for (const b of g.hs.boards)
                    if (b.P !== P && b.P.alive) g._dsRing(b.box, 'skull');
                g.setStatus('☠ ' + P.name
                  + ' 苍蝇亡语：点击任意敌方海图开最后一炮(3×3 爆炸)'
                  + (g._ds.chainMsg ? ' ' + g._ds.chainMsg : ''));
                g._ds.chainMsg = null;
                return;
            }
            const me = g._ds.shooter;
            const booms = (g._ds.booms || []).slice();
            g._ds = null; g.busy = false;
            /* 先回到正常轮转(不卡): 换下一位, 跳过战败者 */
            g._hsAfterShot(me, false);
            /* 亡语链全部结束: 所有战败者(含连锁)的海图一起全盘爆炸
             * —— 纯演出, 不阻塞对局 */
            for (const uid of booms) {
                const b = g.hs.boards.find(q => q.P && q.P.uid === uid);
                if (b && b.cv && g._execAnim) g._execAnim(b.cv);
            }
        },

        /* ---- 亡语炮: 9 只小苍蝇错时飞向 3×3 逐格爆炸打标记 ---- */
        'game._dsBlast': function (P, r, c, me) {
            const g = this;
            const N = (typeof A_BOARD !== 'undefined' && A_BOARD)
              || (g.terrain ? g.terrain.length : 10);
            /* 1) 计划: 中心先落, 再四边四角; 已打过的格不再飞 */
            const offs = [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0],
              [1, 1], [-1, -1], [1, -1], [-1, 1]];
            const plan = [];
            for (const [dr, dc] of offs) {
                const rr = r + dr, cc = c + dc;
                if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
                const key = rr + ',' + cc;
                if (P.moves[key]) continue;   // 已打过的格不重复结算
                if (P.fly && P.fly.r === rr && P.fly.c === cc) {
                    plan.push({ rr, cc, key, kind: 'fly' });
                    continue;
                }
                const covers = P.objs.filter(o => o.placed
                  && o.cells().some(([a, b]) => a === rr && b === cc));
                const aliveO = covers.filter(o => !o.sunk());
                plan.push({ rr, cc, key, kind: aliveO.length ? 'hit'
                  : 'miss', covers, aliveO });
            }
            g._ds._pushed = g._ds._pushed || new Set();
            const hb = g.hs.boards.find(q => q.P === P);
            const mh = g.hs.boards.find(q => q.P === me);
            const canAnim = typeof document !== 'undefined' && hb && hb.cv
              && mh && mh.cv;
            g.setStatus(me.name + ' 的亡语炮: ' + plan.length
              + ' 只复仇苍蝇扑向 ' + P.name + ' 的海图！');
            /* 2) 无 DOM(测试/异常): 全部立即结算 */
            if (!canAnim) {
                for (const cell of plan) g._dsApplyCell(P, cell);
                g._dsFinal(P, r, c, me);
                return;
            }
            /* 3) 动画: 每格错时从大苍蝇(开火者海图中心)飞出一只小苍蝇,
             *    旋转飞抵目标格 -> 落地爆炸 -> 打出该格标记
             *    用文档坐标(absolute): 动画中途滚动页面也落得准 */
            const STAG = 110, FLIGHT = 520;
            const from = mh.cv.getBoundingClientRect();
            const to = hb.cv.getBoundingClientRect();
            const scX = (typeof window !== 'undefined' && window.scrollX) || 0;
            const scY = (typeof window !== 'undefined' && window.scrollY) || 0;
            const sx = from.left + from.width / 2 + scX;
            const sy = from.top + from.height / 2 + scY;
            const fsrc = (typeof IMG !== 'undefined' && IMG.fly)
              ? IMG.fly.src : '';
            let doneN = 0;
            const landed = () => {
                doneN++;
                if (doneN >= plan.length) g._dsFinal(P, r, c, me);
            };
            if (!plan.length) { g._dsFinal(P, r, c, me); return; }
            plan.forEach((cell, i) => {
                setTimeout(() => {
                    if (!g._ds) { landed(); return; }   // 已收尾: 跳过演出
                    const ex = to.left + (cell.cc + 0.5) * to.width / N
                      + scX;
                    const ey = to.top + (cell.rr + 0.5) * to.height / N
                      + scY;
                    const el = fsrc
                      ? document.createElement('img')
                      : document.createElement('span');
                    if (fsrc) el.src = fsrc;
                    else { el.textContent = '\uD83E\uDEB0';
                      el.style.fontSize = '18px'; el.style.lineHeight = '1'; }
                    el.style.cssText += 'position:absolute;left:0;top:0;'
                      + 'z-index:430;'
                      + 'width:' + (fsrc ? '22px;height:22px;' : 'auto;')
                      + 'pointer-events:none;object-fit:contain;'
                      + 'transform:translate(' + (sx - 11) + 'px,'
                      + (sy - 11) + 'px) rotate(0deg);'
                      + 'transition:transform ' + FLIGHT
                      + 'ms cubic-bezier(.35,.1,.55,.9);'
                      + 'filter:drop-shadow(0 0 5px rgba(0,0,0,.75));';
                    document.body.appendChild(el);
                    requestAnimationFrame(() => requestAnimationFrame(() => {
                        el.style.transform = 'translate(' + (ex - 11) + 'px,'
                          + (ey - 11) + 'px) rotate(660deg)';
                    }));
                    setTimeout(() => {
                        el.remove();
                        if (!g._ds) { landed(); return; }
                        g._dsApplyCell(P, cell);   // 落地: 打出该格标记
                        g._redrawBoard(hb.cv);     // 圈叉/击沉图像立现
                        g._dsBoom(hb.cv, cell.rr, cell.cc);   // 爆炸闪光
                        landed();
                    }, FLIGHT + 30);
                }, i * STAG);
            });
        },

        /* ---- 单格落地结算: 数据与普通开炮完全一致 ---- */
        'game._dsApplyCell': function (P, cell) {
            const g = this;
            if (cell.kind === 'fly') {
                P.moves[cell.key] = 'hit';
                if (!P._dsDoomed && P.alive) {   // 连锁亡语
                    P._dsDoomed = true;
                    if (g._ds) {
                        g._ds.queue.push(P.uid);
                        g._ds.chainMsg = '（' + P.name
                          + ' 的苍蝇被炸中 —— 连锁亡语）';
                    }
                }
                return;
            }
            for (const o of cell.covers) o.hits.add(cell.key);
            P.moves[cell.key] = cell.kind === 'hit' ? 'hit' : 'miss';
            if (cell.kind === 'hit' && g._ds) {
                /* 只推本炮首次击沉的对象(同物被多格覆盖不重复亮) */
                const newly = cell.aliveO.filter(o => o.sunk()
                  && !g._ds._pushed.has(o));
                for (const o of newly) g._ds._pushed.add(o);
                if (newly.length)
                    g._sunkPush(P.uid, newly.map(o => ({ key: o.key,
                      rot: o.rot, mirror: o.mirror, r: o.r, c: o.c })));
            }
        },

        /* ---- 落地爆炸闪光: DOM 覆盖层圆环(~450ms 自行消散) ----
         * 不画在 canvas 上: 邻格落地重绘/收尾 _hsDrawAll 都会整板清除,
         * 画上去会被中途抹掉(炸到一半消失); DOM 层还能越出棋盘边不裁剪 */
        'game._dsBoom': function (cv, rr, cc) {
            if (!cv || rr === undefined || typeof document === 'undefined')
                return;
            const N = Math.max(1, Math.round(cv.width
              / ((typeof CELL !== 'undefined' && CELL) || 36)));
            const rc = cv.getBoundingClientRect();
            const scX = (typeof window !== 'undefined' && window.scrollX) || 0;
            const scY = (typeof window !== 'undefined' && window.scrollY) || 0;
            const cw = rc.width / N;
            const cx = rc.left + (cc + 0.5) * cw + scX;
            const cy = rc.top + (rr + 0.5) * cw + scY;
            const d = document.createElement('div');
            d.style.cssText = 'position:absolute;z-index:432;'
              + 'pointer-events:none;left:' + (cx - cw) + 'px;top:'
              + (cy - cw) + 'px;width:' + (cw * 2) + 'px;height:'
              + (cw * 2) + 'px;border-radius:50%;'
              + 'border:3px solid rgba(255,140,20,.95);'
              + 'box-shadow:0 0 14px 6px rgba(255,220,80,.75) inset,'
              + '0 0 10px 2px rgba(255,160,40,.6);'
              + 'transform:scale(.15);opacity:1;'
              + 'transition:transform .42s ease-out,opacity .42s ease-out;';
            document.body.appendChild(d);
            requestAnimationFrame(() => requestAnimationFrame(() => {
                d.style.transform = 'scale(1)';
                d.style.opacity = '0';
            }));
            setTimeout(() => d.remove(), 460);
        },

        /* ---- 亡语炮收尾: 出局判定 + 开火者战败 + 链调度 ---- */
        'game._dsFinal': function (P, r, c, me) {
            const g = this;
            if (!g._ds) return;
            /* 亡语炮若打完目标全部物体: 目标照常出局
             * (不走亡语 —— 亡语仅苍蝇被打触发) */
            if (P.alive && P.objs.some(o => o.placed)
                && P.objs.every(o => !o.placed || o.sunk()))
                P.alive = false;
            /* 亡语炮开完: 开火者立即战败, 巨影淡出 —— 但自己的全盘
             * 爆炸不在这里放: 记入待爆炸名单, 等亡语链全部结束
             * (含连锁)回到正常轮转时, 与所有战败者一起放(不阻塞)
             * (chainMsg 留给 _dsNext 显示, 由它自己清) */
            me.alive = false;
            (g._ds.booms = g._ds.booms || []).push(me.uid);
            g._dsOverlayHide();
            g._hsDrawAll();
            g._dsNext();
        },

        /* ---- 苍蝇巨影覆盖层: 淡入正好盖住该玩家海图 ----
         * absolute 挂在棋盘盒内 -> 随页面滚动而滚动;
         * 半透明, 苍蝇格子图放大占满全图(object-fit:contain) */
        'game._dsOverlayShow': function (P) {
            const g = this;
            g._dsOverlayHide(true);
            if (typeof document === 'undefined') return;
            const hb = g.hs && g.hs.boards.find(q => q.P === P);
            if (!hb || !hb.cv) return;
            const cv = hb.cv;
            const d = document.createElement('div');
            d.id = 'dsOverlay';
            d.style.cssText = 'position:absolute;z-index:6;'
              + 'pointer-events:none;left:' + cv.offsetLeft + 'px;top:'
              + cv.offsetTop + 'px;width:' + cv.offsetWidth + 'px;height:'
              + cv.offsetHeight + 'px;display:flex;align-items:center;'
              + 'justify-content:center;opacity:0;transition:opacity .5s ease;';
            const im = (typeof IMG !== 'undefined' && IMG.fly) || null;
            if (im && im.complete && im.naturalWidth) {
                const img = document.createElement('img');
                img.src = im.src;
                img.style.cssText = 'width:100%;height:100%;'
                  + 'object-fit:contain;'
                  + 'filter:drop-shadow(0 0 12px rgba(0,0,0,.85));';
                d.appendChild(img);
            } else {
                d.textContent = '\uD83E\uDEB0';
                d.style.fontSize = Math.min(cv.offsetWidth, cv.offsetHeight)
                  * 0.9 + 'px';
            }
            (hb.box || document.body).appendChild(d);
            requestAnimationFrame(() => requestAnimationFrame(() => {
                d.style.opacity = '0.55';   // 半透明: 仍能看出是谁的海图
            }));
            g._dsOv = d;
        },

        /* ---- 苍蝇巨影覆盖层: 开完炮淡出 ---- */
        'game._dsOverlayHide': function (instant) {
            const d = this._dsOv;
            this._dsOv = null;
            if (!d || typeof document === 'undefined') return;
            if (instant) { d.remove(); return; }
            d.style.opacity = '0';
            setTimeout(() => d.remove(), 700);
        },
    },
});
})(typeof window !== 'undefined' ? window : global);
