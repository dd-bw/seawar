/* ===== 苍蝇亡语模组 — 附属于苍蝇机制(v2) =====
 * 玩家的苍蝇被打中后不再是立即出局, 而是:
 *   1) 立即插入该玩家一记"亡语炮": 点击任意敌方海图一格, 以打击点为中心
 *      3×3 区域同时爆炸(已打过的格跳过); 圈/叉与击沉物体显示与普通开炮
 *      完全一致(落点压着的物体一并记命中, 新击沉者亮出图像);
 *   2) 亡语炮开完, 该玩家立即战败(部署随即亮出);
 *   3) 若 3×3 炸到了别人的苍蝇 —— 连锁亡语: 被炸者的亡语炮依次插入,
 *      亡语开火者照旧立即战败;
 *   4) 全部亡语结算完毕后回到原攻击轮回(原开火者命中照常连击,
 *      已战败者按原顺序跳过)。
 * 亡语过程中, 一张苍蝇图淡入正好覆盖该玩家的海图, 开完炮淡出。
 * 仅轮战(热座)模式生效; 联机模式由服务器权威判定, 不受本模组影响。
 * 自注册: <script src="mods/fly_deathrattle/mod.js"> */
(function (g) {
'use strict';
g.ModEngine.registerMod('fly_deathrattle', {
    meta: {
        name: '苍蝇亡语',
        apiVersion: 2,
        defaultOn: false,   // 需在模组管理器手动启用(附属于苍蝇机制)
        desc: '苍蝇被打中后可开一记亡语炮(3×3 爆炸)再战败; 炸中别人的'
            + '苍蝇则连锁亡语。亡语期间苍蝇图淡入覆盖其海图, 开完淡出。'
            + '要求前置: 苍蝇机制。仅轮战模式生效。',
    },
    requires: ['fly_mod'],

    /* 声明: 亡语机制开启(记录用, 行为由下方 patches 实现) */
    rules: { fly: { deathrattle: true } },

    patches: {
        /* ---- 苍蝇被击中: 不立即出局, 转入亡语流程(队列) ---- */
        'game._hsResolve': { wrap: prev => function (P, r, c, me) {
            const g = this;
            if (!g.hs || !g.flyOn) return prev.call(g, P, r, c, me);
            if (P.fly && P.fly.r === r && P.fly.c === c && !P._dsDoomed) {
                P.moves[r + ',' + c] = 'hit';
                P._dsDoomed = true;
                if (!g._ds) g._ds = { queue: [], shooter: me, cur: null };
                g._ds.queue.push(P.uid);
                g.setStatus('打中 ' + P.name + ' 的苍蝇！亡语触发: '
                  + P.name + ' 开最后一炮(3×3)');
                const fhb = g.hs.boards.find(q => q.P === P);
                const go = () => g._dsNext();
                if (fhb && fhb.cv && g._execAnim) g._execAnim(fhb.cv, go);
                else go();
                return;
            }
            return prev.call(g, P, r, c, me);
        } },

        /* ---- 亡语进行中: 点击即亡语炮(先走炮弹动画再引爆) ----
         * cur 在动画起飞前即清空: 飞行中二次点击落回 prev, 被 busy 拦截 */
        'game._hsClick': { wrap: prev => function (P, r, c) {
            const g = this;
            if (g.phase === 'battle' && g._ds && g._ds.cur && g.hs) {
                const me = g.hs.order.find(q => q.uid === g._ds.cur);
                if (!me) return;
                g._ds.cur = null;
                if (P === me) { g.setStatus('亡语炮不能打自己的海图'); return; }
                if (!P.alive) return;
                const hb = g.hs.boards.find(q => q.P === P);
                if (hb && hb.cv && g._shellAnim) {
                    g._shellAnim(hb.cv, r, c, 'attack',
                      () => g._dsBlast(P, r, c, me));
                    return;
                }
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
        'game._endGame': { wrap: prev => function (msg) {
            if (this._ds) { this._dsOverlayHide(); this._ds = null; }
            return prev.call(this, msg);
        } },

        /* ---- 新增方法: 亡语链调度 ---- */
        'game._dsNext': function () {
            const g = this;
            if (!g._ds || !g.hs || g.phase !== 'battle') {
                if (g._dsOverlayHide) g._dsOverlayHide(true);
                g._ds = null; return;
            }
            while (g._ds.queue.length) {
                const P = g.hs.order.find(q => q.uid === g._ds.queue.shift());
                if (!P || !P.alive || !P._dsDoomed) continue;
                g._ds.cur = P.uid;
                g.busy = true;
                g._dsOverlayShow(P);   // 苍蝇图淡入覆盖其海图
                g.setStatus('☠ ' + P.name
                  + ' 苍蝇亡语：点击任意敌方海图开最后一炮(3×3 爆炸)');
                g._hsDrawAll();
                return;
            }
            /* 队列空: 亡语链结束, 回到原来的攻击轮回 ——
             * 与普通苍蝇命中的轮转一致(换下一位, 跳过战败者) */
            const me = g._ds.shooter;
            g._ds = null; g.busy = false;
            g._hsAfterShot(me, false);
        },

        /* ---- 亡语炮: 以打击点为中心 3×3 同时爆炸 ---- */
        'game._dsBlast': function (P, r, c, me) {
            const g = this;
            const N = (typeof A_BOARD !== 'undefined' && A_BOARD)
              || (g.terrain ? g.terrain.length : 10);
            const chain = [];
            for (let dr = -1; dr <= 1; dr++)
                for (let dc = -1; dc <= 1; dc++) {
                    const rr = r + dr, cc = c + dc;
                    if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
                    const key = rr + ',' + cc;
                    if (P.moves[key]) continue;   // 已打过的格不重复结算
                    if (P.fly && P.fly.r === rr && P.fly.c === cc) {
                        P.moves[key] = 'hit';
                        if (!P._dsDoomed && P.alive) {   // 连锁亡语
                            P._dsDoomed = true;
                            g._ds.queue.push(P.uid);
                            chain.push(P.name);
                        }
                        continue;
                    }
                    /* 与普通开炮一致: 落点压着的物体一并记命中,
                     * 新击沉者亮出图像(圈/叉照常绘制) */
                    const covers = P.objs.filter(o => o.placed
                      && o.cells().some(([a, b]) => a === rr && b === cc));
                    const alive = covers.filter(o => !o.sunk());
                    for (const o of covers) o.hits.add(key);
                    const newly = alive.filter(o => o.sunk());
                    P.moves[key] = alive.length ? 'hit' : 'miss';
                    if (newly.length)
                        g._sunkPush(P.uid, newly.map(o => ({ key: o.key,
                          rot: o.rot, mirror: o.mirror,
                          r: o.r, c: o.c })));
                }
            g.setStatus(me.name + ' 的亡语炮在 ' + P.name + ' 海图 ('
              + r + ',' + c + ') 引爆 3×3'
              + (chain.length ? ' —— 炸中 ' + chain.join('、')
                + ' 的苍蝇！连锁亡语！' : ''));
            /* 亡语炮若打完目标全部物体: 目标照常出局
             * (不走亡语 —— 亡语仅苍蝇被打触发) */
            if (P.alive && P.objs.some(o => o.placed)
                && P.objs.every(o => !o.placed || o.sunk()))
                P.alive = false;
            /* 亡语炮开完: 开火者立即战败(部署随即亮出), 苍蝇覆盖层淡出 */
            me.alive = false;
            g._dsOverlayHide();
            g._hsDrawAll();
            const mh = g.hs.boards.find(q => q.P === me);
            const done = () => g._dsNext();
            if (mh && mh.cv && g._execAnim) g._execAnim(mh.cv, done);
            else done();
        },

        /* ---- 苍蝇覆盖层: 淡入正好盖住该玩家海图 ---- */
        'game._dsOverlayShow': function (P) {
            const g = this;
            g._dsOverlayHide(true);
            if (typeof document === 'undefined') return;
            const hb = g.hs && g.hs.boards.find(q => q.P === P);
            if (!hb || !hb.cv) return;
            const rc = hb.cv.getBoundingClientRect();
            const d = document.createElement('div');
            d.id = 'dsOverlay';
            d.style.cssText = 'position:fixed;z-index:420;pointer-events:none;'
              + 'left:' + rc.left + 'px;top:' + rc.top + 'px;width:'
              + rc.width + 'px;height:' + rc.height + 'px;display:flex;'
              + 'align-items:center;justify-content:center;opacity:0;'
              + 'transition:opacity .6s ease;';
            const im = (typeof IMG !== 'undefined' && IMG.fly) || null;
            if (im && im.complete && im.naturalWidth) {
                const img = document.createElement('img');
                img.src = im.src;
                img.style.cssText = 'width:78%;height:78%;object-fit:contain;'
                  + 'filter:drop-shadow(0 0 10px rgba(0,0,0,.8));';
                d.appendChild(img);
            } else {
                d.textContent = '🪰';
                d.style.fontSize = Math.min(rc.width, rc.height) * 0.5 + 'px';
            }
            document.body.appendChild(d);
            requestAnimationFrame(() => requestAnimationFrame(() => {
                d.style.opacity = '0.85';
            }));
            g._dsOv = d;
        },

        /* ---- 苍蝇覆盖层: 开完炮淡出 ---- */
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
