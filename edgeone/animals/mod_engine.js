/* ===== mod_engine.js — 模组引擎(客户端/服务器双端共用) =====
 * 职责:
 *  - JSONC 解析(剥 // 与 [>);
 *  - items.json -> 物体定义(shape 0/1 矩阵与坐标对两种格式都认);
 *  - rules.json 声明式层判定(两轮求值支持 train@upper 这类层限定谓词);
 *  - 同层重叠冲突格; canPlace(候选入视图);
 *  - hooks.js 编译(new Function 遮蔽全局, 白名单 ctx)与运行(update/onShot/evaluate);
 *  - ModRuntime: 多模组按优先级装配(物品追加/规则深合并/钩子顺序执行)。
 * 安全: hooks 无 DOM/网络/import; 结果非法即该钩子禁用; 引擎不抛异常到调用方。
 */
(function (global) {
'use strict';

/* 模组注册表: 各模组 mod.js 以 <script> 自注册(file:// 下不受 CORS 限制) */
global.MODS_REG = (global.MODS_REG && typeof global.MODS_REG === 'object')
    ? global.MODS_REG : {};
/* 轻量元数据注册表: 未装载的模组只有 mod.json 的 { meta, requires }。
 * 发现阶段(http)只 fetch 这个小文件, 用户确认应用后才装载 mod.js 全量。
 * file:// 下 fetch 被 CORS 拒绝, 走旧路径直接装 mod.js(自注册含 meta)。 */
global.MODS_META = {};

/* 元数据读取: 已装载模组以 mod.js 注册表为准, 未装载回退 mod.json */
function metaOf(id) {
    const d = global.MODS_REG[id];
    return (d && d.meta) || (global.MODS_META[id]
        && global.MODS_META[id].meta) || null;
}
/* 前置语义: requires 项间为"或"; 字符串项 = 必须有该模组;
 * 数组项 = 组内全部必须有("与")。如 ["abc",["12","33"]]
 * = abc 或 (12 与 33 都有); ("abc") 与 "abc" 等价 */
function requiresOf(id) {
    const d = global.MODS_REG[id];
    return (d && d.requires)
        || (global.MODS_META[id] && global.MODS_META[id].requires) || [];
}
/* 前置是否满足: 任一项通过即可(空 requires = 无条件) */
function requiresMet(id) {
    const items = requiresOf(id);
    if (!items.length) return true;
    return items.some(item => Array.isArray(item)
        ? item.every(r => global.MODS_REG && global.MODS_REG[r])
        : !!(global.MODS_REG && global.MODS_REG[item]));
}
/* 前置项展示文本: 数组项渲染为 "a & b" */
function requiresText(item) {
    return Array.isArray(item)
        ? item.map(metaName).join(' & ') : metaName(item);
}
function metaName(id) {
    const m = metaOf(id);
    return (m && m.name) || id;
}

/* 批量预读 mod.json(http; file:// 无 fetch 返 0 走旧路径)。
 * 返回成功条数; 单个失败(404/坏 JSON)跳过, 由旧路径兜底装载该模组 */
/* script 标签装载(与 mod.js 同获取模式, file:// 不受 CORS 限) */
function loadScript(url) {
    return new Promise(res => {
        const s = document.createElement('script');
        s.src = url + '?v=' + Date.now();
        s.onload = () => res(true);
        s.onerror = () => res(false);
        document.head.appendChild(s);
    });
}

function loadModMeta(dirs, bases) {
    const bs = bases || ['mods/', '/mods/', '../mods/', '/animals/mods/'];
    /* 元数据 = desc.js(script 标签, 与 mod.js 同获取模式, file:// 可用):
     * 每个 desc.js 向 window.MODS_DESC[dir] 写入 {meta,requires} */
    if (typeof document === 'undefined')
        return Promise.resolve(0);
    const V = '?v=' + Date.now();
    return Promise.all((dirs || []).map(async dir => {
        global.MODS_DESC = global.MODS_DESC || {};
        for (let i = 0; i < bs.length; i++) {
            const ok = await loadScript(bs[i] + dir + '/desc.js' + V);
            if (ok && global.MODS_DESC[dir]) {
                const info = global.MODS_DESC[dir];
                /* requires 语义: 项间或; 字符串=必须有; 数组=组内全要。
                 * 旧字段 requiresAny(数组内任一)迁移为单元素项组 */
                const legacy = (info.requiresAny || [])
                    .map(x => Array.isArray(x) ? x : [x]);
                global.MODS_META[dir] = {
                    meta: info.meta || {},
                    requires: (info.requires || []).concat(legacy),
                };
                /* 记录命中的基地址(图标/图片路径跟随, 子目录部署不写死) */
                global.MODS_BASE = global.MODS_BASE || {};
                global.MODS_BASE[dir] = bs[i];
                /* 图标预加载: desc.js 声明了 icon 的模组立即拉取并进浏览器
                 * 缓存 —— 管理器/图标条首次渲染零延迟 */
                const ic = info.meta && info.meta.icon;
                if (ic) {
                    const im = new Image();
                    im.src = bs[i] + dir + '/' + ic;
                }
                return dir;
            }
        }
        return null;   // 全基地址失败: 由 MODS.dirs 目录名兜底
    })).then(rs => rs.filter(Boolean).length);
}

/* 从 mod.js 源码只读提取元数据(不执行任何代码):
 * 定位 registerMod(...) 对象字面量, 花括号配平截取整块,
 * 再宽松解析 meta/requires —— 语法容错, 不 eval */
function extractMetaFromSource(src) {
    const s = stripJsonc(String(src || ''));
    const i = s.indexOf('registerMod');
    if (i < 0) return null;
    const ob = s.indexOf('{', i);
    if (ob < 0) return null;
    let depth = 0, end = -1, str = null;
    for (let k = ob; k < s.length; k++) {
        const ch = s[k];
        if (str) {
            if (ch === '\\') k++;
            else if (ch === str) str = null;
            continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') { str = ch; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') {
            depth--;
            if (!depth) { end = k; break; }
        }
    }
    if (end < 0) return null;
    const body = s.slice(ob, end + 1);
    const grabArr = (key) => {
        const m = body.match(new RegExp(key + '\\s*:\\s*(\\[[^\\]]*\\])'));
        if (!m) return [];
        try {
            return JSON.parse(m[1].replace(/'/g, '"'));
        } catch (e) { return []; }
    };
    let meta = {};
    const mm = body.match(/meta\s*:\s*\{([\s\S]*?)\n\s{4}\}/);
    if (mm) {
        const inner = mm[1];
        const g1 = (re) => { const x = inner.match(re); return x ? x[1] : undefined; };
        meta = {
            name: g1(/name\s*:\s*'([^']*)'/),
            apiVersion: Number(g1(/apiVersion\s*:\s*(\d+)/)) || 1,
            defaultOn: /defaultOn\s*:\s*true/.test(inner),
        };
        /* desc 可能是多段字符串拼接: 提取 desc: 与下一字段间全部引号串连接 */
        const dm = inner.match(/desc\s*:\s*([\s\S]*?)(?=\n\s{4}[A-Za-z_$][\w$]*\s*:|\n\s{4}\})/);
        if (dm) {
            const parts = dm[1].match(/'([^']*)'/g) || [];
            meta.desc = parts.map(x => x.slice(1, -1)).join('');
        }
        for (const k of Object.keys(meta))
            if (meta[k] === undefined) delete meta[k];
    }
    return { meta, requires: grabArr('requires') };
}

/* ---------- JSONC ---------- */
function stripJsonc(text) {
    let out = '', i = 0, str = null;
    while (i < text.length) {
        const ch = text[i];
        if (str) {
            out += ch;
            if (ch === '\\') { out += text[i + 1] || ''; i += 2; continue; }
            if (ch === str) str = null;
            i++; continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') { str = ch; out += ch; i++; continue; }
        if (ch === '/' && text[i + 1] === '/') {
            while (i < text.length && text[i] !== '\n') i++;
            continue;
        }
        if (ch === '/' && text[i + 1] === '*') {
            i += 2;
            while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
            i += 2; continue;
        }
        out += ch; i++;
    }
    return out;
}
function parseJsonc(text) {
    try { return JSON.parse(stripJsonc(String(text))); } catch (e) { return null; }
}

/* ---------- 物品定义 ---------- */
function normShape(shape) {
    if (!Array.isArray(shape)) return [];
    const isPairs = shape.length > 0 && shape.every(p =>
        Array.isArray(p) && p.length === 2 && typeof p[0] === 'number');
    if (isPairs) return shape.map(p => [p[0], p[1]]);
    const out = [];
    shape.forEach((row, r) => (Array.isArray(row) ? row : [])
        .forEach((v, c) => { if (v) out.push([r, c]); }));
    return out;
}
function normAdj(adj) {
    return Array.isArray(adj) ? [(adj[0] | 0), (adj[1] | 0)] : [0, 0];
}
/* items(+modDir) -> defs: { key,label,img,cells,adj,placeable,hidden } */
function buildDefs(itemsJson, modDir) {
    const it = itemsJson && Array.isArray(itemsJson.items) ? itemsJson.items : [];
    const imgrace = (itemsJson && itemsJson.imgrace) || 45;
    const defs = [];
    for (const it2 of it) {
        if (!it2 || !it2.name) continue;
        const key = String(it2.name);
        if (defs.some(d => d.key === key)) continue;   // 同模组内重名: 忽略后者
        defs.push({
            key, label: it2.label || key,
            img: modDir + '/img/' + (it2.img || key + '.png'),
            cells: normShape(it2.shape),
            adj: normAdj(it2.adj),
            placeable: it2.placeable !== false,
            hidden: !!it2.hidden,
            imgrace,
        });
    }
    return defs;
}

/* ---------- 内置谓词实现 ---------- */
/* 下层火车平衡: 车体沿长轴分三段, 任意两段各有陆 或 中间段有陆 */
function trainBalanced(cells, terrain) {
    if (!Array.isArray(cells) || !Array.isArray(terrain) || !terrain.length) return false;
    const rows = new Set(cells.map(p => p[0]));
    const cols = new Set(cells.map(p => p[1]));
    const axis = cols.size > rows.size ? 1 : 0;
    const segs = new Map();
    for (const p of cells) {
        const k = p[axis];
        if (!segs.has(k)) segs.set(k, []);
        segs.get(k).push(p);
    }
    const keys = [...segs.keys()].sort((a, b) => a - b);
    if (keys.length !== 3) return false;
    const segLand = i => segs.get(keys[i]).some(p => {
        const row = terrain[p[0]];
        return !!(row && row[p[1]]);
    });
    return (segLand(0) && segLand(keys.length - 1 - 0 - 0) && segLand(2))
        ? true : (segLand(0) && segLand(2)) || segLand(1);
}
/* 树根 = 基准形状底行格经变换映射(与 game.js 同数学) */
function treeRootsAt(base, rot, mirror, r, c) {
    const rotM = ([br, bc]) => (mirror ? [br, -bc] : [br, bc]);
    let pts = base.filter(([br]) => br === Math.max(...base.map(p => p[0]))).map(rotM);
    let all = base.map(rotM);
    for (let i = 0; i < rot; i++) {
        pts = pts.map(([rr, cc]) => [cc, -rr]);
        all = all.map(([rr, cc]) => [cc, -rr]);
    }
    const mR = Math.min(...all.map(p => p[0]));
    const mC = Math.min(...all.map(p => p[1]));
    return pts.map(([rr, cc]) => [r + rr - mR, c + cc - mC]);
}
function fullyOn(cells, terrain, want) {
    return cells.every(([r, c]) => {
        const row = terrain[r];
        const land = !!(row && row[c]);
        return want === 'land' ? land : !land;
    });
}

/* ---------- 声明式谓词求值 ----------
 * ctx: { key(候选), cells, placedObjs, layerMap, terrain, rules, vars } */
function evalPred(p, ctx) {
    if (!p || typeof p !== 'object') return false;
    if (p.always !== undefined) return !!p.always;
    if (p.any) return (p.any || []).some(q => evalPred(q, ctx));
    if (p.all) return (p.all || []).every(q => evalPred(q, ctx));
    if (p.not) return !evalPred(p.not, ctx);
    if (p.var !== undefined) {
        const k = String(p.var).replace(/^\$/, '');
        return !!ctx.vars[k];
    }
    if (p.touches !== undefined) {
        // "key" 或 "key@lower|upper|both"
        const want = Array.isArray(p.touches) ? p.touches : [p.touches];
        for (const spec of want) {
            const [k, layer] = String(spec).split('@');
            for (const o of ctx.placedObjs) {
                if (o.key !== k) continue;
                if (layer) {
                    const l = ctx.layerMap.get(o);
                    if (l !== layer && l !== 'both') continue;   // 层未定/不符
                }
                if (o.cells().some(q => ctx.cells.some(
                    r => r[0] === q[0] && r[1] === q[1]))) return true;
            }
        }
        return false;
    }
    if (p.fullyOn !== undefined)
        return fullyOn(ctx.cells, ctx.terrain, p.fullyOn === 'land' ? 'land' : 'sea');
    if (p.balanced !== undefined)
        return p.balanced ? trainBalanced(ctx.cells, ctx.terrain) : true;
    return false;
}

/* ---------- 声明式层判定(两轮: 第二轮用第一轮层解析 key@layer 依赖) ----------
 * 返回 Map(obj -> 'lower'|'upper'|'both'), 悬空/非法 -> null */
function computeLayersRules(objs, terrain, rules, vars) {
    const R = rules || {};
    const defsMap = R._defsMap || {};
    const placed = (objs || []).filter(o => o && o.placed);
    const pickRules = R.layers || {};
    const layerOfDef = key => (pickRules[key] && pickRules[key].layers) || ['lower'];
    let layerMap = new Map();
    for (let pass = 0; pass < 2; pass++) {
        layerMap = new Map();
        let invalid = false;
        for (const o of placed) {
            const spec = pickRules[o.key];
            const cells = o.cells();
            if (!spec) { layerMap.set(o, 'lower'); continue; }   // 无规则: 默认下层
            let picked = null;
            for (const pick of (spec.pick || [])) {
                if (evalPred(pick.if, {
                    key: o.key, cells, placedObjs: placed,
                    layerMap, terrain, rules, vars: vars || {},
                })) { picked = pick.layer; break; }
            }
            if (!picked) picked = spec.fallback === 'reject' ? null : 'lower';
            if (!picked || !layerOfDef(o.key).includes(picked)
                && picked !== 'both') { invalid = true; break; }
            layerMap.set(o, picked);
        }
        if (invalid) return null;
    }
    return layerMap;
}

/* ---------- 同层重叠冲突格(overlap.sameLayer 组, 组外物体不管) ---------- */
function conflictCellsRules(objs, layers, rules) {
    const bad = new Set();
    const groups = (rules && rules.overlap && rules.overlap.sameLayer) || [];
    const byLayer = { lower: [], upper: [] };
    for (const o of (objs || [])) {
        if (!o || !o.placed) continue;
        const l = layers && layers.get(o);
        if (l === 'lower' || l === 'upper') byLayer[l].push(o);
    }
    for (const group of groups) {
        for (const l of ['lower', 'upper']) {
            const arr = byLayer[l].filter(o => group.includes(o.key));
            for (let i = 0; i < arr.length; i++)
                for (let j = i + 1; j < arr.length; j++)
                    for (const p of arr[i].cells())
                        if (arr[j].cells().some(q => q[0] === p[0] && q[1] === p[1]))
                            bad.add(p.join(','));
        }
    }
    return bad;
}

/* ---------- canPlace(模组规则版): 候选入视图 + 层判定 + 冲突 ---------- */
function canPlaceMod(objs, obj, r, c, terrain, rules, vars) {
    const cells = obj.cellsAt(r, c);
    if (cells.some(([rr, cc]) => rr < 0 || rr >= terrain.length
        || cc < 0 || cc >= (terrain[0] || []).length)) return false;
    // rootOn: 树根类约束(如 tree.rootOn = "land")
    const rootOn = rules && rules.layers && rules.layers[obj.key]
        && rules.layers[obj.key].rootOn;
    if (rootOn) {
        // 朝向兼容: 客户端 rot/mirror 分离, 服务器 ori = rot + mirror*4
        const rot = obj.rot !== undefined ? (obj.rot | 0)
            : (((obj.ori | 0) % 4 + 4) % 4);
        const mirror = obj.mirror !== undefined ? !!obj.mirror
            : ((obj.ori | 0) >= 4);
        const roots = treeRootsAt(obj.base || obj.cells, rot, mirror, r, c);
        for (const [rr, cc] of roots) {
            const row = terrain[rr];
            const land = !!(row && row[cc]);
            if (rootOn === 'land' ? !land : land) return false;
        }
    }
    const or = obj.r, oc = obj.c, op = obj.placed;
    obj.r = r; obj.c = c; obj.placed = true;
    try {
        const view = objs.includes(obj) ? objs : objs.concat([obj]);
        const layers = computeLayersRules(view, terrain, rules, vars);
        if (!layers) return false;
        if (conflictCellsRules(view, layers, rules).size) return false;
        return true;
    } finally { obj.r = or; obj.c = oc; obj.placed = op; }
}

/* ---------- hooks.js 编译(遮蔽全局, 无 DOM/网络) ---------- */
function compileHooks(src) {
    if (!src || typeof src !== 'string') return null;
    try {
        const factory = new Function(
            'window', 'document', 'fetch', 'XMLHttpRequest', 'WebSocket',
            'Worker', 'localStorage', 'indexedDB', 'navigator',
            '"use strict";\n' + src +
            '\n;return { evaluate: typeof evaluate === "function" ? evaluate : null,'
            + ' update: typeof update === "function" ? update : null,'
            + ' onShot: typeof onShot === "function" ? onShot : null };');
        const api = factory(null, null, null, null, null, null, null, null, null);
        return (api && (api.evaluate || api.update || api.onShot)) ? api : null;
    } catch (e) { return null; }
}
/* 顺序执行各模组钩子: 第一个非 ok 结果即返回; 异常->跳过该模组 */
function runHookFn(hooksList, fnName, ctx) {
    for (const h of hooksList) {
        const api = h && h.api ? h.api : h;   // hooksList 元素是 {dir, api}
        if (!api || typeof api[fnName] !== 'function') continue;
        try {
            const r = api[fnName](ctx);
            if (r && (r.ok === false || r.hit || r.changed)) return r;
        } catch (e) { /* 该模组钩子异常: 跳过 */ }
    }
    return null;
}

/* ---------- v2: 依赖解析(缺失/循环报错, 顺序违例自动拓扑修正) ----------
 * order: 用户排好的加载顺序(先加载在前 = 低优先级在前, 可被后者覆盖) */
function resolveOrder(want, reg) {
    const errors = [], notices = [];
    const inList = new Set(want || []);
    const nameOf = id => metaName(id);
    const order = (want || []).slice();
    /* 模组存在性 */
    for (const id of order)
        if (!((reg && reg[id]) || global.MODS_META[id]))
            errors.push('模组不存在: ' + id);
    /* 前置在某位置是否满足: 项间"或", 数组项=组内全部都在它前面 */
    const check = (id, arr, i) => {
        const items = requiresOf(id);
        if (!items.length) return true;
        const before = new Set(arr.slice(0, i));
        return items.some(item => (Array.isArray(item) ? item : [item])
            .every(r => before.has(r)));
    };
    const missingText = id => {
        const arr = order, i = arr.indexOf(id);
        const before = new Set(arr.slice(0, Math.max(i, 0)));
        return requiresOf(id).map(item => {
            const members = (Array.isArray(item) ? item : [item])
                .filter(r => inList.has(r));
            return members.length ? members.filter(r => !before.has(r))
                .map(nameOf).join(' & ') : '（模组不存在）';
        }).join(' / ');
    };
    if (!errors.length) {
        /* 自上而下扫描: 前置不满足 → 后移到末尾重扫; 已在末尾且仍不
         * 满足 → 原地留下(终扫确认为缺少前置)。
         * 循环检测: 同一模组连续被移动 且 整体顺序状态重复 → 循环前置 */
        const seenStates = new Set();
        const movedTimes = {};
        let lastMoved = null;
        let changed = true, guard = 0;
        while (changed && guard++ < 200) {
            changed = false;
            for (let i = 0; i < order.length; i++) {
                const id = order[i];
                if (check(id, order, i)) continue;
                if (i === order.length - 1) continue;   // 末尾: 留待终扫
                order.splice(i, 1);
                order.push(id);
                movedTimes[id] = (movedTimes[id] || 0) + 1;
                const state = order.join('|');
                if (movedTimes[id] >= 2 && seenStates.has(state)) {
                    errors.push('循环前置: "' + nameOf(id)
                        + '" 在移动过程中反复出现同一顺序状态, '
                        + '判定为循环依赖, 拒绝加载');
                    return { order, errors, notices };
                }
                seenStates.add(state);
                lastMoved = id;
                notices.push('已自动调整顺序: "' + nameOf(id) + '"');
                changed = true;
                break;   // 重扫
            }
        }
        /* 终扫确认: 最终顺序里仍不满足的 = 缺少前置 */
        for (let i = 0; i < order.length; i++) {
            if (!check(order[i], order, i))
                errors.push(nameOf(order[i]) + ' 缺少前置模组: '
                    + missingText(order[i]) + '（移动到末尾也无法满足）');
        }
    }
    return { order, errors, notices };
}

/* ---------- v2: 路径设值(wrap 支持) ----------
 * val = { wrap: fn(prev) } -> 用 prev(原实现) 生成最终实现;
 * val 其他 -> 直接替换。patched: 记录被补丁覆盖的路径集合(可空) */
function setPath(obj, path, val, patched) {
    const parts = String(path).split('.');
    let o = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        if (o[parts[i]] == null || typeof o[parts[i]] !== 'object')
            o[parts[i]] = {};
        o = o[parts[i]];
    }
    const last = parts[parts.length - 1];
    const prev = o[last];
    if (val && typeof val === 'object' && typeof val.wrap === 'function') {
        if (typeof prev !== 'function')
            throw new Error('wrap 补丁目标不是函数: ' + path);
        o[last] = val.wrap(prev);
    } else o[last] = val;
    if (patched) patched.add(path);
}
function deepMerge(dst, src) {
    for (const k of Object.keys(src || {})) {
        if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k])
            && dst[k] && typeof dst[k] === 'object' && !Array.isArray(dst[k]))
            deepMerge(dst[k], src[k]);
        else dst[k] = src[k];
    }
}

/* ---------- v2: 模组装配(按加载顺序应用到 Core) ----------
 * def = { meta, requires, config, objects, rules, patches, hooks, observe }
 * patches: { '路径': 值 | {wrap: fn(prev)} }
 *   - 路径以 'game.' 开头 -> 作用于 Game.prototype(仅客户端, 可覆盖任意方法);
 *   - 其余 -> 作用于 Core(canPlace/genTerrain/config.* 等最底层逻辑)。
 * hooks: { update(ctx), onShot(ctx), evaluate(ctx) }  链式判定钩子
 * observe: { result(res, game) }                      每炮结算观察链 */
function applyMods(order, reg, C, Game) {
    const errors = [];
    // 根对象防御式初始化: 调用方(测试/旧版服务器)可能传残缺 Core
    C.config = C.config || {};
    C.objects = Array.isArray(C.objects) ? C.objects : [];
    C.rules = C.rules || {};
    C.hookUpdate = Array.isArray(C.hookUpdate) ? C.hookUpdate : [];
    C.hookOnShot = Array.isArray(C.hookOnShot) ? C.hookOnShot : [];
    C.hookEvaluate = Array.isArray(C.hookEvaluate) ? C.hookEvaluate : [];
    C.observeResult = Array.isArray(C.observeResult) ? C.observeResult : [];
    if (!C.__patched || typeof C.__patched.add !== 'function')
        C.__patched = new Set();
    for (const id of order) {
        const def = reg && reg[id];
        if (!def) continue;
        try {
            if (def.config) deepMerge(C.config, def.config);
            if (def.objects)
                /* img 基址含模组目录名(与 mod_modern 的 M.imgBase 同规则:
                 * modBase(id) + id + '/img/'), 防 mods//img/ 这类丢目录的路径 */
                for (const d of buildDefs({ items: def.objects }, modBase(id) + id))
                    if (!C.objects.some(x => x.key === d.key)) C.objects.push(d);
            if (def.rules) {
                const R = def.rules;
                // 防御式初始化: 调用方 Core 可能缺任一子对象(服务器/测试/旧版)
                C.rules.layers = C.rules.layers || {};
                C.rules.preview = C.rules.preview || {};
                C.rules.vars = C.rules.vars || {};
                C.rules.overlap = C.rules.overlap || {};
                C.rules.overlap.sameLayer = C.rules.overlap.sameLayer || [];
                if (R.layers) Object.assign(C.rules.layers, R.layers);
                if (R.overlap && R.overlap.sameLayer)
                    C.rules.overlap.sameLayer = C.rules.overlap.sameLayer
                        .concat(R.overlap.sameLayer);
                if (R.overlap && R.overlap.crossLayer)
                    C.rules.overlap.crossLayer = (C.rules.overlap.crossLayer || [])
                        .concat(R.overlap.crossLayer);
                if (R.preview) Object.assign(C.rules.preview, R.preview);
                if (R.vars) Object.assign(C.rules.vars, R.vars);
                if (R.fly) C.flyCfg = Object.assign(C.flyCfg || {}, R.fly);
            }
            const gp = [];
            for (const [p, v] of Object.entries(def.patches || {})) {
                if (p.startsWith('game.')) gp.push([p.slice(5), v]);
                else setPath(C, p, v, C.__patched);
            }
            if (Game && gp.length)
                for (const [p, v] of gp) {
                    // 首次覆盖前备份原实现(热重应用时可彻底还原, 防残留)
                    if (C.__protoBackup && !(p in C.__protoBackup)) {
                        let o = Game.prototype;
                        for (const k of p.split('.')) o = o ? o[k] : undefined;
                        C.__protoBackup[p] = o;
                    }
                    setPath(Game.prototype, p, v, null);
                }
            if (def.hooks) {
                if (def.hooks.update) C.hookUpdate.push(def.hooks.update);
                if (def.hooks.onShot) C.hookOnShot.push(def.hooks.onShot);
                if (def.hooks.evaluate) C.hookEvaluate.push(def.hooks.evaluate);
            }
            if (def.observe && def.observe.result)
                C.observeResult.push(def.observe.result);
        } catch (e) {
            // 记录首行堆栈: 管理器/日志能直接看到出错位置
            const at = e && e.stack ? ' @' + String(e.stack).split('\n')[1].trim()
                : '';
            errors.push(id + ' 应用失败: ' + (e && e.message || e) + at);
        }
    }
    return { errors };
}

/* 链式钩子运行: update 用(全部执行, 返回最后非空结果) */
function runChain(list, ctx) {
    let out = null;
    for (const fn of list || []) {
        try { const r = fn(ctx); if (r) out = r; } catch (e) {}
    }
    return out;
}
/* 链式判定: onShot/evaluate 用(第一个命中/拒绝结果短路返回) */
function firstHit(list, ctx) {
    for (const fn of list || []) {
        try { const r = fn(ctx); if (r && (r.hit || r.ok === false)) return r; }
        catch (e) {}
    }
    return null;
}

/* 右上角弹窗提示(3 秒自动消失, 可点叉关闭) */
function modsToast(lines) {
    if (typeof document === 'undefined') return;
    const t = document.createElement('div');
    t.style.cssText = 'position:fixed;right:14px;top:14px;z-index:950;'
        + 'background:rgba(24,28,34,.97);color:#dfe;padding:10px 34px 10px 14px;'
        + 'border:1px solid #c96;border-radius:6px;font-size:13px;'
        + 'box-shadow:0 4px 14px rgba(0,0,0,.5);max-width:360px;';
    t.innerHTML = (lines || []).map(l => '⚠ ' + l).join('<br>')
        + '<button style="position:absolute;right:6px;top:4px;background:none;'
        + 'border:0;color:#9ab;font-size:15px;cursor:pointer">✕</button>';
    t.querySelector('button').onclick = () => t.remove();
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3000);
}

/* ---------- v2: 整页模组管理器 ----------
 * 全屏覆盖页面: 左=未加载(双击移右), 右=已加载(↑↓/方向键调优先级,
 * 上=先加载=低优先级可被覆盖), 应用=依赖校验通过则保存并刷新页面 */
function managerUI(onApply) {
    if (typeof document === 'undefined') return null;
    const reg = (typeof MODS_REG !== 'undefined' && MODS_REG) || {};
    /* 列表 = 已装载(全量) ∪ 仅持 mod.json 元数据的模组
     * ∪ 发现已知目录(MODS.dirs: file:// 无元数据时用目录名兜底) */
    const dirsKnown = (typeof MODS !== 'undefined' && MODS
      && Array.isArray(MODS.dirs)) ? MODS.dirs : [];
    const ids = Object.keys(reg)
      .concat(Object.keys(global.MODS_META || {}).filter(k => !reg[k]))
      .concat(dirsKnown.filter(k => !reg[k]
        && !(global.MODS_META && global.MODS_META[k])));
    let saved = null;
    try {
        saved = JSON.parse(localStorage.getItem('seawarMods2') || 'null');
    } catch (e) {}
    if (!Array.isArray(saved))
        saved = ids.filter(id => {
            const m = metaOf(id); return m && m.defaultOn;
        });
    let right = saved.filter(id => metaOf(id));
    let sel = null;   // 当前点选的模组 id(两栏通用, 供下方 ←→ 按钮移栏)
    const app = document.getElementById('app');
    if (app) app.style.display = 'none';
    const ov = document.createElement('div');
    ov.id = 'modMgr';
    ov.style.cssText = 'position:fixed;inset:0;z-index:900;background:#141821;'
        + 'color:#dfe;display:flex;flex-direction:column;font-size:14px;';
    ov.innerHTML = '<div style="display:flex;align-items:center;gap:12px;'
        + 'padding:14px 20px;border-bottom:1px solid #2a3242;flex-wrap:wrap;">'
        + '<b style="font-size:18px">模组管理器</b>'
        + '<span style="color:#9ab;font-size:12px">左侧双击启用 | 右侧上=先加载'
        + '(低优先级,可被覆盖) 下=后加载(高优先级,覆盖前者) | 点选后 ←→ 键'
        + '或下方按钮移栏, ↑↓ 方向键调整顺序, Enter 应用, Esc 返回'
        + '</span>'
        + '<button id="mmBack" style="margin-left:auto;background:#556;color:#fff;'
        + 'border:0;border-radius:4px;padding:8px 16px;cursor:pointer">返回</button>'
        + '</div><div id="mmBody" style="flex:1;display:flex;gap:14px;'
        + 'padding:14px 20px;min-height:0;"></div>'
        + '<div style="padding:12px 20px;border-top:1px solid #2a3242;'
        + 'display:flex;gap:14px;align-items:center;flex-wrap:wrap;">'
        + '<button id="mmApply" style="background:#2d7a3a;color:#fff;border:0;'
        + 'border-radius:4px;padding:10px 26px;font-size:15px;cursor:pointer">'
        + '应用</button>'
        + '<button id="mmToR" title="把选中的模组移到右侧(加载)" '
        + 'style="background:#334;color:#dfe;border:0;border-radius:4px;'
        + 'padding:10px 16px;font-size:16px;cursor:pointer">→</button>'
        + '<span style="color:#789;font-size:12px">应用成功后立即生效(不刷新页面)</span>'
        + '<div id="mmMsg" style="font-size:13px;flex:1;min-width:200px"></div>'
        + '<button id="mmToL" title="把选中的模组移回左侧(卸载)" '
        + 'style="background:#334;color:#dfe;border:0;border-radius:4px;'
        + 'padding:10px 16px;font-size:16px;cursor:pointer">←</button></div>';
    document.body.appendChild(ov);
    const body = ov.querySelector('#mmBody'), msg = ov.querySelector('#mmMsg');
    const mkPane = (title, el) => {
        const w = document.createElement('div');
        w.style.cssText = 'flex:1;display:flex;flex-direction:column;min-width:0;';
        const h = document.createElement('div');
        h.textContent = title;
        h.style.cssText = 'color:#9ab;font-size:13px;margin-bottom:8px;';
        w.appendChild(h); w.appendChild(el);
        body.appendChild(w);
    };
    const left = document.createElement('div'), rightEl = document.createElement('div');
    for (const el of [left, rightEl])
        el.style.cssText = 'flex:1;overflow:auto;background:#0f131b;'
            + 'border:1px solid #2a3242;border-radius:8px;padding:8px;';
    mkPane('未加载模组（双击移到右侧启用）', left);
    mkPane('已加载模组（从上到下 = 加载顺序）', rightEl);
    const icon = (id, size) => {
        const d = document.createElement('div');
        d.style.cssText = 'width:' + size + 'px;height:' + size + 'px;flex:none;'
            + 'border-radius:4px;overflow:hidden;display:flex;'
            + 'align-items:center;justify-content:center;';
        const im = new Image();
        im.style.cssText = 'width:100%;height:100%;object-fit:cover;';
        im.onload = () => { if (im.naturalWidth) d.appendChild(im); };
        im.onerror = () => { d.style.background = '#000'; };   // 无 icon.png: 纯黑
        const m = metaOf(id);
        if (m && m.icon)
            im.src = modBase(id) + id + '/' + m.icon;
        else if (m)
            im.src = modBase(id) + id + '/icon.png';   // 默认图标
        else {
            d.style.background = '#000';   // 无元数据(file://): 纯黑占位, 零请求
            return d;
        }
        // 不预先 append: 加载失败(404/损坏)时不会闪出"损坏图片"标志,
        // onerror 把容器刷成纯黑占位; 加载成功才由 onload 放入
        return d;
    };
    const mkRow = (id, idx) => {
        const row = document.createElement('div');
        row.dataset.id = id; row.tabIndex = 0;
        row.style.cssText = 'display:flex;gap:10px;align-items:center;margin:6px 0;'
            + 'padding:8px;background:#1a2030;border-radius:6px;cursor:pointer;'
            + 'outline:none;';
        row.onfocus = () => { row.style.background = '#232c40'; };
        row.onblur = () => { row.style.background = '#1a2030'; };
        if (sel === id)   // 点选高亮: 内描边不受 focus/blur 背景切换影响
            row.style.boxShadow = 'inset 0 0 0 2px #6c6';
        if (idx !== undefined) {
            const n = document.createElement('div');
            n.textContent = String(idx + 1);
            n.style.cssText = 'width:22px;text-align:center;color:#7c7;'
                + 'font-weight:bold;flex:none;';
            row.appendChild(n);
        }
        row.appendChild(icon(id, 44));
        const info = document.createElement('div');
        info.style.cssText = 'flex:1;min-width:0;';
        const reqName = rid => metaName(rid);
        const reqs = requiresOf(id);
        const req = reqs.length
            ? ' <span style="color:#c96;font-size:11px">[需前置: '
                + reqs.map(requiresText).join(' / ') + ']</span>' : '';
        const m = metaOf(id) || {};
        info.innerHTML = '<b>' + (m.name || id) + '</b>' + req
            + '<div style="font-size:12px;color:#9ab;white-space:normal">'
            + (m.desc || '') + '</div>';
        row.appendChild(info);
        return row;
    };
    const swap = (i, j) => { const t = right[i]; right[i] = right[j]; right[j] = t; };
    const render = () => {
        left.innerHTML = ''; rightEl.innerHTML = '';
        for (const id of ids) if (!right.includes(id)) {
            const row = mkRow(id);
            row.onclick = () => { sel = id; render(); };
            row.ondblclick = () => { right.push(id); render(); };
            left.appendChild(row);
        }
        right.forEach((id, i) => {
            const row = mkRow(id, i);
            row.onclick = () => { sel = id; render(); };
            row.ondblclick = () => { right.splice(i, 1); render(); };   // 双击移回左侧
            const bs = 'width:30px;height:30px;flex:none;border:0;border-radius:4px;'
                + 'background:#334;color:#dfe;cursor:pointer;font-size:15px;';
            const up = document.createElement('button'), dn = document.createElement('button');
            up.style.cssText = bs; dn.style.cssText = bs;
            up.textContent = '↑'; dn.textContent = '↓';
            up.disabled = i === 0; dn.disabled = i === right.length - 1;
            up.onclick = () => { swap(i, i - 1); render(); };
            dn.onclick = () => { swap(i, i + 1); render(); };
            row.appendChild(up); row.appendChild(dn);
            row.onkeydown = ev => {
                if (ev.key === 'ArrowUp' && i > 0) {
                    swap(i, i - 1); ev.preventDefault(); render();
                }
                if (ev.key === 'ArrowDown' && i < right.length - 1) {
                    swap(i, i + 1); ev.preventDefault(); render();
                }
            };
            rightEl.appendChild(row);
        });
    };
    render();
    /* 点选 + 方向箭头移栏: → 加载(左->右), ← 卸载(右->左) */
    ov.querySelector('#mmToR').onclick = () => {
        if (!sel) { msg.textContent = '请先点选一个模组'; return; }
        if (!right.includes(sel)) { right.push(sel); sel = null; render(); }
    };
    ov.querySelector('#mmToL').onclick = () => {
        if (!sel) { msg.textContent = '请先点选一个模组'; return; }
        const i = right.indexOf(sel);
        if (i >= 0) { right.splice(i, 1); sel = null; render(); }
    };
    /* 键盘绑定: ←/→ 移栏(加载/卸载), Enter 应用, Esc 返回 */
    const onKey = ev => {
        if (!document.body.contains(ov)) {   // 面板已关: 摘除监听防残留
            document.removeEventListener('keydown', onKey);
            return;
        }
        if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
            ev.preventDefault();
            if (!sel) { msg.textContent = '请先点选一个模组'; return; }
            const i = right.indexOf(sel);
            if (ev.key === 'ArrowRight' && i < 0) {
                right.push(sel); sel = null; render();
            }
            if (ev.key === 'ArrowLeft' && i >= 0) {
                right.splice(i, 1); sel = null; render();
            }
        } else if (ev.key === 'Enter') {
            ev.preventDefault();
            ov.querySelector('#mmApply').click();
        } else if (ev.key === 'Escape') {
            ev.preventDefault();
            document.removeEventListener('keydown', onKey);
            ov.querySelector('#mmBack').click();
        }
    };
    document.addEventListener('keydown', onKey);
    ov.querySelector('#mmBack').onclick = () => {
        ov.remove();
        if (app) app.style.display = '';
    };
    ov.querySelector('#mmApply').onclick = () => {
        const { order, errors, notices } = resolveOrder(right, reg);
        msg.innerHTML = '';
        if (errors.length) {
            msg.innerHTML = '<span style="color:#f66">'
                + errors.map(e => '✗ ' + e).join('<br>') + '</span>';
            return;
        }
        localStorage.setItem('seawarMods2', JSON.stringify(order));
        if (typeof onApply === 'function') {
            const show = errs => {
                errs = errs || [];
                if (errs.length) {
                    msg.innerHTML = '<span style="color:#f66">'
                        + errs.map(e => '✗ ' + e).join('<br>') + '</span>';
                    return;
                }
                msg.innerHTML = '<span style="color:#7c7">✓ 模组已应用并立即生效</span>';
                // 应用成功: 立即返回游戏; 有自动调整则右上角弹窗 3 秒(可点叉关闭)
                setTimeout(() => {
                    ov.remove();
                    if (app) app.style.display = '';
                    if (notices.length) modsToast(notices);
                }, 250);
            };
            const r = onApply(order);   // 可能是 Promise(需先补装 mod.js)
            if (r && typeof r.then === 'function') r.then(show);
            else show(r);
        } else {
            setTimeout(() => location.reload(), 600);   // 无回调: 兜底刷新
        }
    };
    return ov;
}

/* 动态装载各模组 mod.js(目录清单由自动发现提供; script 不受 CORS 限制,
 * file:// 也可用)。每个目录依次尝试候选前缀, 全部失败返回 null。
 * 成功前缀记入 MODS_BASE: 部署子目录页(如 /animals/cheat-mode_ddbw/)下
 * '../mods/' 才命中, 图标/物品图片路径必须跟随它而非写死 'mods/'。 */
function loadModScripts(dirs, bases) {
    const bs = bases || ['mods/', '/mods/', '../mods/', '/animals/mods/'];
    if (typeof document === 'undefined')
        return Promise.resolve((dirs || []).slice());   // node: 调用方 require
    global.MODS_BASE = global.MODS_BASE || {};
    // 缓存击穿: 每次装载(进页/管理器热应用)都换查询串, mod.js 改完立即生效
    const V = '?v=' + Date.now();
    return Promise.all((dirs || []).map(dir => new Promise(res => {
        let i = 0;
        const tryOne = () => {
            if (i >= bs.length) return res(null);
            const s = document.createElement('script');
            s.src = bs[i] + dir + '/mod.js' + V;
            s.onload = () => { global.MODS_BASE[dir] = bs[i]; res(dir); };
            s.onerror = () => { i++; tryOne(); };
            document.head.appendChild(s);
        };
        tryOne();
    }))).then(loaded => {
        /* 装载失败完整报告: 语法错误时 <script> 的 onerror 不触发,
         * 脚本"下载成功"却没执行没注册 —— 按注册表对账揪出来 */
        try {
            const reg = global.MODS_REG || {};
            const bad = (dirs || []).filter(d =>
              loaded.includes(d) && !reg[d]);
            if (bad.length) {
                console.error('[mods] ✗ 以下模组脚本已下载但未能注册'
                  + ' —— 几乎都是 mod.js 语法错误(或漏调 registerMod):');
                for (const d of bad)
                    console.error('   ✗ ' + d + ' -> ' + modBase(d) + d
                      + '/mod.js : 往上翻控制台里该文件的红色报错'
                      + '(含行号)即为问题所在');
            }
            const miss = (dirs || []).filter(d => !loaded.includes(d));
            if (miss.length) {
                console.error('[mods] ✗ 以下模组脚本加载失败(404/网络):');
                for (const d of miss)
                    console.error('   ✗ ' + d + ' : 所有候选路径均未命中 '
                      + bs.map(b => b + d + '/mod.js').join(' | '));
            }
        } catch (e) {}
        return loaded;
    });
}

/* 模组资源前缀: dir 实际装载成功的候选前缀(未装载/回退用 'mods/') */
function modBase(dir) {
    return (global.MODS_BASE && global.MODS_BASE[dir]) || 'mods/';
}

/* 模组自注册入口(mod.js 里调用; 兼容 window/global 双端) */
function registerMod(dir, data) { global.MODS_REG[dir] = data; }

const ModEngine = {
    stripJsonc, parseJsonc, buildDefs, normShape,
    trainBalanced, treeRootsAt, fullyOn,
    evalPred, computeLayersRules, conflictCellsRules, canPlaceMod,
    compileHooks, runHookFn,
    registerMod, resolveOrder, applyMods, setPath, deepMerge,
    runChain, firstHit, managerUI, modsToast, loadModScripts, modBase,
    loadScript,
    metaOf, metaName, requiresOf, requiresMet, requiresText, loadModMeta,
    extractMetaFromSource,
};
if (typeof module !== 'undefined' && module.exports) module.exports = ModEngine;
global.ModEngine = ModEngine;
})(typeof window !== 'undefined' ? window : global);
