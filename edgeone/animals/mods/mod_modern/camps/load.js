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

/* 阵营注册(camps/*.js 调用; 数据校验不过 → 拒绝并输出格式原因) */
M.registerCamp = function (id, data) {
    try {
        if (!id || typeof id !== 'string') throw new Error('阵营 id 缺失');
        if (!data || typeof data !== 'object')
            throw new Error('第二个参数不是对象(格式问题)');
        if (!Array.isArray(data.units))
            throw new Error('units 不是数组(格式问题)');
        for (const u of data.units)
            if (!u || typeof u.id !== 'string' || !u.id
                || !Array.isArray(u.shape))
                throw new Error('存在单位缺少 id 或 shape(格式问题: '
                    + JSON.stringify(u && u.id) + ')');
        /* 全局 id = 阵营id_文件内id —— 文件内 id 只要求阵营内不重复,
         * 跨阵营天然不冲突(如 A 的 A_m1 与 cs 的 A_m1 → A_A_m1 / cs_A_m1) */
        const seen = new Set();
        const units = data.units.map(u => {
            const full = id + '_' + u.id;
            if (seen.has(full))
                throw new Error('单位 id 在阵营内重复: ' + u.id);
            seen.add(full);
            const n = Object.assign({}, u, { id: full, _fileId: u.id });
            /* accessory 附属物 id 同样加阵营前缀(与单位一致) */
            if (Array.isArray(u.accessory))
                n.accessory = u.accessory.map(a => {
                    const afull = id + '_' + a.id;
                    if (seen.has(afull))
                        throw new Error('单位 id 在阵营内重复: ' + a.id);
                    seen.add(afull);
                    return Object.assign({}, a,
                        { id: afull, _fileId: a.id });
                });
            return n;
        });
        const camp = Object.assign(
            { id: id, name: '阵营 ' + id, units: [] }, data);
        camp.units = units;
        M._camps[id] = camp;
        return true;
    } catch (e) {
        console.warn('[现代战争] 阵营注册失败(' + (id || '未知') + '): '
            + e.message);
        return false;
    }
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
    if (u && u.img) return M.imgBase() + u.img;
    /* 无显式图片: 按阵营内原始 id 推导(约定 A_m1 → m1.png) */
    const fid = (u && (u._fileId || u.id)) || '';
    const bare = fid.indexOf('_') >= 0
        ? fid.slice(fid.indexOf('_') + 1) : fid;
    return M.imgBase() + bare.toLowerCase() + '.png';
};

/* 按显示名查隐藏单位/附属物的 id(召唤逻辑用); 找不到返回 null */
function sumIdByName(sumName) {
    for (const id in M._camps)
        for (const u of (M._camps[id].units || [])) {
            if (u.hidden && u.name === sumName) return u.id;
            for (const acc of (u.accessory || []))
                if (acc.hidden && acc.name === sumName) return acc.id;
        }
    return null;
}

/* 按物体 id 查阵营单位(place 等扩展字段的数据源) */
M.unitByKey = function (key) {
    for (const id in M._camps)
        for (const u of (M._camps[id].units || [])) {
            if (u.id === key) return u;
            for (const acc of (u.accessory || []))
                if (acc.id === key) return acc;
        }
    /* 兼容: summon.target 等数据字段可直接写文件内 id(如 A_alien) */
    for (const id in M._camps)
        for (const u of (M._camps[id].units || [])) {
            if (u._fileId === key) return u;
            for (const acc of (u.accessory || []))
                if (acc._fileId === key) return acc;
        }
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
    /* 组合 id(阵营id_文件内id) 跨阵营天然唯一, 无需去重;
     * 阵营内重复已在 registerCamp 拒绝 */
    for (const cid in M._camps) {
        for (const u of (M._camps[cid].units || [])) {
            allIds.push(u.id);
            if (!u.hidden) {
                objs.push({ key: u.id, name: u.id, label: u.name, img: u.img,
                    place: u.place, shape: u.shape, adj: [0, 0],
                    _gw: u.grid_width || 45, _off: Array.isArray(u.offset) ? u.offset : [0, 0],
                    dock_img: u.dock_img, dock_rate: u.dock_rate,
                    dock_offset: Array.isArray(u.dock_offset) ? u.dock_offset : [0, 0],
                    killed_img: u.killed_img,
                    _fitImg: true });
                rules.layers[u.id] = { layers: ['lower'],
                    pick: [{ if: { always: true }, layer: 'lower' }],
                    fallback: 'reject' };
            }
            /* accessory 附属物: 与外层物体完全相同的定义格式
             * (id/place/name/shape/img...), 展开为独立物体进坞/进图片链;
             * 图片省略时走 unitImg 按 id 推导(img/ 下同名 png) */
            for (const acc of (u.accessory || [])) {
                allIds.push(acc.id);
                if (acc.hidden) continue;
                objs.push({ key: acc.id, name: acc.id, label: acc.name,
                    img: acc.img, place: acc.place, shape: acc.shape,
                    adj: [0, 0], _gw: acc.grid_width || 45,
                    _off: acc.offset || [0, 0], _fitImg: true });
                rules.layers[acc.id] = { layers: ['lower'],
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
                        cells: o.shape, _adj: o.adj, img: o.img,
                        _gw: o._gw, _off: Array.isArray(o._off) ? o._off : [0, 0], _fitImg: o._fitImg,
                        dock_img: o.dock_img, dock_rate: o.dock_rate,
                        dock_offset: Array.isArray(o.dock_offset) ? o.dock_offset : [0, 0],
                        killed_img: o.killed_img,
                        killed_img: o.killed_img });
            }
        } catch (e) {}
    }
    M._finalized = true;
    /* 装载汇总: 几个阵营 & 各自名称/单位数(零阵营也会明确说) */
    try {
        const names = Object.keys(M._camps).map(id =>
            (M._camps[id].name || id) + '(' + id + ', '
            + (M._camps[id].units || []).length + '单位)');
        console.log('[现代战争] 已装载 ' + names.length + ' 个阵营: '
            + (names.join(', ') || '无 —— 轮战不可开始'));
    } catch (e) {}
    /* 页面覆写重触发: camps 装载链是异步宏任务, 常晚于 boot(微任务) ——
     * 此时 _bindUI 钩子执行时 ModModern.hooks 可能尚未就绪而走了原函数,
     * 现代战争大厅覆写未发生。finalize 在装载链末尾补触发一次:
     * 已有 modern-lobby 则只恢复显示, 没有则现在创建并隐藏标准大厅 */
    try { if (typeof createModernLobby === 'function') createModernLobby(); }
    catch (e) {}
    try { M.refreshLobby(); } catch (e) {}   // 阵营装载完成后解锁/锁定开始按钮
    try { M.preloadCampImages(); } catch (e) {}   // 装载即预请求全部所需图片
};

/* 阵营选择 UI: 为全部已注册阵营各出一个按钮(新阵营自动出现在这里) */
function injectFactionUI(ov, gameInstance, onComplete) {
    ov.innerHTML = ''; ov.style.display = 'flex'; ov.style.zIndex = '850';
    const facDiv = document.createElement('div');
    facDiv.id = 'mw-faction';
    facDiv.setAttribute('data-mod-ui', 'mod_modern');   // 卸载随标记清理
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
        + '<div style="display:flex;gap:30px;flex-wrap:wrap;">' + btns + '</div>'
        + '<button id="mw-exit" style="margin-top:40px;padding:10px 30px;'
        + 'font-size:16px;background:#26303e;color:#9ab;border:1px solid #456;'
        + 'border-radius:6px;cursor:pointer;">退出对战</button>';
    ov.appendChild(facDiv);
    const exitBtn = facDiv.querySelector('#mw-exit');
    if (exitBtn) exitBtn.onclick = () => {
        try { if (gameInstance && gameInstance._exitGame) gameInstance._exitGame(); }
        catch (e) { console.error('[现代战争] 退出对战失败:', e); }
    };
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
    armoryDiv.setAttribute('data-mod-ui', 'mod_modern');   // 卸载随标记清理
    armoryDiv.style.cssText = 'display:flex;flex-direction:column;width:100%;height:100%;background:#1a1e1a;padding:30px;box-sizing:border-box;';
    /* 军飞库页面: 隐藏页面滚动条, 只保留内部选装备滚动条 */
    document.body.style.overflow = 'hidden';

    armoryDiv.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
            <div style="display:flex;align-items:center;gap:20px;">
                <button id="arm-back" style="padding:10px 24px;font-size:20px;background:#26303e;color:#9ab;border:1px solid #456;border-radius:8px;cursor:pointer;">← 重选阵营</button>
                <h2 style="color:#e67e22;margin:0;font-size:36px;">军火库</h2>
            </div>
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

    /* 重选阵营: 丢弃当前勾选, 回到阵营选择页 */
    armoryDiv.querySelector('#arm-back').onclick = () => {
        selectedIds = [];
        window._armoryTooltip && (window._armoryTooltip.style.display = 'none');
        document.body.style.overflow = '';
        injectFactionUI(ov, gameInstance, onComplete);
    };

    const render = () => {
        gridArea.innerHTML = '';

        // 单例飘窗：所有卡片共用同一个，避免同时出现多个
        if (!window._armoryTooltip) {
            window._armoryTooltip = document.createElement('div');
            window._armoryTooltip.style.cssText = 'display:none;opacity:0;transition:opacity .15s;position:fixed;z-index:10000;background:rgba(0,0,0,0.95);border:2px solid #4CAF50;color:#ccc;padding:20px;border-radius:8px;width:320px;font-size:18px;text-align:left;white-space:pre-wrap;pointer-events:none;box-shadow:0 10px 30px rgba(0,0,0,0.8);';
            document.body.appendChild(window._armoryTooltip);
        }
        const tooltip = window._armoryTooltip;
        let hideTimer = null;
        const placeAt = (x, y) => {
            const w = tooltip.offsetWidth, h = tooltip.offsetHeight;
            let tx = Math.min(Math.max(8, x + 12), window.innerWidth - w - 8);
            let ty = Math.min(Math.max(8, y + 12), window.innerHeight - h - 8);
            tooltip.style.left = tx + 'px';
            tooltip.style.top = ty + 'px';
        };
        const showTooltip = (u) => {
            tooltip.innerHTML = `<b style="color:#fff;font-size:22px;">${u.name}:</b><br><br>${u.desc}`;
            tooltip.dataset.card = u.id;
            tooltip.style.display = 'block';
            tooltip.style.opacity = '1';
        };
        const hideTooltip = (cardId) => {
            if (tooltip.dataset.card !== cardId) return;   // 已被另一张卡片接管
            tooltip.style.opacity = '0';
            hideTimer = setTimeout(() => {
                hideTimer = null;
                tooltip.style.display = 'none';
                tooltip.dataset.card = '';
            }, 150);
        };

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

            card.onmouseenter = (e) => {
                clearTimeout(hideTimer);
                hideTimer = null;
                showTooltip(u);
                placeAt(e.clientX, e.clientY);
            };
            card.onmouseleave = () => {
                hideTooltip(u.id);
            };

            card.onclick = () => {
                if (selectedIds.includes(u.id)) { selectedIds = selectedIds.filter(id => id !== u.id); }
                else { if (selectedIds.length >= 6) return; selectedIds.push(u.id); }   // 满 6: 点新单位无效(无弹窗)
                render();
            };
            gridArea.appendChild(card);
        });
        /* 全局只绑定一次: 可见飘窗紧跟鼠标, 碰边贴边; 滚轮滚动也刷新 */
        if (!window._armoryMoveBound) {
            window._armoryMoveBound = true;
            const refreshTooltip = (e) => {
                if (tooltip.style.display === 'block') placeAt(e.clientX, e.clientY);
            };
            document.addEventListener('mousemove', refreshTooltip);
            document.addEventListener('wheel', refreshTooltip, { passive: true });
        }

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
        /* 确认条件: 必须选满 6 个 */
        confirmBtn.dataset.ready = selectedIds.length === 6 ? '1' : '0';
        if (selectedIds.length === 6) { confirmBtn.style.background = '#4CAF50'; confirmBtn.style.color = '#fff'; confirmBtn.style.cursor = 'pointer'; confirmBtn.style.boxShadow = '0 0 25px rgba(76,175,80,0.8)'; }
        else { confirmBtn.style.background = '#555'; confirmBtn.style.color = '#aaa'; confirmBtn.style.cursor = 'not-allowed'; confirmBtn.style.boxShadow = 'none'; }
    };

    render();

    /* 确认部署处理函数(内含条件检测: 必须选满 6 个) ——
     * 按钮 onclick 与回车路由绑定同一函数 */
    const doConfirm = () => {
        if (selectedIds.length !== 6) return;   // 必须选满 6 个
        try {
            const P = gameInstance.hs.order[gameInstance.hs.idx];
            P.objs = P.objs.filter(o => selectedIds.includes(o.key));
            {   /* 跨阵营同 id 去重: 同一单位只留一个实例 */
                const seen = new Set();
                P.objs = P.objs.filter(o =>
                    seen.has(o.key) ? false : (seen.add(o.key), true));
            }

            P.objs.forEach(o => {
                const data = units.find(u => u.id === o.key);
                if (data) {
                    o.traitsStr = data.traits;
                    o.patterns = data.patterns;
                    o.stats = data.stats;
                    o._img = data.img ? M.imgBase() + data.img : M.unitImg(data);
                }
            });

            /* 召唤逻辑: 部署里含"部署：XXX"特性的单位 → 追加其 hidden 单位
             * (隐藏单位可以是阵营 units, 也可以是其他单位的 accessory) */
            for (const o of P.objs) {
                const data = M.unitByKey(o.key);
                if (!data || !data.traits || data.traits.indexOf('部署：') < 0) continue;
                const sumName = data.traits.split('部署：')[1].trim();
                const sum = M.unitByKey(sumIdByName(sumName)) || null;
                if (!sum || P.objs.some(x => x.key === sum.id)) continue;
                const AObjectClass = P.objs[0].constructor;
                const squadObj = new AObjectClass({
                    key: sum.id, name: sum.name, cells: sum.shape,
                    _adj: [0, 0], img: sum.img ? M.imgBase() + sum.img
                        : M.unitImg(sum), _gw: sum.grid_width || 45,
                    _off: sum.offset || [0, 0], _fitImg: true
                });
                squadObj.traitsStr = sum.traits;
                squadObj.patterns = sum.patterns;
                squadObj.stats = sum.stats;
                squadObj.parentId = o.key;
                P.objs.push(squadObj);
            }
            // 👇 高可拓展性：基于数据配置的概率召唤引擎 (如 NASA 抽外星人)
            for (const o of P.objs) {
                const data = M.unitByKey(o.key);
                if (!data || !data.summon || !data.summon.target) continue;
                
                const chance = data.summon.chance !== undefined ? data.summon.chance : 1.0;
                if (Math.random() < chance) {  // 抽卡判定
                    const sum = M.unitByKey(data.summon.target);
                    if (sum && !P.objs.some(x => x.key === sum.id)) {
                        const AObjectClass = P.objs[0].constructor;
                        const summonObj = new AObjectClass({
                            key: sum.id, name: sum.name, cells: sum.shape,
                            _adj: [0, 0], img: sum.img ? M.imgBase() + sum.img : M.unitImg(sum),
                            _gw: sum.grid_width || 45, _off: sum.offset || [0, 0], _fitImg: true
                        });
                        summonObj.traitsStr = sum.traits;
                        summonObj.patterns = sum.patterns;
                        summonObj.stats = sum.stats;
                        summonObj.parentId = o.key;
                        P.objs.push(summonObj);
                        gameInstance.setStatus('触发隐藏彩蛋：额外获得 ' + sum.name + '！');
                    }
                }
            }
            // 👆

            gameInstance.myObjs = P.objs;

            if (typeof OBJECTS !== 'undefined') {
                /* OBJECTS 保持全集不收缩 —— 收缩会让其他玩家的击沉图像/
                 * 摆位绘制查不到 key(换人开火 'reading cells' 崩溃)。
                 * 这里只补入缺失的定义(如召唤小队) */
                P.objs.forEach(o => {
                    if (OBJECTS.some(d => d.key === o.key)) return;
                    const u = M.unitByKey(o.key);
                    OBJECTS.push({ key: o.key,
                        name: o.name || (u && u.name) || o.key,
                        cells: (u && u.shape) || o.base || [[0, 0]],
                        _adj: [0, 0], _fitImg: o._fitImg,
                        _gw: o._gw || (u && u.grid_width) || 45,
                        _off: Array.isArray(o._off) ? o._off
                          : (Array.isArray(u && u.offset) ? u.offset : [0, 0]),
                        dock_img: o.dock_img || (u && u.dock_img),
                        dock_rate: o.dock_rate || (u && u.dock_rate),
                        dock_offset: Array.isArray(o.dock_offset) ? o.dock_offset
                          : (Array.isArray(u && u.dock_offset) ? u.dock_offset : [0, 0]),
                        killed_img: o.killed_img || (u && u.killed_img),
                        img: o._img
                            || ((u && u.img) ? M.imgBase() + u.img
                                : M.unitImg({ id: o.key })) });
                });
            }
            /* 坞=本方物体(部署期 OBJECTS 持久=坞内容) */
            M.buildDockFor(gameInstance);
        } catch (e) {
            console.error("部署处理失败:", e);
        }

        ov.style.display = 'none';
        window._armoryTooltip && (window._armoryTooltip.style.display = 'none');
        document.body.style.overflow = '';
        onComplete();
    };
    confirmBtn.onclick = doConfirm;
    M._armoryConfirm = doConfirm;      // 回车路由绑定同一函数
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
    /* 守卫: 模组未启用(热应用卸载后)不得重建 —— 防路由/定时器竞态复活 */
    if (window.MODS_REG && !window.MODS_REG['mod_modern']) return;
    lobby = document.createElement('div');
    lobby.id = 'modern-lobby';
    lobby.setAttribute('data-mod-ui', 'mod_modern');   // 卸载随标记清理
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
function getPatternCells(pat) {
    if (pat.shape && Array.isArray(pat.shape)) return pat.shape;
    const cells = [];
    for (let r = 0; r < pat.h; r++)
        for (let c = 0; c < pat.w; c++)
            cells.push([r, c]);
    return cells;
}
let dragState = null;
function updateAttackDock(gameInstance) {
    let wrapper = document.getElementById('attack-hud');
    if (gameInstance.phase !== 'battle') {
        if (wrapper) wrapper.remove();
        return;
    }
    const me = gameInstance._hsCur(); if (!me) return;
    if (!me._usedPatterns) me._usedPatterns = new Set();

    /* 外层容器: 横向 flex, 左=攻击坞 右=旋转区, 高度互相对齐 */
    if (!wrapper) {
        wrapper = document.createElement('div');
        wrapper.id = 'attack-hud';
        wrapper.setAttribute('data-mod-ui', 'mod_modern');
        wrapper.style.cssText = 'position:fixed;bottom:15px;left:50%;'
            + 'transform:translateX(-50%);z-index:9000;display:flex;'
            + 'gap:16px;align-items:stretch;';
        document.body.appendChild(wrapper);

        const dock = document.createElement('div');
        dock.id = 'attack-dock';
        dock.setAttribute('data-mod-ui', 'mod_modern');
        dock.style.cssText = 'display:flex;gap:20px;'
            + 'background:rgba(10,15,10,0.9);padding:15px 25px;'
            + 'border-radius:12px;border:2px solid #3498db;';
        wrapper.appendChild(dock);

        const rot = document.createElement('div');
        rot.id = 'attack-rotate';
        rot.setAttribute('data-mod-ui', 'mod_modern');
        rot.style.cssText = 'background:rgba(10,15,10,0.9);padding:12px;'
            + 'border-radius:12px;border:2px solid #3498db;'
            + 'display:flex;flex-direction:column;align-items:center;'
            + 'justify-content:center;color:#8ac;font-size:13px;'
            + 'text-align:center;width:110px;min-height:110px;'
            + 'box-sizing:border-box;transition:all 0.15s;'
            + 'user-select:none;';
        rot.innerHTML = '<div style="font-size:40px;line-height:1;'
            + 'font-weight:300;">\u27F3</div>'
            + '<div style="margin-top:8px;font-size:12px;line-height:1.4;">'
            + '拖到这里<br>旋转90\u00B0</div>';
        wrapper.appendChild(rot);
    }

    const dock = document.getElementById('attack-dock');
    if (!dock) return;
    if (dock.dataset.cur !== me.uid) {
        me._usedCols = new Set();
        dock.dataset.cur = me.uid;
    }
    dock.innerHTML = '';

    me.objs.forEach(obj => {
        if (!obj.placed || obj.sunk() || !obj.patterns
            || obj.patterns.length === 0) return;
        const unitCol = document.createElement('div');
        unitCol.style.cssText = 'display:flex;flex-direction:column;'
            + 'align-items:center;gap:8px;';
        unitCol.innerHTML = '<div style="color:#fff;font-size:14px;'
            + 'font-weight:bold;">' + obj.name + '</div>';
        obj.patterns.forEach((pat, idx) => {
            const btn = document.createElement('div');
            const isUsed = me._usedPatterns.has(obj.key + '_' + idx)
                || (me._usedCols && me._usedCols.has(obj.key));
            btn.style.cssText = 'padding:8px 12px;border-radius:6px;'
                + 'font-size:14px;cursor:' + (isUsed ? 'not-allowed' : 'pointer')
                + ';border:2px solid;width:100px;text-align:center;'
                + 'font-weight:bold;touch-action:none;user-select:none;';
            btn.innerHTML = pat.name;
            if (isUsed) {
                btn.style.background = '#333';
                btn.style.color = '#666';
                btn.style.borderColor = '#444';
            } else {
                btn.style.background = pat.type === 'attack'
                    ? '#4a1515' : '#15304a';
                btn.style.color = pat.type === 'attack' ? '#ff6b6b' : '#6bafff';
                btn.style.borderColor = pat.type === 'attack' ? '#ff2422' : '#3498db';
                btn.onpointerdown = e => startAttackDrag(e, gameInstance,
                    me, obj, pat, idx);
            }
            unitCol.appendChild(btn);
        });
        dock.appendChild(unitCol);
    });
}
/* 按当前图案尺寸构建拖拽 ghost(旋转后重新调用即重建) */
function buildAttackGhostEl(pat) {
    const ghost = document.createElement('div');
    ghost.setAttribute('data-mod-ui', 'mod_modern');
    const cells = getPatternCells(pat);
    let maxR = 0, maxC = 0;
    cells.forEach(([r, c]) => { maxR = Math.max(maxR, r); maxC = Math.max(maxC, c); });
    
    ghost.style.cssText = 'position:fixed;pointer-events:none;z-index:9999;'
        + 'display:grid;grid-template-columns:repeat(' + (maxC + 1) + ','
        + g.CELL + 'px);grid-template-rows:repeat(' + (maxR + 1) + ','
        + g.CELL + 'px);gap:1px;opacity:0.7;';
    
    const cellSet = new Set(cells.map(([r, c]) => r + ',' + c));
    for (let r = 0; r <= maxR; r++) {
        for (let c = 0; c <= maxC; c++) {
            const bg = cellSet.has(r + ',' + c) 
                ? (pat.type === 'attack' ? 'rgba(255,50,50,0.5)' : 'rgba(50,150,255,0.5)')
                : 'transparent';
            ghost.innerHTML += '<div style="background:' + bg + ';border:' + (bg === 'transparent' ? 'none' : '1px solid #fff') + ';"></div>';
        }
    }
    return ghost;
}

/* 交换宽高(顺时针 90°); 重建 ghost 但位置由调用方随后刷新 */
function rotateDragPattern() {
    if (!dragState) return;
    const cur = dragState.patCur;
    
    let newShape = null;
    // 如果有自定义形状，进行二维坐标顺时针旋转 90 度
    if (cur.shape && Array.isArray(cur.shape)) {
        let maxR = 0;
        cur.shape.forEach(([r, c]) => maxR = Math.max(maxR, r));
        const oldH = maxR + 1; // 获取原形状的实际高度
        
        // 核心旋转公式：(r, c) -> (c, 高度-1-r)
        newShape = cur.shape.map(([r, c]) => [c, oldH - 1 - r]);
        newShape.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    }

    // 交换宽高，并更新形状
    dragState.patCur = {
        name: cur.name, type: cur.type,
        w: cur.h, h: cur.w,
        shape: newShape || cur.shape
    };
    
    if (dragState.ghost) dragState.ghost.remove();
    dragState.ghost = buildAttackGhostEl(dragState.patCur);
    document.body.appendChild(dragState.ghost);
}
function startAttackDrag(e, gameInstance, me, obj, pat, patIdx) {
    if (!obj.placed || obj.sunk()) return;
    if (me._usedCols && me._usedCols.has(obj.key)) return;
    e.preventDefault();
    /* patOrig: 原始图案(不可变); patCur: 当前生效方向(旋转时改副本) */
    dragState = {
        gameInstance, me, obj,
        patOrig: pat, patCur: { name: pat.name, type: pat.type,
            w: pat.w, h: pat.h, shape: pat.shape }, // 👈 加上 shape: pat.shape
        patIdx, ghost: null, moved: false, rotFired: false,
        x0: e.clientX, y0: e.clientY,
    };
    dragState.ghost = buildAttackGhostEl(dragState.patCur);
    document.body.appendChild(dragState.ghost);
    moveAttackGhost(e);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    document.addEventListener('pointermove', moveAttackGhost);
    document.addEventListener('pointerup', dropAttack);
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
    if (!dragState.moved && (Math.abs(e.clientX - dragState.x0) > 6
            || Math.abs(e.clientY - dragState.y0) > 6))
        dragState.moved = true;

    /* 旋转区: 进入一次触发旋转, 需移出后再次进入才能再转 */
    const rz = document.getElementById('attack-rotate');
    let inside = false;
    if (rz) {
        const rc = rz.getBoundingClientRect();
        inside = e.clientX >= rc.left && e.clientX <= rc.right
            && e.clientY >= rc.top && e.clientY <= rc.bottom;
        if (inside && !dragState.rotFired) {
            dragState.rotFired = true;
            rotateDragPattern();   /* 只交换 w/h + 重建 ghost */
        } else if (!inside && dragState.rotFired) {
            dragState.rotFired = false;   /* 移出后重新武装 */
        }
        if (inside) {
            rz.style.borderColor = '#4CAF50';
            rz.style.background = 'rgba(76,175,80,0.28)';
            rz.style.boxShadow = '0 0 14px rgba(76,175,80,0.7)';
        } else {
            rz.style.borderColor = '#3498db';
            rz.style.background = 'rgba(10,15,10,0.9)';
            rz.style.boxShadow = 'none';
        }
    }

    /* ghost 位置跟随指针: 居中于指针, 旋转后尺寸变了再算一次 */
    const rect = dragState.ghost.getBoundingClientRect();
    dragState.ghost.style.left = (e.clientX - rect.width / 2) + 'px';
    dragState.ghost.style.top = (e.clientY - rect.height / 2) + 'px';

    renderAttackCells(e);
}
function renderAttackCells(e) {
    if (typeof document === 'undefined') return;
    const ds = dragState; if (!ds) return;
    ds.cells = ds.cells || [];
    while (ds.cells.length) { const x = ds.cells.pop(); if (x.remove) x.remove(); }
    const g2 = ds.gameInstance, me = ds.me;
    const pat = ds.patCur;
    const AB = (typeof A_BOARD !== 'undefined' ? A_BOARD : 20);
    const pCells = getPatternCells(pat);
    let onBoard = false;   // 鼠标是否在某块敌板内

    for (const b of (g2.hs && g2.hs.boards) || []) {
        if (!b.P || !b.P.alive || b.P === me || !b.cv) continue;
        const rc = b.cv.getBoundingClientRect();
        if (e.clientX < rc.left || e.clientX > rc.right || e.clientY < rc.top || e.clientY > rc.bottom) continue;
        const cellW = rc.width / AB, cellH = rc.height / AB;
        const centerC = Math.floor((e.clientX - rc.left) / cellW);
        const centerR = Math.floor((e.clientY - rc.top) / cellH);
        const sx = window.scrollX || 0, sy = window.scrollY || 0;
        
        let minR = Math.min(...pCells.map(p => p[0])), maxR = Math.max(...pCells.map(p => p[0]));
        let minC = Math.min(...pCells.map(p => p[1])), maxC = Math.max(...pCells.map(p => p[1]));
        const offR = Math.floor((maxR - minR + 1) / 2);
        const offC = Math.floor((maxC - minC + 1) / 2);

        const hitCells = [];
        for (const [pr, pc] of pCells) {
            const nr = centerR - offR + pr;
            const nc = centerC - offC + pc;
            if (nr < 0 || nr >= AB || nc < 0 || nc >= AB) continue;
            hitCells.push([nr, nc]);
            const d = document.createElement('div');
            d.style.cssText = 'position:absolute;pointer-events:none;'
                + 'z-index:424;background:rgba(255,255,255,.45);'
                + 'border:1px solid rgba(255,255,255,.7);left:'
                + Math.round(rc.left + nc * cellW + sx) + 'px;top:'
                + Math.round(rc.top + nr * cellH + sy) + 'px;width:'
                + Math.round(cellW) + 'px;height:' + Math.round(cellH) + 'px;';
            document.body.appendChild(d);
            ds.cells.push(d);
        }
        /* 记录预览的绝对目标格 + 中心格 + 方向(patCur): 松手时直接使用,
         * 保证打击与动画(炮弹/雷达)都与白框完全同步 */
        ds.lastTargets = { P: b.P, cells: hitCells,
                           centerR, centerC, pat: ds.patCur };
        onBoard = true;
        break;
    }
    /* 移出所有海图: 预览白格消失, 上一次的落点作废 */
    if (!onBoard) ds.lastTargets = null;
}

function dropAttack(e) {
    document.removeEventListener('pointermove', moveAttackGhost);
    document.removeEventListener('pointerup', dropAttack);
    document.removeEventListener('pointercancel', cancelAttackDrag);
    if (!dragState) return;
    if (dragState.ghost) dragState.ghost.remove();
    while (dragState.cells && dragState.cells.length) {
        const x = dragState.cells.pop(); if (x.remove) x.remove();
    }
    /* 清旋转区高亮 */
    const rz = document.getElementById('attack-rotate');
    if (rz) {
        rz.style.borderColor = '#3498db';
        rz.style.background = 'rgba(10,15,10,0.9)';
        rz.style.boxShadow = 'none';
    }

    const { gameInstance, me, obj, patCur, patIdx } = dragState;
    if (!dragState.moved || (me._usedCols && me._usedCols.has(obj.key))) {
        dragState = null; return;
    }
    const AB = (typeof A_BOARD !== 'undefined' ? A_BOARD : 20);
    /* 预览同步: 直接使用最后一次预览的绝对目标格(所见即所得),
     * 鼠标已移出海图/无预览时才回退到按松手坐标计算 */
    const lt = dragState.lastTargets;
    if (lt && lt.cells && lt.cells.length) {
        /* 松手必须仍在预览的那块海图范围内(白框有效)才释放;
         * 移出海图后松手 = 取消攻击, 不结算 */
        const hb = (gameInstance.hs && gameInstance.hs.boards)
            .find(q => q.P === lt.P);
        const rc = hb && hb.cv && hb.cv.getBoundingClientRect();
        if (!rc || e.clientX < rc.left || e.clientX > rc.right
            || e.clientY < rc.top || e.clientY > rc.bottom) {
            dragState = null; return;
        }
        /* startR/startC 传预览中心格 + 预览方向的图案:
         * 雷达等以起点格为中心的动画也同步 */
        executeAreaAttack(gameInstance, me, lt.P, lt.centerR, lt.centerC,
            lt.pat || patCur, obj, lt.cells);
        me._usedPatterns.add(obj.key + '_' + patIdx);
        if (!me._usedCols) me._usedCols = new Set();
        me._usedCols.add(obj.key);
        updateAttackDock(gameInstance);
        dragState = null;
        return;
    }
    for (const b of (gameInstance.hs && gameInstance.hs.boards) || []) {
        if (!b.P || !b.P.alive || b.P === me || !b.cv) continue;
        const rc = b.cv.getBoundingClientRect();
        if (e.clientX < rc.left || e.clientX > rc.right
            || e.clientY < rc.top || e.clientY > rc.bottom) continue;
        const cellW = rc.width / AB;
        const centerC = Math.floor((e.clientX - rc.left) / cellW);
        const centerR = Math.floor((e.clientY - rc.top) / (rc.height / AB));
        executeAreaAttack(gameInstance, me, b.P, centerR, centerC, patCur, obj);
        me._usedPatterns.add(obj.key + '_' + patIdx);
        if (!me._usedCols) me._usedCols = new Set();
        me._usedCols.add(obj.key);
        updateAttackDock(gameInstance);
        break;
    }
    dragState = null;
}
/* ===== 战斗动画 ===== */
/* 全局开关：调试或"快速模式"设 false 即跳过动画、走原逻辑 */
M.animEnabled = true;

function playShellAnim(cv, r, c, onDone) {
    const AB = (typeof A_BOARD !== 'undefined' ? A_BOARD : 20);
    const CS = (typeof CELL !== 'undefined' ? CELL : 22);
    if (!cv || !M.animEnabled) { onDone && onDone(); return; }
    const rect = cv.getBoundingClientRect();
    const cellW = rect.width / AB, cellH = rect.height / AB;
    const ex = rect.left + (c + 0.5) * cellW;
    const ey = rect.top + (r + 0.5) * cellH;
    
    // 起点：从海图正上方降落
    const sx = rect.left + rect.width / 2;
    const sy = rect.top - CS * 2;

    const ov = document.createElement('canvas');
    ov.width = window.innerWidth;
    ov.height = window.innerHeight;
    ov.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:299;';
    ov.setAttribute('data-mod-ui', 'mod_modern');
    document.body.appendChild(ov);
    const ctx = ov.getContext('2d');

    const t0 = performance.now();
    const FLY = 260; // 飞行时长
    const BOOM = 450; // 爆炸时长
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : fn => setTimeout(fn, 16);

    function frame(now) {
        const t = Math.max(0, now - t0);
        ctx.clearRect(0, 0, ov.width, ov.height);
        if (t < FLY) {
            const k = Math.min(1, t / FLY);
            const x = sx + (ex - sx) * k;
            const y = sy + (ey - sy) * k;
            ctx.fillStyle = '#222';
            ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill();
            raf(frame);
        } else if (t < FLY + BOOM) {
            const p = (t - FLY) / BOOM;
            ctx.strokeStyle = 'rgba(255,120,20,' + (1 - p) + ')';
            ctx.lineWidth = 4;
            ctx.beginPath(); ctx.arc(ex, ey, 4 + p * CS * 1.3, 0, 7); ctx.stroke();
            ctx.fillStyle = 'rgba(255,220,80,' + (0.9 * (1 - p)) + ')';
            ctx.beginPath(); ctx.arc(ex, ey, (1 - p) * CS * 0.7, 0, 7); ctx.fill();
            raf(frame);
        } else {
            ov.remove();
            onDone && onDone();
        }
    }
    raf(frame);
}

/* 雷达扫描：蓝色波从 pattern 区域中心向外扩散，扇形扫两圈；
 * 区域整体一次性呈现，扫完后回调 */
function playRadarAnim(cv, startR, startC, pat, onDone) {
    const AB = (typeof A_BOARD !== 'undefined' ? A_BOARD : 20);
    if (!cv || !M.animEnabled) { onDone && onDone(); return; }
    const rect = cv.getBoundingClientRect();
    const cellW = rect.width / AB, cellH = rect.height / AB;
    // pattern 区域（视口坐标）
    const px0 = rect.left + startC * cellW;
    const py0 = rect.top + startR * cellH;
    const pw = pat.w * cellW, ph = pat.h * cellH;
    const cx = px0 + pw / 2, cy = py0 + ph / 2;
    const maxRad = Math.hypot(pw, ph) / 2;

    const ov = document.createElement('canvas');
    ov.width = window.innerWidth;
    ov.height = window.innerHeight;
    ov.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;'
        + 'pointer-events:none;z-index:299;';
    ov.setAttribute('data-mod-ui', 'mod_modern');
    document.body.appendChild(ov);
    const ctx = ov.getContext('2d');

    const t0 = performance.now();
    const DUR = 720;
    const raf = typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame : fn => setTimeout(fn, 16);

    function frame(now) {
        const p =Math.max(0, Math.min(1, (now - t0) / DUR));
        ctx.clearRect(0, 0, ov.width, ov.height);
        // 区域半透明蓝填充
        ctx.fillStyle = 'rgba(60,140,255,' + (0.22 * (1 - p)) + ')';
        ctx.fillRect(px0, py0, pw, ph);
        // 主波（外圈扩散）
        const r1 = maxRad * p;
        ctx.strokeStyle = 'rgba(100,190,255,' + (1 - p * 0.6) + ')';
        ctx.lineWidth = 3;
        if (r1 > 0) {
            ctx.beginPath();
            ctx.arc(cx, cy, r1, 0, 7);
            ctx.stroke();
        }
        // 副波（延迟 0.25 扩散）
        if (p > 0.25) {
            const pp = (p - 0.25) / 0.75;
            ctx.strokeStyle = 'rgba(140,210,255,' + ((1 - pp) * 0.7) + ')';
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(cx, cy, maxRad * pp, 0, 7); ctx.stroke();
        }
        // 扫描扇形（旋转两圈）
        const ang = p * Math.PI * 4;
        const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxRad);
        grd.addColorStop(0, 'rgba(100,200,255,' + (0.5 * (1 - p)) + ')');
        grd.addColorStop(1, 'rgba(100,200,255,0)');
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, maxRad, ang - 0.5, ang);
        ctx.closePath();
        ctx.fillStyle = grd;
        ctx.fill();
        ctx.restore();
        if (p < 1) raf(frame);
        else { ov.remove(); onDone && onDone(); }
    }
    raf(frame);
}
function executeAreaAttack(gameInstance, me, P, startR, startC, pat, obj, cellsOverride) {
    const AB = (typeof A_BOARD !== 'undefined' ? A_BOARD : 20);
    if (obj && me._usedCols && me._usedCols.has(obj.key)) return;
    const attackerPierce = (obj && obj.stats && obj.stats.pierce)
        ? obj.stats.pierce : 0;
    gameInstance.busy = true;

    const targets = [];
    /* 动画对齐参数: 默认起点+图案; 预览覆盖时反推等效白框矩形
     * (左上角=预览格最小行/列, 尺寸=覆盖范围) —— 雷达等以
     * "左上角+宽高"为参的动画据此与白框完全重合 */
    let animR = startR, animC = startC, animPat = pat;
    if (cellsOverride && cellsOverride.length) {
        for (const c of cellsOverride) targets.push(c);
        const rs = cellsOverride.map(c => c[0]);
        const cs = cellsOverride.map(c => c[1]);
        const mnR = Math.min(...rs), mnC = Math.min(...cs);
        animR = mnR; animC = mnC;
        animPat = { name: pat.name, type: pat.type,
            w: Math.max(...cs) - mnC + 1, h: Math.max(...rs) - mnR + 1 };
    } else {
    const pCells = getPatternCells(pat);
    let minR = Math.min(...pCells.map(p => p[0])), maxR = Math.max(...pCells.map(p => p[0]));
    let minC = Math.min(...pCells.map(p => p[1])), maxC = Math.max(...pCells.map(p => p[1]));
    const offR = Math.floor((maxR - minR + 1) / 2);
    const offC = Math.floor((maxC - minC + 1) / 2);

    for (const [pr, pc] of pCells) {
        const nr = startR + pr - offR;
        const nc = startC + pc - offC;
        if (nr >= 0 && nr < AB && nc >= 0 && nc < AB)
            targets.push([nr, nc]);
    }
    }

    // 目标板 canvas（动画宿主）
    const hb = gameInstance.hs && gameInstance.hs.boards
        && gameInstance.hs.boards.find(q => q.P === P);
    const hcv = hb && hb.cv;

    /* ===== 通用收尾：出局判定 / 殉爆 / 击沉记录 / 换人 ===== */
    let reconFound = false;
    const finish = () => {
        if (P.objs.every(o => !o.placed || o.sunk())) {
            P.alive = false;
            gameInstance.setStatus(me.name + ' 摧毁了 ' + P.name + '！');
            
            // 👇 生成“菜”字覆盖层
            const hb = gameInstance.hs && gameInstance.hs.boards.find(q => q.P === P);
            if (hb && hb.box) {
                if (!hb.box.querySelector('.mw-cai')) {
                    if (getComputedStyle(hb.box).position === 'static') {
                        hb.box.style.position = 'relative';
                    }
                    const cai = document.createElement('div');
                    cai.className = 'mw-cai';
                    cai.textContent = '菜';
                    cai.style.cssText = 'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-15deg);font-size:140px;font-weight:900;color:rgba(255,30,30,0.85);text-shadow:0 0 20px #000, 6px 6px 0 #000;z-index:9999;pointer-events:none;font-family:"Microsoft YaHei","PingFang SC",sans-serif;';
                    hb.box.appendChild(cai);
                }
            }
            // 👆
        } else if (pat.type === 'recon') {
            gameInstance.setStatus(reconFound ? '发现目标' : '未发现');
        } else {
            gameInstance.setStatus(hitCount > 0 ? '命中！' : '未命中');
        }
        // 殉爆：召唤物随宿主阵亡（按 parentId）
        P.objs.forEach(o => {
            if (!o.parentId || !o.placed || o.sunk()) return;
            const host = P.objs.find(x => x.key === o.parentId);
            if (host && host.placed && host.sunk()) {
                o.cells().forEach(([rr, cc]) => o.hits.add(rr + ',' + cc));
                gameInstance.setStatus(host.name + '被击毁，'
                    + o.name + '随之阵亡！');
                gameInstance._sunkPush(P.uid, [{ key: o.key,
                    rot: o.rot || 0, mirror: o.mirror || 0,
                    r: o.r, c: o.c }]);
            }
        });
        for (const o of P.objs)
            if (o.placed && o.sunk())
                gameInstance._sunkPush(P.uid, [{ key: o.key,
                    rot: o.rot || 0, mirror: o.mirror || 0,
                    r: o.r, c: o.c }]);
        gameInstance.busy = false;
        const usableCols = me.objs.filter(o => o.placed && !o.sunk()
            && o.patterns && o.patterns.length);
        const allUsed = usableCols.every(o => me._usedCols
            && me._usedCols.has(o.key));
        const keepTurn = !allUsed;
        if (!keepTurn || !P.alive) {
            const next = gameInstance.hs.order[(gameInstance.hs.order
                .indexOf(me) + 1) % gameInstance.hs.order.length];
            if (next) next._usedPatterns = new Set();
        }
        gameInstance._hsAfterShot(me, keepTurn && P.alive);
        gameInstance._hsDrawAll();
    };

    /* ===== 侦查：整体雷达扫描 ===== */
    if (pat.type === 'recon') {
        // 1. 先算每格结果（破隐逻辑在这里扣 stealth）
        const results = targets.map(([nr, nc]) => {
            const covers = P.objs.filter(o => o.placed
                && o.cells().some(([rr, cc]) => rr === nr && cc === nc));
            if (covers.length === 0) return { nr, nc, marks: null };
            let shown = false;
            covers.forEach(o => {
                let baseStealth = 0;
                if (o.stats && o.stats.stealth !== undefined)
                    baseStealth = o.stats.stealth;
                else if (o.traitsStr && o.traitsStr.includes('隐身'))
                    baseStealth = 4;
                if (o._stealthLeft === undefined)
                    o._stealthLeft = baseStealth;
                if (o._stealthLeft > 0) o._stealthLeft--;
                else shown = true;
            });
            if (shown) { reconFound = true; return { nr, nc, marks: 'recon' }; }
            return { nr, nc, marks: null };
        });
        // 2. 播雷达，扫完统一写入标记
        const apply = () => {
            results.forEach(r => {
                if (r.marks) P.moves[r.nr + ',' + r.nc] = r.marks;
            });
            gameInstance._hsDrawAll();
            finish();
        };
        if (hcv) playRadarAnim(hcv, animR, animC, animPat, apply);
        else apply();
        return;
    }

    /* ===== 攻击：逐格炮弹空袭 ===== */
    let hitCount = 0;
    const jobs = targets.map(([nr, nc], i) => new Promise(resolve => {
        // 逐格 80ms 触发，形成"连发"节奏
        setTimeout(() => {
            const cellKey = nr + ',' + nc;
            const covers = P.objs.filter(o => o.placed
                && o.cells().some(([rr, cc]) => rr === nr && cc === nc));
            let mark = 'miss';
            if (covers.length > 0) {
                let isArmorBlocked = false;
                covers.forEach(o => {
                    let baseArmor = 0;
                    if (o.stats && o.stats.armor !== undefined)
                        baseArmor = o.stats.armor;
                    else if (o.traitsStr && o.traitsStr.includes('重甲'))
                        baseArmor = 3;
                    if (o._armorLeft === undefined) o._armorLeft = baseArmor;
                    const effectiveArmor = Math.max(0,
                        o._armorLeft - attackerPierce);
                    if (effectiveArmor > 0) { isArmorBlocked = true; o._armorLeft--; }
                    else { o._armorLeft = 0; }
                });
                if (isArmorBlocked) mark = 'armor';
                else {
                    mark = 'hit';
                    covers.forEach(o => o.hits.add(nr + ',' + nc));
                    hitCount++;
                }
            }
            // 炮弹落定爆炸后才写标记（命中标记延后到特效打中）
            const apply = () => {
                P.moves[cellKey] = mark;
                gameInstance._hsDrawAll();
                resolve();
            };
            if (hcv) playShellAnim(hcv, nr, nc, apply);
            else apply();
        }, i * 80);
    }));

    // 全部动画完成后做最终结算
    Promise.all(jobs).then(finish);
}
/* ---- 流程钩子(mod.js 的 patches 全部委托到这里; prev 由 mod.js 传入) ---- */

/* 阵营图片预加载: 全部单位(可见+隐藏召唤)+阵营图标, 装载时即请求,
 * 避免进对局/开火时才现载。IMG 已有则跳过(幂等, 可重复调用) */
M.preloadCampImages = function (onDone) {
    if (typeof IMG === 'undefined') {
        if (onDone) onDone(); return;
    }
    const jobs = [];
    for (const id in M._camps) {
        const c = M._camps[id];
        (c.units || []).forEach(u => {
            jobs.push({ key: u.id, src: M.unitImg(u) });
            (u.accessory || []).forEach(acc =>
                jobs.push({ key: acc.id, src: M.unitImg(acc) }));
        });
        if (c.icon) jobs.push({
            key: 'campicon_' + id, src: M.imgBase() + c.icon });
    }
    let left = jobs.length;
    const done = () => { if (onDone) onDone(); };
    if (!left) { done(); return; }
    jobs.forEach(j => {
        if (IMG[j.key] && IMG[j.key].src) {
            if (--left === 0) done(); return;
        }
        const im = new Image();
        im.onload = () => { if (--left === 0) done(); };
        im.onerror = () => { if (--left === 0) done(); };
        im.src = j.src;
        IMG[j.key] = im;
    });
};

/* 部署坞=当前玩家物体: OBJECTS 在部署期持久等于坞内容 ——
 * 核心 _drawDock/_grab 都按下标取 OBJECTS[i], 错位会导致拖不动/画错;
 * 战斗开始/开火后由 ensureSuperset 恢复全集(击沉图像等查表需要) */
M.buildDockFor = function (game) {
    if (!game || typeof game._buildDock !== 'function'
        || typeof OBJECTS === 'undefined') return;
    const seen = new Set();
    OBJECTS.length = 0;
    (game.myObjs || []).forEach(o => {
        if (!o || !o.key || seen.has(o.key)) return;
        seen.add(o.key);
        const u = M.unitByKey(o.key);
        OBJECTS.push({ key: o.key, name: (u && u.name) || o.key,
            cells: (u && u.shape) || o.base || [[0, 0]],
            _adj: [0, 0], _gw: (u && u.grid_width) || 45,
            _off: (u && Array.isArray(u.offset)) ? u.offset : [0, 0],
            dock_img: u && u.dock_img, dock_rate: u && u.dock_rate,
            dock_offset: (u && Array.isArray(u.dock_offset)) ? u.dock_offset : [0, 0],
            killed_img: u.killed_img,
            _fitImg: true,
            img: (u && u.img) ? M.imgBase() + u.img
                : M.unitImg({ id: o.key }) });
    });
    game._buildDock();
};
/* 全集恢复: OBJECTS = 全部阵营全部单位(可见+隐藏召唤) ——
 * 战斗期绘制(击沉图像/摆位/其他玩家)统一查表用 */
M.ensureSuperset = function (game) {
    if (typeof OBJECTS === 'undefined') return;
    const need = new Set();
    const players = (game && game.hs && game.hs.order) || [];
    for (const P of players)
        for (const o of (P.objs || []))
            if (o && o.key) need.add(o.key);
    const have = new Set(OBJECTS.map(d => d.key));
    let missing = false;
    for (const k of need) if (!have.has(k)) { missing = true; break; }
    if (!missing && OBJECTS.length) return;   // 已是超集(非空)
    OBJECTS.length = 0;
    for (const cid in M._camps)
        for (const u of (M._camps[cid].units || []))
            OBJECTS.push({ key: u.id, name: u.name, cells: u.shape,
                _adj: [0, 0], _gw: u.grid_width || 45,
                _off: Array.isArray(u.offset) ? u.offset : [0, 0],
                dock_img: u.dock_img, dock_rate: u.dock_rate,
                dock_offset: Array.isArray(u.dock_offset) ? u.dock_offset : [0, 0],
                killed_img: u.killed_img,
                _fitImg: true, img: M.unitImg(u) });
};

M.hooks = {
    bindUI(prev) {
        ensureCoreCanPlace();          /* Core 重建后重包 place 校验 */
        const r = prev.call(this);     /* 原 _bindUI 无参 */
        setTimeout(() => { try { createModernLobby(); } catch (e) {} }, 100);
        if (typeof window !== 'undefined' && !window._mwKeyBound) {
            window._mwKeyBound = true;
            /* 回车统一路由(单一权威, 仅现代战争):
             *   交接期: 军火库可见→确认(须选满6) / 阵营页可见→选阵营 /
             *           都不可见→"我是玩家n"按钮(进选阵营)
             *   部署期: 不接管(核心 _bindUI 的 Enter=确认部署, 单一来源) */
            window.addEventListener('keydown', (e) => {
                const g2 = window.game; if (!g2) return;
                const tag = e.target && e.target.tagName;
                if (tag === 'INPUT' || tag === 'TEXTAREA') return;
                if (g2._isModern && (e.key === 'p' || e.key === 'P')) {
                    e.stopImmediatePropagation(); e.preventDefault(); return;
                }
                if (e.key !== 'Enter' || !g2._isModern
                    || g2.phase !== 'hs-handoff') return;
                if (!M.campCount()) return;   // 无已装载阵营: 快捷键忽略
                /* 军火库页: 回车 = 确认部署按钮; 不可用(未选满)则回车无效 */
                const armBtn = document.getElementById('confirm-armory');
                if (armBtn) {
                    e.stopImmediatePropagation(); e.preventDefault();
                    if (!armBtn.disabled) armBtn.click();
                    return;
                }
                /* 仅"我是玩家n"交接页绑定回车; 选阵营页不接管 */
                e.stopImmediatePropagation(); e.preventDefault();
                if (typeof M._handoffGo === 'function') M._handoffGo();
                else {
                    const myBtn = (document.getElementById('hsOv')
                        || { querySelector: () => null })
                        .querySelector('button[data-mw]');
                    if (myBtn) myBtn.click();
                }
            }, true);
        }
        return r;
    },
    backToMenu(prev) {
        const r = prev.apply(this,
            Array.prototype.slice.call(arguments, 1));   /* reason... */
        try {
            const hud = document.getElementById('attack-hud');
            if (hud) hud.remove();
            /* 清理开战时的底部滚动余量 */
            document.body.style.paddingBottom = '';
            const wrap = document.getElementById('hsWrap');
            if (wrap) wrap.style.marginBottom = '';
            createModernLobby();
        } catch (e) {}
        return r;
    },
    startHotseat(prev, n) {
        /* OBJECTS 灌入全部已注册阵营的可见单位(图片在 img/);
         * 跨阵营同 id 去重 —— 否则物体坞同一单位出现多份 */
        if (typeof OBJECTS !== 'undefined') {
            OBJECTS.length = 0;
            const seen = new Set();
            for (const cid in M._camps)
                (M._camps[cid].units || []).filter(u => !u.hidden)
                    .forEach(u => {
                        if (seen.has(u.id)) return;
                        seen.add(u.id);
                        OBJECTS.push({ key: u.id, name: u.name, cells: u.shape,
                            _adj: [0, 0], img: M.unitImg(u) });
                    });
        }
        ensureCoreCanPlace();
        /* 坞图标随 OBJECTS 重建: 否则 _drawDock 读 OBJECTS[i] 越界
         * → game.js:2126 "Cannot read properties of undefined (reading 'key')" */
        try { if (this._buildDock) this._buildDock(); } catch (e) {}
        const r = prev.call(this, n);
        this._isModern = true;         // 标记: 现代战争实例(刷新自动存档用)
        try {
            if (this.mode === 'hs' && this.hs && this.hs.order) {
                /* 地形: 核心 startHotseat 已生成全员共用一张
                 * (且经 _canPlaceAll 用现代单位校验过) —— 此处不再逐玩家
                 * 重生成: genTerrain 是拒绝采样+全量摆位校验, 单次数百 ms,
                 * 之前逐玩家重复生成 N 次即"开始轮战"数秒卡顿 */
                for (let i = 0; i < this.hs.order.length; i++) {
                    this.hs.order[i]._armorHits = new Set();
                    this.hs.order[i]._usedPatterns = new Set();
                }
            }
            if (typeof IMG !== 'undefined') {
                /* 统一预加载(可见+隐藏+图标): 装载时已请求过, 此处基本
                 * 命中缓存, 全部就绪后再 drawAll */
                M.preloadCampImages(() => { this.drawAll(); });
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
                objs.forEach(o => {
                    const u2 = M.unitByKey(o.key);
                    OBJECTS.push({
                        key: o.key, name: o.name, cells: o.base,
                        _adj: [0, 0], _gw: (u2 && u2.grid_width) || 45,
                        _off: (u2 && Array.isArray(u2.offset)) ? u2.offset : [0, 0],
                        dock_img: u2 && u2.dock_img,
                        dock_rate: u2 && u2.dock_rate,
                        dock_offset: (u2 && Array.isArray(u2.dock_offset)) ? u2.dock_offset : [0, 0],
                        killed_img: (u2 && u2.killed_img) || o.killed_img,
                        _fitImg: true,
                        img: o._img || M.unitImg({ id: o.key })
                    });
                });
            }
        }
        return prev.call(this);
    },
    /* 部署确认门控: 现代轮战允许部分上场 —— 已摆 ≥1 即可确认
     * (未摆的不部署, 一个阵营的物体不必全部上场);
     * 0 个已摆/非轮战 → 走原逻辑 */
    deployCheck(prev) {
        if (this.mode === 'hs' && this.myObjs && this.myObjs.length) {
            this._refreshLegality();
            const placedN = this.myObjs.filter(o => o.placed).length;
            if (placedN >= 1) {
                const left = this.myObjs.length - placedN;
                if (left > 0)
                    this.setStatus('已部署 ' + placedN + ' 个，'
                        + left + ' 个未上场（不计入本局）');
                return true;
            }
        }
        return prev.call(this);
    },
    /* 确认按钮状态: 轮战部署阶段按"已摆 ≥1"判定(核心按"全部已摆")。
     * 按钮赋值点分散在多个摆位流程里且先于本钩子同步执行,
     * 同步修一次 + 0ms 异步再修一次兜底覆盖 */
    refreshLegality(prev) {
        const r = prev.call(this);
        if (this.mode === 'hs' && typeof document !== 'undefined') {
            const fix = () => {
                const cb = document.getElementById('confirmBtn');
                if (cb && this.phase === 'deploy')
                    cb.disabled = !(this.myObjs
                        && this.myObjs.some(o => o.placed));
            };
            fix();
            setTimeout(fix, 0);
        }
        return r;
    },
    /* drawAll 自愈: 换人/重选阵营等路径下 OBJECTS 与 坞图标、myObjs 可能
     * 错位 —— 核心绘制对三者一致性有硬假设(OBJECTS[i] 越界读 'key',
     * OBJECTS.find(key).cells 读 'cells')。每次绘制前廉价检查并修复:
     *   1) myObjs 有 key 不在 OBJECTS → 从阵营注册表补入定义;
     *   2) 坞图标数 !== OBJECTS 数 → 重建物体坞 */
    drawAllHeal(prev) {
        try {
            if (this.mode === 'hs' && typeof OBJECTS !== 'undefined'
                && this._buildDock) {
                if (this.phase === 'deploy') {
                    /* 部署期: OBJECTS 必须等于当前玩家坞内容 ——
                     * 核心 _drawDock/_grab 按下标取 OBJECTS[i],
                     * 错位会导致拖不动/抓错单位 */
                    const mine = new Set((this.myObjs || [])
                        .map(o => o && o.key));
                    const objKeys = new Set(OBJECTS.map(d => d.key));
                    const same = mine.size === objKeys.size
                        && [...mine].every(k => objKeys.has(k));
                    if (!same || !this._dockIcons
                        || this._dockIcons.length !== OBJECTS.length)
                        M.buildDockFor(this);
                } else {
                    M.ensureSuperset(this);   // 战斗期: 全集查表
                }
            }
        } catch (e) {}
        return prev.call(this);
    },
    /* 胜利奖杯(自标准动物海战移植): 对局结束在赢家名条上播放 🏆 */
    endGame(prev, msg, winnerUid) {
        const r = prev.call(this, msg, winnerUid);
        try {
            if (winnerUid && typeof this._crownFly === 'function')
                this._crownFly(winnerUid);   // 播完常驻赢家名条上方
        } catch (e) { /* 演出层异常不影响对局 */ }
        return r;
    },
    /* 🏆 从屏幕中央巨大淡入, 飞到赢家名条上方落位常驻 ——
     * 全程文档坐标随滚动; 退出对战由核心 _backToMenu 清理 .winTrophy */
    crownFly(winnerUid) {
        if (typeof document === 'undefined') return;
        const t = this._winnerPlate && this._winnerPlate(winnerUid);
        if (!t) return;
        const m = t.parentElement || t;
        if (m.querySelector('.winTrophy')) return;
        const sx = (typeof window !== 'undefined' ? window.scrollX : 0);
        const sy = (typeof window !== 'undefined' ? window.scrollY : 0);
        const iw = (typeof window !== 'undefined' && window.innerWidth) || 800;
        const ih = (typeof window !== 'undefined' && window.innerHeight) || 600;
        const c = document.createElement('span');
        c.className = 'winTrophy';
        c.textContent = '\uD83C\uDFC6';   // 🏆
        c.style.cssText = 'position:absolute;z-index:60;pointer-events:none;'
            + 'line-height:1;font-size:170px;opacity:0;left:'
            + Math.round(sx + iw / 2) + 'px;top:' + Math.round(sy + ih / 2)
            + 'px;transform:translate(-50%,-50%) scale(.3);'
            + 'transition:opacity .55s ease, transform .55s ease;';
        document.body.appendChild(c);
        const raf = typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
        raf(() => raf(() => {
            c.style.opacity = '1';
            c.style.transform = 'translate(-50%,-50%) scale(1)';
        }));
        setTimeout(() => {
            if (!c.isConnected) return;
            const rc = t.getBoundingClientRect();
            c.style.transition = 'left .7s cubic-bezier(.3,.7,.3,1),'
                + 'top .7s cubic-bezier(.3,.7,.3,1), font-size .7s ease;';
            c.style.left = Math.round(sx + rc.left + rc.width / 2) + 'px';
            c.style.top = Math.round(sy + rc.top - 34) + 'px';
            c.style.fontSize = '44px';
        }, 650);
    },
    hsClick(prev, P, r, c) {
        if (this.mode === 'hs' && !(this._skillOn && this._skillOn())) return;
        return prev.call(this, P, r, c);
    },
    hsHandoff(prev) {
        const r = prev.call(this);
        /* 回车重绑定: 现代流程接管交接页回车(选阵营→军火库→确认),
         * 移除核心的 _hsHandoffKey —— 否则与本地路由双触发:
         * core 直接 origBtn.click() 跳过选阵营/军火库, 引起错乱 */
        try {
            if (this._hsHandoffKey)
                window.removeEventListener('keydown', this._hsHandoffKey);
        } catch (e) {}
        const ov = document.getElementById('hsOv');
        if (!ov) return r;
        const origBtn = ov.querySelector('button');
        if (origBtn) {
            origBtn.style.display = 'none';
            const me = this.hs.order[this.hs.idx];
            const myBtn = document.createElement('button');
            myBtn.setAttribute('data-mw', '1');
            myBtn.textContent = '我是' + me.name;
            myBtn.style.cssText = 'font-size:16px;padding:10px 22px;margin-top:10px;cursor:pointer;background:#4CAF50;color:#fff;border:none;border-radius:6px;z-index:901;position:relative;';
            /* "我是玩家n" 处理函数(回车路由绑定同一函数) */
            const goSelect = () => {
                ov.style.display = 'none';
                injectFactionUI(ov, this, () => {
                    origBtn.click();
                    setTimeout(() => { this._buildDock(); this.drawAll(); }, 50);
                });
            };
            myBtn.onclick = goSelect;
            M._handoffGo = goSelect;
            ov.appendChild(myBtn);
        }
        return r;
    },
    hsBattle(prev) {
        try { M.ensureSuperset(this); } catch (e) {}
        const r = prev.call(this);
        /* 底部滚动余量: 固定攻击坞(约 90px 高)会压住最后一排海图,
         * 给页面加等高 padding, 下方可滚动露出完整海图 */
        try {
            if (typeof document !== 'undefined') {
                document.body.style.paddingBottom = '170px';
                const wrap = document.getElementById('hsWrap');
                if (wrap) wrap.style.marginBottom = '170px';
            }
        } catch (e) {}
        updateAttackDock(this);
        return r;
    },
    hsAfterShot(prev, me, keepTurn) {
        try { M.ensureSuperset(this); } catch (e) {}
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
