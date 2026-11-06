/* ===== 现代战争 · camps/load.js —— 游戏流程与阵营装载引擎 =====
 * 职责: 阵营注册(registerCamp/campCount)/军火库与选阵营 UI(含阵营 icon)/
 * 大厅无阵营锁(refreshLobby)/轮战流程接线/区域攻击(甲弹对抗)/place 摆放校验。
 * 本文件不写死任何阵营数据 —— 数据全在 camps/*.js(由 mod.js 自动发现装载,
 * 详见 camps/readme.md); 新增阵营只加文件+图片, 新玩法才改本文件。 */
(function (g) {
'use strict';

const M = g.ModModern = g.ModModern || {};
M._camps = M._camps || {};                     // id -> { name, units }
M._reg = M._reg || {                           // 活容器: mod.js 注册表引用同一份
    objects: [], rules: { layers: {}, overlap: { sameLayer: [] } }
};
M._finalized = false;

/* 阵营注册(camps/*.js 调用; load.js 未就绪时排队, 就绪后 flush) */
M.registerCamp = function (id, data) {
    M._camps[id] = Object.assign({ id: id, name: '阵营 ' + id, units: [] },
        data);
    if (M._pendingFlush) M.finalize();
};
M.setCamps = function (arr) { M._camps = arr; };  // 兼容占位(不使用)
/* 已成功注册的阵营数(装载校验/大厅无阵营锁) */
M.campCount = function () { return Object.keys(M._camps).length; };

/* 图片前缀: 与 mod.js 同一 modBase 规则 */
M.imgBase = function () {
    return (g.ModEngine && g.ModEngine.modBase
        ? g.ModEngine.modBase('mod_modern') : 'mods/')
        + 'mod_modern/img/';
};
M.unitImg = function (u) {
    return M.imgBase() + (u.img || u.id.slice(2).toLowerCase() + '.png');
};

/* 按物体 id 查阵营单位(place 等扩展字段的数据源) */
M.unitByKey = function (key) {
    for (const id in M._camps)
        for (const u of (M._camps[id].units || []))
            if (u.id === key) return u;
    return null;
};

/* 摆放要求(place)生效: wrap Core.canPlace。Core 热应用会整个重建,
 * 由 bindUI/startHotseat 钩子重新包裹; __mwPlace 标记防重复包裹。
 * place 取值(camps 阵营文件逐单位声明):
 *   'sea'      必须全格落海(terrain 格为 falsy)
 *   'land'     必须全格落陆(terrain 格为 truthy)
 *   'both'     海陆均可(缺省, 不约束)
 *   'balanced' 跨海陆: 足印须同时含海格与陆格 */
function ensureCoreCanPlace() {
    const C = g.Core;
    if (!C || typeof C.canPlace !== 'function' || C.canPlace.__mwPlace) return;
    const prevCan = C.canPlace;
    const inB = (t, rr, cc) => t && t[rr] && t[rr][cc] !== undefined;
    const w = function (objs, o, r, c, t) {
        if (!prevCan(objs, o, r, c, t)) return false;   // 先过原规则
        const u = o ? M.unitByKey(o.key) : null;
        const place = u && u.place;
        if (!place || place === 'both' || !t || !o || !o.cellsAt) return true;
        const cells = o.cellsAt(r, c);                  // 含旋转/镜像的落点格
        if (place === 'sea')
            return cells.every(([rr, cc]) => inB(t, rr, cc) && !t[rr][cc]);
        if (place === 'land')
            return cells.every(([rr, cc]) => inB(t, rr, cc) && !!t[rr][cc]);
        if (place === 'balanced') {
            let sea = false, land = false;
            for (const [rr, cc] of cells)
                if (inB(t, rr, cc) && t[rr][cc]) land = true; else sea = true;
            return sea && land;
        }
        return true;
    };
    w.__mwPlace = true;
    C.canPlace = w;
}

/* 阵营就绪: 把所有阵营的物体/规则灌进活容器(boot 前后均有效) */
M.finalize = function () {
    const objs = M._reg.objects, rules = M._reg.rules;
    objs.length = 0;
    rules.layers = {};
    rules.overlap = { sameLayer: [] };
    const allIds = [];
    for (const id in M._camps) {
        for (const u of (M._camps[id].units || [])) {
            allIds.push(u.id);
            if (!u.hidden) {
                objs.push({ key: u.id, name: u.id, label: u.name, img: u.img,
                    place: u.place, shape: u.shape, adj: [0, 0] });
                rules.layers[u.id] = { layers: ['lower'],
                    pick: [{ if: { always: true }, layer: 'lower' }],
                    fallback: 'reject' };
            }
        }
    }
    rules.overlap.sameLayer.push(allIds);
    /* boot 已跑过(Core 已存在): 直接补进 Core 并重建全局 OBJECTS */
    const C = g.Core;
    if (C && C.rules) {
        for (const o of objs) if (!C.objects.some(x => x.name === o.name))
            C.objects.push(o);
        Object.assign(C.rules.layers, rules.layers);
        C.rules.overlap.sameLayer = rules.overlap.sameLayer;
        ensureCoreCanPlace();          /* Core 已重建: 重包 place 校验 */
        try {
            if (typeof OBJECTS !== 'undefined') {
                OBJECTS.length = 0;
                for (const o of C.objects.filter(d => d.placeable !== false))
                    OBJECTS.push({ key: o.name, name: o.label,
                        cells: o.shape, _adj: o.adj, img: o.img });
            }
        } catch (e) {}
    }
    M._finalized = true;
    try { M.refreshLobby(); } catch (e) {}   // 阵营装载完成后解锁/锁定开始按钮
};

/* 阵营选择 UI: 为全部已注册阵营各出一个按钮(新阵营自动出现在这里) */
function injectFactionUI(ov, gameInstance, onComplete) {
    ov.innerHTML = ''; ov.style.display = 'flex'; ov.style.zIndex = '850';
    const facDiv = document.createElement('div');
    facDiv.id = 'mw-faction';
    facDiv.style.cssText = 'display:flex;flex-direction:column;align-items:center;';
    const btns = Object.keys(M._camps).map(id => {
        const c = M._camps[id];
        /* icon: 阵营图标(img/ 下文件名, 阵营文件顶层字段可选);
         * 没写或图片加载出错 → onerror 自动移除, 只留名称 */
        const ic = c.icon
            ? '<img src="' + M.imgBase() + c.icon + '" alt=""'
              + ' style="width:80px;height:80px;object-fit:contain;'
              + 'display:block;margin:0 auto 12px;"'
              + ' onerror="this.remove()">'
            : '';
        return '<button class="fac-btn" data-camp="' + id
            + '" style="padding:20px 50px;font-size:24px;background:transparent;'
            + 'color:#fff;border:3px solid #4CAF50;border-radius:12px;'
            + 'cursor:pointer;">' + ic + (c.name || ('阵营 ' + id)) + '</button>';
    }).join('');
    facDiv.innerHTML = '<h2 style="color:#3498db;font-size:32px;'
        + 'margin-bottom:30px;">请选择阵营</h2>'
        + '<div style="display:flex;gap:30px;flex-wrap:wrap;">' + btns + '</div>';
    ov.appendChild(facDiv);
    facDiv.querySelectorAll('.fac-btn').forEach(b => {
        b.onclick = () => {
            facDiv.style.display = 'none';
            showArmory(ov, b.dataset.camp, gameInstance, onComplete);
        };
    });
}

/* 军火库(按阵营渲染; 逻辑与原版一致, 数据源改为 camps) */
function showArmory(ov, campId, gameInstance, onComplete) {
    let selectedIds = [];
    const units = (M._camps[campId] && M._camps[campId].units) || [];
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
            if (u.hidden) return;                 // 隐藏单位不出军火库
            const isSelected = selectedIds.includes(u.id);
            const card = document.createElement('div');
            card.style.cssText = `background:${isSelected ? '#1e2f1e' : '#111'};border:3px solid ${isSelected ? '#4CAF50' : '#444'};padding:20px;border-radius:12px;cursor:pointer;text-align:center;position:relative;transition:all 0.2s;`;

            let maxR = 0, maxC = 0;
            u.shape.forEach(([r, c]) => { maxR = Math.max(maxR, r); maxC = Math.max(maxC, c); });
            let shapeHTML = `<div style="position:relative;width:${(maxC + 1) * 16}px;height:${(maxR + 1) * 16}px;margin:15px auto;">`;
            u.shape.forEach(([r, c]) => { shapeHTML += `<div style="position:absolute;left:${c * 16}px;top:${r * 16}px;width:14px;height:14px;background:${isSelected ? '#4CAF50' : '#888'};border-radius:3px;"></div>`; });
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
        if (selectedIds.length === 6) { confirmBtn.style.background = '#4CAF50'; confirmBtn.style.color = '#fff'; confirmBtn.style.cursor = 'pointer'; confirmBtn.style.boxShadow = '0 0 25px rgba(76,175,80,0.8)'; }
        else { confirmBtn.style.background = '#555'; confirmBtn.style.color = '#aaa'; confirmBtn.style.cursor = 'not-allowed'; confirmBtn.style.boxShadow = 'none'; }
    };

    render();

    confirmBtn.onclick = () => {
        if (selectedIds.length !== 6) return;
        try {
            const P = gameInstance.hs.order[gameInstance.hs.idx];
            P.objs = P.objs.filter(o => selectedIds.includes(o.key));

            P.objs.forEach(o => {
                const data = units.find(u => u.id === o.key);
                if (data) {
                    o.traitsStr = data.traits;
                    o.patterns = data.patterns;
                    o.stats = data.stats;
                    o._img = data.img ? M.imgBase() + data.img : M.unitImg(data);
                }
            });

            /* 召唤逻辑: 部署里含"部署：XXX"特性的单位 → 追加其 hidden 单位 */
            for (const o of P.objs) {
                const data = units.find(u => u.id === o.key);
                if (!data || !data.traits || data.traits.indexOf('部署：') < 0) continue;
                const sumName = data.traits.split('部署：')[1].trim();
                const sum = units.find(u => u.name === sumName && u.hidden);
                if (!sum || P.objs.some(x => x.key === sum.id)) continue;
                const AObjectClass = P.objs[0].constructor;
                const squadObj = new AObjectClass({
                    key: sum.id, name: sum.name, cells: sum.shape,
                    _adj: [0, 0], img: 'img/black.png'
                });
                squadObj.traitsStr = sum.traits;
                squadObj.patterns = sum.patterns;
                squadObj.stats = sum.stats;
                squadObj.parentId = o.key;
                P.objs.push(squadObj);
            }

            gameInstance.myObjs = P.objs;

            if (typeof OBJECTS !== 'undefined') {
                OBJECTS.length = 0;
                P.objs.forEach(o => {
                    OBJECTS.push({
                        key: o.key, name: o.name, cells: o.base, _adj: [0, 0],
                        img: o._img || M.unitImg({ id: o.key })
                    });
                });
            }
        } catch (e) {
            console.error("部署处理失败:", e);
        }

        ov.style.display = 'none';
        onComplete();
    };
}

/* 大厅开始按钮随阵营装载状态刷新:
 * 有阵营 → "开始轮战"可点; 无阵营 → "无已装载模组"禁用(轮战不可开始) */
M.refreshLobby = function () {
    if (typeof document === 'undefined') return;
    const btn = document.getElementById('mwStart');
    if (!btn) return;
    if (M.campCount() > 0) {
        btn.textContent = '开始轮战';
        btn.disabled = false;
        btn.style.cssText = 'padding:20px 80px;font-size:28px;background:#4CAF50;'
            + 'color:#1a1e1a;border:none;border-radius:12px;cursor:pointer;'
            + 'margin-bottom:20px;box-shadow:0 6px 20px rgba(76,175,80,.5);';
    } else {
        btn.textContent = '无已装载模组';
        btn.disabled = true;
        btn.style.cssText = 'padding:20px 80px;font-size:28px;background:#3a3f3a;'
            + 'color:#777;border:none;border-radius:12px;cursor:not-allowed;'
            + 'margin-bottom:20px;';
    }
};

/* 大厅(内容不写死阵营; 数据全来自 camps) */
function createModernLobby() {
    const oldLobby = document.getElementById('lobby');
    if (oldLobby) oldLobby.style.display = 'none';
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
    lobby.querySelector('#mwStart').onclick = () => {
        if (!M.campCount()) return;    // 无已装载阵营: 忽略(含快捷键/编程触发)
        lobby.style.display = 'none';
        if (g.game) g.game.startHotseat(playerCount);
    };
    M.refreshLobby();                  // 无阵营 → 禁用"无已装载模组"
}

/* ---- 攻击坞 / 拖拽 / 区域攻击(甲弹对抗+侦查+殉爆) ---- */
let dragState = null;
function updateAttackDock(gameInstance) {
    let dock = document.getElementById('attack-dock');
    if (gameInstance.phase !== 'battle') { if (dock) dock.remove(); return; }
    const me = gameInstance._hsCur(); if (!me) return;
    if (!me._usedPatterns) me._usedPatterns = new Set();
    if (!dock) { dock = document.createElement('div'); dock.id = 'attack-dock'; dock.style.cssText = 'position:fixed;bottom:15px;left:50%;transform:translateX(-50%);z-index:9000;display:flex;gap:20px;background:rgba(10,15,10,0.9);padding:15px 25px;border-radius:12px;border:2px solid #3498db;'; document.body.appendChild(dock); }
    if (dock.dataset.cur !== me.uid) { me._usedCols = new Set(); dock.dataset.cur = me.uid; }
    dock.innerHTML = '';
    me.objs.forEach(obj => {
        if (!obj.placed || obj.sunk() || !obj.patterns || obj.patterns.length === 0) return;
        const unitCol = document.createElement('div'); unitCol.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;';
        unitCol.innerHTML = `<div style="color:#fff;font-size:14px;font-weight:bold;">${obj.name}</div>`;
        obj.patterns.forEach((pat, idx) => {
            const btn = document.createElement('div');
            const isUsed = me._usedPatterns.has(obj.key + '_' + idx) || (me._usedCols && me._usedCols.has(obj.key));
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
    if (!obj.placed || obj.sunk()) return;
    if (me._usedCols && me._usedCols.has(obj.key)) return;
    e.preventDefault(); dragState = { gameInstance, me, obj, pat, patIdx, ghost: null, moved: false, x0: e.clientX, y0: e.clientY };
    const ghost = document.createElement('div');
    ghost.style.cssText = `position:fixed;pointer-events:none;z-index:9999;display:grid;grid-template-columns:repeat(${pat.w}, ${g.CELL}px);grid-template-rows:repeat(${pat.h}, ${g.CELL}px);gap:1px;opacity:0.7;`;
    for (let r = 0; r < pat.h; r++) for (let c = 0; c < pat.w; c++) ghost.innerHTML += `<div style="background:${pat.type === 'attack' ? 'rgba(255,50,50,0.5)' : 'rgba(50,150,255,0.5)'};border:1px solid #fff;"></div>`;
    document.body.appendChild(ghost); dragState.ghost = ghost;
    moveAttackGhost(e);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    document.addEventListener('pointermove', moveAttackGhost); document.addEventListener('pointerup', dropAttack);
    document.addEventListener('pointercancel', cancelAttackDrag);
}

function cancelAttackDrag() {
    document.removeEventListener('pointermove', moveAttackGhost); document.removeEventListener('pointerup', dropAttack);
    document.removeEventListener('pointercancel', cancelAttackDrag);
    if (dragState) { if (dragState.ghost) dragState.ghost.remove();
      while (dragState.cells && dragState.cells.length) { const x = dragState.cells.pop(); if (x.remove) x.remove(); }
      dragState = null; }
}

function moveAttackGhost(e) {
    if (!dragState || !dragState.ghost) return;
    if (!dragState.moved && (Math.abs(e.clientX - dragState.x0) > 6 || Math.abs(e.clientY - dragState.y0) > 6)) dragState.moved = true;
    const rect = dragState.ghost.getBoundingClientRect();
    dragState.ghost.style.left = (e.clientX - rect.width / 2) + 'px'; dragState.ghost.style.top = (e.clientY - rect.height / 2) + 'px';
    renderAttackCells(e);
}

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
        if (e.clientX < rc.left || e.clientX > rc.right || e.clientY < rc.top || e.clientY > rc.bottom) continue;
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
                d.style.cssText = 'position:absolute;pointer-events:none;z-index:424;background:rgba(255,255,255,.45);border:1px solid rgba(255,255,255,.7);left:' + Math.round(rc.left + nc * cellW + sx) + 'px;top:' + Math.round(rc.top + nr * cellH + sy) + 'px;width:' + Math.round(cellW) + 'px;height:' + Math.round(cellH) + 'px;';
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
    while (dragState.cells && dragState.cells.length) { const x = dragState.cells.pop(); if (x.remove) x.remove(); }
    const { gameInstance, me, obj, pat, patIdx } = dragState;
    if (!dragState.moved || (me._usedCols && me._usedCols.has(obj.key))) { dragState = null; return; }
    const AB = (typeof A_BOARD !== 'undefined' ? A_BOARD : 20);
    for (const b of (gameInstance.hs && gameInstance.hs.boards) || []) {
        if (!b.P || !b.P.alive || b.P === me || !b.cv) continue;
        const rc = b.cv.getBoundingClientRect();
        if (e.clientX < rc.left || e.clientX > rc.right || e.clientY < rc.top || e.clientY > rc.bottom) continue;
        const cellW = rc.width / AB;
        const centerC = Math.floor((e.clientX - rc.left) / cellW);
        const centerR = Math.floor((e.clientY - rc.top) / (rc.height / AB));
        executeAreaAttack(gameInstance, me, b.P, centerR - Math.floor(pat.h / 2), centerC - Math.floor(pat.w / 2), pat, obj);
        me._usedPatterns.add(obj.key + '_' + patIdx);
        if (!me._usedCols) me._usedCols = new Set();
        me._usedCols.add(obj.key);
        updateAttackDock(gameInstance);
        break;
    }
    dragState = null;
}

function executeAreaAttack(gameInstance, me, P, startR, startC, pat, obj) {
    const AB = (typeof A_BOARD !== 'undefined' ? A_BOARD : 20);
    if (obj && me._usedCols && me._usedCols.has(obj.key)) return;
    const attackerPierce = (obj && obj.stats && obj.stats.pierce) ? obj.stats.pierce : 0;
    gameInstance.busy = true; let delay = 0, hitCount = 0, reconFound = false; const targets = [];
    for (let r = 0; r < pat.h; r++) for (let c = 0; c < pat.w; c++) { const nr = startR + r, nc = startC + c; if (nr >= 0 && nr < AB && nc >= 0 && nc < AB) targets.push([nr, nc]); }

    targets.forEach(([nr, nc]) => {
        setTimeout(() => {
            const cellKey = nr + ',' + nc; const covers = P.objs.filter(o => o.placed && o.cells().some(([rr, cc]) => rr === nr && cc === nc));
            if (pat.type === 'recon') {
                if (covers.length > 0) {
                    let shown = false;
                    covers.forEach(o => {
                        let baseStealth = 0;
                        if (o.stats && o.stats.stealth !== undefined) baseStealth = o.stats.stealth;
                        else if (o.traitsStr && o.traitsStr.includes('隐身')) baseStealth = 4;
                        if (o._stealthLeft === undefined) o._stealthLeft = baseStealth;
                        if (o._stealthLeft > 0) o._stealthLeft--;
                        else shown = true;
                    });
                    if (shown) { P.moves[cellKey] = 'recon'; reconFound = true; }
                }
            } else {
                if (covers.length > 0) {
                    let isArmorBlocked = false;
                    covers.forEach(o => {
                        let baseArmor = 0;
                        if (o.stats && o.stats.armor !== undefined) baseArmor = o.stats.armor;
                        else if (o.traitsStr && o.traitsStr.includes('重甲')) baseArmor = 3;
                        if (o._armorLeft === undefined) o._armorLeft = baseArmor;
                        const effectiveArmor = Math.max(0, o._armorLeft - attackerPierce);
                        if (effectiveArmor > 0) { isArmorBlocked = true; o._armorLeft--; }
                        else { o._armorLeft = 0; }
                    });
                    if (isArmorBlocked) { P.moves[cellKey] = 'armor'; }
                    else {
                        P.moves[cellKey] = 'hit';
                        covers.forEach(o => o.hits.add(nr + ',' + nc));
                        hitCount++;
                    }
                } else { P.moves[cellKey] = 'miss'; }
            }
            gameInstance._hsDrawAll();
        }, delay);
        delay += 80;
    });

    setTimeout(() => {
        if (P.objs.every(o => !o.placed || o.sunk())) { P.alive = false; gameInstance.setStatus(me.name + ' 摧毁了 ' + P.name + '！'); }
        else { gameInstance.setStatus(pat.type === 'recon' ? (reconFound ? '发现目标' : '未发现') : (hitCount > 0 ? '命中！' : '未命中')); }

        /* 殉爆: 带parentId 召唤物随宿主阵亡(通用于任意阵营的部署单位) */
        P.objs.forEach(o => {
            if (!o.parentId || !o.placed || o.sunk()) return;
            const host = P.objs.find(x => x.key === o.parentId);
            if (host && host.placed && host.sunk()) {
                o.cells().forEach(([rr, cc]) => o.hits.add(rr + ',' + cc));
                gameInstance.setStatus((host.name) + '被击毁，' + o.name + '随之阵亡！');
                gameInstance._sunkPush(P.uid, [{ key: o.key, rot: o.rot || 0, mirror: o.mirror || 0, r: o.r, c: o.c }]);
            }
        });

        for (const o of P.objs)
            if (o.placed && o.sunk())
                gameInstance._sunkPush(P.uid, [{ key: o.key, rot: o.rot || 0, mirror: o.mirror || 0, r: o.r, c: o.c }]);
        gameInstance.busy = false;
        const usableCols = me.objs.filter(o => o.placed && !o.sunk() && o.patterns && o.patterns.length);
        const allUsed = usableCols.every(o => me._usedCols && me._usedCols.has(o.key));
        const keepTurn = !allUsed;
        if (!keepTurn || !P.alive) {
            const next = gameInstance.hs.order[(gameInstance.hs.order.indexOf(me) + 1) % gameInstance.hs.order.length];
            if (next) next._usedPatterns = new Set();
        }
        gameInstance._hsAfterShot(me, keepTurn && P.alive); gameInstance._hsDrawAll();
    }, delay + 100);
}

/* ---- 流程钩子(mod.js 的 patches 全部委托到这里; prev 由 mod.js 传入) ---- */
M.hooks = {
    bindUI(prev) {
        ensureCoreCanPlace();          /* Core 重建后重包 place 校验 */
        const r = prev.call(this);     /* 原 _bindUI 无参 */
        setTimeout(() => { try { createModernLobby(); } catch (e) {} }, 100);
        if (typeof window !== 'undefined' && !window._mwKeyBound) {
            window._mwKeyBound = true;
            window.addEventListener('keydown', (e) => {
                const g2 = window.game; if (!g2) return;
                const tag = e.target && e.target.tagName;
                if (tag === 'INPUT' || tag === 'TEXTAREA') return;
                if (e.key === 'p' || e.key === 'P') { e.stopImmediatePropagation(); e.preventDefault(); return; }
                if (e.key === 'Enter' && g2.phase === 'hs-handoff') {
                    if (!M.campCount()) return;   // 无已装载阵营: 快捷键忽略
                    const arm = document.getElementById('mw-armory');
                    const fac = document.getElementById('mw-faction');
                    e.stopImmediatePropagation(); e.preventDefault();
                    if (arm) {
                        const cb = document.getElementById('confirm-armory');
                        if (cb && cb.dataset.ready === '1') cb.click();
                    } else if (fac) {
                        const fb = fac.querySelector('.fac-btn');
                        if (fb) fb.click();
                    } else {
                        const myBtn = (document.getElementById('hsOv') || { querySelector: () => null }).querySelector('button[data-mw]');
                        if (myBtn) myBtn.click();
                    }
                    return;
                }
            }, true);
        }
        return r;
    },
    backToMenu(prev) {
        const r = prev.apply(this,
            Array.prototype.slice.call(arguments, 1));   /* reason... */
        try {
            const dock = document.getElementById('attack-dock');
            if (dock) dock.remove();
            createModernLobby();
        } catch (e) {}
        return r;
    },
    startHotseat(prev, n) {
        /* OBJECTS 灌入全部已注册阵营的可见单位(图片在 img/) */
        if (typeof OBJECTS !== 'undefined') {
            OBJECTS.length = 0;
            for (const id in M._camps)
                (M._camps[id].units || []).filter(u => !u.hidden).forEach(u => {
                    OBJECTS.push({ key: u.id, name: u.name, cells: u.shape,
                        _adj: [0, 0], img: M.unitImg(u) });
                });
        }
        ensureCoreCanPlace();
        /* 坞图标随 OBJECTS 重建: 否则 _drawDock 读 OBJECTS[i] 越界
         * → game.js:2126 "Cannot read properties of undefined (reading 'key')" */
        try { if (this._buildDock) this._buildDock(); } catch (e) {}
        const r = prev.call(this, n);
        try {
            if (this.mode === 'hs' && this.hs && this.hs.order) {
                for (let i = 0; i < this.hs.order.length; i++) {
                    if (g.Core && typeof g.Core.genTerrain === 'function') this.hs.order[i].terrain = g.Core.genTerrain();
                    this.hs.order[i]._armorHits = new Set();
                    this.hs.order[i]._usedPatterns = new Set();
                }
            }
            if (typeof IMG !== 'undefined') {
                const vis = [];
                for (const id in M._camps)
                    (M._camps[id].units || []).filter(u => !u.hidden).forEach(u => vis.push(u));
                let left = vis.length;
                const done = () => { this.drawAll(); };
                vis.forEach(u => {
                    const im = new Image();
                    im.onload = () => { if (--left === 0) done(); };
                    im.onerror = () => { if (--left === 0) done(); };
                    im.src = M.unitImg(u);
                    IMG[u.id] = im;
                });
            } else if (this._buildDock) this._buildDock();
        } catch (e) { console.error('独立地图生成报错:', e); }
        return r;
    },
    randomDeploy(prev) {
        if (this.mode === 'hs') {
            /* 现代轮战: 随机摆放前把全局 OBJECTS 同步为当前玩家物体 ——
             * 核心实现用 OBJECTS 建试摆、却应用到 this.myObjs, 两者键不一致
             * 时 myObjs.find 得 undefined → "reading 'setOri'" 崩溃 */
            const P = this._hsCur ? this._hsCur() : null;
            const objs = (this.myObjs && this.myObjs.length)
                ? this.myObjs : (P && P.objs);
            if (!objs || !objs.length) return;    // 无可摆放单位: 忽略
            if (typeof OBJECTS !== 'undefined') {
                OBJECTS.length = 0;
                objs.forEach(o => OBJECTS.push({
                    key: o.key, name: o.name, cells: o.base,
                    _adj: [0, 0], img: o._img || M.unitImg({ id: o.key })
                }));
            }
        }
        return prev.call(this);
    },
    hsClick(prev, P, r, c) {
        if (this.mode === 'hs' && !(this._skillOn && this._skillOn())) return;
        return prev.call(this, P, r, c);
    },
    hsHandoff(prev) {
        const r = prev.call(this);
        const ov = document.getElementById('hsOv');
        if (!ov) return r;
        const origBtn = ov.querySelector('button');
        if (origBtn) {
            origBtn.style.display = 'none';
            const me = this.hs.order[this.hs.idx];
            const myBtn = document.createElement('button');
            myBtn.setAttribute('data-mw', '1');
            myBtn.textContent = '我是' + me.name + '，选择装备';
            myBtn.style.cssText = 'font-size:16px;padding:10px 22px;margin-top:10px;cursor:pointer;background:#4CAF50;color:#fff;border:none;border-radius:6px;z-index:901;position:relative;';
            myBtn.onclick = () => {
                ov.style.display = 'none';
                injectFactionUI(ov, this, () => {
                    origBtn.click();
                    setTimeout(() => { this._buildDock(); this.drawAll(); }, 50);
                });
            };
            ov.appendChild(myBtn);
        }
        return r;
    },
    hsBattle(prev) { const r = prev.call(this); updateAttackDock(this); return r; },
    hsAfterShot(prev, me, keepTurn) {
        const r = prev.call(this, me, keepTurn);   /* 此前 prev 顶替 me:
            indexOf(me)=-1 → 回合永远轮到 order[0] */
        updateAttackDock(this); return r;
    },
    drawMarks(prev, ctx, moves, skip) {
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
    }
};

/* 标记引擎就绪; 若阵营文件已先到(异常顺序)立即灌数据 */
M._engineReady = true;
if (M._pendingFlush) M.finalize();
})(typeof window !== 'undefined' ? window : global);
