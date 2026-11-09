/* ===== 安全模组 — 紧急离场(v2) =====
 * 任何时刻同时按住键盘按键数量超过 5 个 → 立即关闭当前页面,
 * 并跳转到设置好的网页(默认新建标签页)。
 * 右上角设置按钮: 点击可配置跳转网址, 记录在浏览器 localStorage
 * (键 safeModUrl, 本模组专用键, 不影响其他模组的存储)。
 * 自注册: <script src="mods/safe_mod/mod.js"> —— 仅启用装配时执行,
 * 未启用零请求零副作用; UI 带 data-mod-ui 标记, 卸载统一清理。 */
(function (g) {
'use strict';
g.ModEngine.registerMod('safe_mod', {
    meta: {
        name: '安全模组',
        apiVersion: 2,
        defaultOn: false,   // 可选模组: 需在管理器手动启用
        desc: '紧急离场: 同时按住键盘按键超过 5 个立即关闭当前页面并跳转到'
            + '预设网页(默认新建标签页)。右上角设置按钮可配置跳转网址, '
            + '记录在浏览器 localStorage(键 safeModUrl)。',
    },
    patches: {
        /* 设置按钮仅主界面显示: 进入对战隐藏, 返回主界面恢复 */
        'game._bindUI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { g.__safeModVis && g.__safeModVis(); } catch (e) {}
            return r;
        } },
        'game._enterDeploy': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { g.__safeModVis && g.__safeModVis(); } catch (e) {}
            return r;
        } },
        'game.startAI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { g.__safeModVis && g.__safeModVis(); } catch (e) {}
            return r;
        } },
        'game._backToMenu': { wrap: prev => function () {
            const r = prev.apply(this, arguments);
            try { g.__safeModVis && g.__safeModVis(); } catch (e) {}
            return r;
        } },
    },
});

if (typeof document === 'undefined') return;   // node 无头: 仅注册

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
    let url = getUrl();
    try { g.close(); } catch (e) {}   // 关不掉就跳转
    setTimeout(() => {
        try { g.location.replace(url); }
        catch (e) { try { g.location.href = 'about:blank'; } catch (e2) {} }
    }, 50);
}

/* ---- 同时按键计数(按下集合, 松开移除; 失焦清空防卡键) ---- */
const pressed = new Set();
function onKeyDown(e) {
    if (!e || e.repeat) return;   // 长按连发不重复计数
    pressed.add(e.key);
    if (pressed.size > 5) { pressed.clear(); panic(); }
}
function onKeyUp(e) { pressed.delete(e && e.key); }
function onBlur() { pressed.clear(); }
document.addEventListener('keydown', onKeyDown, true);
document.addEventListener('keyup', onKeyUp, true);
window.addEventListener('blur', onBlur);

/* ---- 右上角设置按钮 + 面板(z-index 低于管理器, 不可遮挡) ---- */
function buildUI() {
    if (document.getElementById('safeModBtn')) { vis(); return; }
    const btn = document.createElement('button');
    btn.id = 'safeModBtn';
    btn.setAttribute('data-mod-ui', 'safe_mod');   // 卸载统一清理
    btn.textContent = '设置';
    btn.title = '安全模组: 离场跳转网址设置';
    /* 与棋类合集入口按钮同款样式(位置在右上角) */
    btn.style.cssText = 'position:fixed;top:120px;right:8px;z-index:630;'
        + 'padding:8px 14px;border:1px solid #3a5570;border-radius:8px;'
        + 'background:#12253a;color:#8fc7ff;cursor:pointer;font-size:14px;';
    const panel = document.createElement('div');
    panel.id = 'safeModPanel';
    panel.setAttribute('data-mod-ui', 'safe_mod');
    panel.style.cssText = 'position:fixed;top:36px;right:8px;z-index:400;'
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
        if (e && e.target && e.target.id === 'safeModSave') {
            const inp = panel.querySelector('#safeModUrlIn');
            const v = (inp && inp.value || '').trim();
            setUrl(v || DEFAULT_URL);
            const msg = panel.querySelector('#safeModMsg');
            if (msg) {
                msg.textContent = '已保存';
                setTimeout(() => { msg.textContent = ''; }, 1500);
            }
        }
    };
    document.body.appendChild(btn);
    document.body.appendChild(panel);
    vis();
}
/* 仅主界面显示: 对战部署/进行中隐藏, 返回主界面恢复(patches 调用) */
function vis() {
    const b = document.getElementById('safeModBtn');
    if (!b) return;
    const inMenu = !g.game || !g.game.phase || g.game.phase === 'menu';
    b.style.display = inMenu ? '' : 'none';
}
g.__safeModVis = vis;
if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', buildUI);
else buildUI();
})(typeof window !== 'undefined' ? window : global);
