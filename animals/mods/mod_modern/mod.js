/* ===== 现代战争模组 · 安全接管版 ===== */
(function (g) {
'use strict';

g.ModEngine.registerMod('mod_modern', {
    meta: {
        name: '现代战争',
        apiVersion: 2,
        defaultOn: false,
        desc: '20×20大地图，独立地形，接管部署机制，专属军火库。'
    },
    requires: ['mode_default'],

    config: {
        boardSize: 20,
        cell: 22,
    },

    // 这里定义的所有单位，原版底层会自动装载并替换掉动物
    objects: [
        { name: 'A_m1', label: 'M1艾布拉姆斯', img: 'img/black.png', shape: [[0,0],[0,1],[1,0],[1,1]], adj: [0,0] },
        { name: 'A_m2', label: '布雷德利战车', img: 'img/black.png', shape: [[0,0],[0,1]], adj: [0,0] },
        { name: 'R_t90', label: 'T90主战坦克', img: 'img/black.png', shape: [[0,0],[0,1],[1,0],[1,1]], adj: [0,0] }
    ],

    rules: {
        layers: {
            'A_m1': { layers: ['lower'], pick: [{ if: { fullyOn: 'land' }, layer: 'lower' }], fallback: 'reject' },
            'A_m2': { layers: ['lower'], pick: [{ if: { fullyOn: 'land' }, layer: 'lower' }], fallback: 'reject' },
            'R_t90': { layers: ['lower'], pick: [{ if: { fullyOn: 'land' }, layer: 'lower' }], fallback: 'reject' }
        },
        overlap: { sameLayer: [['A_m1', 'A_m2', 'R_t90']] }
    },

    patches: {
        // 1. 启动时注入专属大厅
        'game._bindUI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { createModernLobby(); } catch (e) {}
            return r;
        } },

        // 2. 开始热座时，给每个人塞入独立的地图
        'game.startHotseat': { wrap: prev => function(n) {
            const r = prev.apply(this, arguments);
            try {
                if (this.mode === 'hs' && this.hs && this.hs.order) {
                    for (let i = 0; i < this.hs.order.length; i++) {
                        // 给每个玩家重新随机生成一张 20x20 的地图
                        this.hs.order[i].terrain = g.genTerrain();
                    }
                }
            } catch (e) { console.warn("独立地图生成失败", e); }
            return r;
        } },

        // 3. 拦截交接遮罩，把原来的“我是玩家X”按钮换成军火库界面
        'game._hsHandoff': { wrap: prev => function() {
            const r = prev.apply(this, arguments);
            try {
                const ov = document.getElementById('hsOv');
                if (ov) {
                    const origBtn = ov.querySelector('button'); // 原版的“我是玩家X，开始部署”按钮
                    if (origBtn) {
                        // 把原版按钮隐藏，留着备用
                        origBtn.style.display = 'none';
                        // 在遮罩层里插入我们的阵营选择界面
                        injectFactionUI(ov, this, () => {
                            // 当玩家选完装备后，恢复原版按钮并模拟点击
                            origBtn.style.display = '';
                            origBtn.click();
                        });
                    }
                }
            } catch (e) { console.warn("交接遮罩接管失败", e); }
            return r;
        } }
    }
});

/* ================= 大厅界面 ================= */
function createModernLobby() {
    if (typeof document === 'undefined') return;
    if (document.getElementById('modern-lobby')) return;
    
    // 隐藏原版大厅
    const oldPanel = document.getElementById('hsPanel');
    if (oldPanel) oldPanel.style.display = 'none';

    const lobby = document.createElement('div');
    lobby.id = 'modern-lobby';
    lobby.style.cssText = 'position:fixed;inset:0;z-index:850;background:#1a1e1a;color:#d4d4d4;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;user-select:none;';
    
    lobby.innerHTML = `
        <div style="text-align:center;margin-bottom:50px;">
            <h1 style="color:#4CAF50;letter-spacing:4px;font-size:36px;margin:0 0 10px 0;">现代战争</h1>
            <p style="color:#888;font-size:14px;margin:0;">MODERN WARFARE</p >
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
        lobby.style.display = 'none'; // 隐藏大厅
        if (g.game && typeof g.game.startHotseat === 'function') {
            g.game.startHotseat(playerCount);
        }
    };
    lobby.querySelector('#mwMods').onclick = () => { if (g.game && typeof g.game._openMods === 'function') g.game._openMods(); };
}

/* ================= 阵营选择与军火库注入 ================= */
function injectFactionUI(ov, gameInstance, onComplete) {
    // 清除原有文字
    ov.innerHTML = '';
    ov.style.display = 'flex';

    // 第一步：阵营选择
    const facDiv = document.createElement('div');
    facDiv.style.cssText = 'display:flex;flex-direction:column;align-items:center;';
    facDiv.innerHTML = `
        <h2 style="color:#3498db;margin-bottom:20px;">请选择你的阵营</h2>
        <div style="display:flex;gap:20px;">
            <button class="fac-btn" data-fac="A" style="padding:15px 30px;font-size:18px;background:transparent;color:#fff;border:2px solid #4CAF50;border-radius:8px;cursor:pointer;">阵营 A</button>
            <button class="fac-btn" data-fac="R" style="padding:15px 30px;font-size:18px;background:transparent;color:#fff;border:2px solid #e74c3c;border-radius:8px;cursor:pointer;">阵营 R</button>
            <button id="skip-fac" style="padding:15px 30px;font-size:18px;background:#555;color:#ccc;border:none;border-radius:8px;cursor:pointer;">测试跳过</button>
        </div>
    `;
    ov.appendChild(facDiv);

    // 绑定阵营按钮
    facDiv.querySelectorAll('.fac-btn').forEach(btn => {
        btn.onclick = () => {
            const faction = btn.dataset.fac;
            facDiv.style.display = 'none'; // 隐藏阵营选择
            showArmory(ov, faction, gameInstance, onComplete);
        };
    });

    // 如果点测试跳过，直接进原版部署（但此时会有所有单位）
    facDiv.querySelector('#skip-fac').onclick = () => {
        ov.style.display = 'none';
        onComplete();
    };
}

function showArmory(ov, faction, gameInstance, onComplete) {
    const armoryDiv = document.createElement('div');
    armoryDiv.style.cssText = 'display:flex;flex-direction:column;align-items:center;';

    // 从底层全局 OBJECTS 获取该阵营的可用单位
    const allUnits = g.OBJECTS || [];
    const availableUnits = allUnits.filter(u => u.key.startsWith(faction));

    let cardsHTML = availableUnits.map(u => `
        <div class="unit-card" data-id="${u.key}" style="background:#222;border:2px solid #555;padding:15px;border-radius:8px;cursor:pointer;text-align:center;min-width:120px;margin:10px;">
            <div style="font-weight:bold;margin-bottom:5px;">${u.name}</div>
            <div style="width:40px;height:40px;background:#000;margin:0 auto 10px;"></div>
            <div style="font-size:12px;color:#aaa;">点击选中</div>
        </div>
    `).join('');

    armoryDiv.innerHTML = `
        <h2 style="color:#e67e22;margin-bottom:20px;">阵营 ${faction} 军火库</h2>
        <div style="display:flex;flex-wrap:wrap;justify-content:center;max-width:600px;">${cardsHTML}</div>
        <button id="confirm-armory" style="margin-top:20px;padding:12px 40px;font-size:18px;background:#4CAF50;color:#fff;border:none;border-radius:8px;cursor:pointer;" disabled>确认部署 (已选 0)</button>
    `;
    ov.appendChild(armoryDiv);

    let selectedIds = [];
    const confirmBtn = armoryDiv.querySelector('#confirm-armory');
    
    armoryDiv.querySelectorAll('.unit-card').forEach(card => {
        card.onclick = () => {
            const id = card.dataset.id;
            if (selectedIds.includes(id)) {
                // 取消选中
                selectedIds = selectedIds.filter(x => x !== id);
                card.style.borderColor = '#555';
                card.style.background = '#222';
            } else {
                // 选中
                selectedIds.push(id);
                card.style.borderColor = '#4CAF50';
                card.style.background = '#1e2f1e';
            }
            confirmBtn.textContent = `确认部署 (已选 ${selectedIds.length})`;
            confirmBtn.disabled = selectedIds.length === 0;
        };
    });

    confirmBtn.onclick = () => {
        try {
            // 【核心逻辑】过滤原版给当前玩家分配的单位池
            const P = gameInstance.hs.order[gameInstance.hs.idx]; 
            if (P && P.objs) {
                // 把没选中的单位从玩家待部署池里直接删掉
                P.objs = P.objs.filter(o => selectedIds.includes(o.key));
            }
        } catch (e) {
            console.error("过滤单位失败", e);
        }

        // 关闭遮罩并触发原版进入部署
        ov.style.display = 'none';
        onComplete();
    };
}
})(typeof window !== 'undefined' ? window : global);