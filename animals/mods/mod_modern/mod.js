/* ===== 现代战争模组 · 顺应天命版 ===== */
(function (g) {
'use strict';

g.ModEngine.registerMod('mod_modern', {
    meta: { name: '现代战争', apiVersion: 2, defaultOn: false },
    requires: ['mode_default'],
    config: { boardSize: 20, cell: 22 },
    
    // 在底层注册，这样底层的 loadImgs 能自动帮我们加载图
    objects: [
        { name: 'A_m1', label: 'M1艾布拉姆斯', img: 'img/m1.png', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], adj: [0,0] },
        { name: 'A_f35', label: 'F35闪电II', img: 'img/f35.png', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], adj: [0,0] },
        { name: 'A_ford', label: '福特级航母', img: 'img/ford.png', shape: [[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[1,1],[1,2],[1,3],[1,4]], adj: [0,0] },
        { name: 'A_bradley', label: '布雷德利战车', img: 'img/bradley.png', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], adj: [0,0] },
        { name: 'A_m109', label: 'M109帕拉丁', img: 'img/m109.png', shape: [[0,0],[0,1],[0,2],[0,3],[1,0],[1,1],[1,2],[1,3]], adj: [0,0] },
        { name: 'A_a10', label: 'A10疣猪', img: 'img/a10.png', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], adj: [0,0] }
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

        // 2. 完美拦截原版交接逻辑：只劫持按钮，让原版去执行部署
        'game._hsHandoff': { wrap: prev => function() {
            const r = prev.apply(this, arguments);
            const ov = document.getElementById('hsOv');
            if (!ov) return r;
            const origBtn = ov.querySelector('button'); 
            if (origBtn) {
                origBtn.style.display = 'none'; // 藏起来，保留它的事件
                const myBtn = document.createElement('button');
                myBtn.textContent = '我是' + this.hs.order[this.hs.idx].name + '，选择装备';
                myBtn.style.cssText = 'font-size:16px;padding:10px 22px;margin-top:10px;cursor:pointer;background:#4CAF50;color:#fff;border:none;border-radius:6px;';
                
                myBtn.onclick = () => {
                    ov.style.display = 'none';
                    injectFactionUI(ov, this, () => {
                        // 玩家选完后，原版逻辑将接管一切
                        origBtn.click();
                    });
                };
                ov.appendChild(myBtn);
            }
            return r;
        } },

        // 3. 视觉保底：如果图片找不到，画军用色块和名字
        'game._drawObjImg': { wrap: prev => function(ctx, key, rot, mirror, r0, c0, alpha) {
            const im = IMG[key];
            if (!im || !im.complete || !im.naturalWidth) {
                const obj = OBJECTS.find(d => d.key === key);
                if (obj) {
                    const cells = transformCells(obj.cells, rot, mirror);
                    if (alpha != null) ctx.globalAlpha = alpha;
                    ctx.fillStyle = '#4a5d23';
                    for (const [dr, dc] of cells) {
                        ctx.fillRect((c0 + dc) * g.CELL, (r0 + dr) * g.CELL, g.CELL, g.CELL);
                        ctx.strokeStyle = '#fff'; ctx.strokeRect((c0 + dc) * g.CELL, (r0 + dr) * g.CELL, g.CELL, g.CELL);
                    }
                    ctx.fillStyle = '#fff'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
                    ctx.fillText(obj.name.substring(0,2), (c0 + 0.5) * g.CELL, (r0 + 0.5) * g.CELL);
                    if (alpha != null) ctx.globalAlpha = 1;
                    return;
                }
            }
            return prev.apply(this, arguments);
        } },

        // 4. 战斗与攻击栏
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

        // 5. 放大标记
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

const ARMORY_DATA = {
    A: [
        { id: 'A_m1', name: 'M1艾布拉姆斯', traits: '重甲III', patterns: [ { name: '3x3伤害', type: 'attack', w: 3, h: 3 } ] },
        { id: 'A_f35', name: 'F35闪电II', traits: '隐身IV', patterns: [ { name: '2x4伤害', type: 'attack', w: 4, h: 2 }, { name: '4x4侦查', type: 'recon', w: 4, h: 4 } ] },
        { id: 'A_ford', name: '福特级航母', traits: '重甲II，破甲I', patterns: [ { name: '2x6伤害', type: 'attack', w: 6, h: 2 }, { name: '3x4伤害', type: 'attack', w: 4, h: 3 } ] },
        { id: 'A_bradley', name: '布雷德利战车', traits: '无', patterns: [ { name: '1x5伤害', type: 'attack', w: 5, h: 1 }, { name: '2x3伤害', type: 'attack', w: 3, h: 2 } ] },
        { id: 'A_m109', name: 'M109帕拉丁', traits: '破甲II', patterns: [ { name: '3x3伤害', type: 'attack', w: 3, h: 3 } ] },
        { id: 'A_a10', name: 'A10疣猪', traits: '破甲II', patterns: [ { name: '1x6伤害', type: 'attack', w: 6, h: 1 }, { name: '2x4伤害', type: 'attack', w: 4, h: 2 } ] }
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
        <div style="text-align:center;margin-bottom:50px;"><h1 style="color:#4CAF50;font-size:48px;margin:0;">现代战争</h1></div>
        <div style="display:flex;background:#2a2e2a;padding:20px 40px;border-radius:12px;margin-bottom:40px;">
            <button id="mwDec" style="width:50px;height:50px;font-size:28px;background:transparent;color:#4CAF50;border:2px solid #4CAF50;cursor:pointer;">-</button>
            <span id="mw-count" style="width:80px;text-align:center;font-size:32px;color:#fff;">2</span>
            <button id="mwInc" style="width:50px;height:50px;font-size:28px;background:transparent;color:#4CAF50;border:2px solid #4CAF50;cursor:pointer;">+</button>
        </div>
        <button id="mwStart" style="padding:20px 80px;font-size:28px;background:#4CAF50;color:#1a1e1a;border:none;border-radius:12px;cursor:pointer;margin-bottom:20px;">开始轮战</button>
    `;
    document.body.appendChild(lobby);
    let playerCount = 2;
    const cnt = lobby.querySelector('#mw-count');
    lobby.querySelector('#mwDec').onclick = () => { playerCount = Math.max(2, playerCount - 1); cnt.textContent = playerCount; };
    lobby.querySelector('#mwInc').onclick = () => { playerCount = Math.min(8, playerCount + 1); cnt.textContent = playerCount; };
    lobby.querySelector('#mwStart').onclick = () => { lobby.style.display = 'none'; if (g.game) g.game.startHotseat(playerCount); };
}

function injectFactionUI(ov, gameInstance, onComplete) {
    ov.innerHTML = ''; ov.style.display = 'flex';
    const facDiv = document.createElement('div');
    facDiv.innerHTML = `<h2>请选择阵营</h2><button class="fac-btn" style="padding:10px;">阵营 A</button>`;
    ov.appendChild(facDiv);
    facDiv.querySelector('.fac-btn').onclick = () => { facDiv.style.display = 'none'; showArmory(ov, 'A', gameInstance, onComplete); };
}

function showArmory(ov, faction, gameInstance, onComplete) {
    let selectedIds = [];
    const units = ARMORY_DATA[faction] || [];
    const armoryDiv = document.createElement('div');
    armoryDiv.style.cssText = 'display:flex;flex-direction:column;width:100%;height:100%;padding:30px;box-sizing:border-box;';
    armoryDiv.innerHTML = `
        <h2 style="color:#e67e22;font-size:36px;">军火库 (已选: <span id="arm-count">0</span>/6)</h2>
        <div id="gridArea" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(200px, 1fr));gap:20px;margin-top:20px;"></div>
        <div style="margin-top:30px;text-align:center;"><button id="confirm-armory" style="padding:20px;font-size:24px;background:#555;color:#aaa;border:none;border-radius:12px;cursor:not-allowed;">确认部署</button></div>
    `;
    ov.appendChild(armoryDiv);
    
    const gridArea = armoryDiv.querySelector('#gridArea');
    const confirmBtn = armoryDiv.querySelector('#confirm-armory');
    
    units.forEach(u => {
        const card = document.createElement('div');
        card.style.cssText = 'background:#111;border:3px solid #444;padding:20px;border-radius:12px;cursor:pointer;text-align:center;';
        card.innerHTML = `<div style="font-size:20px;color:#fff;">${u.name}</div><div style="color:#e67e22;">${u.traits}</div>`;
        card.onclick = () => {
            const id = u.id;
            if (selectedIds.includes(id)) {
                selectedIds = selectedIds.filter(x => x !== id);
                card.style.borderColor = '#444'; card.style.background = '#111';
            } else {
                if (selectedIds.length >= 6) return alert("最多6个");
                selectedIds.push(id);
                card.style.borderColor = '#4CAF50'; card.style.background = '#1e2f1e';
            }
            armoryDiv.querySelector('#arm-count').textContent = selectedIds.length;
            if (selectedIds.length === 6) { confirmBtn.style.background='#4CAF50'; confirmBtn.style.color='#fff'; confirmBtn.style.cursor='pointer'; } 
            else { confirmBtn.style.background='#555'; confirmBtn.style.color='#aaa'; confirmBtn.style.cursor='not-allowed'; }
        };
        gridArea.appendChild(card);
    });

    confirmBtn.onclick = () => {
        if (selectedIds.length !== 6) return;
        
        // 【核心修复】直接将玩家未选中的从 P.objs 中踢出去，并挂载属性
        // 这样原版在 _buildDock 时，读到的就是完美的 6 个！
        const P = gameInstance.hs.order[gameInstance.hs.idx];
        P.objs = P.objs.filter(o => selectedIds.includes(o.key));
        
        P.objs.forEach(o => {
            const data = units.find(u => u.id === o.key);
            if (data) {
                o.traitsStr = data.traits;
                o.patterns = data.patterns;
            }
        });
        
        // 状态同步完毕，交还给原版状态机！
        onComplete();
    };
}

// 攻击逻辑
let dragState = null;
function updateAttackDock(gameInstance) {
    let dock = document.getElementById('attack-dock');
    if (gameInstance.phase !== 'battle') { if (dock) dock.remove(); return; }
    const me = gameInstance._hsCur(); if (!me) return;
    if (!me._usedPatterns) me._usedPatterns = new Set();
    if (!dock) { dock = document.createElement('div'); dock.id = 'attack-dock'; dock.style.cssText = 'position:fixed;bottom:15px;left:50%;transform:translateX(-50%);z-index:9000;display:flex;gap:20px;background:rgba(10,15,10,0.9);padding:15px 25px;border-radius:12px;border:2px solid #3498db;'; document.body.appendChild(dock); }
    dock.innerHTML = '';
    me.objs.forEach(obj => {
        if (!obj.placed || obj.sunk() || !obj.patterns) return;
        const unitCol = document.createElement('div'); unitCol.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;';
        unitCol.innerHTML = `<div style="color:#fff;font-size:14px;font-weight:bold;">${obj.name}</div>`;
        obj.patterns.forEach((pat, idx) => {
            const btn = document.createElement('div');
            const isUsed = me._usedPatterns.has(obj.key + '_' + idx);
            btn.style.cssText = `padding:8px 12px;border-radius:6px;font-size:14px;cursor:${isUsed ? 'not-allowed' : 'pointer'};border:2px solid; width:100px; text-align:center; font-weight:bold;`;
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
    e.preventDefault(); dragState = { gameInstance, me, obj, pat, patIdx, ghost: null };
    const ghost = document.createElement('div');
    ghost.style.cssText = `position:fixed;pointer-events:none;z-index:9999;display:grid;grid-template-columns:repeat(${pat.w}, ${g.CELL}px);grid-template-rows:repeat(${pat.h}, ${g.CELL}px);gap:1px;opacity:0.7;`;
    for (let r = 0; r < pat.h; r++) for (let c = 0; c < pat.w; c++) ghost.innerHTML += `<div style="background:${pat.type === 'attack' ? 'rgba(255,50,50,0.5)' : 'rgba(50,150,255,0.5)'};border:1px solid #fff;"></div>`;
    document.body.appendChild(ghost); dragState.ghost = ghost;
    moveAttackGhost(e); document.addEventListener('pointermove', moveAttackGhost); document.addEventListener('pointerup', dropAttack);
}
function moveAttackGhost(e) {
    if (!dragState || !dragState.ghost) return;
    const rect = dragState.ghost.getBoundingClientRect();
    dragState.ghost.style.left = (e.clientX - rect.width / 2) + 'px'; dragState.ghost.style.top = (e.clientY - rect.height / 2) + 'px';
}
function dropAttack(e) {
    document.removeEventListener('pointermove', moveAttackGhost); document.removeEventListener('pointerup', dropAttack);
    if (!dragState) return; if (dragState.ghost) dragState.ghost.remove();
    const { gameInstance, me, obj, pat, patIdx } = dragState;
    const cv = document.elementFromPoint(e.clientX, e.clientY)?.closest('canvas');
    if (cv && cv.dataset.uid) {
        const targetP = gameInstance.hs.boards.find(b => b.cv === cv);
        if (targetP && targetP.P !== me && targetP.P.alive) {
            const rect = cv.getBoundingClientRect(); const scale = cv.width / rect.width;
            const centerC = Math.floor((e.clientX - rect.left) * scale / g.CELL); const centerR = Math.floor((e.clientY - rect.top) * scale / g.CELL);
            executeAreaAttack(gameInstance, me, targetP.P, centerR - Math.floor(pat.h / 2), centerC - Math.floor(pat.w / 2), pat);
            me._usedPatterns.add(obj.key + '_' + patIdx); updateAttackDock(gameInstance);
        }
    }
    dragState = null;
}
function executeAreaAttack(gameInstance, me, P, startR, startC, pat) {
    gameInstance.busy = true; let delay = 0, hitCount = 0, reconFound = false; const targets = [];
    for (let r = 0; r < pat.h; r++) for (let c = 0; c < pat.w; c++) { const nr = startR + r, nc = startC + c; if (nr >= 0 && nr < g.A_BOARD && nc >= 0 && nc < g.A_BOARD) targets.push([nr, nc]); }
    targets.forEach(([nr, nc]) => {
        setTimeout(() => {
            const cellKey = nr + ',' + nc; const covers = P.objs.filter(o => o.placed && o.cells().some(([rr, cc]) => rr === nr && cc === nc));
            if (pat.type === 'recon') {
                if (covers.length > 0 && !covers.some(o => o.traitsStr && o.traitsStr.includes('隐身'))) { P.moves[cellKey] = 'recon'; reconFound = true; }
            } else {
                if (covers.length > 0) {
                    let isArmor = false;
                    covers.forEach(o => { if (o.traitsStr && o.traitsStr.includes('重甲') && !P._armorHits.has(cellKey)) { P._armorHits.add(cellKey); isArmor = true; P.moves[cellKey] = 'armor'; } });
                    if (!isArmor) { P.moves[cellKey] = 'hit'; covers.forEach(o => o.hits.add(nr + ',' + nc)); hitCount++; }
                } else { P.moves[cellKey] = 'miss'; }
            }
            gameInstance._hsDrawAll();
        }, delay); delay += 80;
    });
    setTimeout(() => {
        if (P.objs.every(o => !o.placed || o.sunk())) { P.alive = false; gameInstance.setStatus(me.name + ' 摧毁了 ' + P.name + '！'); } 
        else { gameInstance.setStatus(pat.type === 'recon' ? (reconFound ? '发现目标' : '未发现') : (hitCount > 0 ? '命中！' : '未命中')); }
        gameInstance.busy = false; const keepTurn = (pat.type === 'attack' && hitCount > 0) || (pat.type === 'recon' && reconFound);
        if (!keepTurn || !P.alive) { const next = gameInstance.hs.order[(gameInstance.hs.order.indexOf(me) + 1) % gameInstance.hs.order.length]; if (next) next._usedPatterns = new Set(); }
        gameInstance._hsAfterShot(me, keepTurn && P.alive); gameInstance._hsDrawAll();
    }, delay + 100);
}
})(typeof window !== 'undefined' ? window : global);