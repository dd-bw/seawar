 /* ===== 现代战争模组 · 大肥鱼究极雪耻版 ===== */
(function (g) {
'use strict';

g.ModEngine.registerMod('mod_modern', {
    meta: { name: '现代战争', apiVersion: 2, defaultOn: false },
    requires: ['mode_default'],
    config: { boardSize: 20, cell: 22 },
    
    // 名字必须全小写，不带任何路径。引擎会自动去找 mods/mod_modern/img/xxx.png
    objects: [
        { name: 'A_m1', label: 'M1艾布拉姆斯', img: 'm1.png', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], adj: [0,0] },
        { name: 'A_f35', label: 'F35闪电II', img: 'f35.png', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], adj: [0,0] },
        { name: 'A_ford', label: '福特级航母', img: 'ford.png', shape: [[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[1,1],[1,2],[1,3],[1,4]], adj: [0,0] },
        { name: 'A_bradley', label: '布雷德利战车', img: 'bradley.png', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], adj: [0,0] },
        { name: 'A_m109', label: 'M109帕拉丁', img: 'm109.png', shape: [[0,0],[0,1],[0,2],[0,3],[1,0],[1,1],[1,2],[1,3]], adj: [0,0] },
        { name: 'A_a10', label: 'A10疣猪', img: 'a10.png', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], adj: [0,0] }
    ],

    rules: {
        layers: {
            'A_m1': { layers: ['lower'], pick: [{ if: { always: true }, layer: 'lower' }], fallback: 'reject' },
            'A_f35': { layers: ['lower'], pick: [{ if: { always: true }, layer: 'lower' }], fallback: 'reject' },
            'A_ford': { layers: ['lower'], pick: [{ if: { always: true }, layer: 'lower' }], fallback: 'reject' },
            'A_bradley': { layers: ['lower'], pick: [{ if: { always: true }, layer: 'lower' }], fallback: 'reject' },
            'A_m109': { layers: ['lower'], pick: [{ if: { always: true }, layer: 'lower' }], fallback: 'reject' },
            'A_a10': { layers: ['lower'], pick: [{ if: { always: true }, layer: 'lower' }], fallback: 'reject' }
        },
        overlap: { sameLayer: [['A_m1', 'A_f35', 'A_ford', 'A_bradley', 'A_m109', 'A_a10']] }
    },

    patches: {
        // 1. 大厅接管
        'game._bindUI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            setTimeout(() => { try { createModernLobby(); } catch (e) {} }, 100);
            /* 快捷键治理(捕获阶段先于原版冒泡监听):
             * P 调试面板对现代战争无用 → 删除;
             * 交接页 Enter 原版直进部署会绕过军火库 → 覆盖为触发军火库按钮 */
            if (typeof window !== 'undefined' && !window._mwKeyBound) {
                window._mwKeyBound = true;
                window.addEventListener('keydown', (e) => {
                    const g2 = window.game;
                    if (!g2) return;
                    const tag = e.target && e.target.tagName;
                    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
                    if (e.key === 'p' || e.key === 'P') {
                        e.stopImmediatePropagation();
                        e.preventDefault();
                        return;
                    }
                    if (e.key === 'Enter'
                        && g2.phase === 'hs-handoff') {
                        /* 军火库/阵营页: 一律拦截原版直进部署, 防跳过;
                         * 阵营页 Enter=继续; 军火库 Enter=选满 6 才确认 */
                        const arm = document.getElementById('mw-armory');
                        const fac = document.getElementById('mw-faction');
                        e.stopImmediatePropagation();
                        e.preventDefault();
                        if (arm) {
                            const cb = document
                              .getElementById('confirm-armory');
                            if (cb && cb.dataset.ready === '1') cb.click();
                        } else if (fac) {
                            const fb = fac.querySelector('.fac-btn');
                            if (fb) fb.click();
                        } else {
                            const myBtn = (document.getElementById('hsOv')
                              || { querySelector: () => null })
                              .querySelector('button[data-mw]');
                            if (myBtn) myBtn.click();
                        }
                        return;
                    }
                }, true);
            }
            return r;
        } },
        'game._backToMenu': { wrap: prev => function(reason) {
            const r = prev.apply(this, arguments);
            try { 
                document.getElementById('attack-dock')?.remove();
                createModernLobby(); 
            } catch (e) {}
            return r;
        } },

        // 2. 独立地形生成（使用 g.Core.genTerrain，避开顶层作用域报错）
        'game.startHotseat': { wrap: prev => function(n) {
            /* 注入现代战争真实单位(带贴图路径): 军火库按 id 过滤,
             * 摆放拖动与对局绘制都吃这份 OBJECTS */
            if (typeof OBJECTS !== 'undefined') {
                OBJECTS.length = 0;
                ARMORY_DATA.A.forEach(u => {
                    OBJECTS.push({ key: u.id, name: u.name,
                      cells: u.shape, _adj: [0, 0],
                      img: (typeof ModEngine !== 'undefined'
                        && ModEngine.modBase
                        ? ModEngine.modBase('mod_modern')
                        : 'mods/') + 'mod_modern/img/'
                        + u.id.slice(2).toLowerCase() + '.png' });
                });
            }
            const r = prev.apply(this, arguments);
            try {
                if (this.mode === 'hs' && this.hs && this.hs.order) {
                    for (let i = 0; i < this.hs.order.length; i++) {
                        if (g.Core && typeof g.Core.genTerrain === 'function') {
                            this.hs.order[i].terrain = g.Core.genTerrain(); // 替换为独立地图
                        }
                        this.hs.order[i]._armorHits = new Set();
                        this.hs.order[i]._usedPatterns = new Set();
                    }
                }
                /* 贴图直装: file:// 下 fetch 被 CORS 禁, <img> 标签不
                 * 受限 —— 直接写入全局 IMG 缓存(键=单位 id), 装完
                 * 重建物体坞并重绘 */
                if (typeof IMG !== 'undefined') {
                    let left = ARMORY_DATA.A.length;
                    const done = () => {
                        if (this._buildDock) this._buildDock();
                        this.drawAll();
                    };
                    ARMORY_DATA.A.forEach(u => {
                        const im = new Image();
                        im.onload = () => { if (--left === 0) done(); };
                        im.onerror = () => { if (--left === 0) done(); };
                        im.src = (typeof ModEngine !== 'undefined'
                          && ModEngine.modBase
                          ? ModEngine.modBase('mod_modern')
                          : 'mods/') + 'mod_modern/img/'
                          + u.id.slice(2).toLowerCase() + '.png';
                        IMG[u.id] = im;
                    });
                } else if (this._buildDock) this._buildDock();
            } catch (e) { console.error('独立地图生成报错:', e); }
            return r;
        } },

        // 2b. 强行覆盖原版攻击方式: 点击敌方海图不再开火,
        // 只允许攻击坞拖放打击范围(技能模组开启时让位给技能瞄准)
        'game._hsClick': { wrap: prev => function(P, r, c) {
            if (this.mode === 'hs'
                && !(this._skillOn && this._skillOn())) return;
            return prev.apply(this, arguments);
        } },

        // 3. 军火库接管
        'game._hsHandoff': { wrap: prev => function() {
            const r = prev.apply(this, arguments);
            const ov = document.getElementById('hsOv');
            if (!ov) return r;
            const origBtn = ov.querySelector('button'); 
            if (origBtn) {
                origBtn.style.display = 'none'; 
                const myBtn = document.createElement('button');
                myBtn.setAttribute('data-mw', '1');   // 快捷键覆盖绑定目标
                myBtn.textContent = '我是' + this.hs.order[this.hs.idx].name + '，选择装备';
                myBtn.style.cssText = 'font-size:16px;padding:10px 22px;margin-top:10px;cursor:pointer;background:#4CAF50;color:#fff;border:none;border-radius:6px;z-index:901;position:relative;';
                
                myBtn.onclick = () => {
                    ov.style.display = 'none';
                    injectFactionUI(ov, this, () => {
                        origBtn.click(); // 触发原版进入 deploy 阶段
                        
                        // 🚨 延迟重建 DOM，让新选中的单位能正确绑定拖拽事件
                        setTimeout(() => {
                            this._buildDock();
                            this.drawAll();
                        }, 50);
                    });
                };
                ov.appendChild(myBtn);
            }
            return r;
        } },

        // 4. 战斗刷新
        'game._hsBattle': { wrap: prev => function() { const r = prev.apply(this, arguments); updateAttackDock(this); return r; } },
        'game._hsAfterShot': { wrap: prev => function(me, keepTurn) { const r = prev.apply(this, arguments); updateAttackDock(this); return r; } },

        // 5. 绘制特殊符号
        'game._drawMarks': { wrap: prev => function(ctx, moves, skip) {
            const CS = (typeof CELL !== 'undefined' ? CELL : 22);
            for (const [key, res] of Object.entries(moves)) {
                if (skip && skip.has(key)) continue;
                const [r, c] = key.split(',').map(Number);
                const x = c * CS, y = r * CS;
                ctx.save();
                ctx.strokeStyle = '#ff2422'; ctx.lineWidth = 3; ctx.shadowColor = 'rgba(255,36,34,.9)'; ctx.shadowBlur = 6;
                if (res === 'hit') {
                    ctx.lineWidth = 6; ctx.beginPath();
                    ctx.moveTo(x + 4, y + 4); ctx.lineTo(x + CS - 4, y + CS - 4);
                    ctx.moveTo(x + CS - 4, y + 4); ctx.lineTo(x + 4, y + CS - 4);
                    ctx.stroke();
                } else if (res === 'miss') {
                    ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x + CS / 2, y + CS / 2, CS / 2.5, 0, 7); ctx.stroke();
                } else if (res === 'armor') {
                    ctx.lineWidth = 5; ctx.strokeRect(x + 4, y + 4, CS - 8, CS - 8);
                } else if (res === 'recon') {
                    ctx.lineWidth = 4; ctx.beginPath();
                    ctx.moveTo(x + CS / 2, y + 5); ctx.lineTo(x + CS - 5, y + CS - 5); ctx.lineTo(x + 5, y + CS - 5);
                    ctx.closePath(); ctx.stroke();
                }
                ctx.restore();
            }
        } }
    }
});

const ARMORY_DATA = {
    A: [
        { id: 'A_m1', name: 'M1艾布拉姆斯', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], traits: '重甲III', stats: { armor: 3, pierce: 0, stealth: 0 }, patterns: [ { name: '3x3伤害', type: 'attack', w: 3, h: 3 } ], desc: '主战坦克。' },
        { id: 'A_f35', name: 'F35闪电II', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], traits: '隐身IV', stats: { armor: 0, pierce: 0, stealth: 4 }, patterns: [ { name: '2x4伤害', type: 'attack', w: 4, h: 2 }, { name: '4x4侦查', type: 'recon', w: 4, h: 4 } ], desc: '隐身战机。' },
        { id: 'A_ford', name: '福特级航母', shape: [[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[1,1],[1,2],[1,3],[1,4]], traits: '重甲II，破甲I', stats: { armor: 2, pierce: 1, stealth: 0 }, patterns: [ { name: '2x6伤害', type: 'attack', w: 6, h: 2 }, { name: '3x4伤害', type: 'attack', w: 4, h: 3 } ], desc: '航母。' },
        { id: 'A_bradley', name: '布雷德利战车', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], traits: '无', stats: { armor: 0, pierce: 0, stealth: 0 }, patterns: [ { name: '1x5伤害', type: 'attack', w: 5, h: 1 }, { name: '2x3伤害', type: 'attack', w: 3, h: 2 } ], desc: '战车。' },
        { id: 'A_m109', name: 'M109帕拉丁', shape: [[0,0],[0,1],[0,2],[0,3],[1,0],[1,1],[1,2],[1,3]], traits: '破甲II', stats: { armor: 0, pierce: 2, stealth: 0 }, patterns: [ { name: '3x3伤害', type: 'attack', w: 3, h: 3 } ], desc: '榴弹炮。' },
        { id: 'A_a10', name: 'A10疣猪', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], traits: '破甲II', stats: { armor: 0, pierce: 2, stealth: 0 }, patterns: [ { name: '1x6伤害', type: 'attack', w: 6, h: 1 }, { name: '2x4伤害', type: 'attack', w: 4, h: 2 } ], desc: '攻击机。' }
    ]
};

function createModernLobby() {
    const oldLobby = document.getElementById('lobby'); if (oldLobby) oldLobby.style.display = 'none'; 
    let lobby = document.getElementById('modern-lobby');
    if (lobby) { lobby.style.display = 'flex'; return; }
    lobby = document.createElement('div');
    lobby.id = 'modern-lobby';
    lobby.style.cssText = 'position:fixed;inset:0;z-index:850;background:#1a1e1a;color:#d4d4d4;display:flex;flex-direction:column;align-items:center;justify-content:center;'; 
    lobby.innerHTML = `
        <div style="text-align:center;margin-bottom:50px;"><h1 style="color:#4CAF50;letter-spacing:4px;font-size:48px;margin:0;">现代战争</h1></div>
        <div style="display:flex;align-items:center;background:#2a2e2a;padding:20px 40px;border-radius:12px;border:2px solid #4CAF50;margin-bottom:40px;">
            <span style="font-size:20px;color:#ccc;margin-right:20px;">参战人数：</span>
            <button id="mwDec" style="width:50px;height:50px;font-size:28px;background:transparent;color:#4CAF50;border:2px solid #4CAF50;border-radius:6px;cursor:pointer;">-</button>
            <span id="mw-count" style="width:80px;text-align:center;font-size:32px;color:#fff;">2</span>
            <button id="mwInc" style="width:50px;height:50px;font-size:28px;background:transparent;color:#4CAF50;border:2px solid #4CAF50;border-radius:6px;cursor:pointer;">+</button>
        </div>
        <button id="mwStart" style="padding:20px 80px;font-size:28px;background:#4CAF50;color:#1a1e1a;border:none;border-radius:12px;cursor:pointer;margin-bottom:20px;box-shadow:0 6px 20px rgba(76,175,80,.5);">开始轮战</button>
        <button onclick="if(window.game) window.game._openMods()" style="padding:10px 30px;font-size:16px;background:#26303e;color:#9ab;border:1px solid #456;border-radius:6px;cursor:pointer;">模组管理器</button>
    `;
    document.body.appendChild(lobby);
    let playerCount = 2;
    const cnt = lobby.querySelector('#mw-count');
    lobby.querySelector('#mwDec').onclick = () => { playerCount = Math.max(2, playerCount - 1); cnt.textContent = playerCount; };
    lobby.querySelector('#mwInc').onclick = () => { playerCount = Math.min(8, playerCount + 1); cnt.textContent = playerCount; };
    lobby.querySelector('#mwStart').onclick = () => { lobby.style.display = 'none'; if (g.game) g.game.startHotseat(playerCount); };
}

function injectFactionUI(ov, gameInstance, onComplete) {
    ov.innerHTML = ''; ov.style.display = 'flex'; ov.style.zIndex = '850'; 
    const facDiv = document.createElement('div'); facDiv.id = 'mw-faction'; facDiv.style.cssText = 'display:flex;flex-direction:column;align-items:center;';
    facDiv.innerHTML = `<h2 style="color:#3498db;font-size:32px;margin-bottom:30px;">请选择阵营</h2>
        <div style="display:flex;gap:30px;">
            <button class="fac-btn" style="padding:20px 50px;font-size:24px;background:transparent;color:#fff;border:3px solid #4CAF50;border-radius:12px;cursor:pointer;">阵营 A</button>
        </div>`;
    ov.appendChild(facDiv);
    facDiv.querySelector('.fac-btn').onclick = () => { facDiv.style.display = 'none'; showArmory(ov, 'A', gameInstance, onComplete); };
}

function showArmory(ov, faction, gameInstance, onComplete) {
    let selectedIds = [];
    const units = ARMORY_DATA[faction] || [];
    const armoryDiv = document.createElement('div');
    armoryDiv.id = 'mw-armory';
    armoryDiv.style.cssText = 'display:flex;flex-direction:column;width:100%;height:100%;background:#1a1e1a;padding:30px;box-sizing:border-box;';
    
    armoryDiv.innerHTML = `
        <div style="display:flex;justify-content:space-between;margin-bottom:20px;">
            <h2 style="color:#e67e22;margin:0;font-size:36px;">军火库</h2>
            <div style="color:#ccc;font-size:22px;">已选: <span id="arm-count" style="color:#4CAF50;font-size:30px;">0</span>/6</div>
        </div>
        <div style="display:flex;flex:1;gap:30px;min-height:0;">
            <div id="gridArea" style="flex:1;background:#222;border-radius:12px;padding:30px;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill, minmax(220px, 1fr));gap:30px;align-content:start;"></div>
            <div style="width:360px;background:#222;border-radius:12px;padding:20px;display:flex;flex-direction:column;">
                <h3 style="color:#3498db;text-align:center;font-size:26px;margin-top:0;">已选装备</h3>
                <div id="selected-list" style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:15px;"></div>
            </div>
        </div>
        <div style="margin-top:20px;text-align:center;"><button id="confirm-armory" style="padding:20px 100px;font-size:28px;background:#555;color:#aaa;border:none;border-radius:12px;cursor:not-allowed;transition:all 0.2s;">确认部署</button></div>
    `;
    ov.appendChild(armoryDiv);

    const gridArea = armoryDiv.querySelector('#gridArea');
    const listDiv = armoryDiv.querySelector('#selected-list');
    const confirmBtn = armoryDiv.querySelector('#confirm-armory');

    const render = () => {
        gridArea.innerHTML = '';
        units.forEach(u => {
            const isSelected = selectedIds.includes(u.id);
            const card = document.createElement('div');
            card.style.cssText = `background:${isSelected ? '#1e2f1e' : '#111'};border:3px solid ${isSelected ? '#4CAF50' : '#444'};padding:20px;border-radius:12px;cursor:pointer;text-align:center;position:relative;transition:all 0.2s;`;
            
            let maxR=0,maxC=0; u.shape.forEach(([r,c])=>{maxR=Math.max(maxR,r);maxC=Math.max(maxC,c);});
            let shapeHTML = `<div style="position:relative;width:${(maxC+1)*16}px;height:${(maxR+1)*16}px;margin:15px auto;">`;
            u.shape.forEach(([r,c])=>{shapeHTML+=`<div style="position:absolute;left:${c*16}px;top:${r*16}px;width:14px;height:14px;background:${isSelected?'#4CAF50':'#888'};border-radius:3px;"></div>`;});
            shapeHTML += `</div>`;

            card.innerHTML = `
                <div style="font-weight:bold;font-size:24px;color:#fff;margin-bottom:5px;">${u.name}</div>
                ${shapeHTML}
                <div style="font-size:18px;color:#e67e22;font-weight:bold;margin-top:8px;">${u.traits}</div>
            `;
            
            let hoverTimer = null;
            const tooltip = document.createElement('div');
            tooltip.style.cssText = 'display:none;position:absolute;bottom:100%;left:50%;transform:translateX(-50%);margin-bottom:15px;background:rgba(0,0,0,0.95);border:2px solid #4CAF50;color:#ccc;padding:20px;border-radius:8px;width:320px;font-size:18px;text-align:left;white-space:pre-wrap;z-index:10000;pointer-events:none;box-shadow:0 10px 30px rgba(0,0,0,0.8);';
            tooltip.innerHTML = `<b style="color:#fff;font-size:22px;">${u.name} 属性详情：</b><br><br>${u.desc}`;
            card.appendChild(tooltip);
            card.onmouseenter = () => { hoverTimer = setTimeout(() => { tooltip.style.display = 'block'; }, 500); };
            card.onmouseleave = () => { clearTimeout(hoverTimer); tooltip.style.display = 'none'; };

            card.onclick = () => {
                if (selectedIds.includes(u.id)) { selectedIds = selectedIds.filter(id => id !== u.id); } 
                else { if (selectedIds.length >= 6) return alert("最多6个"); selectedIds.push(u.id); }
                render();
            };
            gridArea.appendChild(card);
        });

        listDiv.innerHTML = '';
        selectedIds.forEach(id => {
            const u = units.find(x => x.id === id);
            const item = document.createElement('div');
            item.style.cssText = 'background:#333;padding:15px;border-radius:8px;display:flex;justify-content:space-between;border-left:8px solid #4CAF50;';
            item.innerHTML = `<span style="color:#fff;font-size:20px;font-weight:bold;">${u.name}</span><span style="color:#e74c3c;cursor:pointer;font-size:28px;">×</span>`;
            item.querySelector('span:last-child').onclick = () => { selectedIds = selectedIds.filter(x => x !== id); render(); };
            listDiv.appendChild(item);
        });

        armoryDiv.querySelector('#arm-count').textContent = selectedIds.length;
        confirmBtn.dataset.ready = selectedIds.length === 6 ? '1' : '0';
        if (selectedIds.length === 6) { confirmBtn.style.background='#4CAF50'; confirmBtn.style.color='#fff'; confirmBtn.style.cursor='pointer'; confirmBtn.style.boxShadow='0 0 25px rgba(76,175,80,0.8)'; } 
        else { confirmBtn.style.background='#555'; confirmBtn.style.color='#aaa'; confirmBtn.style.cursor='not-allowed'; confirmBtn.style.boxShadow='none'; }
    };

    render();

    confirmBtn.onclick = () => {
        if (selectedIds.length !== 6) return;
        try {
            const P = gameInstance.hs.order[gameInstance.hs.idx]; 
            
            // 从原版现有的 AObject 实例中过滤出我们选的 6 个！
            P.objs = P.objs.filter(o => selectedIds.includes(o.key));
            
            // 绑定攻击模式
            P.objs.forEach(o => {
                const data = units.find(u => u.id === o.key);
                if (data) {
                    o.traitsStr = data.traits;
                    o.patterns = data.patterns;
                    o.stats = data.stats;
                }
            });
            gameInstance.myObjs = P.objs;

            // 全局 OBJECTS 已由 startHotseat 注入正确单位(含贴图路径),
            // 此处不再重建 —— 旧代码 cells:o.base 为 undefined 会毁掉绘制
        } catch (e) { console.error(e); }

        ov.style.display = 'none';
        onComplete();
    };
}

let dragState = null;
function updateAttackDock(gameInstance) {
    let dock = document.getElementById('attack-dock');
    if (gameInstance.phase !== 'battle') { if (dock) dock.remove(); return; }
    const me = gameInstance._hsCur(); if (!me) return;
    if (!me._usedPatterns) me._usedPatterns = new Set();
    if (!dock) { dock = document.createElement('div'); dock.id = 'attack-dock'; dock.style.cssText = 'position:fixed;bottom:15px;left:50%;transform:translateX(-50%);z-index:9000;display:flex;gap:20px;background:rgba(10,15,10,0.9);padding:15px 25px;border-radius:12px;border:2px solid #3498db;'; document.body.appendChild(dock); }
    /* 一回合每列挑一个: 行动方变化时重置列使用状态(keepTurn 同一玩家不重置) */
    if (dock.dataset.cur !== me.uid) { me._usedCols = new Set(); dock.dataset.cur = me.uid; }
    dock.innerHTML = '';
    me.objs.forEach(obj => {
        if (!obj.placed || obj.sunk() || !obj.patterns) return;
        const unitCol = document.createElement('div'); unitCol.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;';
        unitCol.innerHTML = `<div style="color:#fff;font-size:14px;font-weight:bold;">${obj.name}</div>`;
        obj.patterns.forEach((pat, idx) => {
            const btn = document.createElement('div');
            const isUsed = me._usedPatterns.has(obj.key + '_' + idx)
              || (me._usedCols && me._usedCols.has(obj.key));
            btn.style.cssText = `padding:8px 12px;border-radius:6px;font-size:14px;cursor:${isUsed ? 'not-allowed' : 'pointer'};border:2px solid; width:100px; text-align:center; font-weight:bold; touch-action:none; user-select:none;`;
            btn.innerHTML = pat.name;
            if (isUsed) { btn.style.background = '#333'; btn.style.color = '#666'; btn.style.borderColor = '#444'; } 
            else {
                btn.style.background = pat.type === 'attack' ? '#4a1515' : '#15304a'; btn.style.color = pat.type === 'attack' ? '#ff6b6b' : '#6bafff'; btn.style.borderColor = pat.type === 'attack' ? '#ff2422' : '#3498db';
                btn.onpointerdown = (e) => startAttackDrag(e, gameInstance, me, obj, pat, idx);
            }
            unitCol.appendChild(btn);
        });
        dock.appendChild(unitCol);
    });
}
function startAttackDrag(e, gameInstance, me, obj, pat, patIdx) {
    /* 一回合每列限一次 + 沉列/未摆放列不参与(防御) */
    if (!obj.placed || obj.sunk()) return;
    if (me._usedCols && me._usedCols.has(obj.key)) return;
    e.preventDefault(); dragState = { gameInstance, me, obj, pat, patIdx, ghost: null, moved: false, x0: e.clientX, y0: e.clientY };
    const ghost = document.createElement('div');
    ghost.style.cssText = `position:fixed;pointer-events:none;z-index:9999;display:grid;grid-template-columns:repeat(${pat.w}, ${g.CELL}px);grid-template-rows:repeat(${pat.h}, ${g.CELL}px);gap:1px;opacity:0.7;`;
    for (let r = 0; r < pat.h; r++) for (let c = 0; c < pat.w; c++) ghost.innerHTML += `<div style="background:${pat.type === 'attack' ? 'rgba(255,50,50,0.5)' : 'rgba(50,150,255,0.5)'};border:1px solid #fff;"></div>`;
    document.body.appendChild(ghost); dragState.ghost = ghost;
    moveAttackGhost(e);
    /* 指针捕获: 触摸/鼠标都把后续事件固定到按钮上,
     * 防浏览器滚动手势抢占导致 pointerup 丢失(无法释放) */
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    document.addEventListener('pointermove', moveAttackGhost); document.addEventListener('pointerup', dropAttack);
    document.addEventListener('pointercancel', cancelAttackDrag);
}
function cancelAttackDrag() {
    document.removeEventListener('pointermove', moveAttackGhost); document.removeEventListener('pointerup', dropAttack);
    document.removeEventListener('pointercancel', cancelAttackDrag);
    if (dragState) { if (dragState.ghost) dragState.ghost.remove();
      while (dragState.cells && dragState.cells.length) {
        const x = dragState.cells.pop(); if (x.remove) x.remove(); }
      dragState = null; }
}
function moveAttackGhost(e) {
    if (!dragState || !dragState.ghost) return;
    if (!dragState.moved && (Math.abs(e.clientX - dragState.x0) > 6
        || Math.abs(e.clientY - dragState.y0) > 6)) dragState.moved = true;
    const rect = dragState.ghost.getBoundingClientRect();
    dragState.ghost.style.left = (e.clientX - rect.width / 2) + 'px'; dragState.ghost.style.top = (e.clientY - rect.height / 2) + 'px';
    renderAttackCells(e);   // 网格半透明白格预览(类似摆放)
}
/* 目标海图上的半透明白格预览: 文档坐标 DOM 覆盖层, 随滚动 */
function renderAttackCells(e) {
    if (typeof document === 'undefined') return;
    const ds = dragState; if (!ds) return;
    ds.cells = ds.cells || [];
    while (ds.cells.length) { const x = ds.cells.pop(); if (x.remove) x.remove(); }
    const g2 = ds.gameInstance, me = ds.me;
    const AB = (typeof A_BOARD !== 'undefined' ? A_BOARD : 20);
    for (const b of (g2.hs && g2.hs.boards) || []) {
        if (!b.P || !b.P.alive || b.P === me || !b.cv) continue;
        const rc = b.cv.getBoundingClientRect();
        if (e.clientX < rc.left || e.clientX > rc.right
            || e.clientY < rc.top || e.clientY > rc.bottom) continue;
        const cellW = rc.width / AB, cellH = rc.height / AB;
        const centerC = Math.floor((e.clientX - rc.left) / cellW);
        const centerR = Math.floor((e.clientY - rc.top) / cellH);
        const sx = window.scrollX || 0, sy = window.scrollY || 0;
        for (let r = 0; r < ds.pat.h; r++)
            for (let c = 0; c < ds.pat.w; c++) {
                const nr = centerR - Math.floor(ds.pat.h / 2) + r;
                const nc = centerC - Math.floor(ds.pat.w / 2) + c;
                if (nr < 0 || nr >= AB || nc < 0 || nc >= AB) continue;
                const d = document.createElement('div');
                d.style.cssText = 'position:absolute;pointer-events:'
                  + 'none;z-index:424;background:rgba(255,255,255,.45);'
                  + 'border:1px solid rgba(255,255,255,.7);left:'
                  + Math.round(rc.left + nc * cellW + sx) + 'px;top:'
                  + Math.round(rc.top + nr * cellH + sy) + 'px;width:'
                  + Math.round(cellW) + 'px;height:'
                  + Math.round(cellH) + 'px;';
                document.body.appendChild(d);
                ds.cells.push(d);
            }
        break;
    }
}
function dropAttack(e) {
    document.removeEventListener('pointermove', moveAttackGhost); document.removeEventListener('pointerup', dropAttack);
    document.removeEventListener('pointercancel', cancelAttackDrag);
    if (!dragState) return; if (dragState.ghost) dragState.ghost.remove();
    while (dragState.cells && dragState.cells.length) {
        const x = dragState.cells.pop(); if (x.remove) x.remove(); }
    const { gameInstance, me, obj, pat, patIdx } = dragState;
    /* 只允许拖放施放: 原地点击(未拖动)不开火; 列限拦截双保险 */
    if (!dragState.moved || (me._usedCols && me._usedCols.has(obj.key))) { dragState = null; return; }
    /* 矩形命中: 直接按各海图包围盒判定落点,
     * 不依赖 elementFromPoint(防 ghost/遮挡导致命中失败) */
    const AB = (typeof A_BOARD !== 'undefined' ? A_BOARD : 20);
    for (const b of (gameInstance.hs && gameInstance.hs.boards) || []) {
        if (!b.P || !b.P.alive || b.P === me || !b.cv) continue;
        const rc = b.cv.getBoundingClientRect();
        if (e.clientX < rc.left || e.clientX > rc.right
            || e.clientY < rc.top || e.clientY > rc.bottom) continue;
        const cellW = rc.width / AB;
        const centerC = Math.floor((e.clientX - rc.left) / cellW);
        const centerR = Math.floor((e.clientY - rc.top) / (rc.height / AB));
        executeAreaAttack(gameInstance, me, b.P, centerR - Math.floor(pat.h / 2), centerC - Math.floor(pat.w / 2), pat, obj);
        me._usedPatterns.add(obj.key + '_' + patIdx);
        if (!me._usedCols) me._usedCols = new Set();
        me._usedCols.add(obj.key);   // 一回合每列限一次
        updateAttackDock(gameInstance);
        break;
    }
    dragState = null;
}
function executeAreaAttack(gameInstance, me, P, startR, startC, pat, obj) {
    const AB = (typeof A_BOARD !== 'undefined' ? A_BOARD : 20);
    if (obj && me._usedCols && me._usedCols.has(obj.key)) return;
    
    // 获取攻击方的破甲值
    const attackerPierce = (obj && obj.stats && obj.stats.pierce) ? obj.stats.pierce : 0;

    gameInstance.busy = true; let delay = 0, hitCount = 0, reconFound = false; const targets = [];
    for (let r = 0; r < pat.h; r++) for (let c = 0; c < pat.w; c++) { const nr = startR + r, nc = startC + c; if (nr >= 0 && nr < AB && nc >= 0 && nc < AB) targets.push([nr, nc]); }
    
    targets.forEach(([nr, nc]) => {
        setTimeout(() => {
            const cellKey = nr + ',' + nc; 
            const covers = P.objs.filter(o => o.placed && o.cells().some(([rr, cc]) => rr === nr && cc === nc));
            
            if (pat.type === 'recon') {
                // ========= 侦查判定 =========
                if (covers.length > 0) {
                    let shown = false;
                    covers.forEach(o => {
                        // 兜底：如果没传 stats，尝试从 traitsStr 里解析隐身
                        let baseStealth = 0;
                        if (o.stats && o.stats.stealth !== undefined) {
                            baseStealth = o.stats.stealth;
                        } else if (o.traitsStr && o.traitsStr.includes('隐身')) {
                            baseStealth = 4; // 默认给 4 级
                        }

                        if (o._stealthLeft === undefined) o._stealthLeft = baseStealth;
                        
                        if (o._stealthLeft > 0) {
                            o._stealthLeft--; // 消耗1点隐身
                        } else {
                            shown = true; // 隐身耗尽，显形
                        }
                    });
                    if (shown) { 
                        P.moves[cellKey] = 'recon'; 
                        reconFound = true; 
                    }
                }
            } else {
                // ========= 火力伤害判定 =========
                if (covers.length > 0) {
                    let isArmorBlocked = false;
                    let armorMsg = '';
                    
                    covers.forEach(o => {
                        // 兜底：如果没传 stats，尝试从 traitsStr 里解析重甲
                        let baseArmor = 0;
                        if (o.stats && o.stats.armor !== undefined) {
                            baseArmor = o.stats.armor;
                        } else if (o.traitsStr && o.traitsStr.includes('重甲')) {
                            baseArmor = 3; 
                        }

                        if (o._armorLeft === undefined) o._armorLeft = baseArmor;
                        
                        // 计算破甲后的有效护甲
                        const effectiveArmor = Math.max(0, o._armorLeft - attackerPierce);
                        
                        if (effectiveArmor > 0) {
                            isArmorBlocked = true; 
                            o._armorLeft--; // 扣除1点护甲
                            armorMsg = `[${o.name}] 护甲抵挡了伤害！剩余护甲: ${o._armorLeft}`;
                        } else {
                            o._armorLeft = 0; // 护甲到底，保持为0
                        }
                    });
                    
                    if (isArmorBlocked) {
                        P.moves[cellKey] = 'armor'; // 空心方块
                        gameInstance.setStatus(armorMsg); // 在状态栏提示
                    } else {
                        P.moves[cellKey] = 'hit';   // 红叉
                        covers.forEach(o => o.hits.add(nr + ',' + nc));
                        hitCount++;
                    }
                } else { 
                    P.moves[cellKey] = 'miss'; 
                }
            }
            gameInstance._hsDrawAll();
        }, delay); 
        delay += 80;
    });
    
    setTimeout(() => {
        if (P.objs.every(o => !o.placed || o.sunk())) { 
            P.alive = false; gameInstance.setStatus(me.name + ' 摧毁了 ' + P.name + '！'); 
        } else { 
            gameInstance.setStatus(pat.type === 'recon' ? (reconFound ? '发现目标' : '未发现') : (hitCount > 0 ? '命中！' : '未命中')); 
        }
        for (const o of P.objs)
            if (o.placed && o.sunk())
                gameInstance._sunkPush(P.uid, [{ key: o.key, rot: o.rot || 0, mirror: o.mirror || 0, r: o.r, c: o.c }]);
        gameInstance.busy = false;
        
        // 回合判定逻辑
        const usableCols = me.objs.filter(o => o.placed && !o.sunk() && o.patterns && o.patterns.length);
        const allUsed = usableCols.every(o => me._usedCols && me._usedCols.has(o.key));
        const keepTurn = !allUsed;
        
        if (!keepTurn || !P.alive) { 
            const next = gameInstance.hs.order[(gameInstance.hs.order.indexOf(me) + 1) % gameInstance.hs.order.length]; 
            if (next) next._usedPatterns = new Set(); 
        }
        gameInstance._hsAfterShot(me, keepTurn && P.alive); 
        gameInstance._hsDrawAll();
    }, delay + 100);
}
})(typeof window !== 'undefined' ? window : global);