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

/* ---------- 装配共用: 物品追加 + 规则深合并 + 钩子注册 ---------- */
function mergeEntry(rt, dir, defs, rules, hooksApi) {
    for (const d of defs)
        if (!rt.defs.some(x => x.key === d.key)) rt.defs.push(d);
    if (rules) {
        if (rules.layers) Object.assign(rt.rules.layers, rules.layers);
        if (rules.overlap) {
            if (rules.overlap.sameLayer)
                rt.rules.overlap.sameLayer = rt.rules.overlap.sameLayer
                    .concat(rules.overlap.sameLayer);
            if (rules.overlap.crossLayer)
                rt.rules.overlap.crossLayer = (rt.rules.overlap.crossLayer || [])
                    .concat(rules.overlap.crossLayer);
        }
        if (rules.preview) Object.assign(rt.rules.preview, rules.preview);
        if (rules.vars) Object.assign(rt.rules.vars, rules.vars);
        if (rules.fly) rt.flyCfg = Object.assign(rt.flyCfg || {}, rules.fly);
    }
    if (hooksApi) rt.hooks.push({ dir, api: hooksApi });
    rt.modDirs.push(dir);
}
function newRt() {
    return {
        defs: [],                 // 全部物品定义(含不可摆放物)
        rules: { layers: {}, overlap: { sameLayer: [] }, preview: {}, vars: {} },
        hooks: [],                // [{dir, api}]
        flyCfg: null,             // 任一模组声明的 fly 区
        modDirs: [],
    };
}
function finishRt(rt) {
    rt.placeable = rt.defs.filter(d => d.placeable !== false);
    rt.hasFly = !!rt.flyCfg || !!rt.hooks.some(h => h.api.update || h.api.onShot);
    rt.canPlace = (objs, obj, r, c, terrain) =>
        canPlaceMod(objs, obj, r, c, terrain, rt.rules, rt.rules.vars);
    rt.layerOf = (objs, o, terrain) => {
        const layers = computeLayersRules(objs, terrain, rt.rules, rt.rules.vars);
        const l = layers && layers.get(o);
        return l === 'upper' ? 'upper' : 'lower';
    };
    rt.runUpdate = ctx => runHookFn(rt.hooks, 'update', ctx);
    rt.runOnShot = ctx => runHookFn(rt.hooks, 'onShot', ctx);
    rt.runEvaluate = ctx => runHookFn(rt.hooks, 'evaluate', ctx);
    return rt;
}

/* ---------- ModRuntime: 多模组按优先级装配 ---------- */
const ModRuntime = {
    /* fetch 版(HTTP 部署): loader(dir, file) -> Promise<string> */
    async load(list, loader) {
        const rt = newRt();
        for (const m of (list || []).slice().sort((a, b) =>
            (a.priority | 0) - (b.priority | 0))) {
            const dir = m.dir;
            try {
                const meta = parseJsonc(await loader(dir, 'mod.json'));
                if (!meta) continue;
                let defs = [];
                if (meta.entries && meta.entries.items) {
                    const items = parseJsonc(await loader(dir, meta.entries.items));
                    if (items) defs = buildDefs(items, 'mods/' + dir);
                }
                let rules = null;
                if (meta.entries && meta.entries.rules) {
                    rules = parseJsonc(await loader(dir, meta.entries.rules));
                }
                let hooks = null;
                if (meta.entries && meta.entries.hooks) {
                    try {
                        hooks = compileHooks(await loader(dir, meta.entries.hooks));
                    } catch (e) { hooks = null; }
                }
                mergeEntry(rt, dir, defs, rules, hooks);
            } catch (e) { /* 单模组加载失败: 跳过 */ }
        }
        return finishRt(rt);
    },
    /* 注册表版(file:// 双击即用, 同步, 离线可用):
     * 各模组以 <script src="mods/<dir>/mod.js"> 自注册到 MODS_REG */
    loadRegistered(list, reg) {
        const rt = newRt();
        for (const m of (list || []).slice().sort((a, b) =>
            (a.priority | 0) - (b.priority | 0))) {
            const data = reg && reg[m.dir];
            if (!data) continue;   // 未注册(缺 mod.js 或未勾选)
            mergeEntry(rt, m.dir,
                buildDefs(data.items || {}, 'mods/' + m.dir),
                data.rules || null, data.hooks || null);
        }
        return finishRt(rt);
    },
};

/* 模组自注册入口(mod.js 里调用; 兼容 window/global 双端) */
function registerMod(dir, data) { global.MODS_REG[dir] = data; }

const ModEngine = {
    stripJsonc, parseJsonc, buildDefs, normShape,
    trainBalanced, treeRootsAt, fullyOn,
    evalPred, computeLayersRules, conflictCellsRules, canPlaceMod,
    compileHooks, runHookFn, registerMod, ModRuntime,
};
if (typeof module !== 'undefined' && module.exports) module.exports = ModEngine;
global.ModEngine = ModEngine;
})(typeof window !== 'undefined' ? window : global);
