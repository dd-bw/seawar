/* ===== 安全模组 — 紧急离场(v2, 重写) =====
 * 任何时刻同时按住键盘按键数量超过 5 个 → 立即关闭当前页面,
 * 并跳转到设置好的网页(默认新建标签页)。
 * 齿轮设置按钮: 与棋类合集入口按钮同机制 —— 挂在 game._bindUI 补丁里
 * 注入(主界面显示, 进对战隐藏), 点击弹出网址输入面板;
 * 网址记录在浏览器 localStorage(键 safeModUrl, 本模组专用键)。
 * 自注册: <script src="mods/safe_mod/mod.js"> —— 仅启用装配时执行;
 * UI 带 data-mod-ui 标记, 卸载统一清理。 */
(function (g) {
'use strict';
g.ModEngine.registerMod('safe_mod', {
    meta: {
        name: '安全模组',
        apiVersion: 2,
        icon: 'icon.svg',   // 警告安全标志
        defaultOn: false,   // 可选模组: 需在管理器手动启用
        desc: '紧急离场: 同时按住键盘按键超过 5 个立即关闭当前页面并跳转到'
            + '预设网页(默认新建标签页)。右上角齿轮可配置跳转网址, '
            + '记录在浏览器 localStorage(键 safeModUrl)。',
    },
    patches: {
        /* 齿轮按钮注入(主界面): 与棋类按钮同机制 */
        'game._bindUI': { wrap: prev => function () {
            try { injectGear(); } catch (e) { /* 装饰异常不影响游戏 */ }
            return prev.apply(this, arguments);
        } },
        /* 进入对战: 隐藏; 返回主界面: 恢复 */
        'game._enterDeploy': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { vis(); } catch (e) {}
            return r;
        } },
        'game.startAI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { vis(); } catch (e) {}
            return r;
        } },
        'game._backToMenu': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { vis(); } catch (e) {}
            return r;
        } },
    },
});

/* ==================== 运行时 ==================== */

/* ---- 专用存储键(与其他模组隔离) ---- */
const LS_KEY = 'safeModUrl';
const DEFAULT_URL = 'about:newtab';   // 默认: 新建标签页

const getUrl = () => {
    try { return localStorage.getItem(LS_KEY) || DEFAULT_URL; }
    catch (e) { return DEFAULT_URL; }
};
const setUrl = v => {
    try { localStorage.setItem(LS_KEY, v); } catch (e) {}
};

/* ---- 离场: 先尝试关页(脚本开的窗口可关), 再跳转预设网页 ---- */
function panic() {
    const url = getUrl();
    try { g.close(); } catch (e) {}   // 关不掉就跳转
    setTimeout(() => {
        try { g.location.replace(url); }
        catch (e) { try { g.location.href = 'about:blank'; } catch (e2) {} }
    }, 50);
}

/* ---- 同时按键计数(按下集合, 松开移除; 失焦清空防卡键) ----
 * 另: 单按 问号(?) 或 斜杠(/) 立即离场(无需凑满 5 键) ---- */
const pressed = new Set();
function onKeyDown(e) {
    if (!e) return;
    /* 输入框/文本域打字不触发(昵称/网址等正常输入) */
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (e.key === '/' || e.key === '?') { pressed.clear(); panic(); return; }
    if (e.repeat) return;   // 长按连发不重复计数
    pressed.add(e.key);
    if (pressed.size > 5) { pressed.clear(); panic(); }
}
function onKeyUp(e) { pressed.delete(e && e.key); }
function onBlur() { pressed.clear(); }
if (typeof document !== 'undefined') {
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
}

/* ---- 齿轮按钮 + 设置面板(仅主界面显示; 与棋类按钮同款样式) ---- */
function vis() {
    const b = document.getElementById('safeModBtn');
    if (!b) return;
    const inMenu = !g.game || !g.game.phase || g.game.phase === 'menu';
    b.style.display = inMenu ? '' : 'none';
}

function injectGear() {
    if (document.getElementById('safeModBtn')) { vis(); return; }
    /* 按钮: 棋类同款样式, 位置右上角 */
    const btn = document.createElement('button');
    btn.id = 'safeModBtn';
    btn.setAttribute('data-mod-ui', 'safe_mod');   // 卸载统一清理
    btn.textContent = '⚙';
    btn.title = '安全模组: 离场跳转网址设置';
    btn.style.cssText = 'position:fixed;top:120px;right:8px;z-index:960;'
        + 'width:38px;height:38px;line-height:1;font-size:20px;'
        + 'display:flex;align-items:center;justify-content:center;'
        + 'border:1px solid #3a5570;border-radius:8px;'
        + 'background:#12253a;color:#8fc7ff;cursor:pointer;';
    /* 面板 */
    const panel = document.createElement('div');
    panel.id = 'safeModPanel';
    panel.setAttribute('data-mod-ui', 'safe_mod');
    panel.style.cssText = 'position:fixed;top:164px;right:8px;z-index:960;'
        + 'display:none;background:rgba(10,20,35,.95);border:1px solid #678;'
        + 'border-radius:8px;padding:10px;width:300px;color:#cde;'
        + 'font-size:12px;line-height:1.7;';
    panel.innerHTML = '<b>安全模组 · 离场跳转设置</b><br>'
        + '同时按住 5 个以上按键立即离场。<br>'
        + '跳转网址: <input id="safeModUrlIn" style="width:100%;'
        + 'box-sizing:border-box;margin-top:4px;padding:4px;border-radius:4px;'
        + 'border:1px solid #678;background:#0a1423;color:#cde;" '
        + 'placeholder="留空 = 默认新建标签页"><br>'
        + '<button id="safeModSave" style="margin-top:6px;padding:4px 14px;'
        + 'border-radius:5px;border:1px solid #678;background:#1a2a3f;'
        + 'color:#cde;cursor:pointer;">保存</button> '
        + '<span id="safeModMsg" style="color:#7c7"></span>';
    const save = () => {
        const inp = panel.querySelector('#safeModUrlIn');
        const v = (inp && inp.value || '').trim();
        setUrl(v || DEFAULT_URL);
        const msg = panel.querySelector('#safeModMsg');
        if (msg) {
            msg.textContent = '已保存';
            setTimeout(() => { msg.textContent = ''; }, 1500);
        }
    };
    btn.onclick = () => {
        panel.style.display = panel.style.display === 'block'
            ? 'none' : 'block';
        const inp = panel.querySelector('#safeModUrlIn');
        if (inp) {
            inp.value = getUrl() === DEFAULT_URL ? '' : getUrl();
            inp.placeholder = '留空 = 默认新建标签页(当前: ' + getUrl() + ')';
        }
    };
    panel.onclick = e => {
        if (e && e.target && e.target.id === 'safeModSave') save();
    };
    panel.onkeydown = e => {
        /* 输入框内回车 = 保存; 面板按键不落入游戏按键系统 */
        if (e && e.key === 'Enter' && e.target
            && e.target.id === 'safeModUrlIn') {
            e.preventDefault();
            save();
        }
        e.stopPropagation();
    };
    document.body.appendChild(panel);
    document.body.appendChild(btn);
    vis();
}
})(typeof window !== 'undefined' ? window : global);
