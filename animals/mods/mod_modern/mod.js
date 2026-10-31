/* ===== 现代战争模组 · 绝对最终版 ===== */
(function (g) {
    'use strict';

    g.ModEngine.registerMod('mod_modern', {
            meta: { name: '现代战争', apiVersion: 2, defaultOn: false },
                requires: ['mode_default'],
                    config: { boardSize: 20, cell: 22 },
                        
                            // 直接把我们的 6 辆坦克写进底层，让原版一开局就认识它们
                                objects: [
                                            { name: 'A_m1', label: 'M1艾布拉姆斯', img: 'img/black.png', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], adj: [0,0] },
                                                    { name: 'A_f35', label: 'F35闪电II', img: 'img/black.png', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], adj: [0,0] },
                                                            { name: 'A_ford', label: '福特级航母', img: 'img/black.png', shape: [[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[1,1],[1,2],[1,3],[1,4]], adj: [0,0] },
                                                                    { name: 'A_bradley', label: '布雷德利战车', img: 'img/black.png', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], adj: [0,0] },
                                                                            { name: 'A_m109', label: 'M109帕拉丁', img: 'img/black.png', shape: [[0,0],[0,1],[0,2],[0,3],[1,0],[1,1],[1,2],[1,3]], adj: [0,0] },
                                                                                    { name: 'A_a10', label: 'A10疣猪', img: 'img/black.png', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], adj: [0,0] }
                                ],

                                    patches: {
                                                'game._bindUI': { wrap: prev => function () {
                                                                const r = prev.apply(this, arguments);
                                                                            setTimeout(() => { try { createModernLobby(); } catch (e) {} }, 100);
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
                                                                'game.startHotseat': { wrap: prev => function(n) {
                                                                                // 🚨 核心修复：不再塞入假方块，直接让原版读取我们上面定义的 objects 去生成地形
                                                                                            const r = prev.apply(this, arguments);
                                                                                                        try {
                                                                                                                            if (this.mode === 'hs' && this.hs && this.hs.order) {
                                                                                                                                                    for (let i = 0; i < this.hs.order.length; i++) {
                                                                                                                                                                                this.hs.order[i].terrain = genTerrain(); 
                                                                                                                                                                                                        this.hs.order[i]._armorHits = new Set();
                                                                                                                                                                                                                                this.hs.order[i]._usedPatterns = new Set();
                                                                                                                                                    }
                                                                                                                            }
                                                                                                        } catch (e) {}
                                                                                                                    return r;
                                                                } },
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
                                                                                                                                                                                                                                                                                                                                
                                                                                                                                                                                                                                                                                                                                                            // 🚨 等待 100ms，等原版完全进入 phase='deploy' 状态后，重新绘制底部的拖拽船坞
                                                                                                                                                                                                                                                                                                                                                                                        setTimeout(() => {
                                                                                                                                                                                                                                                                                                                                                                                                                            this._buildDock();
                                                                                                                                                                                                                                                                                                                                                                                                                                                            this.drawAll();
                                                                                                                                                                                                                                                                                                                                                                                        }, 100);
                                                                                                                                                                                                                                        });
                                                                                                                                                                                    }
                                                                                                                                        }
                                                                                                    } catch (e) {}
                                                                                                                return r;
                                                                        } },
                                                                                'game._hsBattle': { wrap: prev => function() {
                                                                                                const r = prev.apply(this, arguments);
                                                                                                            updateAttackDock(this);
                                                                                                                        return r;
                                                                                } },
                                                                                        'game._hsAfterShot': { wrap: prev => function(me, keepTurn) {
                                                                                                        const r = prev.apply(this, arguments);
                                                                                                                    updateAttackDock(this); 
                                                                                                                                return r;
                                                                                        } },
                                                                                                'game._drawMarks': { wrap: prev => function(ctx, moves, skip) {
                                                                                                                for (const [key, res] of Object.entries(moves)) {
                                                                                                                                    if (skip && skip.has(key)) continue;
                                                                                                                                                    const [r, c] = key.split(',').map(Number);
                                                                                                                                                                    const x = c * g.CELL, y = r * g.CELL;
                                                                                                                                                                                    ctx.save();
                                                                                                                                                                                                    ctx.strokeStyle = '#ff2422'; ctx.lineWidth = 3; ctx.shadowColor = 'rgba(255,36,34,.9)'; ctx.shadowBlur = 6;
                                                                                                                                                                                                                    if (res === 'hit') {
                                                                                                                                                                                                                                            ctx.lineWidth = 6; ctx.beginPath();
                                                                                                                                                                                                                                                                ctx.moveTo(x + 4, y + 4); ctx.lineTo(x + g.CELL - 4, y + g.CELL - 4);
                                                                                                                                                                                                                                                                                    ctx.moveTo(x + g.CELL - 4, y + 4); ctx.lineTo(x + 4, y + g.CELL - 4);
                                                                                                                                                                                                                                                                                                        ctx.stroke();
                                                                                                                                                                                                                    } else if (res === 'miss') {
                                                                                                                                                                                                                                            ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x + g.CELL / 2, y + g.CELL / 2, g.CELL / 2.5, 0, 7); ctx.stroke();
                                                                                                                                                                                                                    } else if (res === 'armor') {
                                                                                                                                                                                                                                            ctx.lineWidth = 5; ctx.strokeRect(x + 4, y + 4, g.CELL - 8, g.CELL - 8);
                                                                                                                                                                                                                    } else if (res === 'recon') {
                                                                                                                                                                                                                                            ctx.lineWidth = 4; ctx.beginPath();
                                                                                                                                                                                                                                                                ctx.moveTo(x + g.CELL / 2, y + 5); ctx.lineTo(x + g.CELL - 5, y + g.CELL - 5); ctx.lineTo(x + 5, y + g.CELL - 5);
                                                                                                                                                                                                                                                                                    ctx.closePath(); ctx.stroke();
                                                                                                                                                                                                                    }
                                                                                                                                                                                                                                    ctx.restore();
                                                                                                                }
                                                                                                } },
                                                                                                        'game._hsClick': { wrap: prev => function() { return; } }
                                    }
    });

    let dragState = null;
    function updateAttackDock(gameInstance) {
            let dock = document.getElementById('attack-dock');
                if (gameInstance.phase !== 'battle') { if (dock) dock.remove(); return; }
                    const me = gameInstance._hsCur(); if (!me) return;
                        if (!me._usedPatterns) me._usedPatterns = new Set();
                            if (!dock) {
                                        dock = document.createElement('div'); dock.id = 'attack-dock';
                                                dock.style.cssText = 'position:fixed;bottom:15px;left:50%;transform:translateX(-50%);z-index:9000;display:flex;gap:20px;background:rgba(10,15,10,0.9);padding:15px 25px;border-radius:12px;border:2px solid #3498db;';
                                                        document.body.appendChild(dock);
                            }
                                dock.innerHTML = '';
                                    me.objs.forEach(obj => {
                                                if (!obj.placed || obj.sunk()) return;
                                                        let pats = obj.patterns;
                                                                if (!pats) {
                                                                                const data = ARMORY_DATA.A.find(u => u.id === obj.key);
                                                                                            if (data) pats = data.patterns;
                                                                }
                                                                        if (!pats || pats.length === 0) return;
                                                                                const unitCol = document.createElement('div');
                                                                                        unitCol.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;';
                                                                                                unitCol.innerHTML = `<div style="color:#fff;font-size:14px;font-weight:bold;">${obj.name}</div>`;
                                                                                                        pats.forEach((pat, idx) => {
                                                                                                                        const btn = document.createElement('div');
                                                                                                                                    const isUsed = me._usedPatterns.has(obj.key + '_' + idx);
                                                                                                                                                btn.style.cssText = `padding:8px 12px;border-radius:6px;font-size:14px;cursor:${isUsed ? 'not-allowed' : 'pointer'};border:2px solid; width:100px; text-align:center; font-weight:bold;`;
                                                                                                                                                            btn.innerHTML = pat.name;
                                                                                                                                                                        if (isUsed) { btn.style.background = '#333'; btn.style.color = '#666'; btn.style.borderColor = '#444'; } 
                                                                                                                                                                                    else {
                                                                                                                                                                                                        btn.style.background = pat.type === 'attack' ? '#4a1515' : '#15304a';
                                                                                                                                                                                                                        btn.style.color = pat.type === 'attack' ? '#ff6b6b' : '#6bafff';
                                                                                                                                                                                                                                        btn.style.borderColor = pat.type === 'attack' ? '#ff2422' : '#3498db';
                                                                                                                                                                                                                                                        btn.onpointerdown = (e) => startAttackDrag(e, gameInstance, me, obj, pat, idx);
                                                                                                                                                                                    }
                                                                                                                                                                                                unitCol.appendChild(btn);
                                                                                                        });
                                                                                                                dock.appendChild(unitCol);
                                    });
    }

    function startAttackDrag(e, gameInstance, me, obj, pat, patIdx) {
            e.preventDefault();
                dragState = { gameInstance, me, obj, pat, patIdx, ghost: null };
                    const ghost = document.createElement('div');
                        ghost.style.cssText = `position:fixed;pointer-events:none;z-index:9999;display:grid;grid-template-columns:repeat(${pat.w}, ${g.CELL}px);grid-template-rows:repeat(${pat.h}, ${g.CELL}px);gap:1px;opacity:0.7;`;
                            for (let r = 0; r < pat.h; r++) for (let c = 0; c < pat.w; c++) {
                                        ghost.innerHTML += `<div style="background:${pat.type === 'attack' ? 'rgba(255,50,50,0.5)' : 'rgba(50,150,255,0.5)'};border:1px solid #fff;"></div>`;
                            }
                                document.body.appendChild(ghost);
                                    dragState.ghost = ghost;
                                        moveAttackGhost(e);
                                            document.addEventListener('pointermove', moveAttackGhost);
                                                document.addEventListener('pointerup', dropAttack);
    }

    function moveAttackGhost(e) {
            if (!dragState || !dragState.ghost) return;
                const rect = dragState.ghost.getBoundingClientRect();
                    dragState.ghost.style.left = (e.clientX - rect.width / 2) + 'px';
                        dragState.ghost.style.top = (e.clientY - rect.height / 2) + 'px';
    }

    function dropAttack(e) {
            document.removeEventListener('pointermove', moveAttackGhost);
                document.removeEventListener('pointerup', dropAttack);
                    if (!dragState) return;
                        if (dragState.ghost) dragState.ghost.remove();
                            const { gameInstance, me, obj, pat, patIdx } = dragState;
                                const elem = document.elementFromPoint(e.clientX, e.clientY);
                                    const cv = elem ? elem.closest('canvas') : null;
                                        if (cv && cv.dataset.uid) {
                                                    const targetP = gameInstance.hs.boards.find(b => b.cv === cv);
                                                            if (targetP && targetP.P !== me && targetP.P.alive) {
                                                                            const rect = cv.getBoundingClientRect();
                                                                                        const scale = cv.width / rect.width;
                                                                                                    const centerC = Math.floor((e.clientX - rect.left) * scale / g.CELL);
                                                                                                                const centerR = Math.floor((e.clientY - rect.top) * scale / g.CELL);
                                                                                                                            executeAreaAttack(gameInstance, me, targetP.P, centerR - Math.floor(pat.h / 2), centerC - Math.floor(pat.w / 2), pat);
                                                                                                                                        me._usedPatterns.add(obj.key + '_' + patIdx);
                                                                                                                                                    updateAttackDock(gameInstance);
                                                            }
                                        }
                                            dragState = null;
    }

    function executeAreaAttack(gameInstance, me, P, startR, startC, pat) {
            gameInstance.busy = true;
                let delay = 0, hitCount = 0, reconFound = false;
                    const targets = [];
                        for (let r = 0; r < pat.h; r++) for (let c = 0; c < pat.w; c++) {
                                    const nr = startR + r, nc = startC + c;
                                            if (nr >= 0 && nr < g.A_BOARD && nc >= 0 && nc < g.A_BOARD) targets.push([nr, nc]);
                        }
                            targets.forEach(([nr, nc]) => {
                                        setTimeout(() => {
                                                        const cellKey = nr + ',' + nc;
                                                                    const covers = P.objs.filter(o => o.placed && o.cells().some(([rr, cc]) => rr === nr && cc === nc));
                                                                                if (pat.type === 'recon') {
                                                                                                    if (covers.length > 0 && !covers.some(o => o.traitsStr && o.traitsStr.includes('隐身'))) {
                                                                                                                            P.moves[cellKey] = 'recon'; reconFound = true;
                                                                                                    }
                                                                                } else {
                                                                                                    if (covers.length > 0) {
                                                                                                                            let isArmor = false;
                                                                                                                                                covers.forEach(o => {
                                                                                                                                                                            if (o.traitsStr && o.traitsStr.includes('重甲') && !P._armorHits.has(cellKey)) {
                                                                                                                                                                                                            P._armorHits.add(cellKey); isArmor = true; P.moves[cellKey] = 'armor';
                                                                                                                                                                            }
                                                                                                                                                });
                                                                                                                                                                    if (!isArmor) {
                                                                                                                                                                                                P.moves[cellKey] = 'hit';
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
                                                    gameInstance.busy = false;
                                                            const keepTurn = (pat.type === 'attack' && hitCount > 0) || (pat.type === 'recon' && reconFound);
                                                                    if (!keepTurn || !P.alive) {
                                                                                    const next = gameInstance.hs.order[(gameInstance.hs.order.indexOf(me) + 1) % gameInstance.hs.order.length];
                                                                                                if (next) next._usedPatterns = new Set();
                                                                    }
                                                                            gameInstance._hsAfterShot(me, keepTurn && P.alive); 
                                                                                    gameInstance._hsDrawAll();
                                }, delay + 100);
    }

    const ARMORY_DATA = {
            A: [
                        { id: 'A_m1', name: 'M1艾布拉姆斯', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], traits: '重甲III', patterns: [ { name: '3x3伤害', type: 'attack', w: 3, h: 3 } ], desc: '主战坦克。' },
                                { id: 'A_f35', name: 'F35闪电II', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], traits: '隐身IV', patterns: [ { name: '2x4伤害', type: 'attack', w: 4, h: 2 }, { name: '4x4侦查', type: 'recon', w: 4, h: 4 } ], desc: '隐身战机。' },
                                        { id: 'A_ford', name: '福特级航母', shape: [[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[1,1],[1,2],[1,3],[1,4]], traits: '重甲II，破甲I', patterns: [ { name: '2x6伤害', type: 'attack', w: 6, h: 2 }, { name: '3x4伤害', type: 'attack', w: 4, h: 3 } ], desc: '航母。' },
                                                { id: 'A_bradley', name: '布雷德利战车', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], traits: '无', patterns: [ { name: '1x5伤害', type: 'attack', w: 5, h: 1 }, { name: '2x3伤害', type: 'attack', w: 3, h: 2 } ], desc: '战车。' },
                                                        { id: 'A_m109', name: 'M109帕拉丁', shape: [[0,0],[0,1],[0,2],[0,3],[1,0],[1,1],[1,2],[1,3]], traits: '破甲II', patterns: [ { name: '3x3伤害', type: 'attack', w: 3, h: 3 } ], desc: '榴弹炮。' },
                                                                { id: 'A_a10', name: 'A10疣猪', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], traits: '破甲II', patterns: [ { name: '1x6伤害', type: 'attack', w: 6, h: 1 }, { name: '2x4伤害', type: 'attack', w: 4, h: 2 } ], desc: '攻击机。' }
            ]
    };

    function createModernLobby() {
            const oldLobby = document.getElementById('lobby'); if (oldLobby) oldLobby.style.display = 'none'; 
                const oldPanel = document.getElementById('hsPanel'); if (oldPanel) oldPanel.style.display = 'none';
                    let lobby = document.getElementById('modern-lobby');
                        if (lobby) { lobby.style.display = 'flex'; return; }
                            lobby = document.createElement('div');
                                lobby.id = 'modern-lobby';
                                    lobby.style.cssText = 'position:fixed;inset:0;z-index:850;background:#1a1e1a;color:#d4d4d4;display:flex;flex-direction:column;align-items:center;justify-content:center;user-select:none;'; 
                                        lobby.innerHTML = `
                                                <div style="text-align:center;margin-bottom:50px;"><h1 style="color:#4CAF50;letter-spacing:4px;font-size:48px;margin:0;">现代战争</h1></div>
                                                        <div style="display:flex;align-items:center;background:#2a2e2a;padding:20px 40px;border-radius:12px;border:2px solid #4CAF50;margin-bottom:40px;">
                                                                    <span style="font-size:20px;color:#ccc;margin-right:20px;">参战人数：</span>
                                                                                <button id="mwDec" style="width:50px;height:50px;font-size:28px;background:transparent;color:#4CAF50;border:2px solid #4CAF50;border-radius:6px;cursor:pointer;">-</button>
                                                                                            <span id="mw-count" style="width:80px;text-align:center;font-size:32px;color:#fff;">2</span>
                                                                                                        <button id="mwInc" style="width:50px;height:50px;font-size:28px;background:transparent;color:#4CAF50;border:2px solid #4CAF50;border-radius:6px;cursor:pointer;">+</button>
                                                                                                                </div>
                                                                                                                        <button id="mwStart" style="padding:20px 80px;font-size:28px;background:#4CAF50;color:#1a1e1a;border:none;border-radius:12px;cursor:pointer;margin-bottom:20px;">开始轮战</button>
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
                const facDiv = document.createElement('div'); facDiv.style.cssText = 'display:flex;flex-direction:column;align-items:center;';
                    facDiv.innerHTML = `<h2 style="color:#3498db;font-size:32px;margin-bottom:30px;">请选择阵营</h2>
                            <div style="display:flex;gap:30px;">
                                        <button class="fac-btn" style="padding:20px 50px;font-size:24px;background:transparent;color:#fff;border:3px solid #4CAF50;border-radius:12px;cursor:pointer;">阵营 A</button>
                                                    <button id="skip-fac" style="padding:20px 50px;font-size:24px;background:#555;color:#ccc;border:none;border-radius:12px;cursor:pointer;">测试跳过</button>
                                                            </div>`;
                                                                ov.appendChild(facDiv);
                                                                    facDiv.querySelector('.fac-btn').onclick = () => { facDiv.style.display = 'none'; showArmory(ov, 'A', gameInstance, onComplete); };
                                                                        facDiv.querySelector('#skip-fac').onclick = () => { ov.style.display = 'none'; onComplete(); };
    }

    function showArmory(ov, faction, gameInstance, onComplete) {
            let selectedIds = [];
                const units = ARMORY_DATA[faction] || [];
                    const armoryDiv = document.createElement('div');
                        armoryDiv.style.cssText = 'display:flex;flex-direction:column;width:100%;height:100%;background:#1a1e1a;padding:30px;box-sizing:border-box;';
                            armoryDiv.innerHTML = `
                                    <div style="display:flex;justify-content:space-between;margin-bottom:20px;align-items:center;">
                                                <h2 style="color:#e67e22;margin:0;font-size:36px;">军火库</h2>
                                                            <div style="display:flex;gap:20px;align-items:center;">
                                                                            <button onclick="if(window.game) window.game._openMods()" style="padding:8px 20px;font-size:16px;background:#26303e;color:#9ab;border:1px solid #456;border-radius:6px;cursor:pointer;">模组管理器</button>
                                                                                            <div style="color:#ccc;font-size:22px;">已选: <span id="arm-count" style="color:#4CAF50;font-size:30px;">0</span>/6</div>
                                                                                                        </div>
                                                                                                                </div>
                                                                                                                        <div style="display:flex;flex:1;gap:30px;min-height:0;">
                                                                                                                                    <div id="gridArea" style="flex:1;background:#222;border-radius:12px;padding:30px;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill, minmax(220px, 1fr));gap:30px;align-content:start;"></div>
                                                                                                                                                <div style="width:360px;background:#222;border-radius:12px;padding:20px;display:flex;flex-direction:column;">
                                                                                                                                                                <h3 style="color:#3498db;text-align:center;font-size:26px;margin-top:0;">已选装备</h3>
                                                                                                                                                                                <div id="selected-list" style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:15px;"></div>
                                                                                                                                                                                            </div>
                                                                                                                                                                                                    </div>
                                                                                                                                                                                                            <div style="margin-top:20px;text-align:center;"><button id="confirm-armory" style="padding:20px 100px;font-size:28px;background:#555;color:#aaa;border:none;border-radius:12px;cursor:not-allowed;">确认部署</button></div>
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
                                                                                                                                                                                                                                                                                                card.style.cssText = `background:${isSelected ? '#1e2f1e' : '#111'};border:3px solid ${isSelected ? '#4CAF50' : '#444'};padding:20px;border-radius:12px;cursor:pointer;text-align:center;position:relative;`;
                                                                                                                                                                                                                                                                                                            let maxR=0,maxC=0; u.shape.forEach(([r,c])=>{maxR=Math.max(maxR,r);maxC=Math.max(maxC,c);});
                                                                                                                                                                                                                                                                                                                        let shapeHTML = `<div style="position:relative;width:${(maxC+1)*16}px;height:${(maxR+1)*16}px;margin:15px auto;">`;
                                                                                                                                                                                                                                                                                                                                    u.shape.forEach(([r,c])=>{shapeHTML+=`<div style="position:absolute;left:${c*16}px;top:${r*16}px;width:14px;height:14px;background:${isSelected?'#4CAF50':'#888'};border-radius:3px;"></div>`;});
                                                                                                                                                                                                                                                                                                                                                shapeHTML += `</div>`;
                                                                                                                                                                                                                                                                                                                                                            card.innerHTML = `<div style="font-weight:bold;font-size:24px;color:#fff;margin-bottom:5px;">${u.name}</div>${shapeHTML}<div style="font-size:18px;color:#e67e22;font-weight:bold;">${u.traits}</div>`;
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
                                                                                                                                                                                                                                                                                        if (selectedIds.length === 6) { confirmBtn.style.background='#4CAF50'; confirmBtn.style.color='#fff'; confirmBtn.style.cursor='pointer'; } 
                                                                                                                                                                                                                                                                                                else { confirmBtn.style.background='#555'; confirmBtn.style.color='#aaa'; confirmBtn.style.cursor='not-allowed'; }
                                                                                                                                                                                                                                    };
                                                                                                                                                                                                                                        render();
                                                                                                                                                                                                                                            confirmBtn.onclick = () => {
                                                                                                                                                                                                                                                        if (selectedIds.length !== 6) return;
                                                                                                                                                                                                                                                                try {
                                                                                                                                                                                                                                                                                // 🚨 把选中的 6 个装备覆盖到全局 OBJECTS 上，供底层生成拖拽副本
                                                                                                                                                                                                                                                                                            const newObjs = selectedIds.map(id => {
                                                                                                                                                                                                                                                                                                                const data = units.find(x => x.id === id);
                                                                                                                                                                                                                                                                                                                                return { key: id, name: data.name, cells: data.shape, _adj: [0,0], img: 'img/black.png' };
                                                                                                                                                                                                                                                                                            });
                                                                                                                                                                                                                                                                                                        OBJECTS.length = 0;
                                                                                                                                                                                                                                                                                                                    newObjs.forEach(d => OBJECTS.push(d));

                                                                                                                                                                                                                                                                                                                                const P = gameInstance.hs.order[gameInstance.hs.idx]; 
                                                                                                                                                                                                                                                                                                                                            P.objs = newObjs.map(def => {
                                                                                                                                                                                                                                                                                                                                                                const obj = new g.AObject(def);
                                                                                                                                                                                                                                                                                                                                                                                const data = units.find(u => u.id === obj.key);
                                                                                                                                                                                                                                                                                                                                                                                                obj.traitsStr = data.traits;
                                                                                                                                                                                                                                                                                                                                                                                                                obj.patterns = data.patterns; 
                                                                                                                                                                                                                                                                                                                                                                                                                                return obj;
                                                                                                                                                                                                                                                                                                                                            });
                                                                                                                                                                                                                                                                                                                                                        gameInstance.myObjs = P.objs;
                                                                                                                                                                                                                                                                } catch (e) { console.error(e); }
                                                                                                                                                                                                                                                                        ov.style.display = 'none';
                                                                                                                                                                                                                                                                                onComplete(); 
                                                                                                                                                                                                                                            };
    }
})(typeof window !== 'undefined' ? window : global);
                                                                                                                                                                                                                                                                                                                                            })
                                                                                                                                                                                                                                                                                            })
                                                                                                                                                                                                                                                                }
                                                                                                                                                                                                                                            }
                                                                                                                                                                                                                                                                        })
                                                                                                                                                                                                                                                                                                                                                                        }
                                                                                                                                                                                                                                                        })
                                                                                                                                                                                                                                    }
    }
    }
    }
            ]
    }
                                                                    }
                                            }
                                            }
                                })
                                                                                                    }
                                                                                                                                                                    }
                                                                                                                                                                            }
                                                                                                                                                })
                                                                                                    }
                                                                                }
                                                                                                    }
                                                                                }
                                        })
                            })
                        }
    }
                                                            }
                                        }
    }
    }
                            }
    }
                                                                                                                                                                                    }
                                                                                                        })
                                                                }
                                    })
                            }
    }
                                                                                                                                                                                                                    }
                                                                                                                                                                                                                    }
                                                                                                                                                                                                                    }
                                                                                                                                                                                                                    }
                                                                                                                }
                                                                                                }}
                                                                                        }}
                                                                                }}
                                                                                                                                                                                                                                                                                                                                                                                        })
                                                                                                                                                                                                                                        })
                                                                                                                                                                                    }
                                                                                                                                        }
                                                                                                    }
                                                                        }}
                                                                                                                                                    }
                                                                                                                            }
                                                                                                        }
                                                                }}
                                                                                    }
                                                        }}
                                                }}
                                    }
                                ]
    })
})