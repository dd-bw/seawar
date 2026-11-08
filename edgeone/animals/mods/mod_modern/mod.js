/* ===== 现代战争模组 · 壳(信息+装载) =====
 * 本文件只保留: 模组元信息 + camps/ 引擎与阵营文件的自动发现装载 + 钩子委托。
 * 游戏流程在 camps/load.js; 阵营数据在 camps/*.js(自注册, 自动识别, 无硬编码清单)。
 *
 * ★ 阵营文件自动发现: camps/ 下 camp_N.js 纯顺延探测 —— N 从 1 开始
 *   逐个装载(脚本执行后注册数增长才算成功), 404/加载失败/未注册即停止;
 *   无上限、无硬编码清单、无学习清单(localStorage), http 与 file:// 同策略。
 * ★ 新增阵营 = img/ 放图片(可在阵营数据 icon 字段引用作图标)
 *   + camps/ 放 camp_N.js(N 接着已有最大编号往下排)。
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

/* camps/ 发现: 纯顺延探测 —— camp_1.js 起逐个装载, 脚本执行后注册数
 * 增长才算成功并继续 camp_(N+1).js; 404/加载失败/执行未注册即停止
 * (404 为正常停止信号, 非错误)。无上限, http 与 file:// 同一策略 */
function discover(done) {
    const acc = [];
    const finish = () => done(acc.length ? acc : null, true);
    const probe = (i) => {
        if (i > 999) { finish(); return; }   // 安全上限(足够大)
        const name = 'camp_' + i + '.js';
        const before = M.campCount ? M.campCount() : 0;
        M._lastErr = null;
        script(BASE + name, () => {
            if (M.campCount && M.campCount() > before) {
                acc.push(name);
                probe(i + 1);
            } else {
                console.warn('[现代战争] 跳过 camps/' + name + ': '
                    + (M._lastErr || '脚本执行后未调用 registerCamp(格式问题)'));
                finish();
            }
        }, () => {
            console.log('[现代战争] camps/ 探测至 camp_' + (i - 1)
                + ' 为止(404 停止信号, 非错误)');
            finish();
        });
    };
    probe(1);
}

/* 装载链: load.js(引擎) → 自动发现阵营文件 → finalize 灌容器。
 * ★ 装配守卫: 仅当本模组被真正应用(注册进 MODS_REG)才探测 camps/ ——
 *   未装载时零请求(不读 camps/ 下任何文件, 更不执行阵营代码) */
script(BASE + 'load.js', () => {
    if (!(g.MODS_REG && g.MODS_REG['mod_modern'])) {
        console.log('[现代战争] 未装载, 跳过 camps/ 探测(零请求)');
        return;
    }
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
