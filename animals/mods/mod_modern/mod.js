/* ===== 现代战争模组 · 拖拽攻击网格 + 多模式失效机制 ===== */
(function (g) {
'use strict';

g.ModEngine.registerMod('mod_modern', {
    meta: {
        name: '现代战争',
        apiVersion: 2,
        defaultOn: false,
        desc: '实装拖拽攻击网格、侦查模式、多词条判定。'
    },
    requires: ['mode_default'],

    config: { boardSize: 20, cell: 22 },
    objects: [],

    patches: {
        // 1. 接管启动 UI
        'game._bindUI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { createModernLobby(); } catch (e) {}
            return r;
        } },

        // 2. 退出对局，拦截原版大厅
        'game._backToMenu': { wrap: prev => function(reason) {
            const r = prev.apply(this, arguments);
            try { 
                const lobby = document.getElementById('lobby');
                if (lobby) lobby.classList.add('hidden');
                const dock = document.getElementById('attack-dock');
                if (dock) dock.remove();
                createModernLobby(); 
            } catch (e) {}
            return r;
        } },

        // 3. 独立地形生成
        'game.startHotseat': { wrap: prev => function(n) {
            const r = prev.apply(this, arguments);
            try {
                if (this.mode === 'hs' && this.hs && this.hs.order) {
                    for (let i = 0; i < this.hs.order.length; i++) {
                        this.hs.order[i].terrain = g.genTerrain();
                        this.hs.order[i]._armorHits = new Set();
                    }
                }
            } catch (e) {}
            return r;
        } },

        // 4. 拦截交接界面
        'game._hsHandoff': { wrap: prev => function() {
            const r = prev.apply(this, arguments);
            try {
                const ov = document.getElementById('hsOv');
                if (ov) {
                    const origBtn = ov.querySelector('button');
                    if (origBtn) {
                        origBtn.style.display = 'none';
                        injectFactionUI(ov, this, () => {
                            origBtn.style.display = '';
                            origBtn.click();
                        });
                    }
                }
            } catch (e) {}
            return r;
        } },

        // 5. 进入战斗，接管回合刷新与攻击栏生成
        'game._hsBattle': { wrap: prev => function() {
            const r = prev.apply(this, arguments);
            updateAttackDock(this);
            return r;
        } },

        'game._hsAfterShot': { wrap: prev => function(me, keepTurn) {
            const r = prev.apply(this, arguments);
            updateAttackDock(this); // 结算完毕后刷新攻击栏（清空使用状态或切换玩家）
            return r;
        } },

        // 6. 放大圈、叉、空心方块、空心三角
        'game._drawMarks': { wrap: prev => function(ctx, moves, skip) {
            for (const [key, res] of Object.entries(moves)) {
                if (skip && skip.has(key)) continue;
                const [r, c] = key.split(',').map(Number);
                const x = c * g.CELL, y = r * g.CELL;
                
                ctx.save();
                ctx.strokeStyle = '#ff2422';
                ctx.lineWidth = 3;
                ctx.shadowColor = 'rgba(255,36,34,.9)';
                ctx.shadowBlur = 6;

                if (res === 'hit') {
                    ctx.lineWidth = 6; 
                    ctx.beginPath();
                    ctx.moveTo(x + 4, y + 4); ctx.lineTo(x + g.CELL - 4, y + g.CELL - 4);
                    ctx.moveTo(x + g.CELL - 4, y + 4); ctx.lineTo(x + 4, y + g.CELL - 4);
                    ctx.stroke();
                } else if (res === 'miss') {
                    ctx.lineWidth = 4;
                    ctx.beginPath();
                    ctx.arc(x + g.CELL / 2, y + g.CELL / 2, g.CELL / 2.5, 0, 7);
                    ctx.stroke();
                } else if (res === 'armor') {
                    ctx.lineWidth = 5;
                    ctx.strokeRect(x + 4, y + 4, g.CELL - 8, g.CELL - 8);
                } else if (res === 'recon') {
                    ctx.lineWidth = 4;
                    ctx.beginPath();
                    ctx.moveTo(x + g.CELL / 2, y + 5);
                    ctx.lineTo(x + g.CELL - 5, y + g.CELL - 5);
                    ctx.lineTo(x + 5, y + g.CELL - 5);
                    ctx.closePath();
                    ctx.stroke();
                }
                ctx.restore();
            }
        } },

        // 7. 禁用原版的点击开火逻辑（完全由我们的拖拽接管）
        'game._hsClick': { wrap: prev => function() { return; } }
    }
});

/* ================= 拖拽攻击网格与 UI 交互 ================= */
let dragState = null; // 记录当前拖拽的状态

function updateAttackDock(gameInstance) {
    let dock = document.getElementById('attack-dock');
    if (gameInstance.phase !== 'battle') {
        if (dock) dock.remove();
        return;
    }

    const me = gameInstance._hsCur();
    if (!me) return;

    if (!dock) {
        dock = document.createElement('div');
        dock.id = 'attack-dock';
        // 横向排列：不同单位；纵向排列：同一单位的不同模式
        dock.style.cssText = 'position:fixed;bottom:15px;left:50%;transform:translateX(-50%);z-index:9000;display:flex;flex-direction:row;gap:20px;background:rgba(10,15,10,0.9);padding:15px 25px;border-radius:12px;border:2px solid #3498db;box-shadow:0 0 20px rgba(52,152,219,0.5);';
        document.body.appendChild(dock);
    }

    dock.innerHTML = '';

    // 如果当前玩家还没有初始化模式使用状态，则初始化
    if (!me._usedPatterns) me._usedPatterns = new Set();

    me.objs.forEach(obj => {
        if (!obj.placed || obj.sunk()) return;
        
        const unitData = ARMORY_DATA.A.find(u => u.id === obj.key);
        if (!unitData || !unitData.patterns) return;

        // 单位容器（纵向排列）
        const unitCol = document.createElement('div');
        unitCol.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;';
        
        const title = document.createElement('div');
        title.textContent = obj.name;
        title.style.cssText = 'color:#fff;font-size:14px;font-weight:bold;margin-bottom:5px;';
        unitCol.appendChild(title);

        unitData.patterns.forEach((pat, idx) => {
            const btn = document.createElement('div');
            const isUsed = me._usedPatterns.has(obj.key + '_' + idx);
            
            btn.style.cssText = `padding:8px 12px;border-radius:6px;font-size:14px;cursor:${isUsed ? 'not-allowed' : 'pointer'};border:2px solid; transition:all 0.2s; text-align:center; width:100px;`;
            btn.innerHTML = `<div style="font-weight:bold;">${pat.name}</div>`;

            if (isUsed) {
                btn.style.background = '#333'; btn.style.color = '#666'; btn.style.borderColor = '#444';
            } else {
                if (pat.type === 'attack') {
                    btn.style.background = '#4a1515'; btn.style.color = '#ff6b6b'; btn.style.borderColor = '#ff2422';
                } else {
                    btn.style.background = '#15304a'; btn.style.color = '#6bafff'; btn.style.borderColor = '#3498db';
                }
                // 绑定拖拽事件
                btn.onpointerdown = (e) => startAttackDrag(e, gameInstance, me, obj, unitData, pat, idx);
            }
            unitCol.appendChild(btn);
        });
        dock.appendChild(unitCol);
    });
}

function startAttackDrag(e, gameInstance, me, obj, unitData, pat, patIdx) {
    e.preventDefault();
    dragState = { gameInstance, me, obj, unitData, pat, patIdx, ghost: null };

    // 创建跟随鼠标的网格幽灵
    const ghost = document.createElement('div');
    ghost.style.cssText = `position:fixed;pointer-events:none;z-index:9999;display:grid;grid-template-columns:repeat(${pat.w}, ${g.CELL}px);grid-template-rows:repeat(${pat.h}, ${g.CELL}px);gap:1px;opacity:0.7;`;
    
    for (let r = 0; r < pat.h; r++) {
        for (let c = 0; c < pat.w; c++) {
            const cell = document.createElement('div');
            cell.style.cssText = `background:${pat.type === 'attack' ? 'rgba(255,50,50,0.5)' : 'rgba(50,150,255,0.5)'};border:1px solid #fff;`;
            ghost.appendChild(cell);
        }
    }
    document.body.appendChild(ghost);
    dragState.ghost = ghost;

    moveAttackGhost(e);

    document.addEventListener('pointermove', moveAttackGhost);
    document.addEventListener('pointerup', dropAttack);
}

function moveAttackGhost(e) {
    if (!dragState || !dragState.ghost) return;
    // 让网格中心跟随鼠标
    const rect = dragState.ghost.getBoundingClientRect();
    dragState.ghost.style.left = (e.clientX - rect.width / 2) + 'px';
    dragState.ghost.style.top = (e.clientY - rect.height / 2) + 'px';
}

function dropAttack(e) {
    document.removeEventListener('pointermove', moveAttackGhost);
    document.removeEventListener('pointerup', dropAttack);
    
    if (!dragState) return;
    if (dragState.ghost) dragState.ghost.remove();

    const { gameInstance, me, obj, unitData, pat, patIdx } = dragState;

    // 检测落点
    const elem = document.elementFromPoint(e.clientX, e.clientY);
    const cv = elem ? elem.closest('canvas') : null;
    
    if (cv && cv.dataset.uid) {
        const targetP = gameInstance.hs.boards.find(b => b.cv === cv);
        if (targetP && targetP.P !== me && targetP.P.alive) {
            // 计算左上角锚点 (r, c)
            const rect = cv.getBoundingClientRect();
            const scale = cv.width / rect.width;
            const centerC = Math.floor((e.clientX - rect.left) * scale / g.CELL);
            const centerR = Math.floor((e.clientY - rect.top) * scale / g.CELL);
            
            // 居中调整
            const startR = centerR - Math.floor(pat.h / 2);
            const startC = centerC - Math.floor(pat.w / 2);

            executeAreaAttack(gameInstance, me, targetP.P, startR, startC, pat);
            
            // 标记该模式已使用
            me._usedPatterns.add(obj.key + '_' + patIdx);
            updateAttackDock(gameInstance);
        }
    }
    dragState = null;
}

/* ================= 核心判定逻辑 (延迟结算) ================= */
function executeAreaAttack(gameInstance, me, P, startR, startC, pat) {
    gameInstance.busy = true;
    let delay = 0;
    let hitCount = 0;
    let reconFound = false;
    const targets = [];

    for (let r = 0; r < pat.h; r++) {
        for (let c = 0; c < pat.w; c++) {
            const nr = startR + r, nc = startC + c;
            if (nr >= 0 && nr < g.A_BOARD && nc >= 0 && nc < g.A_BOARD) {
                targets.push([nr, nc]);
            }
        }
    }

    // 逐个格子结算，产生“微小时间差”
    for (const [nr, nc] of targets) {
        setTimeout(() => {
            const cellKey = nr + ',' + nc;
            const covers = P.objs.filter(o => o.placed && o.cells().some(([rr, cc]) => rr === nr && cc === nc));
            const hasObject = covers.length > 0;

            if (pat.type === 'recon') {
                if (hasObject) {
                    let isStealth = false;
                    for (const o of covers) if (o.traitsStr && o.traitsStr.includes('隐身')) isStealth = true;
                    if (!isStealth) {
                        P.moves[cellKey] = 'recon';
                        reconFound = true;
                    }
                }
            } else {
                if (hasObject) {
                    let isArmorBlocked = false;
                    for (const o of covers) {
                        if (o.traitsStr && o.traitsStr.includes('重甲')) {
                            if (!P._armorHits.has(cellKey)) {
                                P._armorHits.add(cellKey);
                                isArmorBlocked = true;
                                P.moves[cellKey] = 'armor'; 
                            }
                        }
                    }
                    if (!isArmorBlocked) {
                        P.moves[cellKey] = 'hit';
                        for (const o of covers) o.hits.add(nr + ',' + nc);
                        hitCount++;
                    }
                } else {
                    P.moves[cellKey] = 'miss';
                }
            }
            gameInstance._hsDrawAll();
        }, delay);
        delay += 80; 
    }

    setTimeout(() => {
        let dead = P.objs.every(o => !o.placed || o.sunk());
        if (dead) {
            P.alive = false;
            gameInstance.setStatus(me.name + ' 摧毁了 ' + P.name + ' 的全部单位！');
        } else {
            if (pat.type === 'recon') {
                gameInstance.setStatus(reconFound ? '侦查完毕：发现敌方目标！' : '侦查完毕：区域安全。');
            } else {
                gameInstance.setStatus(hitCount > 0 ? '区域打击命中！' : '区域打击全部未命中。');
            }
        }
        gameInstance.busy = false;
        
        const keepTurn = (pat.type === 'attack' && hitCount > 0) || (pat.type === 'recon' && reconFound);
        // 如果换人，清空新玩家上一回合的标记
        if (!keepTurn || !P.alive) {
            const nextPlayer = gameInstance.hs.order[(gameInstance.hs.order.indexOf(me) + 1) % gameInstance.hs.order.length];
            if (nextPlayer) nextPlayer._usedPatterns = new Set();
        }

        gameInstance._hsAfterShot(me, keepTurn && P.alive); 
        gameInstance._hsDrawAll();
    }, delay + 100);
}

/* ================= 数据表 ================= */
const ARMORY_DATA = {
    A: [
        { 
            id: 'A_m1', name: 'M1艾布拉姆斯', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], traits: '重甲III', 
            patterns: [ { name: '3x3伤害', type: 'attack', w: 3, h: 3 } ],
            desc: 'A阵营最新主战坦克。' 
        },
        { 
            id: 'A_f35', name: 'F35闪电II', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], traits: '隐身IV', 
            patterns: [ { name: '2x4伤害', type: 'attack', w: 4, h: 2 }, { name: '4x4侦查', type: 'recon', w: 4, h: 4 } ],
            desc: '第五代隐身战机。' 
        },
        { 
            id: 'A_ford', name: '福特级航母', shape: [[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[1,1],[1,2],[1,3],[1,4]], traits: '重甲II，破甲I', 
            patterns: [ { name: '2x6伤害', type: 'attack', w: 6, h: 2 }, { name: '3x4伤害', type: 'attack', w: 4, h: 3 } ],
            desc: '海上巨兽。' 
        },
        { 
            id: 'A_bradley', name: '布雷德利战车', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], traits: '无', 
            patterns: [ { name: '1x5伤害', type: 'attack', w: 5, h: 1 }, { name: '2x3伤害', type: 'attack', w: 3, h: 2 } ],
            desc: '高机动步兵战车。' 
        },
        { 
            id: 'A_m109', name: 'M109帕拉丁', shape: [[0,0],[0,1],[0,2],[0,3],[1,0],[1,1],[1,2],[1,3]], traits: '破甲II', 
            patterns: [ { name: '3x3伤害', type: 'attack', w: 3, h: 3 } ],
            desc: '自行榴弹炮。' 
        },
        { 
            id: 'A_a10', name: 'A10疣猪', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], traits: '破甲II', 
            patterns: [ { name: '1x6伤害', type: 'attack', w: 6, h: 1 }, { name: '2x4伤害', type: 'attack', w: 4, h: 2 } ],
            desc: '近距离空中支援攻击机。' 
        }
    ]
};

/* ================= UI 渲染 (大厅与军火库) ================= */
function createModernLobby() {
    if (typeof document === 'undefined') return;
    if (document.getElementById('modern-lobby')) return;
    const oldPanel = document.getElementById('hsPanel'); if (oldPanel) oldPanel.style.display = 'none';
    const oldLobby = document.getElementById('lobby'); if (oldLobby) oldLobby.classList.add('hidden');
    const lobby = document.createElement('div');
    lobby.id = 'modern-lobby';
    lobby.style.cssText = 'position:fixed;inset:0;z-index:850;background:#1a1e1a;color:#d4d4d4;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;user-select:none;';
    lobby.innerHTML = `
        <div style="text-align:center;margin-bottom:50px;"><h1 style="color:#4CAF50;letter-spacing:4px;font-size:48px;margin:0 0 10px 0;">现代战争</h1><p style="color:#888;font-size:18px;margin:0;">MODERN WARFARE</p></div>
        <div style="display:flex;align-items:center;background:#2a2e2a;padding:20px 40px;border-radius:12px;border:2px solid #4CAF50;margin-bottom:40px;">
            <span style="margin-right:20px;font-weight:bold;color:#ccc;font-size:20px;">参战人数：</span>
            <button id="mwDec" style="width:50px;height:50px;font-size:28px;background:transparent;color:#4CAF50;border:2px solid #4CAF50;border-radius:6px;cursor:pointer;">-</button>
            <span id="mw-count" style="width:80px;text-align:center;font-size:32px;font-weight:bold;color:#fff;">2</span>
            <button id="mwInc" style="width:50px;height:50px;font-size:28px;background:transparent;color:#4CAF50;border:2px solid #4CAF50;border-radius:6px;cursor:pointer;">+</button>
        </div>
        <button id="mwStart" style="padding:20px 80px;font-size:28px;font-weight:bold;background:#4CAF50;color:#1a1e1a;border:none;border-radius:12px;cursor:pointer;box-shadow:0 6px 20px rgba(76,175,80,.5);">开始轮战</button>
        <div style="margin-top:30px;"><button id="mwMods" style="padding:10px 30px;font-size:16px;background:#26303e;color:#9ab;border:1px solid #456;border-radius:6px;cursor:pointer;">模组管理器</button></div>
    `;
    document.body.appendChild(lobby);
    let playerCount = 2;
    const cnt = lobby.querySelector('#mw-count');
    lobby.querySelector('#mwDec').onclick = () => { playerCount = Math.max(2, playerCount - 1); cnt.textContent = playerCount; };
    lobby.querySelector('#mwInc').onclick = () => { playerCount = Math.min(8, playerCount + 1); cnt.textContent = playerCount; };
    lobby.querySelector('#mwStart').onclick = () => { lobby.style.display = 'none'; if (g.game && typeof g.game.startHotseat === 'function') g.game.startHotseat(playerCount); };
    lobby.querySelector('#mwMods').onclick = () => { if (g.game && typeof g.game._openMods === 'function') g.game._openMods(); };
}

function injectFactionUI(ov, gameInstance, onComplete) {
    ov.innerHTML = ''; ov.style.display = 'flex'; ov.style.zIndex = '9000';
    const facDiv = document.createElement('div');
    facDiv.style.cssText = 'display:flex;flex-direction:column;align-items:center;';
    facDiv.innerHTML = `
        <h2 style="color:#3498db;margin-bottom:30px;font-size:32px;">请选择你的阵营</h2>
        <div style="display:flex;gap:30px;">
            <button class="fac-btn" data-fac="A" style="padding:20px 50px;font-size:24px;background:transparent;color:#fff;border:3px solid #4CAF50;border-radius:12px;cursor:pointer;transition:all 0.2s;">阵营 A</button>
            <button id="skip-fac" style="padding:20px 50px;font-size:24px;background:#555;color:#ccc;border:none;border-radius:12px;cursor:pointer;">跳过测试</button>
        </div>
    `;
    ov.appendChild(facDiv);
    facDiv.querySelectorAll('.fac-btn').forEach(btn => { btn.onclick = () => { facDiv.style.display = 'none'; showArmory(ov, btn.dataset.fac, gameInstance, onComplete); }; });
    facDiv.querySelector('#skip-fac').onclick = () => { ov.style.display = 'none'; onComplete(); };
}

function showArmory(ov, faction, gameInstance, onComplete) {
    let selectedIds = [];
    const units = ARMORY_DATA[faction] || [];
    const armoryDiv = document.createElement('div');
    armoryDiv.style.cssText = 'display:flex;flex-direction:column;width:100%;height:100%;background:#1a1e1a;padding:30px;box-sizing:border-box;';
    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;flex-shrink:0;';
    header.innerHTML = `<h2 style="color:#e67e22;margin:0;font-size:36px;">阵营 ${faction} 军火库</h2><div style="color:#ccc;font-size:22px;">请恰好选择 <b style="color:#4CAF50;">6</b> 个装备 (当前: <span id="arm-count" style="color:#4CAF50;font-weight:bold;font-size:30px;">0</span>/6)</div>`;
    armoryDiv.appendChild(header);
    const mainBody = document.createElement('div');
    mainBody.style.cssText = 'display:flex;flex:1;gap:30px;min-height:0;';
    const listArea = document.createElement('div');
    listArea.style.cssText = 'flex:1;background:#222;border-radius:12px;padding:30px;overflow-y:auto;';
    const gridArea = document.createElement('div');
    gridArea.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill, minmax(220px, 1fr));gap:30px;align-content:start;';
    listArea.appendChild(gridArea); mainBody.appendChild(listArea);
    const selectedArea = document.createElement('div');
    selectedArea.style.cssText = 'width:360px;background:#222;border-radius:12px;padding:20px;display:flex;flex-direction:column;flex-shrink:0;';
    selectedArea.innerHTML = `<h3 style="color:#3498db;margin-top:0;text-align:center;font-size:26px;">已选装备</h3><div id="selected-list" style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:15px;"></div>`;
    mainBody.appendChild(selectedArea); armoryDiv.appendChild(mainBody);
    const footer = document.createElement('div');
    footer.style.cssText = 'margin-top:20px;text-align:center;flex-shrink:0;';
    footer.innerHTML = `<button id="confirm-armory" style="padding:20px 100px;font-size:28px;font-weight:bold;background:#555;color:#aaa;border:none;border-radius:12px;cursor:not-allowed;transition:all 0.2s;">确认部署</button>`;
    armoryDiv.appendChild(footer); ov.appendChild(armoryDiv);

    const renderCards = () => {
        gridArea.innerHTML = '';
        units.forEach(u => {
            const isSelected = selectedIds.includes(u.id);
            const card = document.createElement('div');
            card.style.cssText = `background:${isSelected ? '#1e2f1e' : '#111'};border:3px solid ${isSelected ? '#4CAF50' : '#444'};padding:25px;border-radius:12px;cursor:pointer;text-align:center;position:relative;transition:all 0.2s;display:flex;flex-direction:column;justify-content:center;align-items:center;box-shadow:${isSelected ? '0 0 15px rgba(76,175,80,0.3)' : 'none'};`;
            let maxR = 0, maxC = 0; u.shape.forEach(([r,c]) => { maxR = Math.max(maxR, r); maxC = Math.max(maxC, c); });
            const boxW = (maxC + 1) * 16, boxH = (maxR + 1) * 16;
            let shapeHTML = `<div style="position:relative;width:${boxW}px;height:${boxH}px;margin:15px 0;">`;
            u.shape.forEach(([r,c]) => { shapeHTML += `<div style="position:absolute;left:${c*16}px;top:${r*16}px;width:14px;height:14px;background:${isSelected?'#4CAF50':'#888'};border-radius:3px;"></div>`; });
            shapeHTML += `</div>`;
            card.innerHTML = `<div style="font-weight:bold;font-size:24px;margin-bottom:5px;color:#fff;text-shadow:1px 1px 2px #000;">${u.name}</div>${shapeHTML}<div style="font-size:18px;color:#e67e22;margin-top:8px;font-weight:bold;">${u.traits}</div><div style="font-size:16px;color:#3498db;margin-top:5px;">${u.patterns.map(p=>p.name).join(' / ')}</div>`;
            
            let hoverTimer = null;
            const tooltip = document.createElement('div');
            tooltip.style.cssText = 'display:none;position:absolute;bottom:100%;left:50%;transform:translateX(-50%);margin-bottom:15px;background:rgba(0,0,0,0.95);border:2px solid #4CAF50;color:#ccc;padding:20px;border-radius:8px;width:320px;font-size:18px;text-align:left;white-space:pre-wrap;z-index:10000;pointer-events:none;box-shadow:0 10px 30px rgba(0,0,0,0.8);';
            tooltip.innerHTML = `<b style="color:#fff;font-size:22px;">${u.name} 属性详情：</b><br><br>${u.desc}`;
            card.appendChild(tooltip);
            card.onmouseenter = () => { hoverTimer = setTimeout(() => { tooltip.style.display = 'block'; }, 500); };
            card.onmouseleave = () => { clearTimeout(hoverTimer); tooltip.style.display = 'none'; };
            card.ontouchstart = () => { hoverTimer = setTimeout(() => { tooltip.style.display = 'block'; }, 500); };
            card.ontouchend = () => { clearTimeout(hoverTimer); tooltip.style.display = 'none'; };
            card.onclick = () => {
                if (selectedIds.includes(u.id)) { selectedIds = selectedIds.filter(id => id !== u.id); } 
                else { if (selectedIds.length >= 6) { alert("最多只能选择 6 个装备！"); return; } selectedIds.push(u.id); }
                renderCards(); renderSelected(); updateConfirmBtn();
            };
            gridArea.appendChild(card);
        });
    };

    const renderSelected = () => {
        const listDiv = selectedArea.querySelector('#selected-list');
        listDiv.innerHTML = '';
        selectedIds.forEach(id => {
            const u = units.find(x => x.id === id);
            const item = document.createElement('div');
            item.style.cssText = 'background:#333;padding:15px 20px;border-radius:8px;display:flex;justify-content:space-between;align-items:center;border-left:8px solid #4CAF50;';
            item.innerHTML = `<span style="color:#fff;font-size:20px;font-weight:bold;">${u.name}</span><span style="color:#e74c3c;cursor:pointer;font-weight:bold;font-size:28px;line-height:1;">×</span>`;
            item.querySelector('span:last-child').onclick = () => { selectedIds = selectedIds.filter(x => x !== id); renderCards(); renderSelected(); updateConfirmBtn(); };
            listDiv.appendChild(item);
        });
    };

    const updateConfirmBtn = () => {
        const btn = footer.querySelector('#confirm-armory');
        document.getElementById('arm-count').textContent = selectedIds.length;
        if (selectedIds.length === 6) { btn.style.background = '#4CAF50'; btn.style.color = '#fff'; btn.style.cursor = 'pointer'; btn.style.boxShadow = '0 0 25px rgba(76,175,80,0.8)'; } 
        else { btn.style.background = '#555'; btn.style.color = '#aaa'; btn.style.cursor = 'not-allowed'; btn.style.boxShadow = 'none'; }
    };

    renderCards(); renderSelected();

    footer.querySelector('#confirm-armory').onclick = () => {
        if (selectedIds.length !== 6) return;
        try {
            const P = gameInstance.hs.order[gameInstance.hs.idx]; 
            if (P && P.objs) {
                P.objs = [];
                for (const id of selectedIds) {
                    const data = units.find(x => x.id === id);
                    const obj = new g.AObject({ key: id, name: data.name, cells: data.shape, _adj: [0, 0], img: 'img/black.png' });
                    obj.traitsStr = data.traits;
                    P.objs.push(obj);
                }
                gameInstance.myObjs = P.objs;
            }
        } catch (e) { console.error(e); }
        ov.style.display = 'none';
        onComplete();
    };
}
})(typeof window !== 'undefined' ? window : global);