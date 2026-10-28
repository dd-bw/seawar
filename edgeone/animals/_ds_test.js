// 临时验证: 亡语模组注册/依赖解析/补丁应用(Game=null 服务器端不炸)
require('./mod_engine.js');
const ME = global.ModEngine;
require('./mods/mode_default/mod.js');
require('./mods/fly_mod/mod.js');
require('./mods/fly_deathrattle/mod.js');
const reg = global.MODS_REG;
console.log('registered:', Object.keys(reg).join(','));
/* 亡语排最前: 验证依赖自动拓扑修正(fly_mod/mode_default 提前) */
const res = ME.resolveOrder(['fly_deathrattle', 'fly_mod', 'mode_default'],
    reg);
console.log('order:', res.order.join(','),
    'errors:', JSON.stringify(res.errors),
    'notices:', (res.notices || []).join('|'));
if (res.errors.length) process.exit(1);
const C = { config: {}, rules: { layers: {}, overlap: { sameLayer: [] },
    vars: {} }, objects: [], flySpawn: null, flyWander: null, flyHit: null,
    hookOnShot: [], hookUpdate: [], hookEvaluate: [], observeResult: [],
    __patched: new Set(), __protoBackup: {} };
const r2 = ME.applyMods(res.order, reg, C, null);
console.log('apply errors:', r2.errors.length ? r2.errors.join('; ') : 'none');
console.log('deathrattle rule:', JSON.stringify(C.flyCfg && C.flyCfg));
console.log('flySpawn patched:', C.__patched.has('flySpawn'));
console.log('objects:', C.objects.map(o => o.key).join(','));
process.exit(r2.errors.length ? 1 : 0);
