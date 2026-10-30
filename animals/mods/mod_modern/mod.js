/* ===== 现代战争模组 · 硬核军火库 + 词条 + 翻页悬停UI ===== */
(function (g) {
'use strict';

g.ModEngine.registerMod('mod_modern', {
    meta: {
        name: '现代战争',
        apiVersion: 2,
        defaultOn: false,
        desc: '20×20大地图，硬核军火库，6件装备限制，翻页+悬停属性预览。'
    },
    requires: ['mode_default'],

    config: {
        boardSize: 20,
        cell: 22, 
    },

    objects: [],

    patches: {
        // 1. 接管启动 UI
        'game._bindUI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { createModernLobby(); } catch (e) {}
            return r;
        } },

        // 2. 独立地形生成
        'game.startHotseat': { wrap: prev => function(n) {
            const r = prev.apply(this, arguments);
            try {
                if (this.mode === 'hs' && this.hs && this.hs.order) {
                    for (let i = 0; i < this.hs.order.length; i++) {
                        this.hs.order[i].terrain = g.genTerrain();
                    }
                }
            } catch (e) {}
            return r;
        } },

        // 3. 拦截交接界面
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

        // 4. 放大圈叉魔法补丁
        'game._drawMarks': { wrap: prev => function(ctx, moves, skip) {
            ctx.lineWidth = 2;
            for (const [key, res] of Object.entries(moves)) {
                if (skip && skip.has(key)) continue;
                const [r, c] = key.split(',').map(Number);
                const x = c * g.CELL, y = r * g.CELL;
                
                ctx.save();
                ctx.strokeStyle = '#ff2422';
                ctx.shadowColor = 'rgba(255,36,34,.9)';
                ctx.shadowBlur = 6;
                
                if (res === 'hit') {
                    ctx.lineWidth = 6; 
                    ctx.beginPath();
                    ctx.moveTo(x + 4, y + 4); ctx.lineTo(x + g.CELL - 4, y + g.CELL - 4);
                    ctx.moveTo(x + g.CELL - 4, y + 4); ctx.lineTo(x + 4, y + g.CELL - 4);
                    ctx.stroke();
                } else {
                    ctx.lineWidth = 4;
                    ctx.beginPath();
                    ctx.arc(x + g.CELL / 2, y + g.CELL / 2, g.CELL / 2.5, 0, 7);
                    ctx.stroke();
                }
                ctx.restore();
            }
        } }
    }
});

/* ================= 大厅界面 ================= */
function createModernLobby() {
    if (typeof document === 'undefined') return;
    if (document.getElementById('modern-lobby')) return;
    const oldPanel = document.getElementById('hsPanel');
    if (oldPanel) oldPanel.style.display = 'none';

    const lobby = document.createElement('div');
    lobby.id = 'modern-lobby';
    lobby.style.cssText = 'position:fixed;inset:0;z-index:850;background:#1a1e1a;color:#d4d4d4;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;user-select:none;';
    
    lobby.innerHTML = `
        <div style="text-align:center;margin-bottom:50px;">
            <h1 style="color:#4CAF50;letter-spacing:4px;font-size:36px;margin:0 0 10px 0;">现代战争</h1>
            <p style="color:#888;font-size:14px;margin:0;">MODERN WARFARE</p>
        </div>
        <div style="display:flex;align-items:center;background:#2a2e2a;padding:15px 30px;border-radius:8px;border:1px solid #4CAF50;margin-bottom:30px;">
            <span style="margin-right:15px;font-weight:bold;color:#ccc;">参战人数：</span>
            <button id="mwDec" style="width:40px;height:40px;font-size:20px;background:transparent;color:#4CAF50;border:1px solid #4CAF50;border-radius:4px;cursor:pointer;">-</button>
            <span id="mw-count" style="width:60px;text-align:center;font-size:24px;font-weight:bold;color:#fff;">2</span>
            <button id="mwInc" style="width:40px;height:40px;font-size:20px;background:transparent;color:#4CAF50;border:1px solid #4CAF50;border-radius:4px;cursor:pointer;">+</button>
        </div>
        <button id="mwStart" style="padding:15px 60px;font-size:22px;font-weight:bold;background:#4CAF50;color:#1a1e1a;border:none;border-radius:8px;cursor:pointer;box-shadow:0 4px 15px rgba(76,175,80,.4);">开始轮战</button>
        <div style="margin-top:22px;display:flex;gap:12px;">
            <button id="mwMods" style="padding:8px 22px;font-size:14px;background:#26303e;color:#9ab;border:1px solid #456;border-radius:4px;cursor:pointer;">模组管理器</button>
        </div>
    `;
    document.body.appendChild(lobby);

    let playerCount = 2;
    const cnt = lobby.querySelector('#mw-count');
    lobby.querySelector('#mwDec').onclick = () => { playerCount = Math.max(2, playerCount - 1); cnt.textContent = playerCount; };
    lobby.querySelector('#mwInc').onclick = () => { playerCount = Math.min(8, playerCount + 1); cnt.textContent = playerCount; };
    lobby.querySelector('#mwStart').onclick = () => {
        lobby.style.display = 'none';
        if (g.game && typeof g.game.startHotseat === 'function') g.game.startHotseat(playerCount);
    };
    lobby.querySelector('#mwMods').onclick = () => { if (g.game && typeof g.game._openMods === 'function') g.game._openMods(); };
}

/* ================= 核心装备数据表 ================= */
// 形状用 [r, c] 坐标矩阵表示，相对于 [0,0] 原点
const ARMORY_DATA = {
    A: [
        { 
            id: 'A_m1', name: 'M1艾布拉姆斯', 
            shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], // 2x3
            traits: '重甲III', 
            attacks: '3x3伤害', 
            desc: 'A阵营最新主战坦克。\n重甲I-III：被击中时优先标记为空心方块，需再次命中才判定击毁。' 
        },
        { 
            id: 'A_f35', name: 'F35闪电II', 
            shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], // 2x3凸字形
            traits: '隐身IV', 
            attacks: '2x4伤害 / 4x4侦查', 
            desc: '第五代隐身战机。\n隐身I-IV：被侦查时前N个格子不被发现。' 
        },
        { 
            id: 'A_ford', name: '福特级航母', 
            shape: [[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[1,1],[1,2],[1,3],[1,4]], // 2x5
            traits: '重甲II，破甲I', 
            attacks: '2x6伤害 / 3x4伤害', 
            desc: '海上巨兽，多用途火力平台。\n破甲I：可无视目标1级重甲。' 
        },
        { 
            id: 'A_bradley', name: '布雷德利战车', 
            shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]], // 2x3
            traits: '无', 
            attacks: '1x5伤害 / 2x3伤害', 
            desc: '高机动步兵战车，火力支援极佳。' 
        },
        { 
            id: 'A_m109', name: 'M109帕拉丁', 
            shape: [[0,0],[0,1],[0,2],[0,3],[1,0],[1,1],[1,2],[1,3]], // 2x4
            traits: '破甲II', 
            attacks: '3x3伤害', 
            desc: '自行榴弹炮。\n破甲II：无视目标2级重甲。' 
        },
        { 
            id: 'A_a10', name: 'A10疣猪', 
            shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]], // 凸字形
            traits: '破甲II', 
            attacks: '1x6伤害 / 2x4伤害', 
            desc: '近距离空中支援攻击机，专治各种重甲。' 
        }
    ]
};

/* ================= 阵营与军火库 UI ================= */
function injectFactionUI(ov, gameInstance, onComplete) {
    ov.innerHTML = '';
    ov.style.display = 'flex';
    ov.style.zIndex = '9000';
    
    const facDiv = document.createElement('div');
    facDiv.style.cssText = 'display:flex;flex-direction:column;align-items:center;';
    facDiv.innerHTML = `
        <h2 style="color:#3498db;margin-bottom:20px;">请选择你的阵营</h2>
        <div style="display:flex;gap:20px;">
            <button class="fac-btn" data-fac="A" style="padding:15px 30px;font-size:18px;background:transparent;color:#fff;border:2px solid #4CAF50;border-radius:8px;cursor:pointer;">阵营 A</button>
            <button id="skip-fac" style="padding:15px 30px;font-size:18px;background:#555;color:#ccc;border:none;border-radius:8px;cursor:pointer;">跳过测试</button>
        </div>
    `;
    ov.appendChild(facDiv);

    facDiv.querySelectorAll('.fac-btn').forEach(btn => {
        btn.onclick = () => {
            facDiv.style.display = 'none';
            showArmory(ov, btn.dataset.fac, gameInstance, onComplete);
        };
    });

    facDiv.querySelector('#skip-fac').onclick = () => {
        ov.style.display = 'none';
        onComplete();
    };
}

function showArmory(ov, faction, gameInstance, onComplete) {
    // 初始化状态
    let currentPage = 0;
    const itemsPerPage = 3;
    let selectedIds = [];
    const units = ARMORY_DATA[faction] || [];
    const totalPages = Math.ceil(units.length / itemsPerPage);

    const armoryDiv = document.createElement('div');
    armoryDiv.style.cssText = 'display:flex;flex-direction:column;width:100%;height:100%;background:#1a1e1a;padding:20px;box-sizing:border-box;';
    
    // 顶部区域
    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;';
    header.innerHTML = `
        <h2 style="color:#e67e22;margin:0;">阵营 ${faction} 军火库</h2>
        <div style="color:#ccc;font-size:16px;">请恰好选择 <b>6</b> 个装备 (当前: <span id="arm-count" style="color:#4CAF50;font-weight:bold;">0</span>/6)</div>
    `;
    armoryDiv.appendChild(header);

    // 主体：左侧装备列表，右侧已选展示
    const mainBody = document.createElement('div');
    mainBody.style.cssText = 'display:flex;flex:1;gap:20px;overflow:hidden;';
    
    // 左侧列表区
    const listArea = document.createElement('div');
    listArea.style.cssText = 'flex:1;display:flex;flex-direction:column;background:#222;border-radius:8px;padding:15px;';
    
    const gridArea = document.createElement('div');
    gridArea.id = 'arm-grid';
    gridArea.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:center;align-content:flex-start;gap:20px;flex:1;';
    listArea.appendChild(gridArea);

    // 翻页控制
    const pagination = document.createElement('div');
    pagination.style.cssText = 'display:flex;justify-content:center;align-items:center;gap:20px;margin-top:15px;';
    pagination.innerHTML = `
        <button id="btn-prev" style="padding:8px 20px;background:#333;color:#fff;border:none;border-radius:4px;cursor:pointer;">上一页</button>
        <span id="page-indicator" style="color:#aaa;">1 / ${totalPages}</span>
        <button id="btn-next" style="padding:8px 20px;background:#333;color:#fff;border:none;border-radius:4px;cursor:pointer;">下一页</button>
    `;
    listArea.appendChild(pagination);
    mainBody.appendChild(listArea);

    // 右侧已选区
    const selectedArea = document.createElement('div');
    selectedArea.style.cssText = 'width:250px;background:#222;border-radius:8px;padding:15px;display:flex;flex-direction:column;';
    selectedArea.innerHTML = `
        <h3 style="color:#3498db;margin-top:0;text-align:center;">已选装备</h3>
        <div id="selected-list" style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:10px;"></div>
    `;
    mainBody.appendChild(selectedArea);

    armoryDiv.appendChild(mainBody);

    // 底部确认按钮
    const footer = document.createElement('div');
    footer.style.cssText = 'margin-top:20px;text-align:center;';
    footer.innerHTML = `
        <button id="confirm-armory" style="padding:15px 60px;font-size:20px;font-weight:bold;background:#555;color:#aaa;border:none;border-radius:8px;cursor:not-allowed;transition:all 0.2s;">确认部署</button>
    `;
    armoryDiv.appendChild(footer);
    ov.appendChild(armoryDiv);

    // 渲染装备卡片
    const renderCards = () => {
        gridArea.innerHTML = '';
        const start = currentPage * itemsPerPage;
        const pageUnits = units.slice(start, start + itemsPerPage);

        pageUnits.forEach(u => {
            const card = document.createElement('div');
            const isSelected = selectedIds.includes(u.id);
            card.className = 'unit-card';
            card.style.cssText = `background:${isSelected ? '#1e2f1e' : '#111'};border:2px solid ${isSelected ? '#4CAF50' : '#444'};padding:15px;border-radius:8px;cursor:pointer;text-align:center;width:140px;position:relative;transition:all 0.2s;`;
            
            // 绘制形状预览小方块
            let maxR = 0, maxC = 0;
            u.shape.forEach(([r,c]) => { maxR = Math.max(maxR, r); maxC = Math.max(maxC, c); });
            const boxW = (maxC + 1) * 12, boxH = (maxR + 1) * 12;
            let shapeHTML = `<div style="position:relative;width:${boxW}px;height:${boxH}px;margin:10px auto;">`;
            u.shape.forEach(([r,c]) => {
                shapeHTML += `<div style="position:absolute;left:${c*12}px;top:${r*12}px;width:10px;height:10px;background:${isSelected?'#4CAF50':'#666'};border-radius:2px;"></div>`;
            });
            shapeHTML += `</div>`;

            card.innerHTML = `
                <div style="font-weight:bold;font-size:16px;margin-bottom:5px;color:#fff;">${u.name}</div>
                ${shapeHTML}
                <div style="font-size:12px;color:#e67e22;margin-top:5px;">${u.traits}</div>
                <div style="font-size:12px;color:#3498db;margin-top:2px;">${u.attacks}</div>
            `;

            // 悬停 0.5s 提示框
            let hoverTimer = null;
            const tooltip = document.createElement('div');
            tooltip.style.cssText = 'display:none;position:absolute;bottom:100%;left:50%;transform:translateX(-50%);margin-bottom:10px;background:rgba(0,0,0,0.95);border:1px solid #4CAF50;color:#ccc;padding:12px;border-radius:6px;width:220px;font-size:12px;text-align:left;white-space:pre-wrap;z-index:10000;pointer-events:none;box-shadow:0 4px 12px rgba(0,0,0,0.5);';
            tooltip.innerHTML = `<b style="color:#fff;">属性详情：</b><br>${u.desc}`;
            card.appendChild(tooltip);

            card.onmouseenter = () => {
                hoverTimer = setTimeout(() => { tooltip.style.display = 'block'; }, 500);
            };
            card.onmouseleave = () => {
                clearTimeout(hoverTimer);
                tooltip.style.display = 'none';
            };
            // 手机端点击兼容
            card.ontouchstart = () => {
                hoverTimer = setTimeout(() => { tooltip.style.display = 'block'; }, 500);
            };
            card.ontouchend = () => {
                clearTimeout(hoverTimer);
                tooltip.style.display = 'none';
            };

            // 点击选中逻辑
            card.onclick = () => {
                if (selectedIds.includes(u.id)) {
                    selectedIds = selectedIds.filter(id => id !== u.id);
                } else {
                    if (selectedIds.length >= 6) {
                        alert("最多只能选择 6 个装备！");
                        return;
                    }
                    selectedIds.push(u.id);
                }
                renderCards();
                renderSelected();
                updateConfirmBtn();
            };

            gridArea.appendChild(card);
        });

        pagination.querySelector('#page-indicator').textContent = `${currentPage + 1} / ${totalPages}`;
        pagination.querySelector('#btn-prev').style.opacity = currentPage === 0 ? '0.3' : '1';
        pagination.querySelector('#btn-next').style.opacity = currentPage >= totalPages - 1 ? '0.3' : '1';
    };

    // 渲染已选列表
    const renderSelected = () => {
        const listDiv = selectedArea.querySelector('#selected-list');
        listDiv.innerHTML = '';
        selectedIds.forEach(id => {
            const u = units.find(x => x.id === id);
            const item = document.createElement('div');
            item.style.cssText = 'background:#333;padding:8px 12px;border-radius:4px;display:flex;justify-content:space-between;align-items:center;border-left:4px solid #4CAF50;';
            item.innerHTML = `<span style="color:#fff;font-size:14px;">${u.name}</span><span style="color:#e74c3c;cursor:pointer;font-weight:bold;">×</span>`;
            item.querySelector('span:last-child').onclick = () => {
                selectedIds = selectedIds.filter(x => x !== id);
                renderCards();
                renderSelected();
                updateConfirmBtn();
            };
            listDiv.appendChild(item);
        });
    };

    // 更新确认按钮
    const updateConfirmBtn = () => {
        const btn = footer.querySelector('#confirm-armory');
        document.getElementById('arm-count').textContent = selectedIds.length;
        if (selectedIds.length === 6) {
            btn.style.background = '#4CAF50';
            btn.style.color = '#fff';
            btn.style.cursor = 'pointer';
        } else {
            btn.style.background = '#555';
            btn.style.color = '#aaa';
            btn.style.cursor = 'not-allowed';
        }
    };

    // 翻页事件
    pagination.querySelector('#btn-prev').onclick = () => {
        if (currentPage > 0) { currentPage--; renderCards(); }
    };
    pagination.querySelector('#btn-next').onclick = () => {
        if (currentPage < totalPages - 1) { currentPage++; renderCards(); }
    };

    // 初始渲染
    renderCards();
    renderSelected();

    // 确认按钮逻辑
    footer.querySelector('#confirm-armory').onclick = () => {
        if (selectedIds.length !== 6) return;
        try {
            const P = gameInstance.hs.order[gameInstance.hs.idx]; 
            if (P && P.objs) {
                P.objs = [];
                for (const id of selectedIds) {
                    const data = units.find(x => x.id === id);
                    P.objs.push(new g.AObject({
                        key: id,
                        name: data.name,
                        cells: data.shape,
                        _adj: [0, 0],
                        img: 'img/black.png'
                    }));
                }
                gameInstance.myObjs = P.objs;
            }
        } catch (e) { console.error(e); }
        ov.style.display = 'none';
        onComplete();
    };
}
})(typeof window !== 'undefined' ? window : global);