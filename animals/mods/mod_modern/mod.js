/* ===== 现代战争模组 · 20×20 大地图 + 自定义大厅 =====
 * 自注册: <script src="mods/mod_modern/mod.js">
 *
 * 硬约束(引擎约定):
 *   - 大厅面板 z-index 必须低于模组管理器(900)与提示弹窗(950),
 *     保证"模组管理器+模组按钮始终有效"不被任何模组遮挡;
 *   - 大厅内置"模组"按钮直通管理器(本面板盖住原大厅按钮);
 *   - UI 注入挂 game._bindUI wrap(构造必经, 热应用重建实例自动重挂)。
 *     注意: _resetUIForMods 是 game.js 顶层函数, 不在 Game.prototype
 *     上, 不能作为 game.* 补丁目标。
 */
(function (g) {
'use strict';
g.ModEngine.registerMod('mod_modern', {
    meta: {
        name: '现代战争',
        apiVersion: 2,
        defaultOn: false,   // WIP: 需在模组管理器手动启用
        desc: '20×20 大地图现代战争: 自定义大厅选 2-8 人轮战, '
            + '测试单位 M1 坦克(2×2, 限陆)。要求前置: 标准动物版。',
    },
    requires: ['mode_default'],

    /* 1. 底层配置: 20×20 大地图(引擎 deepMerge 进 Core.config) */
    config: {
        boardSize: 20,
        cell: 22,
    },

    /* 2. 测试单位(进物体坞): img 相对本模组目录, 引擎按 PCELL 网格绘制 */
    objects: [
        { name: 'A_m1', label: 'M1艾布拉姆斯',
          img: 'img/black.png',
          shape: [[0, 0], [0, 1], [1, 0], [1, 1]], adj: [0, 0] },
    ],

    /* 3. 规则: 陆地单位 —— 全陆->下层, 否则不合法; 同层互斥
     * (pick/fallback 谓词与 mode_default 层模型同一套求值器) */
    rules: {
        layers: {
            A_m1: {
                layers: ['lower'],
                pick: [ { if: { fullyOn: 'land' }, layer: 'lower' } ],
                fallback: 'reject',
            },
        },
        overlap: { sameLayer: [['A_m1']] },
    },

    patches: {
        /* ---- 主界面注入: 构造必经, 每次热应用重建实例自动重挂 ---- */
        'game._bindUI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { createModernLobby(); } catch (e) {}
            return r;
        } },
    },
});

/* ================= 界面生成逻辑 ================= */
function createModernLobby() {
    if (typeof document === 'undefined') return;
    if (document.getElementById('modern-lobby')) return;   // 已注入防重复
    const lobby = document.createElement('div');
    lobby.id = 'modern-lobby';
    /* z-index 850: 盖住原大厅, 但必须低于模组管理器(900)/提示(950) */
    lobby.style.cssText = 'position:fixed;inset:0;z-index:850;'
        + 'background:#1a1e1a;color:#d4d4d4;'
        + "font-family:'Segoe UI',Tahoma,sans-serif;"
        + 'display:flex;flex-direction:column;align-items:center;'
        + 'justify-content:center;user-select:none;';
    lobby.innerHTML =
        '<div style="text-align:center;margin-bottom:50px;">'
        + '<h1 style="color:#4CAF50;letter-spacing:4px;font-size:36px;'
        + 'margin:0 0 10px 0;">现代战争</h1>'
        + '<p style="color:#888;font-size:14px;margin:0;">MODERN WARFARE</p>'
        + '</div>'
        + '<div style="display:flex;align-items:center;background:#2a2e2a;'
        + 'padding:15px 30px;border-radius:8px;border:1px solid #4CAF50;'
        + 'margin-bottom:30px;">'
        + '<span style="margin-right:15px;font-weight:bold;color:#ccc;">'
        + '参战人数：</span>'
        + '<button id="mwDec" style="width:40px;height:40px;font-size:20px;'
        + 'background:transparent;color:#4CAF50;border:1px solid #4CAF50;'
        + 'border-radius:4px;cursor:pointer;">-</button>'
        + '<span id="mw-count" style="width:60px;text-align:center;'
        + 'font-size:24px;font-weight:bold;color:#fff;">2</span>'
        + '<button id="mwInc" style="width:40px;height:40px;font-size:20px;'
        + 'background:transparent;color:#4CAF50;border:1px solid #4CAF50;'
        + 'border-radius:4px;cursor:pointer;">+</button>'
        + '</div>'
        + '<button id="mwStart" style="padding:15px 60px;font-size:22px;'
        + 'font-weight:bold;background:#4CAF50;color:#1a1e1a;border:none;'
        + 'border-radius:8px;cursor:pointer;box-shadow:0 4px 15px '
        + 'rgba(76,175,80,.4);">开始轮战</button>'
        + '<div style="margin-top:22px;display:flex;gap:12px;">'
        + '<button id="mwMods" style="padding:8px 22px;font-size:14px;'
        + 'background:#26303e;color:#9ab;border:1px solid #456;'
        + 'border-radius:4px;cursor:pointer;">模组</button>'
        + '</div>'
        + '<div style="position:absolute;bottom:20px;font-size:12px;'
        + 'color:#555;text-align:center;">系统就绪 · 等待部署指令</div>';
    document.body.appendChild(lobby);

    /* 逻辑绑定(不用内联 onclick: file:// 下 CSP 更稳) */
    let playerCount = 2;
    const cnt = lobby.querySelector('#mw-count');
    lobby.querySelector('#mwDec').onclick = () => {
        playerCount = Math.max(2, playerCount - 1);
        cnt.textContent = playerCount;
    };
    lobby.querySelector('#mwInc').onclick = () => {
        playerCount = Math.min(8, playerCount + 1);
        cnt.textContent = playerCount;
    };
    lobby.querySelector('#mwStart').onclick = () => {
        lobby.remove();                          // 先拆大厅
        if (g.game && typeof g.game.startHotseat === 'function')
            g.game.startHotseat(playerCount);    // 真实热座开局
    };
    lobby.querySelector('#mwMods').onclick = () => {
        if (g.game && typeof g.game._openMods === 'function')
            g.game._openMods();                  // 管理器(900)盖在本面板上
    };
}
})(typeof window !== 'undefined' ? window : global);
