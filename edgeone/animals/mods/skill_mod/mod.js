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

g.ModEngine.registerMod('skill_mod', {
    meta: {
        name: '技能对决',
        apiVersion: 2,
        icon: 'icon.png',   // 封面: 金色闪电 + 打击点
        defaultOn: false,
        desc: '15×15 地图技能玩法: 每人能量条(海图下方大能量条; 开战10/'
            + '每回合+1/上限30), 点击敌方海图放瞄准十字, 下方共用 5 技能'
            + '(五子连珠4/炮3/雷霆大环5/地震8/陨石6)+结束回合; 可多次开火'
            + '无连击; 未命中每圈给被打击者+1 能量; AI 同套规则。'
            + '仅线下轮战与单机 AI 生效。',
    },
    requires: ['mode_default'],

    config: {
        boardSize: 15,
    },

    patches: {
        /* ---- 点击 = 放瞄准十字(不直接开火) ---- */
        'game._hsClick': { wrap: prev => function (P, r, c) {
            try {
                if (this._skillOn && this._skillOn()
                    && this.phase === 'battle' && !this.busy
                    && P && P.alive && P !== this._hsCur()
                    && !P.moves[r + ',' + c]) {
                    this._aim = { uid: P.uid, r, c };
                    this._hsDrawAll();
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
                    if (rc && rc[0] >= 0
                        && !this.myMoves[rc[0] + ',' + rc[1]]) {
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

        /* ---- AI 回合: 能量+技能策略(结束回合=玩家回合) ---- */
        'game._aiTurn': { wrap: prev => function () {
            try {
                if (this._skillOn && this._skillOn()
                    && this.phase === 'battle') {
                    if (this._aiEnergy == null) this._aiEnergy = 10;
                    this._aiSkillStep();
                    return;
                }
            } catch (e) { /* 异常退回原实现 */ }
            return prev.apply(this, arguments);
        } },

        /* ---- 重绘钩子: 刷新技能条/能量条 ---- */
        'game.drawAll': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { this._syncSkillUI(); } catch (e) {}
            return r;
        } },

        /* ---- 热座开战: 能量初始化 ---- */
        'game._hsBattle': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try {
                if (this._skillOn && this._skillOn() && this.hs) {
                    this._energy = {};
                    for (const p of this.hs.order)
                        this._energy[p.uid] = 10;
                }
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
            if (!SK || this.phase !== 'battle') return;
            const me = this._curUid();
            if (!me || this._energyOf(me) < SK.cost) return;
            const aim = this._aim;
            if (!aim || aim.uid === me) return;
            const N = (typeof A_BOARD !== 'undefined' ? A_BOARD : 15);
            if (this.mode === 'hs') {
                const P = this.hs.order.find(p => p.uid === aim.uid);
                if (!P || !P.alive) return;
                if (!P.moves) P.moves = {};
                if (P.moves[aim.r + ',' + aim.c]) {
                    this._aim = null; this._hsDrawAll(); return;
                }
                this._addEnergy(me, -SK.cost);
                let miss = 0;
                for (const [dr, dc] of SK.cells) {
                    const r = aim.r + dr, c = aim.c + dc;
                    if (r < 0 || r >= N || c < 0 || c >= N) continue;
                    if (P.moves[r + ',' + c]) continue;
                    this._hsResolve(P, r, c, this._hsCur());
                    if (P.moves[r + ',' + c] === 'miss') miss++;
                }
                this._addEnergy(P.uid, miss);   // 被打击者: 每圈 +1
                this._aim = null;
                this._hsDrawAll(); this._syncSkillUI();
            } else if (this.mode === 'ai') {
                if (!this.myTurn || this.busy || aim.uid !== 'ai') return;
                if (this.myMoves[aim.r + ',' + aim.c]) {
                    this._aim = null; this.drawAll(); return;
                }
                this._addEnergy('me', -SK.cost);
                let miss = 0;
                for (const [dr, dc] of SK.cells) {
                    const r = aim.r + dr, c = aim.c + dc;
                    if (r < 0 || r >= N || c < 0 || c >= N) continue;
                    if (this.myMoves[r + ',' + c]) continue;
                    const res = this._resolveAICell(r, c);
                    if (res === 'miss') miss++;
                    if (res === 'fly') { this._aim = null; return; }
                }
                this._addEnergy('ai', miss);
                if ((this.enemyObjs || [])
                    .every(o => !o.placed || o.sunk())) {
                    this._aim = null;
                    this._endGame('你击沉了对方全部物体，获胜！', 'me');
                    return;
                }
                if (this.flyOn) {
                    this.myFly = this._wanderFly(this.myFly);
                    this.aiFly = this._wanderFly(this.aiFly);
                }
                this._aim = null;
                this.drawAll(); this._syncSkillUI();
            }
        },
        'game.endTurnSkill': function () {
            if (this.phase !== 'battle') return;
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
                this._addEnergy(nxt.uid, 1);   // 每回合回复一点
                this._aim = null;
                this._hsSyncTurnUI(); this._hsDrawAll();
                this._syncSkillUI();
            } else if (this.mode === 'ai') {
                if (!this.myTurn || this.busy) return;
                this.myTurn = false;
                this._addEnergy('ai', 1);      // 每回合回复一点
                this._aim = null;
                this._syncSkillUI();
                this._scheduleAI(600);
            }
        },
        'game._aiSkillStep': function () {
            if (this.phase !== 'battle') return;
            if (this._allSunk && this._allSunk()) {
                this._endGame('你的物体全部被击沉…', 'ai');
                return;
            }
            let sk = null;
            for (const name of NAMES)
                if (this._aiEnergy >= SKILLS[name].cost) {
                    sk = name; break;
                }
            if (!sk) { this._endAITurn(); return; }
            let mv = this._aiPreMv; this._aiPreMv = null;
            if (!mv) { try { mv = this._aiPick(); } catch (e) {} }
            if (!mv) mv = this.ai.choose();
            if (!mv) { this._endAITurn(); return; }
            let [r, c] = mv;
            if (this.myMoves[r + ',' + c]) {
                let alt = null;
                for (let t = 0; t < 500 && !alt; t++) {
                    const rr = Math.floor(Math.random() * 15);
                    const cc = Math.floor(Math.random() * 15);
                    if (!this.myMoves[rr + ',' + cc]) alt = [rr, cc];
                }
                if (!alt) { this._endAITurn(); return; }
                [r, c] = alt;
            }
            this._aiEnergy -= SKILLS[sk].cost;
            this._aiMiss = 0;
            const cells = SKILLS[sk].cells
              .map(([dr, dc]) => [r + dr, c + dc])
              .filter(([rr, cc]) => rr >= 0 && rr < 15 && cc >= 0
                && cc < 15 && !this.myMoves[rr + ',' + cc]);
            if (!cells.length) { this._aiSkillStep(); return; }
            this._aiLoop = true;
            this._skillFiring = false;
            const fire = (i) => {
                if (this.phase !== 'battle') { this._aiLoop = false;
                  return; }
                if (i >= cells.length) {
                    this._addEnergy('me', this._aiMiss);   // 被打击者: 我
                    this._aiLoop = false;
                    setTimeout(() => this._aiSkillStep(), 350);
                    return;
                }
                const [rr, cc] = cells[i];
                const before = this.myMoves[rr + ',' + cc];
                this._aiResolve(rr, cc);
                if (before === undefined
                    && this.myMoves[rr + ',' + cc] === 'miss')
                    this._aiMiss++;
                setTimeout(() => fire(i + 1), 250);
            };
            fire(0);
        },
        'game._endAITurn': function () {
            this._aiLoop = false;
            this.myTurn = true;
            this._addEnergy('me', 1);   // 每回合回复一点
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
                  + 'width:33%;background:linear-gradient(90deg,#5f9e46,'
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
            let bar = document.getElementById('skillBar');
            if (!bar) {
                bar = document.createElement('div');
                bar.id = 'skillBar';
                bar.style.cssText = 'position:fixed;left:50%;bottom:10px;'
                  + 'transform:translateX(-50%);z-index:210;display:none;'
                  + 'gap:10px;align-items:center;background:rgba(20,26,36,'
                  + '.92);padding:8px 14px;border-radius:10px;';
                const eb = document.createElement('div');
                eb.id = 'skEnergy';
                eb.style.cssText = 'width:90px;';
                eb.innerHTML = '<div id="skEnergyTxt" style="font-size:11px;'
                  + 'color:#cfd;">10/30</div><div style="height:8px;'
                  + 'background:#333;border-radius:4px;overflow:hidden;">'
                  + '<div id="skEnergyFill" style="height:100%;width:33%;'
                  + 'background:#7fc35f;"></div></div>';
                bar.appendChild(eb);
                for (const name of Object.keys(SKILLS)) {
                    const b = document.createElement('button');
                    b.dataset.sk = name;
                    b.style.cssText = 'display:flex;flex-direction:column;'
                      + 'align-items:center;gap:2px;background:#1d2530;'
                      + 'color:#dfe;border:1px solid #3a4a5e;'
                      + 'border-radius:6px;padding:4px 8px;cursor:pointer;';
                    const im = document.createElement('img');
                    im.src = g.ModEngine.modBase
                      ? g.ModEngine.modBase('skill_mod')
                        + 'skill_mod/img/' + encodeURIComponent(name)
                        + '.png'
                      : 'mods/skill_mod/img/' + encodeURIComponent(name)
                        + '.png';
                    im.style.cssText = 'width:44px;height:30px;'
                      + 'object-fit:contain;';
                    const t = document.createElement('span');
                    t.textContent = name + ' ' + SKILLS[name].cost;
                    t.style.cssText = 'font-size:11px;';
                    b.append(im, t);
                    b.onclick = () => this.fireSkill(name);
                    bar.appendChild(b);
                }
                const end = document.createElement('button');
                end.id = 'skEnd';
                end.textContent = '结束回合';
                end.style.cssText = 'background:#3a2a1d;color:#ffd;'
                  + 'border:1px solid #6a5a3e;border-radius:6px;'
                  + 'padding:8px 12px;cursor:pointer;font-size:13px;';
                end.onclick = () => this.endTurnSkill();
                bar.appendChild(end);
                document.body.appendChild(bar);
            }
            const on = this.phase === 'battle'
              && ((this.mode === 'hs' && this.hs)
                || (this.mode === 'ai' && this.myTurn));
            bar.style.display = on ? 'flex' : 'none';
            /* 每板大能量条: 战斗期常显(所有玩家) */
            if (this.phase === 'battle') {
                if (this.mode === 'hs' && this.hs)
                    for (const b of this.hs.boards)
                        this._skBoardBar(b.box, b.P.uid);
                else if (this.mode === 'ai') {
                    const mc = this.mineC && this.mineC.closest
                      ? this.mineC.closest('.boardbox') : null;
                    if (mc) this._skBoardBar(mc, 'me');
                    const ec = this._enemyCanvas && this._enemyCanvas('ai');
                    const eb2 = ec && ec.closest
                      ? ec.closest('.boardbox') : null;
                    if (eb2) this._skBoardBar(eb2, 'ai');
                }
            }
            if (!on) return;
            const uid = this._curUid();
            const e = this._energyOf(uid);
            const fill = document.getElementById('skEnergyFill');
            const txt = document.getElementById('skEnergyTxt');
            if (fill) fill.style.width = Math.min(100, e / 30 * 100) + '%';
            if (txt) txt.textContent = '能量 ' + e + '/30';
            for (const b of bar.querySelectorAll('button[data-sk]')) {
                const sk = SKILLS[b.dataset.sk];
                if (!sk) continue;
                b.disabled = e < sk.cost;
                b.style.opacity = e < sk.cost ? '.45' : '1';
            }
            if (this.mode === 'hs' && this.hs)
                for (const b of this.hs.boards)
                    this._skBoardBar(b.box, b.P.uid);
            else if (this.mode === 'ai') {
                const mc = this.mineC && this.mineC.closest
                  ? this.mineC.closest('.boardbox') : null;
                if (mc) this._skBoardBar(mc, 'me');
                const ec = this._enemyCanvas && this._enemyCanvas('ai');
                const eb2 = ec && ec.closest
                  ? ec.closest('.boardbox') : null;
                if (eb2) this._skBoardBar(eb2, 'ai');
            }
        },
    },
});
})(typeof window !== 'undefined' ? window : global);
