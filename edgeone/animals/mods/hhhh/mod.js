/* ===== 技能对决模组 — 能量条/瞄准开火/五技能/结束回合 =====
 * 自注册: <script src="mods/skill_mod/mod.js">(默认关闭, 管理器启用)
 * 附属: 标准动物版(mode_default); 地图 15×15。
 * 生效范围: 线下轮战(hs)与单机 AI(ai); 联机(net)不注入, 保持原玩法。
 *
 * 玩法:
 *   - 每人一条能量条: 开战 10 点, 每回合开始回复 1 点, 上限 30;
 *   - 点击敌方海图未打过的格 = 放瞄准十字(不再直接开火);
 *   - 海图下方 6 按钮: 5 个技能 + 结束回合; 点技能按图案开火, 可多次
 *     开火直到能量不足或主动结束回合(命中不再连击);
 *   - 打击者扣技能消耗; 打击区域内每有一个圈(未命中)给被打击者 +1 能量;
 *   - AI 同套规则: 按能量自动选技能/瞄准/结束回合。
 * 技能(消耗, 相对瞄准中心的打击格):
 *   五子连珠 4: xxaxx
 *   炮       3: a
 *   雷霆大环 5: 4×4 环 8 格
 *   地震     8: 5×5 斜环 8 格
 *   陨石     6: 3×3 全 9 格
 */
(function (g) {
'use strict';

/* 技能表: 相对瞄准中心(a/@)的打击格偏移 */
const SKILLS = {
    '五子连珠': { cost: 4,
      cells: [[0, -2], [0, -1], [0, 0], [0, 1], [0, 2]] },
    '炮': { cost: 3, cells: [[0, 0]] },
    '雷霆大环': { cost: 5,
      cells: [[-1, 0], [-1, 1], [0, -1], [0, 2],
              [1, -1], [1, 2], [2, 0], [2, 1]] },
    '地震': { cost: 8,
      cells: [[-2, -2], [-2, 2], [-1, 0], [0, -2],
              [0, 2], [1, 0], [2, -2], [2, 2]] },
    '陨石': { cost: 6,
      cells: [[-1, -1], [-1, 0], [-1, 1], [0, -1],
              [0, 0], [0, 1], [1, -1], [1, 0], [1, 1]] },
};
const NAMES = ['地震', '陨石', '五子连珠', '炮'];   // AI 优先级(性价比)
let ROT = 0;   // 打击范围旋转角(0~3, 每按一次 ⟳ 顺时针 90°)

g.ModEngine.registerMod('skill_mod', {
    meta: {
        name: '技能对决',
        apiVersion: 2,
        icon: 'icon.png',   // 封面: 金色闪电 + 打击点
        defaultOn: false,
        desc: '15×15 地图技能玩法'
            + '仅线下轮战与单机 AI 生效。',
    },
    requires: ['mode_default'],

    config: {
        boardSize: 15,
    },

    patches: {
        /* ---- 键盘: 1~5 放技能, 6 结束回合(能量/动画链校验在
         * fireSkill/endTurnSkill 内部, 不足直接忽略) ---- */
        'game._bindUI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try {
                if (typeof window !== 'undefined'
                    && !window._skKeyBound) {
                    window._skKeyBound = true;
                    if (!document.getElementById('skStatusStyle')) {
                        const st = document.createElement('style');
                        st.id = 'skStatusStyle';
                        st.setAttribute('data-mod-ui', 'skill_mod');
                        st.textContent = 'body.skOn #status'
                          + '{display:none !important}';
                        document.head.appendChild(st);
                    }
                    window.addEventListener('keydown', (e) => {
                        const g2 = window.game;
                        if (!g2 || typeof g2.fireSkill !== 'function')
                            return;
                        if (e.target && (e.target.tagName === 'INPUT'
                            || e.target.tagName === 'TEXTAREA'))
                            return;
                        if (g2.phase !== 'battle' || !g2._skillOn
                            || !g2._skillOn())
                            return;
                        /* 拖拽中: 空格旋转预览, 其余按键忽略 */
                        if (g2._skDrag) {
                            if (e.key === ' ') {
                                e.preventDefault();
                                g2._skRotate();
                                g2._skDragRefresh();
                            }
                            return;
                        }
                        if (e.key === ' ') {
                            e.preventDefault();   // 防页面滚动
                            g2._skRotate();
                            return;
                        }
                        const names = Object.keys(SKILLS);
                        if (e.key >= '1' && e.key <= '5')
                            g2.fireSkill(names[+e.key - 1]);
                        else if (e.key === '6')
                            g2.endTurnSkill();
                    });
                    /* 拖拽施放: 指针移动/抬起全局接管 */
                    if (!window._skPtrBound) {
                        window._skPtrBound = true;
                        window.addEventListener('pointermove', (e) => {
                            const g2 = window.game;
                            if (g2 && g2._skDragMove) g2._skDragMove(e);
                        });
                        window.addEventListener('pointerup', (e) => {
                            const g2 = window.game;
                            if (g2 && g2._skDragEnd) g2._skDragEnd(e);
                        });
                    }
                }
            } catch (e) { /* 键盘绑定失败不影响本体 */ }
            return r;
        } },

        /* ---- 退出对战: 状态栏文字提示还原 ---- */
        'game._exitGame': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try {
                if (typeof document !== 'undefined' && document.body)
                    document.body.classList.remove('skOn');
            } catch (e) {}
            return r;
        } },

        /* ---- 点击 = 放瞄准十字(不直接开火) ---- */
        'game._hsClick': { wrap: prev => function (P, r, c) {
            try {
                /* 亡语回合中: 点击是亡语炮, 交给苍蝇亡语模组 */
                if (this._ds && this._ds.cur)
                    return prev.apply(this, arguments);
                /* 支持瞄准已攻击位置(已打过的格开火时自动跳过) */
                if (this._skillOn && this._skillOn()
                    && this.phase === 'battle' && !this.busy
                    && P && P.alive && P !== this._hsCur()) {
                    this._aim = { uid: P.uid, r, c };
                    this._hsDrawAll();
                    this._syncSkillUI();   // 瞄准变更: 按钮红底/可用即时刷新
                    return;
                }
            } catch (e) { /* 异常退回原实现 */ }
            return prev.apply(this, arguments);
        } },
        'game._clickEnemy': { wrap: prev => function (uid, e) {
            try {
                if (this._skillOn && this._skillOn()
                    && uid === 'ai' && this.phase === 'battle'
                    && this.myTurn && !this.busy) {
                    const cv = this._enemyCanvas('ai');
                    const rc = this._cellFromEvent(cv, e);
                    if (rc && rc[0] >= 0) {
                        this._aim = { uid: 'ai', r: rc[0], c: rc[1] };
                        this.drawAll();
                        return;
                    }
                }
            } catch (e) { /* 异常退回原实现 */ }
            return prev.apply(this, arguments);
        } },

        /* ---- 瞄准十字绘制 ---- */
        'game._hsBoard': { wrap: prev => function (cv, P) {
            const r = prev.apply(this, arguments);
            try {
                if (this._aim && P && this._aim.uid === P.uid
                    && cv && cv.getContext) {
                    this._drawAimCross(cv.getContext('2d'),
                      this._aim.r, this._aim.c);
                }
            } catch (e) {}
            return r;
        } },
        'game._drawEnemyBoard': { wrap: prev => function (uid) {
            const r = prev.apply(this, arguments);
            try {
                if (this._aim && this._aim.uid === uid) {
                    const cv = this._enemyCanvas(uid);
                    if (cv && cv.getContext)
                        this._drawAimCross(cv.getContext('2d'),
                          this._aim.r, this._aim.c);
                }
            } catch (e) {}
            return r;
        } },

        /* ---- 回合不自动切换(结束回合按钮控制), 保留游走/终局 ---- */
        'game._hsAfterShot': { wrap: prev => function (me, keepTurn) {
            try {
                if (this._skillOn && this._skillOn()
                    && this.phase === 'battle' && this.hs) {
                    if (this.flyOn)
                        for (const p of this.hs.order)
                            if (p.alive)
                                p.fly = this._wanderFly(p.fly);
                    const aliveN = this.hs.order
                      .filter(p => p.alive).length;
                    if (aliveN <= 1) {
                        const w = this.hs.order.find(p => p.alive);
                        this.busy = false;
                        this._endGame(w ? w.name + ' 获胜！' : '平局',
                          w ? w.uid : null);
                        return;
                    }
                    this.busy = false;
                    this._hsSyncTurnUI();
                    this._hsDrawAll();
                    return;
                }
            } catch (e) { /* 异常退回原实现 */ }
            return prev.apply(this, arguments);
        } },

        /* ---- AI 模式: 技能开火不经 fireAI(其 miss 自动换手), 复刻结算 ---- */
        'game._resolveAICell': function (r, c) {
            if (this.myMoves[r + ',' + c]) return 'skip';
            if (this.flyOn && this.aiFly && r === this.aiFly.r
                && c === this.aiFly.c) {
                this.myMoves[r + ',' + c] = 'hit';
                this._sunkPush('ai', [{ key: 'fly', rot: 0, mirror: 0,
                  r, c }]);
                this._endGame('你击中了 AI 的苍蝇，直接获胜！', 'me');
                return 'fly';
            }
            const covers = (this.enemyObjs || []).filter(o => o.placed
              && o.cells().some(([rr, cc]) => rr === r && cc === c));
            const alive = covers.filter(o => !o.sunk());
            for (const o of covers) o.hits.add(r + ',' + c);
            const newly = alive.filter(o => o.sunk() && !o._reported);
            for (const o of newly) o._reported = true;
            const res = alive.length
              ? (newly.length ? 'sunk' : 'hit') : 'miss';
            this.myMoves[r + ',' + c] = res === 'miss' ? 'miss' : 'hit';
            if (res === 'sunk')
                this._sunkPush('ai', newly.map(o => ({ key: o.key,
                  rot: o.rot, mirror: o.mirror, r: o.r, c: o.c })));
            if (this.ai) this.ai.register(r, c, res,
              newly.length ? newly[0].cells() : []);
            return res;
        },

        /* ---- AI 循环中阻断原回合调度 ---- */
        'game._scheduleAI': { wrap: prev => function (delay) {
            try {
                if (this._aiLoop) return;          // AI 技能循环自管节奏
                if (this._skillFiring) {           // 玩家技能连发中不换手
                    this.myTurn = true;
                    return;
                }
            } catch (e) {}
            return prev.apply(this, arguments);
        } },

        /* ---- AI 回合: 能量+技能策略(结束回合=玩家回合) ----
         * 技能对局下完全接管默认模组 AI —— 异常也不再回退
         * 原实现(防默认普通炮混入), 安全降级为交回合 */
        'game._aiTurn': { wrap: prev => function () {
            try {
                if (this._skillOn && this._skillOn()
                && this.phase === 'battle') {
                this._aiSkillStep();
                return;
            }
            } catch (e) {
                /* 技能对局内不回退默认 AI: 安全交回合 */
                try { this._endAITurn(); } catch (e2) {}
                return;
            }
            return prev.apply(this, arguments);
        } },

        /* ---- 重绘钩子: 刷新技能条/能量条 ---- */
        'game.drawAll': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { this._syncSkillUI(); } catch (e) {}
            return r;
        } },

        /* ---- 热座开战: 能量初始化 + 立即刷新显示 ---- */
        'game._hsBattle': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try {
                if (this._skillOn && this._skillOn() && this.hs) {
                    this._energy = {};
                    for (const p of this.hs.order)
                        this._energy[p.uid] = 10;
                }
                this._syncSkillUI();   // 进对战立刻出能量条/按钮
            } catch (e) {}
            return r;
        } },
        /* ---- AI 开战(部署确认): 立即刷新显示 ---- */
        'game.confirmDeploy': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try {
                if (this._skillOn && this._skillOn())
                    this._syncSkillUI();
            } catch (e) {}
            return r;
        } },

        /* ---- 运行时方法(补进 Game.prototype) ---- */
        'game._skillOn': function () {
            return this.phase === 'battle'
              && (this.mode === 'hs' ? !!this.hs : this.mode === 'ai');
        },
        'game._energyOf': function (uid) {
            this._energy = this._energy || {};
            if (!(uid in this._energy)) this._energy[uid] = 10;
            return this._energy[uid];
        },
        'game._addEnergy': function (uid, n) {
            this._energy = this._energy || {};
            if (!(uid in this._energy)) this._energy[uid] = 10;
            this._energy[uid] = Math.min(30, this._energy[uid] + n);
        },
        'game._curUid': function () {
            if (this.mode === 'ai') return 'me';
            const me = this._hsCur();
            return me ? me.uid : null;
        },
        'game._drawAimCross': function (ctx, r, c) {
            const cell = (typeof CELL !== 'undefined' ? CELL : 36);
            const x = c * cell, y = r * cell;
            ctx.save();
            ctx.strokeStyle = '#c2452e';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x + 2, y + cell / 2);
            ctx.lineTo(x + cell - 2, y + cell / 2);
            ctx.moveTo(x + cell / 2, y + 2);
            ctx.lineTo(x + cell / 2, y + cell - 2);
            ctx.stroke();
            ctx.restore();
        },
        'game.fireSkill': function (name) {
            const SK = SKILLS[name];
            if (!SK || this.phase !== 'battle' || this._skillBusy) return;
            if (this._ds && this._ds.cur) return;   // 亡语回合: 只用亡语炮
            const me = this._curUid();
            if (!me || this._energyOf(me) < SK.cost) return;
            const aim = this._aim;
            if (!aim || aim.uid === me) return;
            const N = (typeof A_BOARD !== 'undefined' ? A_BOARD : 15);
            if (this.mode === 'hs') {
                const P = this.hs.order.find(p => p.uid === aim.uid);
                if (!P || !P.alive) return;
                if (!P.moves) P.moves = {};
                const hb = this.hs.boards.find(q => q.P === P);
                if (!hb || !hb.cv) return;
                /* 旋转后的打击范围(每按一次 ⟳ 顺时针 90°) */
                let pat = SK.cells;
                for (let i = 0; i < ROT; i++)
                    pat = pat.map(([dr, dc]) => [dc, -dr]);
                /* 已攻击位置也可瞄准: 已打过的格自动跳过 */
                const cells = pat
                  .map(([dr, dc]) => [aim.r + dr, aim.c + dc])
                  .filter(([r, c]) => r >= 0 && r < N && c >= 0 && c < N
                    && !P.moves[r + ',' + c]);
                if (!cells.length) return;   // 无可打击格: 不扣费
                this._skillBusy = true;   // 动画链期间禁止再次开火/结束回合
                this._addEnergy(me, -SK.cost);   // 扣费即时, 条缓变
                this._aim = null;
                let landed = 0, flying = 0;
                const done = () => {
                    if (landed >= cells.length && flying <= 0) {
                        this._skillBusy = false;
                        this._hsDrawAll(); this._syncSkillUI();
                    }
                };
                /* 炮弹从攻击方自己海图中心起飞 */
                const shooterCv = (this.hs.boards
                  .find(q => q.P === this._hsCur()) || {}).cv
                  || this.mineC;
                /* 亡语同款: 每隔 110ms 起飞一炮; 落地 = 结算->重绘(圈叉
                 * 同帧出现)->爆炸; 未中的圈同帧冒粒子飞能量条 */
                cells.forEach((rc2, i2) => {
                    setTimeout(() => {
                        if (this.phase !== 'battle'
                            || !this._skillBusy) return;
                        if (this._ds && this._ds.cur) {   // 亡语回合接管
                            landed++; done();
                            return;
                        }
                        const [r, c] = rc2;
                        const cv = hb.cv;
                        const land = () => {
                            this._hsResolve(P, r, c, this._hsCur());
                            this._redrawBoard(cv);
                            this._skillBoom(cv, r, c);
                            if (this._ds && this._ds.cur) {
                                /* 打中苍蝇: 亡语回合触发 —— 剩余格中止,
                                 * 链毕由 _hsAfterShot 保持自己回合 */
                                this._aim = null;
                                landed++; done();
                                return;
                            }
                            if (P.moves[r + ',' + c] === 'miss') {
                                flying++;
                                this._flyMissParticle(cv, r, c, P.uid,
                                  () => { flying--; done(); });
                            }
                            landed++; done();
                        };
                        this._skillShell(shooterCv, cv, r, c, land);
                    }, i2 * 110);
                });
            } else if (this.mode === 'ai') {
                if (!this.myTurn || this.busy || aim.uid !== 'ai') return;
                const cv = this._enemyCanvas('ai');
                if (!cv) return;
                let pat = SK.cells;
                for (let i = 0; i < ROT; i++)
                    pat = pat.map(([dr, dc]) => [dc, -dr]);
                const cells = pat
                  .map(([dr, dc]) => [aim.r + dr, aim.c + dc])
                  .filter(([r, c]) => r >= 0 && r < N && c >= 0 && c < N
                    && !this.myMoves[r + ',' + c]);
                if (!cells.length) return;   // 无可打击格: 不扣费
                this._skillBusy = true;
                this._addEnergy('me', -SK.cost);
                this._aim = null;
                let landed = 0, flying = 0;
                const done = () => {
                    if (landed >= cells.length && flying <= 0) {
                        this._skillBusy = false;
                        if ((this.enemyObjs || [])
                            .every(o => !o.placed || o.sunk())) {
                            this._endGame('你击沉了对方全部物体，获胜！',
                              'me');
                            return;
                        }
                        if (this.flyOn) {
                            this.myFly = this._wanderFly(this.myFly);
                            this.aiFly = this._wanderFly(this.aiFly);
                        }
                        this.drawAll(); this._syncSkillUI();
                    }
                };
                /* 亡语同款: 每隔 110ms 起飞一炮; 落地 = 结算->重绘(圈叉
                 * 同帧出现)->爆炸; 未中的圈同帧冒粒子飞能量条 */
                cells.forEach((rc2, i2) => {
                    setTimeout(() => {
                        if (this.phase !== 'battle'
                            || !this._skillBusy) return;
                        const [r, c] = rc2;
                        const land = () => {
                            const res = this._resolveAICell(r, c);
                            this.drawAll();
                            this._skillBoom(cv, r, c);
                            if (res === 'fly') {   // 打中苍蝇: 终局
                                this._skillBusy = false;
                                return;
                            }
                            if (res === 'miss') {
                                flying++;
                                this._flyMissParticle(cv, r, c, 'ai',
                                  () => { flying--; done(); });
                            }
                            landed++; done();
                        };
                        /* 炮弹从我方海图中心起飞(自绘弹道, 落地即结算) */
                        this._skillShell(this.mineC, cv, r, c, land);
                    }, i2 * 110);
                });
            }
        },
        /* 魔法粒子: 发光(光环脉冲+亮核), 亡语同款节奏飞向能量条 */
        'game._energyParticle': function (fromX, fromY, toEl, done) {
            if (typeof document === 'undefined' || !toEl
                || !toEl.getBoundingClientRect) {
                if (done) done();
                return;
            }
            if (!document.getElementById('skGlowStyle')) {
                const st = document.createElement('style');
                st.id = 'skGlowStyle';
                st.setAttribute('data-mod-ui', 'skill_mod');
                st.textContent = '@keyframes skGlowP{from{transform:'
                  + 'translate(-50%,-50%) scale(1);opacity:.95}to{'
                  + 'transform:translate(-50%,-50%) scale(1.5);'
                  + 'opacity:.55}}';
                document.head.appendChild(st);
            }
            const w = document.createElement('div');
            /* 文档坐标(absolute): 中途滚动页面粒子也跟得住 */
            const sx = (typeof window !== 'undefined'
              ? window.scrollX : 0);
            const sy = (typeof window !== 'undefined'
              ? window.scrollY : 0);
            w.style.cssText = 'position:absolute;left:' + fromX + 'px;top:'
              + fromY + 'px;z-index:300;pointer-events:none;'
              + 'transform:translate(-50%,-50%);transition:left .52s '
              + 'ease-in,top .52s ease-in,opacity .52s ease-in;';
            const halo = document.createElement('div');
            halo.style.cssText = 'position:absolute;left:0;top:0;width:34px;'
              + 'height:34px;border-radius:50%;transform:translate(-50%,'
              + '-50%);background:radial-gradient(circle,rgba(190,255,140,'
              + '.95) 0%,rgba(120,220,90,.45) 45%,rgba(90,180,70,0) 72%);'
              + 'animation:skGlowP .26s ease-in-out infinite alternate;';
            const core = document.createElement('div');
            core.textContent = '✦';
            core.style.cssText = 'position:absolute;left:0;top:0;transform:'
              + 'translate(-50%,-50%);font-size:17px;color:#eaffd0;'
              + 'text-shadow:0 0 6px #a5f06a,0 0 16px #7fd14a,'
              + '0 0 30px #55a82e;';
            w.append(halo, core);
            document.body.appendChild(w);
            const rect = toEl.getBoundingClientRect();
            requestAnimationFrame(() => {
                w.style.left = (rect.left + rect.width / 2 + sx) + 'px';
                w.style.top = (rect.top + rect.height / 2 + sy) + 'px';
                w.style.opacity = '0.2';
            });
            setTimeout(() => { w.remove(); if (done) done(); }, 550);
        },
        /* 技能炮弹: 亡语同款 DOM 弹道(文档坐标, 520ms 贝塞尔),
         * 落地立即回调 —— 爆炸/标记紧跟着出现, 不等核心动画的迟滞回调 */
        'game._skillShell': function (fromEl, toEl, r, c, done) {
            if (typeof document === 'undefined' || !toEl
                || !toEl.getBoundingClientRect) {
                if (done) done();
                return;
            }
            const N = (typeof A_BOARD !== 'undefined' ? A_BOARD : 15);
            const FLIGHT = 520;
            const sx = (typeof window !== 'undefined'
              ? window.scrollX : 0);
            const sy = (typeof window !== 'undefined'
              ? window.scrollY : 0);
            const to = toEl.getBoundingClientRect();
            const tx = to.left + (c + 0.5) * to.width / N + sx;
            const ty = to.top + (r + 0.5) * to.height / N + sy;
            let sx0 = tx, sy0 = ty - 120;
            if (fromEl && fromEl.getBoundingClientRect) {
                const f = fromEl.getBoundingClientRect();
                sx0 = f.left + f.width / 2 + sx;
                sy0 = f.top + f.height / 2 + sy;
            }
            const el = document.createElement('div');
            el.textContent = '●';
            el.style.cssText = 'position:absolute;left:0;top:0;z-index:430;'
              + 'color:#2b3444;font-size:13px;line-height:1;'
              + 'pointer-events:none;'
              + 'filter:drop-shadow(0 0 4px rgba(0,0,0,.6));'
              + 'transform:translate(' + (sx0 - 6) + 'px,'
              + (sy0 - 6) + 'px);transition:transform ' + FLIGHT
              + 'ms cubic-bezier(.35,.1,.55,.9);';
            document.body.appendChild(el);
            requestAnimationFrame(() => requestAnimationFrame(() => {
                el.style.transform = 'translate(' + (tx - 6) + 'px,'
                  + (ty - 6) + 'px)';
            }));
            setTimeout(() => { el.remove(); if (done) done(); },
              FLIGHT + 30);
        },
        /* 技能爆炸: 文档坐标 DOM 圆环(随滚动而动, ~460ms 自行消散) */
        'game._skillBoom': function (cv, r, c) {
            if (typeof document === 'undefined' || !cv
                || !cv.getBoundingClientRect) return;
            const N = (typeof A_BOARD !== 'undefined' ? A_BOARD : 15);
            const rc = cv.getBoundingClientRect();
            const sx = (typeof window !== 'undefined'
              ? window.scrollX : 0);
            const sy = (typeof window !== 'undefined'
              ? window.scrollY : 0);
            const cell = rc.width / N;
            const x = rc.left + (c + 0.5) * cell + sx;
            const y = rc.top + (r + 0.5) * cell + sy;
            const d = document.createElement('div');
            d.style.cssText = 'position:absolute;left:' + x + 'px;top:'
              + y + 'px;width:' + (cell * 1.6) + 'px;height:'
              + (cell * 1.6) + 'px;margin:' + (-cell * 0.8) + 'px 0 0 '
              + (-cell * 0.8) + 'px;border-radius:50%;pointer-events:'
              + 'none;z-index:420;border:3px solid #ff8a3d;'
              + 'box-shadow:0 0 18px #ffb14d inset,0 0 14px #ff8a3d;'
              + 'transition:transform .42s ease-out,opacity .42s ease-out;';
            document.body.appendChild(d);
            requestAnimationFrame(() => {
                d.style.transform = 'scale(1.55)';
                d.style.opacity = '0';
            });
            setTimeout(() => d.remove(), 460);
        },
        /* 未中圈出现的同一帧: 冒发光粒子飞向该玩家能量条, 入条 +1 */
        'game._flyMissParticle': function (cv, r, c, targetUid, done) {
            const N = (typeof A_BOARD !== 'undefined' ? A_BOARD : 15);
            let fx = 0, fy = 0;
            if (cv && cv.getBoundingClientRect) {
                const rc = cv.getBoundingClientRect();
                const cell = rc.width / N;
                fx = rc.left + (c + 0.5) * cell + window.scrollX;
                fy = rc.top + (r + 0.5) * cell + window.scrollY;
            }
            /* 目标: 被打击者海图下的大能量条 */
            let barEl = null;
            if (this.mode === 'hs' && this.hs) {
                const hb = this.hs.boards
                  .find(q => q.P && q.P.uid === targetUid);
                barEl = hb && hb.box
                  && hb.box.querySelector('.skEnBar');
            } else if (targetUid === 'ai') {
                const ec = this._enemyCanvas && this._enemyCanvas('ai');
                const eb2 = ec && ec.closest
                  ? ec.closest('.boardbox') : null;
                barEl = eb2 && eb2.querySelector('.skEnBar');
            } else {
                const box = this.mineC && this.mineC.closest
                  ? this.mineC.closest('.boardbox') : null;
                barEl = box && box.querySelector('.skEnBar');
            }
            this._energyParticle(fx, fy, barEl, () => {
                this._addEnergy(targetUid, 1);   // 粒子入条 +1
                this._syncSkillUI();             // 条缓变
                if (done) done();
            });
        },
        'game.endTurnSkill': function () {
            if (this.phase !== 'battle' || this._skillBusy) return;
            if (this._ds && this._ds.cur) return;   // 亡语回合: 不可结束
            if (this.mode === 'hs') {
                const me = this._hsCur();
                if (!me) return;
                const o = this.hs.order, k = o.indexOf(me);
                let nxt = null;
                for (let i = 1; i <= o.length; i++) {
                    const q = o[(k + i) % o.length];
                    if (q.alive) { this.hs.turn = o.indexOf(q);
                      nxt = q; break; }
                }
                if (!nxt) return;
                this._addEnergy(nxt.uid, 3);   // 每回合回复三点
                this._aim = null;
                this._hsSyncTurnUI(); this._hsDrawAll();
                this._syncSkillUI();
            } else if (this.mode === 'ai') {
                if (!this.myTurn || this.busy) return;
                this.myTurn = false;
                this._addEnergy('ai', 3);      // 每回合回复三点(与玩家一致)
                this._aim = null;
                this._syncSkillUI();
                this._scheduleAI(600);
            }
        },
        'game._aiSkillStep': function () {
            if (this.phase !== 'battle') return;
            if (this.myTurn) return;   // 回合已归玩家: 定时回调不再行动
            if (this._aiLoop) return;  // 已有技能链在飞: 只等链尾调度,
                                       // 防 _scheduleAI 双链互踩致停摆
            if (this._allSunk && this._allSunk()) {
                this._endGame('你的物体全部被击沉…', 'ai');
                return;
            }
            let sk = null;
            for (const name of NAMES)
                if (this._energyOf('ai') >= SKILLS[name].cost) {
                    sk = name; break;
                }
            if (!sk) { this._endAITurn(); return; }
            let mv = this._aiPreMv; this._aiPreMv = null;
            if (!mv) { try { mv = this._aiPick(); } catch (e) {} }
            if (!mv) mv = this.ai.choose();
            if (!mv) { this._endAITurn(); return; }
            let [r, c] = mv;
            /* AI 的攻击记录在 enemyMoves(核心 _aiResolve 写入仓),
             * 误用 myMoves 会导致已打格重复登记、标记被覆盖 */
            if (this.myMoves[r + ',' + c]
                || this.enemyMoves[r + ',' + c]) {
                let alt = null;
                for (let t = 0; t < 500 && !alt; t++) {
                    const rr = Math.floor(Math.random() * 15);
                    const cc = Math.floor(Math.random() * 15);
                    if (!this.myMoves[rr + ',' + cc]
                        && !this.enemyMoves[rr + ',' + cc]) alt = [rr, cc];
                }
                if (!alt) { this._endAITurn(); return; }
                [r, c] = alt;
            }
            const cells = SKILLS[sk].cells
              .map(([dr, dc]) => [r + dr, c + dc])
              .filter(([rr, cc]) => rr >= 0 && rr < 15 && cc >= 0
                && cc < 15 && !this.myMoves[rr + ',' + cc]
                && !this.enemyMoves[rr + ',' + cc]);
            if (!cells.length) { this._aiSkillStep(); return; }
            this._addEnergy('ai', -SKILLS[sk].cost);   // 有可打格才扣费(与能量条同一存储)
            this._aiLoop = true;
            this._skillFiring = false;
            let landed = 0, flying = 0;
            const done2 = () => {
                if (landed >= cells.length && flying <= 0) {
                    this._aiLoop = false;
                    setTimeout(() => this._aiSkillStep(), 350);
                }
            };
            /* 亡语同款: 每隔 110ms 起飞一炮; 落地 = 结算->重绘(圈叉同帧)
             * ->爆炸; 未中的圈同帧冒粒子飞我方能量条 */
            cells.forEach((rc2, i2) => {
                setTimeout(() => {
                    if (this.phase !== 'battle' || !this._aiLoop)
                        return;
                    const [rr, cc] = rc2;
                    const land = () => {
                        /* 苍蝇机制: AI 打中我方苍蝇 -> 我立即被击杀 */
                        if (this.flyOn && this.myFly
                            && rr === this.myFly.r
                            && cc === this.myFly.c) {
                            this.myMoves[rr + ',' + cc] = 'hit';
                            this.setStatus('你的苍蝇被打中！');
                            this._aiLoop = false;
                            this._endGame('你的苍蝇被打中，你被 AI 击杀…',
                              'ai');
                            return;
                        }
                        const key2 = rr + ',' + cc;
                        const before = this.enemyMoves[key2];
                        if (before === undefined) {
                            this._aiResolve(rr, cc);
                            this.drawAll();
                            this._skillBoom(this.mineC, rr, cc);
                            if (this.enemyMoves[key2] === 'miss') {
                                flying++;
                                this._flyMissParticle(this.mineC, rr, cc,
                                  'me', () => { flying--; done2(); });
                            }
                        } else {
                            /* 已结算格重复落地: 不重复登记(防标记被覆盖) */
                            this.drawAll();
                            this._skillBoom(this.mineC, rr, cc);
                        }
                        landed++; done2();
                    };
                    /* 炮弹从 AI 海图中心起飞(自绘弹道, 落地即结算);
                     * 不再调用标准版 _shellAnim —— 否则双动画重叠 */
                    this._skillShell(this._enemyCanvas('ai'), this.mineC,
                      rr, cc, land);
                }, i2 * 110);
            });
        },
        'game._endAITurn': function () {
            this._aiLoop = false;
            this.myTurn = true;
            this._addEnergy('me', 3);   // 每回合回复三点
            if (this._aiPrecompute) this._aiPrecompute();
            this.setStatus('轮到你');
            this.drawAll(); this._syncSkillUI();
        },
        'game._skBoardBar': function (box, uid) {
            if (!box || !box.querySelector) return;
            const e = this._energyOf(uid);
            let bar = box.querySelector('.skEnBar');
            if (!bar) {
                bar = document.createElement('div');
                bar.className = 'skEnBar';
                bar.style.cssText = 'position:relative;height:16px;'
                  + 'margin:4px auto 6px;width:92%;background:#1b2230;'
                  + 'border:1px solid #3a4a5e;border-radius:8px;'
                  + 'overflow:hidden;';
                bar.innerHTML = '<div class="skEnFill" style="height:100%;'
                  + 'width:33%;transition:width .6s ease;'
                  + 'background:linear-gradient(90deg,#5f9e46,'
                  + '#8fd06a);"></div><div class="skEnTxt" style="position:'
                  + 'absolute;inset:0;text-align:center;font-size:11px;'
                  + 'line-height:16px;color:#eef;">10/30</div>';
                const cv = box.querySelector('canvas');
                if (cv && cv.nextSibling)
                    box.insertBefore(bar, cv.nextSibling);   // 海图下方
                else box.appendChild(bar);
            }
            const fill = bar.querySelector('.skEnFill');
            const txt = bar.querySelector('.skEnTxt');
            if (fill) fill.style.width =
              Math.min(100, e / 30 * 100) + '%';
            if (txt) txt.textContent = e + '/30';
        },
        'game._syncSkillUI': function () {
            if (typeof document === 'undefined') return;
            /* 仅技能模组生效期间隐藏左上角文字提示 */
            try {
                if (document.body) document.body.classList.toggle('skOn',
                  !!(this._skillOn && this._skillOn()));
            } catch (e) {}
            if (this.phase !== 'battle') return;
            /* 每板: 大能量条 + 能量条下面的技能按钮行(共用逻辑) */
            const mkBtns = (box, uid) => {
                if (!box || !box.querySelector) return;
                let row = box.querySelector('.skBtnRow');
                if (!row) {
                    row = document.createElement('div');
                    row.className = 'skBtnRow';
                    row.setAttribute('data-mod-ui', 'skill_mod');
                    row.style.cssText = 'display:flex;gap:6px;'
                      + 'flex-wrap:wrap;justify-content:center;'
                      + 'margin-top:6px;';
                    const base = g.ModEngine.modBase
                      ? g.ModEngine.modBase('skill_mod') : 'mods/';
                    let ki = 0;
                    for (const name of Object.keys(SKILLS)) {
                        ki++;
                        const b = document.createElement('button');
                        b.dataset.sk = name;
                        b.style.cssText = 'display:flex;flex-direction:'
                          + 'column;align-items:center;gap:2px;'
                          + 'background:#1d2530;color:#dfe;border:1px '
                          + 'solid #3a4a5e;border-radius:6px;padding:4px '
                          + '8px;cursor:pointer;';
                        const im = document.createElement('img');
                        im.src = base + 'skill_mod/img/'
                          + encodeURIComponent(name) + '.png';
                        im.style.cssText = 'width:44px;height:30px;'
                          + 'object-fit:contain;';
                        const t = document.createElement('span');
                        t.textContent = ki + '.' + name + ' '
                          + SKILLS[name].cost;
                        t.style.cssText = 'font-size:11px;';
                        b.append(im, t);
                        b.append(im, t);
                        b.style.touchAction = 'none';   // 拖拽防滚动
                        b.onpointerdown = (ev) =>
                          this._skDragStart(ev, name);
                        b.onclick = () => this.fireSkill(name);
                        row.appendChild(b);
                    }
                    const end = document.createElement('button');
                    end.dataset.sk = '__end';
                    end.textContent = '6.结束回合';
                    end.style.cssText = 'background:#3a2a1d;color:#ffd;'
                      + 'border:1px solid #6a5a3e;border-radius:6px;'
                      + 'padding:8px 12px;cursor:pointer;font-size:13px;';
                    end.onclick = () => this.endTurnSkill();
                    row.appendChild(end);
                    /* 旋转按钮: 打击范围顺时针 90° */
                    const rot = document.createElement('button');
                    rot.dataset.sk = '__rot';
                    rot.textContent = '⟳';
                    rot.title = '旋转打击范围(顺时针 90°)';
                    rot.style.cssText = 'background:#1d3a2a;color:#8fd06a;'
                      + 'border:1px solid #3a4a5e;border-radius:6px;'
                      + 'padding:8px 28px;cursor:pointer;font-size:18px;'
                      + 'line-height:1;min-width:72px;';
                    rot.onclick = () => this._skRotate();
                    row.appendChild(rot);
                    box.appendChild(row);
                }
                /* 共用按钮行: 仅当前行动方的板可点 */
                const e = this._energyOf(uid);
                const active = this._isActor(uid);
                const N2 = (typeof A_BOARD !== 'undefined'
                  ? A_BOARD : 15);
                const aim = this._aim;
                let target = null;   // 该板被瞄准时的打击目标(moves 表)
                if (aim) {
                    if (this.mode === 'hs' && this.hs) {
                        const P = this.hs.order
                          .find(p => p.uid === uid);
                        target = (P && P.alive && aim.uid === uid)
                          ? P : null;
                    } else if (this.mode === 'ai' && uid === 'me'
                        && aim.uid === 'ai') {
                        target = { moves: this.myMoves || {} };
                    }
                }
                /* 当前瞄准下该技能是否还有可打击格 */
                const hasShot = (sk) => {
                    if (!aim) return true;
                    let pat = sk.cells;
                    for (let i = 0; i < ROT; i++)
                        pat = pat.map(([dr, dc]) => [dc, -dr]);
                    const mv = target ? target.moves : null;
                    if (!mv) return true;
                    return pat.some(([dr, dc]) => {
                        const r = aim.r + dr, c = aim.c + dc;
                        return r >= 0 && r < N2 && c >= 0 && c < N2
                          && !mv[r + ',' + c];
                    });
                };
                for (const b of row.querySelectorAll('button[data-sk]')) {
                    const sk = SKILLS[b.dataset.sk];
                    let usable = active, red = false;
                    if (active && sk) {
                        if (target && !hasShot(sk)) {
                            red = true;           // 无可打格: 红底禁用
                            usable = false;
                        } else {
                            usable = e >= sk.cost;
                        }
                    }
                    b.disabled = !usable;
                    b.style.background = red ? '#7a1f1f' : '#1d2530';
                    b.style.opacity = usable ? '1' : '.45';
                }
                /* 技能图片随旋转角度同步旋转 */
                for (const im of row.querySelectorAll('button[data-sk] img'))
                    im.style.transform = 'rotate(' + ROT * 90 + 'deg)';
            };
            if (this.mode === 'hs' && this.hs)
                for (const b of this.hs.boards) {
                    this._skBoardBar(b.box, b.P.uid);
                    mkBtns(b.box, b.P.uid);
                }
            else if (this.mode === 'ai') {
                const mc = this.mineC && this.mineC.closest
                  ? this.mineC.closest('.boardbox') : null;
                if (mc) { this._skBoardBar(mc, 'me'); mkBtns(mc, 'me'); }
                const ec = this._enemyCanvas && this._enemyCanvas('ai');
                const eb2 = ec && ec.closest
                  ? ec.closest('.boardbox') : null;
                if (eb2) { this._skBoardBar(eb2, 'ai'); mkBtns(eb2, 'ai'); }
            }
        },
        'game._isActor': function (uid) {
            if (this.mode === 'ai')
                return uid === 'me' && !!this.myTurn;
            const cur = this._hsCur();
            return !!cur && cur.uid === uid;
        },
        /* ⟳ 旋转: 打击范围顺时针 90°, 按钮图片同步旋转 */
        'game._skRotate': function () {
            ROT = (ROT + 1) % 4;
            this._syncSkillUI();
        },
        /* ---- 技能拖拽: 按住按钮拖到敌方海图, 实时预览打击点,
         * 松手开火; 中途空格可旋转 ---- */
        'game._skDragStart': function (e, name) {
            if (!this._skillOn || !this._skillOn()
                || (this._ds && this._ds.cur) || this._skillBusy) return;
            if (e.button !== undefined && e.button !== 0) return;
            this._skDrag = { name, x0: e.clientX, y0: e.clientY,
              lx: e.clientX, ly: e.clientY, moved: false,
              aim: null, dots: [] };
            if (e.preventDefault) e.preventDefault();
        },
        'game._skDragMove': function (e) {
            const d = this._skDrag;
            if (!d) return;
            d.lx = e.clientX; d.ly = e.clientY;
            if (!d.moved && (Math.abs(e.clientX - d.x0) > 6
                || Math.abs(e.clientY - d.y0) > 6)) d.moved = true;
            if (!d.moved) return;
            const t = this._skCellAt(e);
            d.aim = t ? { uid: t.uid, r: t.r, c: t.c } : null;
            this._skDragRender();
        },
        'game._skDragRefresh': function () {
            if (this._skDrag && this._skDrag.moved) this._skDragRender();
        },
        'game._skTargetBoard': function (uid) {
            if (this.mode === 'hs' && this.hs) {
                const me = this._hsCur();
                const b = this.hs.boards
                  .find(q => q.P && q.P.uid === uid);
                return (b && b.P !== me && b.P.alive) ? b : null;
            }
            if (this.mode === 'ai' && uid === 'ai') {
                const cv = this._enemyCanvas('ai');
                return cv ? { P: null, cv } : null;
            }
            return null;
        },
        'game._skDragRender': function () {
            const d = this._skDrag;
            if (!d || typeof document === 'undefined') return;
            while (d.dots.length) {
                const x = d.dots.pop();
                if (x.remove) x.remove();
            }
            const SK = SKILLS[d.name];
            const t = d.aim ? this._skTargetBoard(d.aim.uid) : null;
            if (!t || !SK || !t.cv
                || !t.cv.getBoundingClientRect) return;
            const N = (typeof A_BOARD !== 'undefined' ? A_BOARD : 15);
            let pat = SK.cells;
            for (let i = 0; i < ROT; i++)
                pat = pat.map(([dr, dc]) => [dc, -dr]);
            const rc = t.cv.getBoundingClientRect();
            const cell = rc.width / N;
            const sx = window.scrollX || 0, sy = window.scrollY || 0;
            const moves = (this.mode === 'ai' && d.aim.uid === 'ai')
              ? (this.myMoves || {}) : ((t.P && t.P.moves) || {});
            for (const [dr, dc] of pat) {
                const r = d.aim.r + dr, c = d.aim.c + dc;
                if (r < 0 || r >= N || c < 0 || c >= N) continue;
                const live = !moves[r + ',' + c];
                const dot = document.createElement('div');
                dot.style.cssText = 'position:absolute;width:'
                  + Math.round(cell * 0.7) + 'px;height:'
                  + Math.round(cell * 0.7) + 'px;border-radius:50%;'
                  + 'pointer-events:none;z-index:425;border:2px solid '
                  + (live ? '#ff8a3d' : '#9aa4b2') + ';background:'
                  + (live ? 'rgba(255,138,61,.25)'
                    : 'rgba(120,130,140,.2)')
                  + ';left:' + Math.round(rc.left + (c + 0.15) * cell
                    + sx) + 'px;top:' + Math.round(rc.top
                    + (r + 0.15) * cell + sy) + 'px;';
                document.body.appendChild(dot);
                d.dots.push(dot);
            }
        },
        'game._skCellAt': function (e) {
            const cand = [];
            if (this.mode === 'hs' && this.hs) {
                const me = this._hsCur();
                for (const b of this.hs.boards)
                    if (b.P && b.P.alive && b.P !== me)
                        cand.push({ uid: b.P.uid, cv: b.cv });
            } else if (this.mode === 'ai') {
                cand.push({ uid: 'ai', cv: this._enemyCanvas('ai') });
            }
            const N = (typeof A_BOARD !== 'undefined' ? A_BOARD : 15);
            for (const t of cand) {
                if (!t.cv || !t.cv.getBoundingClientRect) continue;
                const rc = t.cv.getBoundingClientRect();
                if (e.clientX < rc.left || e.clientX > rc.right
                    || e.clientY < rc.top || e.clientY > rc.bottom)
                    continue;
                const c = Math.floor((e.clientX - rc.left)
                  / (rc.width / N));
                const r = Math.floor((e.clientY - rc.top)
                  / (rc.height / N));
                if (r < 0 || r >= N || c < 0 || c >= N) continue;
                return { uid: t.uid, cv: t.cv, r, c };
            }
            return null;
        },
        'game._skDragEnd': function (e) {
            const d = this._skDrag;
            if (!d) return;
            this._skDrag = null;
            while (d.dots.length) {
                const x = d.dots.pop();
                if (x.remove) x.remove();
            }
            if (d.moved && d.aim) {
                this._aim = d.aim;      // 落点即瞄准点, 直接开火
                this.fireSkill(d.name);
            } else if (!d.moved) {
                this.fireSkill(d.name); // 原地点击(click 幂等兜底)
            }
        },
    },
});
})(typeof window !== 'undefined' ? window : global);
