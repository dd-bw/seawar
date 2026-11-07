/* ===== 现代战争模组 · 壳(信息+装载) =====
 * 本文件只保留: 模组元信息 + camps/ 引擎与阵营文件的自动发现装载 + 钩子委托。
 * 游戏流程在 camps/load.js; 阵营数据在 camps/*.js(自注册, 自动识别, 无硬编码清单)。
 *
 * ★ 阵营文件自动发现(三级策略, 见 discover(), 无硬编码清单):
 *   1) 部署 API /api/mod-files/mod_modern/camps(服务端 fs 枚举, 同 /api/mods)
 *   2) camps/ 目录列表解析 .js 链接; 以下划线开头或后缀非 .js 的不作为阵营文件
 *   3) file:// 学习清单兜底(localStorage; 不做 camp_N 试探)
 *   装载后注册数未增长(执行报错/数据坏)或 404 的文件直接跳过, 不影响其他阵营。
 * ★ 新增阵营 = img/ 放图片(可在阵营数据 icon 字段引用作图标) + camps/ 放 .js。
 * ★ 新玩法/功能才需要改 camps/load.js。 */
(function (g) {
'use strict';

/* 活容器: 先于 registerMod 建好, load.js 就绪前后都指向同一份,
 * 装配(boot)无论发生在装载链之前还是之后都能拿到阵营数据 */
const M = g.ModModern = g.ModModern || {};
M._reg = M._reg || { objects: [], rules: { layers: {}, overlap: { sameLayer: [] } } };

const BASE = (g.ModEngine && g.ModEngine.modBase
    ? g.ModEngine.modBase('mod_modern') : 'mods/') + 'mod_modern/camps/';

/* 脚本报错捕获: 阵营文件执行抛错时记录原因与位置,
 * 供"跳过"日志输出(格式问题/语法错 @文件:行号) */
if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('error', e => {
        M._lastErr = (e && e.message)
            ? e.message + ' @' + String(e.filename || '').split('/').pop()
                + ':' + (e.lineno || '?')
            : '未知脚本错误';
    });
}

/* 动态 script 注入(带时间戳防缓存; node 无头不装载, 由调用方 require/eval) */
function script(src, ok, fail) {
    if (typeof document === 'undefined') return;
    const s = document.createElement('script');
    s.src = src + '?v=' + Date.now();
    s.onload = ok || null;
    s.onerror = fail || null;
    document.head.appendChild(s);
}

/* 阵营文件名判定: .js 结尾、不以 _ 开头、且不是引擎 load.js。
 * 目录列表与 list.json 清单都经此过滤 —— _draft.js/readme.md/x.bak 一律不算 */
M.isCampFile = function (name) {
    return typeof name === 'string' && /\.js$/.test(name)
        && name.charAt(0) !== '_' && name !== 'load.js';
};

/* 顺序装载阵营文件并逐个校验: onload 后注册数未增长(脚本执行报错/数据坏)
 * 或 onerror(404) → 输出原因并跳过该文件, 继续装载后面的; 全部处理完回调 */
M.loadCampFiles = function (names, done) {
    let i = 0;
    const next = () => {
        if (i >= names.length) { done(); return; }
        const before = M.campCount ? M.campCount() : 0;
        M._lastErr = null;
        script(BASE + names[i], () => {
            if (!(M.campCount && M.campCount() > before))
                console.warn('[现代战争] 跳过 camps/' + names[i] + ': '
                    + (M._lastErr || '脚本执行后未调用 registerCamp(格式问题)'));
            i++; next();
        }, () => {
            console.warn('[现代战争] 跳过 camps/' + names[i]
                + ': 文件不存在或无法加载(404)');
            i++; next();
        });
    };
    next();
};

/* file:// 兜底: 学习清单(上次 http 发现成功写回的清单) 优先装载,
 * 再按 camp_N 命名约定顺延探测新文件 —— 离线无法枚举目录,
 * 探测尾部的 ERR_FILE_NOT_FOUND 是正常停止信号 */
function fallbackDiscover(done) {
    let learned = null;
    try { learned = JSON.parse(localStorage.getItem('modModernCamps') || 'null'); }
    catch (e) {}
    const list = Array.isArray(learned)
        ? learned.filter(n => M.isCampFile(n)) : [];
    if (list.indexOf('camp_1.js') < 0) list.push('camp_1.js');  // 首次离线种子
    const probe = (i, acc) => {
        if (i > 99) { done(acc, true); return; }
        const name = 'camp_' + i + '.js';
        if (acc.indexOf(name) >= 0) { probe(i + 1, acc); return; }  // 清单已载: 跳过
        const before = M.campCount ? M.campCount() : 0;
        M._lastErr = null;
        script(BASE + name, () => {
            if (!(M.campCount && M.campCount() > before))
                console.warn('[现代战争] 跳过 camps/' + name + ': '
                    + (M._lastErr || '脚本执行后未调用 registerCamp(格式问题)'));
            probe(i + 1, acc.indexOf(name) < 0 ? acc.concat(name) : acc);
        }, () => {
            console.log('[现代战争] camps/ 探测至 camp_' + (i - 1)
                + ' 为止(404 停止信号, 非错误)');
            done(acc, true);
        });
    };
    M.loadCampFiles(list.slice(), () => probe(1, list.slice()));
}
function remember(list) {
    try { localStorage.setItem('modModernCamps', JSON.stringify(list)); }
    catch (e) {}
}

/* 自动发现 camps/ 目录(像模组装载一样自动枚举, 无硬编码清单):
 * 1) 部署 API /api/mod-files/mod_modern/camps(服务端 fs 枚举, 同 /api/mods)
 * 2) camps/ 目录列表解析 .js 链接
 * 3) file:// 学习清单兜底
 * 成功清单写回 localStorage 供离线复用; 过滤统一走 M.isCampFile */
function discover(done) {
    /* 协议守卫: file:// 下 fetch 一律被 CORS 拒绝(只会刷一屏红字),
     * 直接走学习清单兜底, 不发任何请求 */
    const http = typeof location !== 'undefined'
        && (location.protocol === 'http:'
            || location.protocol === 'https:');
    if (!http || typeof fetch !== 'function'
        || typeof document === 'undefined') {
        fallbackDiscover(done); return;
    }
    const dirListing = () => {
        fetch(BASE, { cache: 'no-store' }).then(r => r.text()).then(html => {
            const set = [];
            String(html).replace(/href\s*=\s*["']([^"']+\.js)["']/gi, (m, name) => {
                const file = name.split('/').pop();
                if (M.isCampFile(file) && set.indexOf(file) < 0) set.push(file);
                return m;
            });
            if (set.length) { const l = set.sort(); remember(l); done(l); }
            else fallbackLearned(done);
        }).catch(() => fallbackLearned(done));
    };
    fetch('/api/mod-files/mod_modern/camps', { cache: 'no-store' }).then(r =>
        r.ok ? r.json() : Promise.reject(0)).then(j => {
        const list = (j && Array.isArray(j.files))
            ? j.files.filter(n => M.isCampFile(n)) : null;
        if (list && list.length) { remember(list); done(list); }
        else dirListing();
    }).catch(() => dirListing());
}

/* 装载链: load.js(引擎) → 自动发现阵营文件 → 逐个装载 → finalize 灌容器。
 * discover 回调第二参 preloaded=true 表示清单已装载(file:// 探测路径) */
script(BASE + 'load.js', () => {
    discover((names, preloaded) => {
        const fin = () => {
            try { M.finalize(); }
            catch (e) { console.error('[mod_modern] finalize:', e); }
        };
        (!preloaded && names && names.length)
            ? M.loadCampFiles(names, fin) : fin();
    });
});

/* 钩子委托表: 路径 → load.js 里 ModModern.hooks 的同名函数 */
const HOOK = {
    'game._bindUI': 'bindUI',
    'game._backToMenu': 'backToMenu',
    'game.startHotseat': 'startHotseat',
    'game._randomDeploy': 'randomDeploy',
    'game._deployCheck': 'deployCheck',
    'game._refreshLegality': 'refreshLegality',
    'game.drawAll': 'drawAllHeal',
    'game._endGame': 'endGame',
    'game._hsClick': 'hsClick',
    'game._hsHandoff': 'hsHandoff',
    'game._hsBattle': 'hsBattle',
    'game._hsAfterShot': 'hsAfterShot',
    'game._drawMarks': 'drawMarks'
};
const patches = {};
for (const k in HOOK)
    patches[k] = { wrap: prev => function () {
        const H = window.ModModern && window.ModModern.hooks;
        return H
            ? H[HOOK[k]].apply(this, [prev].concat(Array.from(arguments)))
            : prev.apply(this, arguments);      // 引擎未就绪: 走原函数
    } };
/* 奖杯演出: 整段替换(核心无 _crownFly, 实现自标准动物海战移植) */
patches['game._crownFly'] = function (winnerUid) {
    const H = window.ModModern && window.ModModern.hooks;
    if (H && H.crownFly) return H.crownFly.call(this, winnerUid);
};

g.ModEngine.registerMod('mod_modern', {
    meta: {
        name: '现代战争', apiVersion: 2, defaultOn: false,
        desc: '现代战争(轮战+甲弹对抗+区域攻击)。阵营文件在 camps/ 自动发现, '
            + '新增阵营只需加图片与 .js 文件(详见 camps/readme.md)。'
    },
    /* 不依赖 mode_default(标准动物海战): 现代战争自带全部物体/层规则/重叠
     * 规则(活容器由 finalize 灌入), 地形生成用核心内置实现, 无需复制对象 */
    config: { boardSize: 20, cell: 22 },
    objects: M._reg.objects,
    rules: M._reg.rules,
    patches: patches
});
})(typeof window !== 'undefined' ? window : global);
