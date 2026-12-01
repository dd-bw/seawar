/* game.js —— 联机动物版(全新重写, 自包含单文件)
 * 内嵌: 地形/规则机制 + 游戏 + GUI; 仅依赖 net.js(传输/会话)。
 * 物体与棋规内容全部来自模组(mode_default=标准动物海战提供 5 物体),
 * 本文件不含任何模组内容, 仅保留一个模组按钮与模组管理器页面。
 */
'use strict';

const GAME_VER = 'v2026.11.01-155c';   // 构建标签: 控制台/标签页可见, 核对部署版本
if (typeof window !== 'undefined')
  console.log('[animals] game.js ' + GAME_VER);

/* ==================== 一、物体核心 ==================== */
var A_BOARD = 10, CELL = 36;   // 可被模组 Core.config 覆盖(_modsBoot 赋值)
const OBJECTS = [];            // 物体表: 只由模组填充(_modsBoot 从 Core.objects 灌入)

/* ===== 模组系统: 启动时按优先级加载(index.json), 失败回退内置规则 ===== */
const MODS = { rt: null, manifest: null, list: [], hash: '',
  errors: [], notices: [], enabledFly: false, err: null };
function _modsFlyEnabled() { return !!MODS.enabledFly; }
function _modsHash(list) {
  let h = 5381;
  for (const ch of [...(list || [])].sort().join('|'))
    h = (((h * 33) ^ ch.charCodeAt(0)) >>> 0);
  return h.toString(16);
}
/* 左上角: 已启用模组图标(无 icon.png 用纯黑代替) */
function _modsBarRender() {
  if (typeof document === 'undefined') return;
  let bar = $('modsBar');
  if (!bar) {
    bar = document.createElement('div'); bar.id = 'modsBar';
    bar.style.cssText = 'position:fixed;left:8px;top:8px;z-index:490;'
      + 'display:flex;gap:4px;pointer-events:none;';
    document.body.appendChild(bar);
  }
  bar.innerHTML = '';
  for (const dir of (MODS.list || [])) {
    const cell = document.createElement('div');
    cell.style.cssText = 'width:30px;height:30px;border-radius:4px;'
      + 'border:1px solid #456;overflow:hidden;'
      + 'display:flex;align-items:center;justify-content:center;';
    cell.title = dir;
    const im = new Image();
    im.style.cssText = 'width:100%;height:100%;object-fit:cover;';
    im.onload = () => { if (im.naturalWidth) cell.appendChild(im); };
    im.onerror = () => { cell.style.background = '#000'; };   // 无图标: 纯黑
    /* 图标: desc.js 声明的 icon 优先; 未声明默认 icon.png(有文件就请求) */
    const bm = ModEngine.metaOf(dir);
    if (bm && bm.icon)
      im.src = ModEngine.modBase(dir) + dir + '/' + bm.icon;
    else
      im.src = ModEngine.modBase(dir) + dir + '/icon.png';
    // 不预先 append: 加载失败(404/损坏)时不闪"损坏图片"标志,
    // onerror 把格子刷成纯黑占位; 加载成功才由 onload 放入
    bar.appendChild(cell);
  }
  /* 对战模式: 图标条放"联机动物"右侧随滚动; 主界面保持左上角固定 */
  const g2 = (typeof window !== 'undefined' && window.game) || null;
  const inGame = !!(g2 && g2.phase && g2.phase !== 'menu');
  const tb = $('topbar');
  const title = tb ? tb.querySelector('b') : null;
  if (inGame && title) {
    bar.style.position = 'static';
    bar.style.left = ''; bar.style.top = '';
    bar.style.zIndex = '1';
    if (bar.parentElement !== tb || bar.previousSibling !== title)
      tb.insertBefore(bar, title.nextSibling);
  } else {
    bar.style.position = 'fixed';
    bar.style.left = '8px'; bar.style.top = '8px';
    bar.style.zIndex = '490';
    if (bar.parentElement !== document.body)
      document.body.appendChild(bar);
  }
}
/* 模组自动发现: HTTP 下直接 get mods/mods.json(全部模组文件夹名称),
 * 旧源 /api/mods、mods/list.json 兜底; file:// 双击(fetch 被 CORS 禁)
 * 静默跳过 fetch, 用曾在 HTTP 下学到的清单(localStorage)兜底。
 * 本文件不内置任何模组名单。 */

/* file:// 探测: fetch 只在 http(s) 下有意义(file:// 下全被 CORS 拦,
 * 试了也是一串报错) */
function _isHttp() {
  return typeof location !== 'undefined'
    && (location.protocol === 'http:' || location.protocol === 'https:');
}

function _modsLearned() {
  try {
    const v = JSON.parse(localStorage.getItem('seawarModsSeen') || '[]');
    return Array.isArray(v) ? v : [];
  } catch (e) { return []; }
}

async function _modsDiscover() {
  let dirs = null;
  /* 清单 = mods.js(script 标签, 与 mod.js 同获取模式, file:// 可用):
   * window.MODS_MANIFEST.dirs; 旧源 /api/mods、list.json 兜底其后 */
  for (const p of ['mods/mods.js', '/mods/mods.js',
      '../mods/mods.js', '/animals/mods/mods.js']) {
    if (await ModEngine.loadScript(p)) {
      if (window.MODS_MANIFEST && Array.isArray(window.MODS_MANIFEST.dirs)) {
        dirs = window.MODS_MANIFEST.dirs;
        break;
      }
    }
  }
  if (!dirs) {
    // file:// 双击: 无法枚举目录也无法 get 清单 → 只用记忆清单
    // (上次走 HTTP 时从 mods.json 学到的真实模组集)
    dirs = _modsLearned();
  } else {
    // 走 HTTP: 把服务器枚举结果记下来, 供下次 file:// 离线双击使用
    try { localStorage.setItem('seawarModsSeen', JSON.stringify(dirs)); }
    catch (e) {}
  }
  /* 元数据协议: 各模组的 desc.js(script 标签, 与 mod.js 同获取模式,
   * file:// 可用)向 window.MODS_DESC 写入 名称/图标/前置/默认开关;
   * mod.js 全量延迟到装配时才拉。 */
  const metaN = await ModEngine.loadModMeta(dirs);
  /* 装载范围: 有 desc.js 元数据 → 只装配"已启用集"(默认启用 ∪
   * 用户保存启用), 其余模组零请求零执行; 完全无元数据(file://)
   * 才退回旧路径全量装载脚本 */
  let loadDirs = dirs;
  const hasMeta = metaN > 0;
  if (hasMeta) {
    // 预装脚本范围 = 默认启用 ∪ 用户已保存启用(seawarMods2)
    let en = null;
    try { en = JSON.parse(localStorage.getItem('seawarMods2') || 'null'); }
    catch (e) {}
    const defOn = dirs.filter(d => {
      const m = ModEngine.metaOf(d); return m && m.defaultOn;
    });
    loadDirs = Array.isArray(en) ? en.filter(d => dirs.includes(d)) : defOn;
    if (!loadDirs.length) loadDirs = defOn;
  } else {
    // file://: script 标签装载与 mod.js 完全相同(不受 CORS 限),
    // 各模组 desc.js 完成元数据注册; camps 探测由装配守卫拦截
    // (未启用零副作用), 实际启用仍按保存集
    await ModEngine.loadModScripts(dirs);
    loadDirs = dirs;   // 已随注册装载; _modsBoot 按 seawarMods2 决定应用集
  }
  MODS.dirs = dirs;   // 发现已知目录(供管理器无元数据时兜底展示)
  const loaded = await ModEngine.loadModScripts(loadDirs);
  const okN = loaded.filter(Boolean).length;
  console.log('[mods] 自动发现: ' + dirs.length + ' 个模组(元数据 '
    + (metaN > 0 ? 'desc.js×' + metaN : 'mod.js脚本注册') + '), 脚本已载 '
    + okN + '/' + loadDirs.length);
  /* 自愈: 按实际注册结果回写记忆清单 —— 删除/改名模组留下的失效
   * 条目自动剔除, 不报错、不堆积 */
  try {
    const reg2 = (typeof MODS_REG !== 'undefined' && MODS_REG) || {};
    const alive = dirs.filter(d => reg2[d] || (typeof ModEngine !== 'undefined'
      && ModEngine.metaOf && ModEngine.metaOf(d)));
    if (alive.length !== dirs.length) {
      try { localStorage.setItem('seawarModsSeen', JSON.stringify(alive)); }
      catch (e) {}
    }
  } catch (e) {}
}

async function _modsBoot(forcedDirs) {
  MODS.err = null; MODS.errors = []; MODS.notices = [];
  if (typeof ModEngine === 'undefined') {
    MODS.err = 'mod_engine.js 未加载'; return;
  }
  /* Core: 全部可被模组覆盖的底层逻辑集中于此(补丁管线目标)。
   * 每次装配强制从零重建 —— 丢弃旧 config/数组/补丁引用, 防跨次叠加 */
  window.Core = {};
  const C = window.Core;
  window.Game = window.Game || Game;   // 模组可补丁 Game.prototype
  C.config = Object.assign({ boardSize: 10, cell: 36,
    terrain: { grid: 4, minLand: 20, minSea: 20 } }, C.config);
  C.rules = { layers: {}, overlap: { sameLayer: [] }, preview: {}, vars: {} };
  C.objects = [];
  C.canPlace = _builtinCanPlace;
  C.layerOf = _builtinObjLayer;
  C.genTerrain = _builtinGenTerrain;
  C.flySpawn = null; C.flyWander = null; C.flyHit = null;
  C.hookUpdate = []; C.hookOnShot = []; C.hookEvaluate = [];
  C.observeResult = []; C.__patched = new Set();
  /* 热重应用防残留: 撤销上一轮 game 原型补丁, 恢复底层基线 */
  const backup = MODS._protoBackup || {};
  for (const [p, orig] of Object.entries(backup))
    ModEngine.setPath(Game.prototype, p, orig, null);
  MODS._protoBackup = {};
  C.__protoBackup = MODS._protoBackup;
  const reg = (typeof MODS_REG !== 'undefined' && MODS_REG) || {};
  /* 元数据协议: 仅持 desc.js 元数据的模组在此补装 mod.js 全量(确认应用才拉)。
   * 初始装配时默认启用模组已在发现阶段预装, 通常 missing 为空(同步语义不变) */
  const missing = (forcedDirs || []).filter(id => !reg[id]);
  if (missing.length) await ModEngine.loadModScripts(missing);
  MODS.manifest = { mods: Object.keys(reg).map(id => ({ dir: id })) };
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('seawarMods2') || 'null'); }
  catch (e) {}
  if (Array.isArray(saved)) {
    /* 自愈: 剔除已删除/改名的模组 id(注册表中不存在)并去重;
     * 有变化回写 —— 不报错、不堆积 */
    const fixed = [];
    for (const id of saved)
      if (typeof id === 'string' && reg[id] && !fixed.includes(id))
        fixed.push(id);
    if (fixed.length !== saved.length
        || fixed.some((v, i) => v !== saved[i])) {
      saved = fixed;
      try { localStorage.setItem('seawarMods2', JSON.stringify(saved)); }
      catch (e) {}
    }
  }
  if (!Array.isArray(saved))
    saved = Object.keys(reg)
      .filter(id => reg[id].meta && reg[id].meta.defaultOn);
  const want = Array.isArray(forcedDirs) ? forcedDirs : saved;
  const res = ModEngine.resolveOrder(want, reg);
  MODS.errors = res.errors.slice(); MODS.notices = res.notices.slice();
  if (res.errors.length) {
    MODS.err = '模组解析失败: ' + res.errors.join('; ');
    } else {
        const r2 = ModEngine.applyMods(res.order, reg, C, window.Game);
        MODS.errors = MODS.errors.concat(r2.errors);
        if (r2.errors.length) {
          MODS.err = r2.errors.join('; ');
          console.error('[mods] ✗ 装配失败完整报告(模组已装载但补丁出错):');
          for (const e of r2.errors) console.error('   ✗ ' + e);
        }
    }
  /* 判定未被补丁时: 用合并后的声明式规则合成默认实现 */
  if (!C.__patched.has('canPlace'))
    C.canPlace = (objs, o, r, c, t) =>
      ModEngine.canPlaceMod(objs, o, r, c, t, C.rules, C.rules.vars || {});
  if (!C.__patched.has('layerOf'))
    C.layerOf = (objs, o, t) => {
      const L = ModEngine.computeLayersRules(objs, t, C.rules,
        C.rules.vars || {});
      return L && L.get(o) === 'upper' ? 'upper' : 'lower';
    };
  /* 物体: 只来自模组(无模组=空内容, 不回退内置) */
  {
    const src = C.objects.filter(d => d.placeable !== false);
    OBJECTS.length = 0;   // const 数组: 替换内容(引用不变)
    for (const d of src)
      OBJECTS.push({ key: d.key, name: d.label, cells: d.cells,
        _adj: d.adj, img: d.img, _fitImg: d._fitImg, _gw: d._gw,
        _off: d._off, dock_img: d.dock_img, dock_rate: d.dock_rate,
        dock_offset: d.dock_offset });
  }
  /* 快照物体基线(必须在填充之后): 基线=本次装配填充后的物体表 ——
   * 热应用复位(_resetUIForMods 9c)还原到这份基线。
   * 旧版在填充前快照得到空基线, 首装一复位物体坞被清空, 已修正 */
  if (typeof OBJECTS !== 'undefined')
    window._OBJECTS_BASE = OBJECTS.map(o =>
      JSON.parse(JSON.stringify(o)));
  /* 底层配置覆盖(棋盘尺寸/格子像素) —— 在 Game 实例化前生效 */
  A_BOARD = (C.config.boardSize | 0) || 10;
  CELL = (C.config.cell | 0) || 36;
  MODS.list = res.order;
  MODS.hash = _modsHash(MODS.list);
  MODS.enabledFly = !!(C.flySpawn || C.flyWander || C.hookOnShot.length);
  try { _modsBarRender(); } catch (e) {}   // 左上角已启用模组图标
  /* ============ 完整 UI 复位(防模组切换残留) ============ */
  _resetUIForMods(C);
}

/* ============ UI 完整复位函数 ============
 * 模组热应用后调用: 恢复背景色、按钮显隐、canvas 尺寸、dock、shipbar、
 * 玩家面板、标题栏等所有可能被模组补丁修改的 UI 状态。 */
function _resetUIForMods(C) {
  const _txt = (id, s) => { const el = $(id); if (el) el.textContent = s; };
  const cfg = C && C.config || {};
  const boardSize = (cfg.boardSize | 0) || 10;
  const cell = (cfg.cell | 0) || 36;
  const empty = !OBJECTS.length;

  /* 1. 画布尺寸(含敌方/AI 画布: 面板可能复用旧 DOM) */
  const mc = $('mineC');
  if (mc) { mc.width = boardSize * cell; mc.height = boardSize * cell; }
  for (const cv of document.querySelectorAll('#players canvas')) {
    cv.width = boardSize * cell;
    cv.height = boardSize * cell;
  }

  /* 2. 背景色恢复默认(绿色系) */
  document.body.style.background = '';
  const app = $('app');
  if (app) app.style.background = '';

  /* 3. 大厅按钮显隐(空内容门控) */
  for (const id of ['btnJoin', 'btnLanJoin', 'btnAi', 'btnHs', 'hsCount']) {
    const el = $(id);
    if (el) el.style.display = empty ? 'none' : '';
  }

  /* 4. 船坞区(shipbar)重置: 确认部署按钮状态、显隐 */
  const sb = $('shipbar');
  if (sb) {
    sb.classList.add('hidden');   // 默认隐藏, 游戏阶段由 _show 控制
    const cb = $('confirmBtn');
    if (cb) { cb.disabled = true; cb.textContent = '确认部署'; }
  }

  /* 5. 物体坞: 清空重建(防残留图标) */
  _rebuildDock();

  /* 6. 玩家面板/标题栏重置 */
  _txt('mineTitle', '我的地图(部署/对方攻击记录)');
  _txt('roomNo', '');
  _txt('names', '');
  _txt('myInfo', '');

  /* 7. 状态栏提示 */
  if (window.game && window.game.setStatus)
    window.game.setStatus(empty
      ? '未启用任何模组: 点击"模组"装配后再开始'
      : '已启用模组: ' + (MODS.list || []).join(', '));

  /* 8. 清除可能残留的对局覆盖层/动画层 */
  for (const id of ['mineC', 'hsOv', 'roleDlg', 'modsPanel']) {
    const el = $(id);
    if (el) {
      if (id === 'mineC') continue; // 保留画布
      el.style.display = 'none';
    }
  }

  /* 9. 模组界面残留清理(通用约定): 带 data-mod-ui 标记的元素移除,
   * 改名/占位符/页面标题还原 —— 伪装类模组卸载后不留痕迹 */
  for (const el of document.querySelectorAll('[data-mod-ui]')) el.remove();
  document.body.style.paddingBottom = '';   // 模组加的页面底部留白一并还原
  for (const el of document.querySelectorAll('[data-orig-label]'))
    el.textContent = el.dataset.origLabel;
  for (const el of document.querySelectorAll('[data-orig-placeholder]'))
    el.placeholder = el.dataset.origPlaceholder;
  /* 9b. 第三方模组无标记注入物: 已知全屏大厅类覆盖层直接移除;
   * 被其隐藏的核心面板恢复显示(display 交还给 CSS/hidden 类) */
  for (const id of ['modern-lobby', 'attack-dock']) {
    const el = document.getElementById(id);
    if (el) el.remove();
  }
  for (const id of ['lobby', 'hsPanel']) {
    const el = document.getElementById(id);
    if (el) el.style.display = '';
  }
  /* 9c. 全局物体表还原(第三方模组可能原地清空重塞占位符) */
  if (typeof OBJECTS !== 'undefined' && window._OBJECTS_BASE) {
    OBJECTS.length = 0;
    for (const o of window._OBJECTS_BASE) OBJECTS.push(o);
  }
  if (document.body && document.body.dataset.origTitle)
    document.title = document.body.dataset.origTitle;
}

/* 重建物体坞: 清空旧画布并按当前 OBJECTS 重建 */
function _rebuildDock() {
  const wrap = $('dockWrap');
  if (!wrap) return;
  for (const c of [...wrap.querySelectorAll('canvas')]) c.remove();
  if (!window.game || typeof window.game._buildDock !== 'function') return;
  window.game._buildDock();
}

/* 管理器"应用": 不刷新页面, 热重建 Core 与游戏实例(对局中拒绝)
 * 两阶段: ① 全部卸载 —— 还原 game 原型/物体表/界面到无模组正确基线
 *         ② 按序加载 —— resolveOrder 后依序应用模组, 再整体复位 UI */
async function _modsHotApply(order) {
  try {
    if (typeof window === 'undefined' || !window.Game) return ['页面未就绪'];
    if (window.game && window.game.phase !== 'menu')
      return ['请先退出对局/房间后再应用模组'];
    /* 阶段一: 全部卸载, 覆写为正确状态 */
    const backup = MODS._protoBackup || {};
    for (const [p, orig] of Object.entries(backup))
      ModEngine.setPath(Game.prototype, p, orig, null);
    MODS._protoBackup = {};
    window.Core = {};
    if (window._OBJECTS_BASE && typeof OBJECTS !== 'undefined') {
      OBJECTS.length = 0;                      // 恢复基线物体表
      for (const o of window._OBJECTS_BASE)
        OBJECTS.push(JSON.parse(JSON.stringify(o)));
    }
    _resetUIForMods(window.Core);              // data-mod-ui 清理 + 原生 UI 复位
    /* 阶段二: 按顺序加载模组 */
    await _modsBoot(order);
    loadImgs(() => { window.game = new Game(); });   // 重载图片+重建实例
    return MODS.errors || [];
  } catch (e) { return [String(e && e.message || e)]; }
}

function transformCells(base, rot, mirror) {
  if (!base || !base.length) return [];   // 定义缺失(如旧局残留 key): 不崩, 画不出就不画
  let pts = base.map(([r, c]) => (mirror ? [r, -c] : [r, c]));
  for (let i = 0; i < rot; i++) pts = pts.map(([r, c]) => [c, -r]);
  const mR = Math.min(...pts.map(p => p[0]));
  const mC = Math.min(...pts.map(p => p[1]));
  pts = pts.map(([r, c]) => [r - mR, c - mC]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return pts;
}

/* 朝向仿射: 与 transformCells 同一旋转/镜像数学, 返回 canvas 矩阵.
 * pw/ph: 图像自身网格尺寸(格), 归一化按图像矩形四角计算,
 * 保证任意朝向下整图完整落在 [0..W']x[0..H'] 内(不裁切不错位).
 * def._adj = [rot, mirror]: PNG 内容相对 base 的朝向偏移, 绘制时先求逆合成 */
const PCELL = 45;   // PNG 原生每格像素

function orientXform(def, rot, mirror, pw, ph) {
  const base = def.cells;
  const Lin = (rt, mi) => {
    // 线性部分: 列向量 x 轴 (1,0) 与 y 轴 (0,1) 的像
    const Mv = (c, r) => {
      let cc = mi ? -c : c, rr = r;
      for (let i = 0; i < rt; i++) { const nc = -rr, nr = cc; cc = nc; rr = nr; }
      return [cc, rr];
    };
    const ex = Mv(1, 0), ey = Mv(0, 1);
    return { a: ex[0], b: ex[1], c: ey[0], d: ey[1] };
  };
  let L = Lin(rot, mirror ? 1 : 0);
  const [aRot, aMir] = def._adj || [0, 0];
  if (aRot || aMir) {
    // adj 逆(线性部分转置)后合成: L = L_target * Adj^-1
    const A = Lin(aRot, aMir);
    const det = A.a * A.d - A.b * A.c;   // ±1
    L = {
      a: L.a * (A.d / det) + L.c * (-A.b / det),
      b: L.b * (A.d / det) + L.d * (-A.b / det),
      c: L.a * (-A.c / det) + L.c * (A.a / det),
      d: L.b * (-A.c / det) + L.d * (A.a / det),
    };
  }
  // 用图像矩形四角归一化(图像网格 pw x ph)
  const cs = [[0, 0], [pw, 0], [0, ph], [pw, ph]]
    .map(([c, r]) => [L.a * c + L.c * r, L.b * c + L.d * r]);
  const mx = Math.min(...cs.map(p => p[0]));
  const my = Math.min(...cs.map(p => p[1]));
  return { a: L.a, b: L.b, c: L.c, d: L.d, e: -mx, f: -my };
}

/* 在 ctx 上按朝向整图绘制 im(每格 s 像素, 网格偏移 c0,r0)
 * def._fitImg: 图片等比缩放到形状外接框内(contain) —— 两维都不超过
 * 对应边长的最大缩放, 框内居中; 用于 camp 单位等非网格比图片 */
/* _gw 兜底: OBJECTS 条目经任何路径重建都可能丢 —— 从 camp 定义回填 */
function ensureGw(def) {
  if (def && def._gw == null && def.key && window.ModModern
      && ModModern.unitByKey) {
    const u = ModModern.unitByKey(def.key);
    def._gw = (u && u.grid_width) || 45;
  }
  return (def && def._gw) || PCELL;
}

function drawOriented(ctx, def, rot, mirror, im, s, c0, r0, center) {
  /* 缩放: 图片载入时已按 grid_width 预缩放到 CELL 像素/格(_pre);
   * 未预缩放的旧图回落密度(_gw/PCELL) */
  const pc = im._pre ? CELL : ensureGw(def);
  const pw = im.width / pc, ph = im.height / pc;
  const t = orientXform(def, rot, mirror, pw, ph);
  const W0 = pw * s, H0 = ph * s;
  const _o = def && (def.offset || def._off);
  const off = Array.isArray(_o) ? _o : [0, 0];
  /* 锚点 = shape 变换后外接框左上((c0,r0) 格, transformCells 已归一化,
   * 旋转/镜像后不变)。图片 bbox 左上 = 锚点 + offset:
   * 先求无平移时图片 bbox 的 min, 再解出局部平移 (ddx, ddy) */
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [cx, cy] of [[0, 0], [W0, 0], [0, H0], [W0, H0]]) {
    minX = Math.min(minX, t.a * cx + t.c * cy);
    maxX = Math.max(maxX, t.a * cx + t.c * cy);
    minY = Math.min(minY, t.b * cx + t.d * cy);
    maxY = Math.max(maxY, t.b * cx + t.d * cy);
  }
  const det = t.a * t.d - t.b * t.c;
  /* shape 变换后外接框(格): 旋转/镜像后尺寸不变 */
  const cs = Array.isArray(def && def.cells) ? def.cells
    : (Array.isArray(def && def.base) ? def.base
      : (Array.isArray(def && def.shape) ? def.shape : [[0, 0]]));
  let tw = 0, th = 0;
  for (const [r, c] of cs) {
    tw = Math.max(tw, c + 1); th = Math.max(th, r + 1);
  }
  let ddx, ddy;
  if (center) {
    /* 均坞/缩略图: 图片中心 = shape 外接框中心(热点中心)
     * 旋转/镜像后外接框宽高互换, 用 |t| 组合变换后尺寸 */
    const tw2 = Math.abs(t.a) * tw + Math.abs(t.c) * th;
    const th2 = Math.abs(t.b) * tw + Math.abs(t.d) * th;
    ddx = t.a * ((tw2 / 2 - t.e) * s) + t.b * ((th2 / 2 - t.f) * s) - W0 / 2;
    ddy = t.c * ((tw2 / 2 - t.e) * s) + t.d * ((th2 / 2 - t.f) * s) - H0 / 2;
  } else {
    /* 棋盘: 图片 bbox 左上 = 锚点 + offset(格) */
    const Tx = (off[0] - t.e) * s - minX;
    const Ty = (off[1] - t.f) * s - minY;
    ddx = Math.abs(det) < 1e-9 ? 0 : (t.d * Tx - t.c * Ty) / det;
    ddy = Math.abs(det) < 1e-9 ? 0 : (t.a * Ty - t.b * Tx) / det;
  }
  if (!drawOriented._logged) drawOriented._logged = new Set();
  const dbgKey = (def && def.key) + '|' + pc + '|' + im.width + 'x' + im.height;
  if (!drawOriented._logged.has(dbgKey)) {
    drawOriented._logged.add(dbgKey);
    console.log('[drawOriented]', def ? (def.key || def.name) : '(无def)',
      '_gw=' + (def && def._gw), '图=' + im.width + 'x' + im.height,
      '→ ' + pw.toFixed(2) + 'x' + ph.toFixed(2) + ' 格');
  }
  ctx.save();
  ctx.transform(t.a, t.b, t.c, t.d, (c0 + t.e) * s, (r0 + t.f) * s);
  ctx.drawImage(im, 0, 0, im.width, im.height, ddx, ddy, W0, H0);
  ctx.restore();
}

/* 变换后图像包围盒(像素, 含归一化平移), 用于画布内居中 */
function orientBBox(def, rot, mirror, im, s) {
  const pc = ensureGw(def);
  const pw = Math.round(im.width / pc), ph = Math.round(im.height / pc);
  const t = orientXform(def, rot, mirror, pw, ph);
  const W0 = pw * s, H0 = ph * s;
  const cs = [[0, 0], [W0, 0], [0, H0], [W0, H0]]
    .map(([c, r]) => [t.a * c + t.c * r + t.e * s, t.b * c + t.d * r + t.f * s]);
  const bx = Math.min(...cs.map(p => p[0]));
  const by = Math.min(...cs.map(p => p[1]));
  return { t, pw, ph,
    bw: Math.max(...cs.map(p => p[0])) - bx,
    bh: Math.max(...cs.map(p => p[1])) - by };
}

class AObject {
  constructor(def) {
    this.key = def.key; this.name = def.name; this.base = def.cells;
    this._fitImg = !!def._fitImg;   // 图片自适应形状外接框(召唤/部署保留)
    this._gw = def._gw;             // 图片像素/格(grid_width)
    this.rot = 0; this.mirror = 0;
    this.r = null; this.c = null; this.placed = false;
    this.hits = new Set();
  }
  cellsAt(r, c) {
    return transformCells(this.base, this.rot, this.mirror)
      .map(([dr, dc]) => [r + dr, c + dc]);
  }
  cells() { return this.cellsAt(this.r, this.c); }
  sunk() { return this.cells().every(([r, c]) => this.hits.has(r + ',' + c)); }
  setOri(rot, mirror) {
    this.rot = ((rot % 4) + 4) % 4;
    this.mirror = mirror ? 1 : 0;
  }
}

/* 重叠合法性: 全部由模组声明式 rules.overlap 承担(mode_default.sameLayer
 * + 层 pick), 本文件不再内置任何物体对白名单 */

/* 击沉记录 -> 覆盖格集合(圈叉跳过, 改显物体图像) */
function _recCells(rec) {
  const def = OBJECTS.find(d => d.key === rec.key);
  if (!def || rec.r == null || rec.c == null) return [];
  return transformCells(def.cells, rec.rot || 0, rec.mirror || 0)
    .map(([dr, dc]) => (rec.r + dr) + ',' + (rec.c + dc));
}
function _sunkSkip(recs) {
  const s = new Set();
  for (const rec of recs) for (const k of _recCells(rec)) s.add(k);
  return s;
}

/* 击沉图像图层序: 底->顶由模组提供(Core.rules.vars.z, mode_default:
 * 树 < 火车 < 猴 < 海物) —— 未提供时按名字序稳定排序(不内置物体表) */
function _zOf(key) {
  const z = (window.Core && window.Core.rules && window.Core.rules.vars
    && window.Core.rules.vars.z) || null;
  return (z && z[key] != null) ? z[key] : 9;
}
function _sortSunk(recs) {
  return [...recs].sort((a, b) => (_zOf(a.key) - _zOf(b.key))
    || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/* ===== 分层模型(单一真源) =====
 * 树: 占上下两层, 仅树根须在陆。
 * 车: 与树有交集 -> 上层(不管平衡); 否则须平衡 -> 下层; 都不满足 -> 不合法。
 * 猴子: 与树或上层车有交集 -> 上层; 否则全陆 或 与下层车有交集 -> 下层; 否则不合法。
 * 海物: 与上层车有交集 -> 上层; 否则全海 或 与下层车有交集 -> 下层; 否则不合法。
 * 同层动物互不重叠(树/车不算动物, 可跨层支撑); 不同层可共格; 苍蝇不参与。 */
function computeLayers(objs, terrain) {
  const placed = (objs || []).filter(x => x && x.placed);
  const tree = placed.find(x => x.key === 'tree');
  const treeSet = tree ? new Set(tree.cells().map(p => p.join(','))) : null;
  const train = placed.find(x => x.key === 'train');
  let trainLayer = null, trainSet = null;
  if (train) {
    trainSet = new Set(train.cells().map(p => p.join(',')));
    if (treeSet && train.cells().some(p => treeSet.has(p.join(','))))
      trainLayer = 'upper';                       // 叠树车: 上层, 不管平衡
    else if (_trainBalanced(train.cells(), terrain)) trainLayer = 'lower';
    else return null;                             // 悬空车: 不合法
  }
  const layers = new Map();
  for (const o of placed) {
    if (o.key === 'tree') { layers.set(o, 'both'); continue; }
    if (o.key === 'train') { layers.set(o, trainLayer); continue; }
    const cells = o.cells();
    const hitTree = !!treeSet && cells.some(p => treeSet.has(p.join(',')));
    const hitUpTrain = trainLayer === 'upper'
      && cells.some(p => trainSet.has(p.join(',')));
    if (_landAnimal(o.key) ? (hitTree || hitUpTrain) : hitUpTrain) {
      layers.set(o, 'upper'); continue;
    }
    const pure = cells.every(([rr, cc]) =>
      _landAnimal(o.key) ? !!terrain[rr][cc] : !terrain[rr][cc]);
    const hitLoTrain = trainLayer === 'lower'
      && cells.some(p => trainSet.has(p.join(',')));
    if (pure || hitLoTrain) layers.set(o, 'lower');
    else return null;                             // 悬空动物: 不合法
  }
  return layers;
}
/* 同层动物重叠: 返回冲突格集合(只查动物, 树/车可跨层支撑) */
function layerConflictCells(objs, layers) {
  const bad = new Set();
  const byLayer = { lower: [], upper: [] };
  for (const o of (objs || [])) {
    if (!o || !o.placed || o.key === 'tree' || o.key === 'train') continue;
    const l = layers && layers.get(o);
    if (l === 'lower' || l === 'upper') byLayer[l].push(o);
  }
  for (const l of ['lower', 'upper']) {
    const arr = byLayer[l];
    for (let i = 0; i < arr.length; i++)
      for (let j = i + 1; j < arr.length; j++)
        for (const p of arr[i].cells())
          if (arr[j].cells().some(q => q[0] === p[0] && q[1] === p[1]))
            bad.add(p.join(','));
  }
  return bad;
}
/* 兼容封装: 单物体层查询(躲避/绘制 z-order/调试面板用) */
function objLayer(objs, o, terrain) {
  return Core.layerOf(objs, o, terrain);   // 走 Core(模组可覆盖/wrap)
}
/* 内置层查询(模组未覆盖时的兜底实现) */
function _builtinObjLayer(objs, o, terrain) {
  const layers = computeLayers(objs, terrain);
  const l = layers && layers.get(o);
  return l === 'upper' ? 'upper' : 'lower';
}

function canPlace(objs, obj, r, c, terrain) {
  return Core.canPlace(objs, obj, r, c, terrain);   // 走 Core(模组可覆盖/wrap)
}
/* 内置摆放判定(模组未覆盖时的兜底实现) */
function _builtinCanPlace(objs, obj, r, c, terrain) {
  const cells = obj.cellsAt(r, c);
  if (cells.some(([rr, cc]) => rr < 0 || rr >= A_BOARD
      || cc < 0 || cc >= A_BOARD)) return false;
  const or = obj.r, oc = obj.c, op = obj.placed;
  obj.r = r; obj.c = c; obj.placed = true;
  try {
    // 树: 根须在陆(树冠随意)
    if (obj.key === 'tree'
        && !_treeRootsAt(obj.base, obj.rot, obj.mirror, r, c)
          .every(([rr, cc]) => terrain[rr][cc])) return false;
    // 全盘层级判定(试放会改变已有物体层归属, 如树落下猴子上树);
    // 候选物体必须进入视图(validDeploy 回溯/外部调用时它还不在 objs 里)
    const view = objs.includes(obj) ? objs : objs.concat([obj]);
    const layers = computeLayers(view, terrain);
    if (!layers) return false;                    // 悬空车/动物: 不合法
    if (layerConflictCells(view, layers).size) return false;   // 同层动物重叠
    return true;
  } finally { obj.r = or; obj.c = oc; obj.placed = op; }
}

/* 树根 = 基准形状底行格(树干触地端), 经与 cellsAt 相同的变换映射;
 * 仅根部须在陆地, 树冠(其余)随意 —— 旋转/镜像后根部随真实朝向移动 */
function _treeRootsAt(base, rot, mirror, r, c) {
  const rotM = ([br, bc]) => (mirror ? [br, -bc] : [br, bc]);
  let pts = base.filter(([br]) => br === Math.max(...base.map(p => p[0])))
    .map(rotM);
  let all = base.map(rotM);
  for (let i = 0; i < rot; i++) {
    pts = pts.map(([rr, cc]) => [cc, -rr]);
    all = all.map(([rr, cc]) => [cc, -rr]);
  }
  const mR = Math.min(...all.map(p => p[0]));
  const mC = Math.min(...all.map(p => p[1]));
  return pts.map(([rr, cc]) => [r + rr - mR, c + cc - mC]);
}

/* 下层火车平衡(与服务器同规则): 车体 2x3, 沿长轴分三段(每段 2 格);
 * 任意两段各有至少一格在陆, 或中间段有陆 (车叠树时在上层, 不走此判定) */
function _trainBalanced(cells, terrain) {
  const rows = new Set(cells.map(p => p[0]));
  const cols = new Set(cells.map(p => p[1]));
  const axis = cols.size > rows.size ? 1 : 0;   // 横车按列分, 竖车按行分
  const segs = new Map();
  for (const p of cells) {
    const k = p[axis];
    if (!segs.has(k)) segs.set(k, []);
    segs.get(k).push(p);
  }
  const keys = [...segs.keys()].sort((a, b) => a - b);
  if (keys.length !== 3) return false;
  const segLand = i => segs.get(keys[i]).some(p => !!terrain[p[0]][p[1]]);
  const landN = [0, 1, 2].filter(segLand).length;
  return landN >= 2 || segLand(1);
}

/* 火车是否平衡(用于已放置火车的刷新/倾倒动画):
 * 车叠树 -> 上层恒平衡; 否则下层陆基判定 */
function trainBalanced(objs, obj, terrain) {
  const tree = objs.find(o => o.placed && o.key === 'tree' && o !== obj);
  if (tree) {
    const tSet = new Set(tree.cells().map(p => p.join(',')));
    if (obj.cells().some(p => tSet.has(p.join(',')))) return true;
  }
  return _trainBalanced(obj.cells(), terrain);
}

function largestBlock(t, want) {
  const seen = new Set(); let best = 0;
  for (let r = 0; r < A_BOARD; r++)
    for (let c = 0; c < A_BOARD; c++) {
      if (t[r][c] !== want || seen.has(r + ',' + c)) continue;
      let n = 0; const st = [[r, c]]; seen.add(r + ',' + c);
      while (st.length) {
        const [rr, cc] = st.pop(); n++;
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const r2 = rr + dr, c2 = cc + dc;
          if (r2 >= 0 && r2 < A_BOARD && c2 >= 0 && c2 < A_BOARD
              && t[r2][c2] === want && !seen.has(r2 + ',' + c2)) {
            seen.add(r2 + ',' + c2); st.push([r2, c2]);
          }
        }
      }
      best = Math.max(best, n);
    }
  return best;
}

function _canPlaceAll(terrain) {
  const objs = OBJECTS.map(d => new AObject(d));
  const go = i => {
    if (i >= objs.length) return true;
    const o = objs[i];
    const tries = [];
    for (let r = 0; r < A_BOARD; r++)
      for (let c = 0; c < A_BOARD; c++)
        for (let rot = 0; rot < 4; rot++)
          for (let mi = 0; mi < 2; mi++) tries.push([r, c, rot, mi]);
    for (let k = tries.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      [tries[k], tries[j]] = [tries[j], tries[k]];
    }
    for (const [r, c, rot, mi] of tries) {
      o.setOri(rot, mi);
      if (canPlace(objs, o, r, c, terrain)) {
        o.r = r; o.c = c; o.placed = true;
        if (go(i + 1)) return true;
        o.placed = false; o.r = o.c = null;
      }
    }
    return false;
  };
  return go(0);
}

function genTerrain() {
  return Core.genTerrain();   // 走 Core(模组可覆盖/wrap)
}
/* 内置地形生成(模组未覆盖时的兜底实现): 噪声陆海, 陆/海最大块达标 */
function _builtinGenTerrain() {
  for (let t = 0; t < 200; t++) {
    const TC = (typeof Core !== 'undefined'
      && Core.config && Core.config.terrain) || {};
    const G = TC.grid || 4, step = A_BOARD / (G - 1), g = [];
    for (let i = 0; i < G * G; i++) g.push(Math.random());
    const val = (r, c) => {
      const gi = r / step, gj = c / step;
      const i0 = Math.floor(gi), j0 = Math.floor(gj);
      const i1 = Math.min(G - 1, i0 + 1), j1 = Math.min(G - 1, j0 + 1);
      const fr = gi - i0, fc = gj - j0;
      return g[i0 * G + j0] * (1 - fr) * (1 - fc)
        + g[i1 * G + j0] * fr * (1 - fc)
        + g[i0 * G + j1] * (1 - fr) * fc
        + g[i1 * G + j1] * fr * fc;
    };
    const t2 = [];
    for (let r = 0; r < A_BOARD; r++) {
      t2.push([]);
      for (let c = 0; c < A_BOARD; c++) t2[r].push(val(r, c) >= 0.5);
    }
    if (largestBlock(t2, true) >= (TC.minLand || 20)
        && largestBlock(t2, false) >= (TC.minSea || 20)
        && _canPlaceAll(t2)) return t2;
  }
  return [...Array(A_BOARD)].map((_, r) =>
    [...Array(A_BOARD)].map((_, c) => c >= A_BOARD / 2));
}
/* ==================== 核心结束 ==================== */

/* ==================== 二、简单 AI ==================== */
class AI {
  constructor() { this.tried = new Set(); this.queue = []; }
  choose() {
    while (this.queue.length) {
      const [r, c] = this.queue.shift();
      if (!this.tried.has(r + ',' + c)) { this.tried.add(r + ',' + c); return [r, c]; }
    }
    const cand = [];
    for (let r = 0; r < A_BOARD; r++)
      for (let c = 0; c < A_BOARD; c++)
        if (!this.tried.has(r + ',' + c)) cand.push([r, c]);
    if (!cand.length) return null;
    const mv = cand[Math.floor(Math.random() * cand.length)];
    this.tried.add(mv[0] + ',' + mv[1]);
    return mv;
  }
  register(r, c, res, sunkCells) {
    if (res === 'sunk' && Array.isArray(sunkCells)) {
      // 只清队列; 不再把周围 3x3 标记为已试 —— 重叠(跨层)物体的未命中格
      // 若被跳过, 会出现"AI 无处可点但你还没输"的矛盾
      this.queue = [];
      return;
    }
    if (res !== 'miss')
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < A_BOARD && nc >= 0 && nc < A_BOARD
            && !this.tried.has(nr + ',' + nc)) this.queue.push([nr, nc]);
      }
  }
}

/* ==================== 三、图像素材 ==================== */
/* 陆生动物判定: 由模组提供(Core.rules.vars.land, mode_default: ['monkey']);
 * 未提供时按海物处理(默认非陆生) —— 本文件不内置任何物体名表 */
function _landAnimal(key) {
  const v = (window.Core && window.Core.rules && window.Core.rules.vars
    && window.Core.rules.vars.land) || null;
  return !!v && v.includes(key);
}

const IMG = {};   // 图像表: loadImgs 从各模组 img/ 目录填充(本文件无内置 base64)
/* 内嵌 base64(构建时由 _embed_imgs.js 注入): 服务器 img/ 请求失败时的兜底 */
/* 内嵌 base64 图像表已删除: 图片全部从各模组 img/ 目录加载 */

function loadImgs(cb) {
  let left = OBJECTS.length + 1;   // 苍蝇图独立加载
  const failed = [];
  const done = () => {
    if (failed.length && typeof window !== 'undefined'
        && window.game && window.game.setStatus)
      window.game.setStatus('提示: 物体图片加载失败('
        + failed.join('/') + ')，已用色块代替。');
    cb();
  };
  const finish = () => { if (--left === 0) done(); };
  /* 多候选路径: 显式 img(模组) → 相对页 → 域名根。
   * 有显式 img 的不再追加 img/名字 fallback(消除无谓 404);
   * 无显式的(标准内置物体)只试原名与根路径两条, 去掉编码/./ 重复噪音 */
  const paths = d => d.img ? [d.img]
    : ['img/' + d.name + '.png', '/img/' + d.name + '.png'];
  /* 图片直接用 <img> 取对应路径(不走 fetch): file:// 双击与 HTTP
   * 同一条路径, 无 CORS 问题, 也不产生多余的失败请求 */
  const tryImg = (d, ps, i) => {
    if (i >= ps.length) {
      if (!d._silent) failed.push(d.name);
      finish();
      return;
    }
    const im = new Image();
    IMG[d.key] = im;   // 先入表(防同步 onload 竞态)
    im.onload = () => {
      if (!im.naturalWidth) { tryImg(d, ps, i + 1); return; }
      /* 载入即预缩放: grid_width 像素/格 → CELL 像素/格(不等到放置时) */
      const gw = d._gw || 45;
      if (Math.abs(gw - CELL) > 0.01) {
        const cv = document.createElement('canvas');
        cv.width = Math.round(im.width * CELL / gw);
        cv.height = Math.round(im.height * CELL / gw);
        cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
        cv._pre = true;   // 标记已预缩放(每格=CELL)
        /* canvas 没有 complete/naturalWidth —— 补上, 否则所有
         * im.complete && im.naturalWidth 守卫失效 → 落回色块分支 */
        cv.complete = true;
        cv.naturalWidth = cv.width;
        cv.naturalHeight = cv.height;
        IMG[d.key] = cv;
      }
      finish();
    };
    im.onerror = () => tryImg(d, ps, i + 1);
    im.src = ps[i];
  };
  for (const d of OBJECTS) tryImg(d, paths(d), 0);
  /* dock_img: 物体坞专用图(可选) —— 载入到 IMG[key::dock],
   * 失败静默回退主图; 不做密度预缩放(坞里按自然尺寸 × dock_rate) */
  for (const d of OBJECTS) {
    if (!d.dock_img) continue;
    left++;
    tryImg({ key: d.key + '::dock', name: d.dock_img, img: d.dock_img,
      _gw: CELL, _silent: true }, paths({ img: d.dock_img,
      name: d.dock_img }), 0);
  }
  /* killed_img: 击沉显示图(可选) —— 载入到 IMG[key::killed], 失败静默
   * 回退主图; 与主图同密度(grid_width)预缩放, 走同一棋盘绘制管线 */
  for (const d of OBJECTS) {
    if (!d.killed_img) continue;
    left++;
    tryImg({ key: d.key + '::killed', name: d.killed_img,
      img: d.killed_img, _gw: d._gw || 45, _silent: true },
      [d.killed_img], 0);
  }
  /* 苍蝇图: 属于 fly_mod 模组, 仅在 fly_mod 已装配时从其 img/ 加载
   * (与 M.imgBase 同规则: modBase + 目录名 + img/) */
  const flyD = { key: 'fly', name: '苍蝇' };
  if (window.MODS_REG && window.MODS_REG['fly_mod']) {
    tryImg(flyD, [
      ModEngine.modBase('fly_mod') + 'fly_mod/img/苍蝇.png',
      'mods/fly_mod/img/苍蝇.png',
      '../mods/fly_mod/img/苍蝇.png',
      '/animals/mods/fly_mod/img/苍蝇.png',
    ], 0);
  } else {
    finish();   // 未启用苍蝇机制: 不发任何请求
  }
}

/* 击沉格子反推物体(类型+朝向) */
function inferObject(cells) {
  const r0 = Math.min(...cells.map(p => p[0]));
  const c0 = Math.min(...cells.map(p => p[1]));
  const norm = cells.map(([r, c]) => [r - r0, c - c0])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const d of OBJECTS)
    for (let rot = 0; rot < 4; rot++)
      for (let mi = 0; mi < 2; mi++) {
        const t = transformCells(d.cells, rot, mi);
        if (JSON.stringify(t) === JSON.stringify(norm)) {
          const o = new AObject(d); o.setOri(rot, mi); return o;
        }
      }
  return null;
}

/* ==================== 四、游戏主类 ==================== */
const $ = id => document.getElementById(id);

class Game {
  constructor() {
    this.mode = null; this.phase = 'menu';
    this.myObjs = []; this.enemyObjs = null;
    this.terrain = null;
    this.myMoves = {}; this.enemyMoves = {}; this.otherMoves = {};
    this._sunkByTarget = {}; this.reveals = {}; this._revealSent = false;
    this.dragging = null; this.ghost = null;
    this.myTurn = false; this.busy = false;
    this.ai = null; this.aiJob = null;
    this.sess = null; this.tp = null; this.hb = null;
    this.uid = null;
    this._bindUI();
  }

  /* ---------- UI 绑定(防御式: 元素缺失不崩, 收集并提示) ---------- */
  _bindUI() {
    const miss = [];
    const bind = (id, fn) => {
      const el = $(id);
      if (el) el.onclick = fn; else miss.push(id);
    };
    bind('btnJoin', () => this.joinNet(false));
    bind('btnLanJoin', () => this.joinNet(true));
    bind('btnAi', () => this.startAI(_modsFlyEnabled()));   // 苍蝇由模组启用
    bind('btnRand', () => this._randomDeploy());
    bind('btnMods', () => this._openMods());   // 模组管理器
    // 线下轮战(热座): 2-16 人一屏轮流部署/操作
    bind('btnHs', () => this.startHotseat(
      parseInt(($('hsCount') || {}).value, 10) || 2));
    bind('btnPlayer', () => {
      const d = $('roleDlg'); if (d) d.classList.add('hidden');
      if (this.sess.phase === 'battle') {   // 对局中只允许观战
        this.sess.chooseRole('spec');
        this.setStatus('对局进行中, 已自动进入观战');
        return;
      }
      this.sess.chooseRole('player');
      // 点击参战后: 房里已有人参战 -> 听最早参战者的地图(拉取);
      // 我是第一个参战的 -> 立即确定自己的海图并广播
      if (this.mode === 'net' && this.tp && this.tp.kind !== 'ws') {
        const otherP = this.sess ? [...this.sess.members.values()]
          .filter(m => m.role === 'player' && m.uid !== this.sess.myUid) : [];
        if (otherP.length) this.sess.sendLimited({ t: 'sync_req' });
        else {
          this._tmDecided = true; this._terrainMine = true;
          if (this.terrain) this._publishTerrain(null);
        }
      }
    });
    bind('btnSpec', () => { const d = $('roleDlg'); if (d) d.classList.add('hidden'); this.sess.chooseRole('spec'); });
    bind('confirmBtn', () => {
      if (this.mode === 'hs') this._hsConfirm(); else this.confirmDeploy();
    });
    bind('exitBtn', () => this._exitGame());
    bind('revealBtn', () => this._revealAnswer());
    this.mineC = $('mineC');
    if (this.mineC) this.mctx = this.mineC.getContext('2d');
    else miss.push('mineC');
    if (miss.length)
      console.error('[animals] 页面缺少元素: ' + miss.join(', ')
        + ' —— index.html 版本可能过期, 请 Ctrl+F5 强刷');
    this._buildDock();
    this._pointer();
    window.addEventListener('keydown', e => {
      if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); this._rotateSel(1); }
      if (e.key === 'q' || e.key === 'Q') this._mirrorSel();
      if (e.key === 'Escape') {
        if (this.phase === 'deploy' && this.dragging) this._cancelDrag();
        else if (this.mode) this._exitGame();   // Esc=退出对战
      }
      // R=随机摆放 / Enter=确认部署(仅部署阶段; 输入框中不触发)
      const tag = e.target && e.target.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
        if (e.key === 'p' || e.key === 'P') this._toggleDebug();
        if ((e.key === 'r' || e.key === 'R') && this.phase === 'deploy')
          this._randomDeploy();
        if (e.key === 'Enter' && this.phase === 'deploy') {
          if (this.mode === 'hs') this._hsConfirm(); else this.confirmDeploy();
        }
      }
    });
    window.addEventListener('resize', () => { this._layoutGrid(); this.drawAll(); });
  }

  /* ---------- 调试模式(P 键开关): 显示每物体层/位置/旋转镜像/占格 ---------- */
  _toggleDebug() {
    if (!['deploy', 'battle', 'over'].includes(this.phase)) return;
    this._debugOn = !this._debugOn;
    if (this._debugOn) {
      let p = $('dbgPanel');
      if (!p) {
        p = document.createElement('div');
        p.id = 'dbgPanel';
        p.style.cssText = 'position:fixed;right:8px;top:8px;z-index:500;'
          + 'background:rgba(20,24,30,.92);color:#d8f0d8;'
          + 'font:12px/1.5 Consolas,monospace;padding:8px 10px;'
          + 'border-radius:6px;max-height:70vh;overflow:auto;'
          + 'box-shadow:0 2px 8px rgba(0,0,0,.4);';
        const btn = document.createElement('button');
        btn.textContent = '复制全部';
        btn.style.cssText = 'margin-bottom:6px;font-size:12px;';
        btn.onclick = () => {
          const txt = p.querySelector('pre').textContent;
          const done = () => { btn.textContent = '已复制';
            setTimeout(() => { btn.textContent = '复制全部'; }, 900); };
          if (navigator.clipboard && navigator.clipboard.writeText)
            navigator.clipboard.writeText(txt).then(done, done);
          else {
            const ta = document.createElement('textarea');
            ta.value = txt; document.body.appendChild(ta); ta.select();
            try { document.execCommand('copy'); } catch (e) {}
            ta.remove(); done();
          }
        };
        const pre = document.createElement('pre');
        pre.style.margin = '0';
        p.appendChild(btn); p.appendChild(pre);
        document.body.appendChild(p);
      }
      p.style.display = 'block';
      this._debugRender();
    } else if ($('dbgPanel')) $('dbgPanel').style.display = 'none';
  }
  _debugRender() {
    const p = $('dbgPanel');
    if (!p || !this._debugOn) return;
    const L = k => (k === 'lower' ? '下' : '上');
    const lines = [];
    const dump = (title, objs, terrain) => {
      lines.push('== ' + title + ' ==');
      for (const o of (objs || [])) {
        if (!o || !o.placed) continue;
        const lay = terrain ? objLayer(objs, o, terrain) : '?';
        lines.push(o.key + ' 层:' + (typeof lay === 'string' ? L(lay) : lay)
          + ' 位置:(' + o.r + ',' + o.c + ') 旋转:' + (o.rot | 0)
          + ' 镜像:' + (o.mirror ? '有' : '无')
          + ' 占格:' + o.cells().map(q => '(' + q[0] + ',' + q[1] + ')').join(''));
      }
    };
    dump('我方海图', this.myObjs, this.terrain);
    if (this.flyOn && this.myFly)
      lines.push('我方苍蝇 (' + this.myFly.r + ',' + this.myFly.c + ') 1×1');
    if (this.mode === 'ai' && Array.isArray(this.enemyObjs)) {
      dump('AI 海图', this.enemyObjs, this.terrain);
      if (this.flyOn && this.aiFly)
        lines.push('AI 苍蝇 (' + this.aiFly.r + ',' + this.aiFly.c + ') 1×1');
    }
    const txt = lines.join('\n');
    const pre = p.querySelector('pre');
    if (pre.textContent !== txt) pre.textContent = txt;   // 变化才重写(省 CPU)
    this._debugBoxes();
  }

  /* P 调试: 给已渲染图片描红框, 控制台输出图片矩形(画布内)、
   * 形状中心/图片中心(核对: 图片中心 = 形状中心 + offset)与
   * 海图原点(0,0 格左上角)的页面坐标 */
  _debugBoxes() {
    const cv = this.mineC;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const rect = cv.getBoundingClientRect();
    const lines = [];
    for (const o of (this.myObjs || [])) {
      if (!o || !o.placed) continue;
      const def = OBJECTS.find(d => d.key === o.key);
      const im = IMG[o.key];
      if (!def || !im || !im.complete || !im.naturalWidth) continue;
      const pc = im._pre ? CELL : ensureGw(def);
      const pw = im.width / pc, ph = im.height / pc;
      const t = orientXform(def, o.rot, o.mirror, pw, ph);
      const cs = Array.isArray(def.cells) ? def.cells : def.base;
      const bw = (Math.max(...cs.map(c => c[1])) + 1) * CELL;
      const bh = (Math.max(...cs.map(c => c[0])) + 1) * CELL;
      const off = (def.offset || def._off) || [0, 0];
      const W0 = pw * CELL, H0 = ph * CELL;
      let minX = Infinity, minY = Infinity;
      for (const [cx, cy] of [[0, 0], [W0, 0], [0, H0], [W0, H0]]) {
        minX = Math.min(minX, t.a * cx + t.c * cy);
        minY = Math.min(minY, t.b * cx + t.d * cy);
      }
      const det = t.a * t.d - t.b * t.c;
      const Tx = (off[0] - t.e) * CELL - minX;
      const Ty = (off[1] - t.f) * CELL - minY;
      const ddx = Math.abs(det) < 1e-9 ? 0 : (t.d * Tx - t.c * Ty) / det;
      const ddy = Math.abs(det) < 1e-9 ? 0 : (t.a * Ty - t.b * Tx) / det;
      const corner = ([c, r]) => [t.a * c + t.c * r + t.e * CELL + o.c * CELL,
        t.b * c + t.d * r + t.f * CELL + o.r * CELL];
      const ps = [[ddx, ddy], [ddx + W0, ddy],
        [ddx, ddy + H0], [ddx + W0, ddy + H0]].map(corner);
      const X = Math.min(...ps.map(p => p[0]));
      const Y = Math.min(...ps.map(p => p[1]));
      const W = Math.max(...ps.map(p => p[0])) - X;
      const H = Math.max(...ps.map(p => p[1])) - Y;
      ctx.strokeStyle = 'red';
      ctx.lineWidth = 2;
      ctx.strokeRect(X, Y, W, H);
      const scx = o.c * CELL + bw / 2, scy = o.r * CELL + bh / 2;
      lines.push(o.key + ' 图像矩形: 画布内 (' + Math.round(X) + ','
        + Math.round(Y) + ') 尺寸 ' + Math.round(W) + 'x' + Math.round(H)
        + ' | 形状中心 (' + Math.round(scx) + ',' + Math.round(scy)
        + ') 图片中心 (' + Math.round(X + W / 2) + ',' + Math.round(Y + H / 2)
        + ') offset (' + (off[0] || 0) + ',' + (off[1] || 0) + ')'
        + ' | 海图原点(0,0格左上) 页面坐标: ('
        + Math.round(rect.left) + ',' + Math.round(rect.top) + ')');
    }
    const sig = lines.join('|');
    if (sig !== this._dbgBoxSig) {
      this._dbgBoxSig = sig;
      if (lines.length) console.log('[P调试] ' + lines.join('\n[P调试] '));
    }
  }

  /* ---------- 模组管理器: 图标/名称/详情 + 勾选启用 ---------- */
  /* ---------- 模组管理器: 整页 UI(引擎内置) ---------- */
  _openMods() { ModEngine.managerUI(_modsHotApply); }

  /* ---------- 物体坞(真拖拽: pointerdown 抓取 + 指针捕获) ---------- */
  _buildDock() {
    const wrap = $('dockWrap');
    this._dockIcons = [];
    if (!wrap) return;
    // 只清旧 dock 画布; dockWrap 内的 rotZone/mirZone/confirmBtn 是静态结构必须保留
    for (const c of [...wrap.querySelectorAll('canvas')]) c.remove();
    for (const d of OBJECTS) {
      const cv = document.createElement('canvas');
      cv.width = 3 * 26; cv.height = 3 * 26;   // 3x3: 旋转后 3 格高不裁切
      cv.title = d.name + '（按住拖到地图放置）';
      cv.style.touchAction = 'none';
      cv.addEventListener('pointerdown', e => {
        e.preventDefault();
        // 先挂监听再抓取: _grab 内部 drawAll 抛异常也不至于失去拖拽
        cv.setPointerCapture(e.pointerId);
        cv.addEventListener('pointermove', this._onDockMove);
        cv.addEventListener('pointerup', this._onDockUp);
        cv.addEventListener('pointercancel', this._onDockUp);
        this._grab(d.key);
      });
      const rz = $('rotZone');
      if (rz) wrap.insertBefore(cv, rz); else wrap.appendChild(cv);
      this._dockIcons.push(cv);
    }
  }

  _grab(key) {
    if (this.phase !== 'deploy') return;
    const o = this.myObjs.find(x => x.key === key);
    if (!o) return;
    /* 已摆放的再拖出: 旧摆放立即消失(防同时出现俩) */
    if (o.placed) {
      o.placed = false; o.r = null; o.c = null;
      this._drawDock();
    }
    this.dragging = { obj: o };
    this.ghost = null;
    this._dragFrom = null;            // 从坞里拿: 无原位
    this._makeGhost(o);
    this.setStatus('已抓取 ' + o.name + '：按住拖到地图，松开放置');
    this.drawAll();
  }

  /* 拖拽幽灵缩略图: fixed 定位跟随指针, 显示物体当前朝向 */
  _makeGhost(o) {
    this._removeGhost();
    const cells = transformCells(o.base, o.rot, o.mirror);
    const th = Math.max(...cells.map(p => p[0])) + 1;
    const tw = Math.max(...cells.map(p => p[1])) + 1;
    const def = OBJECTS.find(d => d.key === o.key);
    const im = IMG[o.key];
    /* 画布覆盖 shape 与图片(按密度折算的占格)的较大者, 不截断 */
    const gw = ensureGw(def);
    const iw = im && im.complete && im.naturalWidth ? im.width / gw : 0;
    const ih = im && im.complete && im.naturalWidth ? im.height / gw : 0;
    const S = Math.ceil(Math.max(3, tw, th, iw, ih) + 2) * CELL;
    const div = document.createElement('canvas');
    div.width = S; div.height = S;
    div.id = 'dragGhost';
    div.style.cssText = 'position:fixed;z-index:99;pointer-events:none;'
      + 'opacity:0.85;transform:translate(-50%,-50%);left:-999px;top:-999px;';
    const g = div.getContext('2d');
    if (im && im.complete && im.naturalWidth) {
      // 形状外接框居中(其中心=画布中心=指针); 图片按密度居中于形状中心
      const ox = S / 2 - tw * CELL / 2, oy = S / 2 - th * CELL / 2;
      g.save();
      g.translate(ox, oy);
      drawOriented(g, def, o.rot, o.mirror, im, CELL, 0, 0, true);
      g.restore();
    } else {
      const ox = S / 2 - tw * CELL / 2, oy = S / 2 - th * CELL / 2;
      g.fillStyle = '#b07a3f';
      for (const [dr, dc] of cells)
        g.fillRect(ox + dc * CELL, oy + dr * CELL, CELL - 2, CELL - 2);
      /* 无图单位: 名字首字示意 */
      g.fillStyle = '#fff';
      g.font = 'bold ' + Math.round(CELL * 0.6) + 'px sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText((def.name || def.key || '?').charAt(0), S / 2, S / 2);
      g.textAlign = 'start'; g.textBaseline = 'alphabetic';
    }
    document.body.appendChild(div);
    this._ghostEl = div;
  }
  _moveGhost(x, y) {
    if (this._ghostEl) {
      this._ghostEl.style.left = x + 'px';
      this._ghostEl.style.top = y + 'px';
    }
  }
  _removeGhost() {
    if (this._ghostEl) { this._ghostEl.remove(); this._ghostEl = null; }
  }

  _onDockMove = (e) => {
    if (!this.dragging) return;
    this._moveGhost(e.clientX, e.clientY);
    this._zoneHover(e.clientX, e.clientY);
    if (!this.mineC) return;
    const r = this._cellAt(this.mineC, e);
    if (r) {
      const [rr, cc] = r;
      const o = this.dragging.obj;
      this.ghost = { r: rr, c: cc,
        valid: canPlace(this.myObjs, o, rr, cc, this.terrain) };
    } else this.ghost = null;
    this.drawMine();
  }

  /* 拖拽经过旋转/镜像区: 进入时触发一次(去重) */
  _zoneHover(x, y) {
    const hit = id => {
      const el = $(id);
      if (!el) return false;
      const rc = el.getBoundingClientRect();
      return x >= rc.left && x < rc.right && y >= rc.top && y < rc.bottom;
    };
    const zone = hit('rotZone') ? 'rot' : hit('mirZone') ? 'mir' : null;
    if (zone && zone !== this._lastZone) {
      if (zone === 'rot') this._rotateSel(1); else this._mirrorSel();
      this._makeGhost(this.dragging.obj);   // 幽灵同步新朝向
    }
    this._lastZone = zone;
  }

  _onDockUp = (e) => {
    const cv = e.currentTarget;
    if (cv.releasePointerCapture && e.pointerId != null)
      try { cv.releasePointerCapture(e.pointerId); } catch (x) {}
    cv.removeEventListener('pointermove', this._onDockMove);
    cv.removeEventListener('pointerup', this._onDockUp);
    cv.removeEventListener('pointercancel', this._onDockUp);
    this._unhookFree();
    if (!this.dragging) return;
    // 松开即放: 在板上且合法 -> 放置; 否则弹回原位(或丢弃抓取)
    if (this.ghost && this.ghost.valid) {
      this._placeAt(this.ghost.r, this.ghost.c);
      return;
    }
    const o = this.dragging.obj;
    if (this.ghost && !this.ghost.valid)
      this.setStatus('此处不能摆放，' + o.name + ' 已弹回');
    if (this._dragFrom) {           // 从板上拿起的: 弹回原位
      o.r = this._dragFrom.r; o.c = this._dragFrom.c;
      o.placed = true;
      this._refreshLegality();      // 弹回后全盘复检
      this.setStatus(o.name + ' 不能放在那里，已弹回原位');
    }
    this._dragFrom = null;
    this.dragging = null; this.ghost = null;
    this._removeGhost();
    this.drawAll();
  }

  /* 兼容空实现: 粘性抓取已移除, 保留调用点安全 */
  _unhookFree() {}

  /* 事件坐标换算到棋盘格子; 不在板上返回 null */
  _cellAt(cv, e) {
    const rect = cv.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX >= rect.right
        || e.clientY < rect.top || e.clientY >= rect.bottom) return null;
    const scale = cv.width / rect.width;
    const c = Math.floor((e.clientX - rect.left) * scale / CELL);
    const r = Math.floor((e.clientY - rect.top) * scale / CELL);
    if (r < 0 || r >= A_BOARD || c < 0 || c >= A_BOARD) return null;
    return [r, c];
  }

  _rotateSel(dir) {
    const o = this._sel();
    if (!o) return;
    o.setOri(o.rot + dir, o.mirror);
    if (this.dragging) this._makeGhost(o);   // 幽灵同步新朝向
    this.drawAll();                          // 缩略图同步刷新
  }
  _mirrorSel() {
    const o = this._sel();
    if (!o) return;
    o.setOri(o.rot, o.mirror ? 0 : 1);
    if (this.dragging) this._makeGhost(o);
    this.drawAll();
  }
  _sel() {
    if (this.dragging) return this.dragging.obj;
    return this.myObjs.find(o => !o.placed) || null;
  }

  /* ---------- 会话 ---------- */
  setStatus(msg) {
    $('status').textContent = msg;
    clearTimeout(this._stTO);
    this._stTO = setTimeout(() => {
      if ($('status').textContent === msg) $('status').textContent = '';
    }, 6000);
  }

  joinNet(lan) {
    const name = ($('inName').value || '').trim() || '玩家';
    const room = ($('inRoom').value || '').trim();
    if (!room) { this.setStatus('请输入房间号'); return; }
    if (lan) window.HB.setLanMode(true);
    this.uid = 'u' + Math.random().toString(36).slice(2, 10);
    this.mode = 'net';
    this._specSynced = false;
    // 苍蝇: 服务器模式以服务器下发为准; P2P/Mesh 无服务器,
    // 任一加入者勾选即全房开启(各端就近收敛)
    this.flyOn = _modsFlyEnabled();   // 苍蝇由模组启用(fly_mod)
    // 连接期间禁用大厅按钮(防连点/重复建房)
    this._lobbyBtns = ['btnJoin', 'btnLanJoin', 'btnAi', 'btnHs']
      .map(id => $(id)).filter(Boolean);
    for (const b of this._lobbyBtns) b.disabled = true;
    this.setStatus('连接中…');
    const sess = new HB.NetSession(this.uid, name,
      m => { if (this.tp) this.tp.publish(m); },   // 发送槽: 经传输发布(挂传输前不外发)
      () => this._onState(),
      m => { if (typeof m === 'string') this.setStatus(m); });   // onMsg: 会话提示串
    Promise.resolve(HB.createTransport(room,
      m => this._onNet(m),
      s => this.setStatus(String(s || '')),
      () => {})).then(tp => {
        this.tp = tp; this.sess = sess;
        // 苍蝇选项: 大厅勾选; P2P 下只有第一参战者(传输主机)的决定生效,
        // 服务器模式以服务器下发为准
        sess.flyOn = _modsFlyEnabled();   // 苍蝇由模组启用(fly_mod)
        if (this.tp && this.tp.kind === 'p2p' && !this.tp.isHost)
          this.flyOn = false;
        sess.modsList = (MODS.list || []).slice();   // 模组哈希同步(苍蝇同款)
        sess.modsHash = MODS.hash || '';
        sess.setTransport(tp);
        this.hb = new HB.Heartbeat(() => sess, () => this.tp);
        this.hb.start();
        // 与旧版一致: 连接建立后立即广播 join, 尽快让主机回全量花名册
        this.sess.requestJoin();
        if (this.sess.myRole === 'undecided') this._chooseRolePrompt();
        // roster 自愈: 阶梯重发 join, 直到花名册出现他人
        for (const delay of [500, 1500, 3000, 5000]) {
          setTimeout(() => {
            if (this.sess && this.sess.members.size <= 1)
              this.sess.requestJoin();
          }, delay);
        }
        // 服务器版断线重连: WS 恢复后自动重新加入(重发 join/role 同步状态)
        this.tp.onReconnect = () => {
          this.sess.requestJoin();
          if (this.sess.myRole === 'player' || this.sess.myRole === 'spec')
            this.sess.chooseRole(this.sess.myRole);
        };
        this._enterDeploy(name, room);
      }).catch(e => {
        this.sess = null; this.tp = null;
        this.setStatus('连接失败: ' + (e.message || e));
      });
  }

  _enterDeploy(name, room) {
    const _txt = (id, s) => { const el = $(id); if (el) el.textContent = s; };
    this.phase = 'deploy';
    clearTimeout(this._stateTimer); this._stateTick();   // 3s 状态自愈刷新
    this.terrain = genTerrain();
    // 海图统一: 先等花名册收敛(确认房里没有别人)再定发放者——
    // 防止双方都自认最早、各发各图; 等待期间收到他人海图即采用并弃权。
    // 决定规则: P2P/Mesh=传输主机(第一参战者); WS=welcome.maker; 中继=旧规则
    this._terrainMine = false;
    this._tmDecided = false;
    clearTimeout(this._tmJob);
    this._tmJob = setTimeout(() => {
      if (this.mode !== 'net' || this.phase !== 'deploy'
          || this._tmDecided) return;
      // 还没决定参战: 不自建地图(有人参战就听别人的, 点参战时再拉取)
      if (!this.sess || this.sess.myRole !== 'player') return;
      const ms = [...this.sess.members.values()];
      const firstP = ms.find(m => m.role === 'player');   // 花名册序=进房序
      if (firstP && firstP.uid !== this.sess.myUid) {
        // 我不是最早参战者: 听最早者的地图(拉取), 不自建
        this.sess.sendLimited({ t: 'sync_req' });
        return;
      }
      this._terrainMine = !!(this.tp && this.tp.isHost)
        || !(this.tp && this.tp.kind === 'ws')
          && !!(this.sess && this.sess.members.size <= 1);
      if (this._terrainMine && this.terrain) this._publishTerrain(null);
    }, 2500);
    this.myObjs = OBJECTS.map(d => new AObject(d));
    this.myMoves = {}; this.enemyMoves = {}; this.otherMoves = {};
    this._sunkByTarget = {}; this.reveals = {}; this._revealSent = false;
    this.myTurn = false; this.busy = false;
    this._show('lobby', false); this._show('game', true);
    this._show('shipbar', true); this._show('exitBtn', true);
    const cb = $('confirmBtn'); if (cb) cb.disabled = false;
    this._txt('mineTitle', '我的地图(部署/对方攻击记录)');
    this._txt('roomNo', '房间 ' + room);
    this.setStatus('部署物体：从下方点击抓取拖到地图，空格旋转，M 镜像');
    this._refreshPlayers();
    this.drawAll();
  }

  startAI(flyOn) {
    this.mode = 'ai'; this.phase = 'deploy';
    this.terrain = genTerrain();
    // 苍蝇选项(AI 单机由玩家在大厅勾选): 双方各一只, 开局随机位置
    this.flyOn = !!flyOn;
    this.myFly = this.flyOn ? this._flySpawn() : null;
    this.aiFly = this.flyOn ? this._flySpawn() : null;
    // AI 枚举记忆: 已击沉物体类型/格(来自结果回执的合法信息)
    this._aiSunkKeys = []; this._aiSunkCells = [];
    this.myObjs = OBJECTS.map(d => new AObject(d));
    this.myMoves = {}; this.enemyMoves = {}; this._sunkByTarget = {};
    this.myTurn = false; this.busy = false;
    this._show('lobby', false); this._show('game', true);
    this._show('shipbar', true); this._show('exitBtn', true);
    this._show('revealBtn', true);   // AI 对战: 可直接结束看答案
    const cb = $('confirmBtn'); if (cb) cb.disabled = false;
    this._txt('mineTitle', '我的地图(部署/对方攻击记录)');
    this._txt('roomNo', '');
    this._txt('names', '');
    this.setStatus('部署物体：从下方点击抓取拖到地图，空格旋转，M 镜像');
    this._refreshPlayers();
    this.drawAll();
  }

  /* 防御式视图/文本工具: 元素缺失时静默跳过 */
  _show(id, on) {
    const el = $(id);
    if (el) el.classList.toggle('hidden', !on);
  }
  _txt(id, txt) {
    const el = $(id);
    if (el) el.textContent = txt;
  }

  /* 部署提交统一校验(按钮/Enter/热座同路): 全部摆好且合法才允许提交。
   * 非法者先收回, 再看是否仍有未摆物体 —— 有则提示并拒绝提交(返回 false)。 */
  _deployCheck() {
    this._refreshLegality();   // 全量检测合法性, 非法者收回
    if (this.myObjs.every(o => o.placed)) return true;
    const left = this.myObjs.filter(o => !o.placed);
    this.setStatus('还有 ' + left.length + ' 个物体未部署('
      + left.map(o => o.name).join('、')
      + ')，或位置不合法被收回 —— 不能确认部署');
    return false;
  }

  confirmDeploy() {
    if (this.phase !== 'deploy') return;
    if (this._rolePending) {   // 房间状态确认(加载中)期间禁止提交部署
      this.setStatus('正在确认房间状态，请稍候…');
      return;
    }
    if (!this._deployCheck()) return;   // 未摆好/不合法: 不提交(Enter 同样拦截)
    this.phase = 'battle';
    $('shipbar').classList.add('hidden');
    try { _modsBarRender(); } catch (e) {}   // 图标条随模式换位
    if (this.mode === 'net') {
      this.sess.markDeployed();
      this.sess.sendLimited({ t: 'deploy',
        ships: this.myObjs.map((o, i) => [i, o.r, o.c, o.rot + o.mirror * 4]),
        terrain: this.terrain });
    } else {
      for (let t = 0; t < 500; t++) {
        const objs = OBJECTS.map(d => new AObject(d));
        if (this._aiPlace(objs)) { this.enemyObjs = objs; break; }
      }
      this.ai = new AI();
      this.myTurn = true;
      this._aiPrecompute();
      $('playersWrap').classList.remove('hidden');
      this._battleFlash();   // 开战 emoji 闪现淡出
    this.setStatus('部署完成：点击右侧 AI 地图开火');
    }
    this._refreshPlayers();
    this.drawAll();
  }

  /* 部署阶段: 一键随机摆放(仅客户端, 不提交; 可继续手动调整) */
  _randomDeploy() {
    if (this.phase !== 'deploy') return;
    for (let t = 0; t < 300; t++) {
      const trial = OBJECTS.map(d => new AObject(d));
      const go = i => {
        if (i >= trial.length) return true;
        const o = trial[i];
        const tries = [];
        for (let r = 0; r < A_BOARD; r++)
          for (let c = 0; c < A_BOARD; c++)
            for (let rot = 0; rot < 4; rot++)
              for (let mi = 0; mi < 2; mi++) tries.push([r, c, rot, mi]);
        for (let k = tries.length - 1; k > 0; k--) {
          const j = Math.floor(Math.random() * (k + 1));
          [tries[k], tries[j]] = [tries[j], tries[k]];
        }
        for (const [r, c, rot, mi] of tries) {
          o.setOri(rot, mi);
          if (canPlace(trial, o, r, c, this.terrain)) {
            o.r = r; o.c = c; o.placed = true;
            if (go(i + 1)) return true;
            o.placed = false; o.r = o.c = null;
          }
        }
        return false;
      };
      if (go(0)) {   // 整盘回溯成功才应用 -> 保证合法
        for (const tr of trial) {
          const o = this.myObjs.find(x => x.key === tr.key);
          o.setOri(tr.rot, tr.mirror);
          o.r = tr.r; o.c = tr.c; o.placed = true;
        }
        this.dragging = null; this.ghost = null;
        this._removeGhost();
        this._refreshLegality();
        const cb = $('confirmBtn');
        if (cb) cb.disabled = this.myObjs.some(x => !x.placed);
        this.drawAll();
        this.setStatus('已随机摆放(未提交, 可继续手动调整)');
        return;
      }
    }
    this.setStatus('随机摆放失败, 请手动摆放');
  }

  _aiPlace(objs) {
    for (const o of objs) {
      let done = false;
      for (let t = 0; t < 200 && !done; t++) {
        o.setOri(Math.floor(Math.random() * 4), Math.random() < 0.5 ? 1 : 0);
        const r = Math.floor(Math.random() * A_BOARD);
        const c = Math.floor(Math.random() * A_BOARD);
        if (canPlace(objs, o, r, c, this.terrain)) {
          o.r = r; o.c = c; o.placed = true; done = true;
        }
      }
      if (!done) return false;
    }
    return true;
  }

  _onNet(obj) {
    if (!obj || typeof obj !== 'object') return;
    if (obj.uid === this.uid) return;
    if (this.hb) this.hb.touch(obj.uid);
    // 观战同步: 合并他人回传的开火历史(shooter|target|cell -> 结果)
    if (obj.t === 'sync_hist' && obj.to === this.uid && obj.from) {
      for (const it of (obj.fired || []))
        if (Array.isArray(it) && it.length >= 3)
          this.otherMoves[obj.from + '|' + it[0] + '|' + it[1]] =
            it[2] === 'miss' ? 'miss' : 'hit';
      this._specSynced = true;
      this._refreshPlayers(); this.drawAll();
      return;
    }
    // 被观战者: 回传自己已知的开火记录(自己开的炮: shooter=我)
    if (obj.t === 'sync_req') {
      if (this.mode === 'net' && this.phase === 'battle'
          && this.sess && this.sess.myRole === 'player') {
        const fired = [];
        for (const k of Object.keys(this.otherMoves)) {
          const p = k.split('|');
          if (p[0] === this.uid) fired.push([p[1], p[2], this.otherMoves[k]]);
        }
        this.sess.sendLimited({ t: 'sync_hist', to: obj.uid,
          from: this.uid, fired });
      }
      return;
    }
    // WS 服务器模式: 服务器标记首个加入者为海图发放者(地图形状/苍蝇决定者)
    if (obj.t === 'welcome' && this.tp && this.tp.kind === 'ws'
        && obj.maker !== undefined) {
      this._terrainMine = !!obj.maker;
      this._tmDecided = true; clearTimeout(this._tmJob);
      if (obj.maker && this.terrain) this._publishTerrain(null);
    }
    // P2P/Mesh: 苍蝇由第一参战者(传输主机)决定, 只认主机标记的 join
    if (obj.t === 'join' && this.mode === 'net' && this.tp
        && this.tp.kind !== 'ws' && obj._host && obj.fly) this.flyOn = true;
    if (obj.t === 'terrain') {
      this._onTerrainMsg(obj);
      // 苍蝇开关随地图一起走
      if (obj.flyOn !== undefined) this.flyOn = !!obj.flyOn;
      return;
    }
    if (obj.t === 'fly_pos') {   // 苍蝇开关/位置下发(每回合游走后刷新)
      if (obj.flyOn !== undefined) this.flyOn = !!obj.flyOn;
      if (obj.fly) this.myFly = { r: obj.fly.r, c: obj.fly.c };
      this.drawMine();
      return;
    }
    if (this.sess) this.sess.handle(obj, obj.uid);
    // 新玩家加入/花名册请求: 海图发放者补发统一海图(join 定向, sync_req 广播)
    if (this._terrainMine && this.terrain
        && (obj.t === 'join' || obj.t === 'sync_req'))
      this._publishTerrain(obj.t === 'join' ? obj.uid : null);
    this._onMsg(obj);   // 业务消息(result/move)分派
  }

  /* 海图发放: 第一个玩家广播; 后续 join/sync_req 触发补发 */
  _publishTerrain(target) {
    try { if (this.tp) this.tp.publish(
      { t: 'terrain', uid: this.uid, target, terrain: this.terrain,
        flyOn: !!this.flyOn,
        phase: this.sess ? this.sess.phase : 'room' }); }   // 苍蝇/开战状态随海图一起下发
    catch (e) {}
  }
  _onTerrainMsg(obj) {
    // 苍蝇开关随海图走(发放者/服务器的决定为准)
    if (obj.flyOn !== undefined) this.flyOn = !!obj.flyOn;
    this._phaseKnown = true;   // 收到海图 = 房间状态已确认(加速身份确认)
    // 开战状态随地图一起同步(人数<2 不可能开战, 以发放者/服务器为准)
    if (obj.phase === 'battle' && this.sess && this.sess.phase !== 'battle') {
      this.sess.phase = 'battle';
      this.sess.notify();
    }
    // 双发放者裁决: uid 小者胜出; 大 uid 方让位采用对方海图(地图统一)
    if (this._terrainMine && obj.uid && this.uid > obj.uid)
      this._terrainMine = false;
    if (this._terrainMine) return;   // 自己就是发放者(uid 更小), 忽略他人海图
    this._tmDecided = true; clearTimeout(this._tmJob);   // 房里有人 -> 弃权
    const t = obj.terrain;
    if (!Array.isArray(t) || t.length !== A_BOARD
        || t.some(row => !Array.isArray(row) || row.length !== A_BOARD)) return;
    this.terrain = t.map(row => row.map(v => !!v));
    // 统一海图后重校验已摆物体, 非法的弹回物体坞
    for (const o of this.myObjs) {
      if (!o.placed) continue;
      if (!canPlace(this.myObjs, o, o.r, o.c, this.terrain)) {
        o.placed = false; o.r = null; o.c = null;
      }
    }
    const cb = $('confirmBtn');
    if (cb) cb.disabled = this.myObjs.some(x => !x.placed);
    this.setStatus('已同步房间统一海图');
    this._refreshPlayers();
    this.drawAll();
  }

  _onState() {
    for (const b of (this._lobbyBtns || [])) b.disabled = false;
    const s = this.sess;
    if (!s) return;
    if (s.modsHash && this.phase !== 'battle' && !this._modsAdopting) {
      if (this._modsHashCur === undefined) this._modsHashCur = MODS.hash;
      if (s.modsHash !== this._modsHashCur) {
        this._modsHashCur = s.modsHash;
        if (s.modsHash !== MODS.hash) {   // 以主机/服务器列表重载(苍蝇同款语义)
          this._modsAdopting = true;
          this.setStatus('模组与房间不一致, 正在同步…');
          _modsLoad(s.modsList).then(() => {
            this._modsAdopting = false;
            this.setStatus('模组已同步: ' + (MODS.list || []).join(', '));
          });
        }
      }
    }
    if (this._rolePending && s._phaseKnown) {   // 房间状态已确认 -> 弹身份选择
      this._rolePending = false;
      if (this._rolePendingTO) {
        clearTimeout(this._rolePendingTO); this._rolePendingTO = null;
      }
      this._chooseRolePrompt();
    }
    if (this.mode === 'net' && s.phase === 'battle'
        && s.myRole === 'undecided') {
      s.chooseRole('spec');   // 自动进入观战: 跳过选身份环节
      this.setStatus('对局进行中, 已自动进入观战');
    }
    if (this.mode === 'net' && s.myRole === 'spec' && $('roleDlg')
        && !$('roleDlg').classList.contains('hidden'))
      $('roleDlg').classList.add('hidden');   // 已自动观战: 关掉身份弹窗
    if (s.phase === 'battle' && !this._battleFlashed) {
      this._battleFlashed = true;
      this._battleFlash();   // 开战 emoji 闪现淡出(全部署完+人数>1 即开战)
    }
    // P2P/Mesh: 开战时各自生成己方苍蝇(位置仅自己可见, 防守方自判)
    if (s.phase === 'battle' && !this.myFly && this.flyOn
        && this.tp && this.tp.kind !== 'ws')
      this.myFly = this._flySpawn();
    if (!s.members.has(s.myUid)) { this._backToMenu('你已离开房间'); return; }
    $('names').textContent = [...s.members.values()]
      .map(m => m.uid === s.myUid ? m.name + '(我)' : m.name).join(' ');
    if (s.phase === 'battle' && this.phase === 'deploy') {
      this.phase = 'battle';
      $('shipbar').classList.add('hidden');
      try { _modsBarRender(); } catch (e) {}   // 图标条随模式换位
    }
    if (s.phase === 'over' && this.phase === 'battle') {
      const w = s.winner;
      const wn = w && s.members.get(w) ? s.members.get(w).name : '?';
      this._endGame(w === s.myUid ? '你获胜！' : '游戏结束，胜者: [' + wn + ']',
        w === s.myUid ? 'me' : w);
    }
    const me = s.members.get(s.myUid);
    if (me && !me.alive && s.phase === 'battle') {
      this.myTurn = false; this.busy = false;
      this.setStatus('你已被淘汰，观战中…');
    }
    if (s.isMyTurn() && this.phase === 'battle' && !this.myTurn && !this.busy) {
      this.myTurn = true;
      this.setStatus('轮到你开火：点击任意存活玩家的地图');
    }
    this._refreshPlayers();
    this.drawAll();
  }

  /* 终局亮盘: over 时广播自己的真实部署([物体序号,r,c,ori]), 接收方绘于我的面板 */
  _sendReveal() {
    if (this._revealSent || !this.sess) return;
    this._revealSent = true;
    const ships = this.myObjs.filter(o => o.placed).map(o =>
      [OBJECTS.findIndex(d => d.key === o.key), o.r, o.c,
       (o.rot % 4) + (o.mirror ? 4 : 0)]);
    try { this.sess.sendLimited({ t: 'reveal', uid: this.uid, ships }); }
    catch (e) {}
  }

  /* 开战闪现: 大 emoji 闪一下淡出(纯客户端) */
  _battleFlash() {
    if (typeof document === 'undefined') return;
    const el = document.createElement('div');
    el.textContent = '\u2694\uFE0F';
    el.style.cssText = 'position:fixed;left:50%;top:38%;'
      + 'transform:translate(-50%,-50%);font-size:96px;z-index:400;'
      + 'pointer-events:none;animation:battleFlash 1.2s ease-out forwards;';
    const st = document.createElement('style');
    st.textContent = '@keyframes battleFlash{0%{opacity:0;transform:'
      + 'translate(-50%,-50%) scale(.4)}18%{opacity:1;transform:'
      + 'translate(-50%,-50%) scale(1.15)}55%{opacity:1}100%{opacity:0;'
      + 'transform:translate(-50%,-50%) scale(1.6)}}';
    document.head.appendChild(st);
    document.body.appendChild(el);
    setTimeout(() => { el.remove(); st.remove(); }, 1300);
  }

  _chooseRolePrompt() {
    // 对局已开始: 新进入/未定身份者只能观战(不弹选择框, 静默降级)
    if (this.sess && this.sess.phase === 'battle') {
      this.sess.chooseRole('spec');
      this.setStatus('对局进行中, 已自动进入观战');
      return;
    }
    // 最初进入房间(本地仅自己/人数<2)必然未开战: 直接选择, 不检测;
    // 中途加入者若已开战, 由快照/welcome 强制降级观战兜底
    if (this.sess && !this.sess._phaseKnown && !this._phaseWait
        && this.sess.members.size > 1) {
      this._phaseWait = true;   // 只等一次: 0.8s 无快照(空房)则放行
      this.setStatus('加载中…(正在确认房间是否已开战)');
      this._rolePending = true;
      this._rolePendingTO = setTimeout(() => {
        this._phaseWait = false;
        if (this._rolePending) {
          this._rolePending = false;
          this._chooseRolePrompt();
        }
      }, 800);
      return;
    }
    $('roleDlg').classList.remove('hidden');
  }

  _endGame(msg, winnerUid) {
    this._sendReveal();   // 终局亮盘: 广播自己的真实部署(各客户端自报, 仅供展示)
    this.phase = 'over';
    this.myTurn = false; this.busy = false;
    this._show('revealBtn', false);   // 对局已结束, 看答案按钮用完即藏
    this.setStatus(msg);
    this._refreshPlayers();
    this.drawAll();
    /* 奖杯演出已归标准海战模组(mode_default wrap _endGame) —— 未装该模组无奖杯 */
  }

  /* 赢家名条: 热座=棋盘标题, AI=对方板标题/我的标题, 联网=敌方板标题 */
  _winnerPlate(uid) {
    if (typeof document === 'undefined') return null;
    if (this.mode === 'hs' && this.hs) {
      const b = this.hs.boards.find(q => q.P && q.P.uid === uid);
      return (b && b.t) || null;
    }
    if (uid === 'me') return document.getElementById('mineTitle');
    const cv = this._enemyCanvas(uid);
    const bx = cv && cv.closest('.boardbox');
    return bx ? bx.querySelector('.boardtitle') : null;
  }

  /* 胜利奖杯: 🏆 在赢家名条上方淡入放大后呆住
   * (挂名条的父容器: _hsSyncTurnUI 每回合重写 title.textContent 会清掉
   *  名条子元素 —— 挂 title 上必被抹; 挂容器上免疫重写,
   *  top 按名条 offsetTop 悬在其上沿外, 仍随棋盘盒滚动/布局移动) */
  _crownFly(winnerUid) {
    if (typeof document === 'undefined') return;
    const t = this._winnerPlate(winnerUid);
    if (!t) return;
    const m = t.parentElement || t;   // 容器: 不被名条文本刷新清空
    if (m.querySelector('.winTrophy')) return;
    m.style.position = m.style.position || 'relative';
    const c = document.createElement('span');
    c.className = 'winTrophy';
    c.textContent = '\uD83C\uDFC6';   // 🏆
    c.style.cssText = 'position:absolute;left:50%;top:'
      + (t.offsetTop - 48) + 'px;z-index:6;'
      + 'pointer-events:none;line-height:1;font-size:44px;'
      + 'transform:translateX(-50%) scale(.2);opacity:0;'
      + 'transition:transform .8s cubic-bezier(.2,.8,.3,1.25),'
      + 'opacity .8s ease;';
    m.appendChild(c);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      c.style.transform = 'translateX(-50%) scale(1)';
      c.style.opacity = '1';
    }));
  }

  /* AI 对战: 偷看 AI 部署(亮出后继续打, 不结束对战; 再按一次收起) */
  _revealAnswer() {
    if (this.mode !== 'ai' || this.phase !== 'battle') return;
    this._peekAI = !this._peekAI;
    this.setStatus(this._peekAI
      ? '已亮出 AI 部署(可继续开火；再按一次收起)'
      : '已收起 AI 部署');
    this.drawAll();
  }

  _exitGame() {
    try { _modsBarRender(); } catch (e) {}   // 图标条还原主界面左上角
    if (this.mode === 'hs' && this.hs) this._hsCleanup();
    if (this.hb) { this.hb.stop(); this.hb = null; }
    if (this.sess && this.tp) {
      try { this.sess.leave('主动退出'); } catch (e) {}
    }
    const tp = this.tp; this.tp = null; this.sess = null;
    if (tp) setTimeout(() => { try { tp.close(); } catch (e) {} }, 150);
    clearTimeout(this.aiJob);
    clearTimeout(this._fireTO);
    clearTimeout(this._aiPreJob); this._aiPreMv = null;
    this._battleSeq = (this._battleSeq || 0) + 1;   // 作废上一场挂起的动画回调
    this._backToMenu('已退出对战');
  }

  _backToMenu(reason) {
    this.sess = null; this.mode = null; this.phase = 'menu';
    this._debugOn = false;
    for (const el of document.querySelectorAll('.winCrown,.winTrophy'))
      el.remove();   // 清残留皇冠/奖杯
    if ($('dbgPanel')) $('dbgPanel').style.display = 'none';
    this._battleFlashed = false;
    this._rolePending = false;
    if (this._rolePendingTO) {
      clearTimeout(this._rolePendingTO); this._rolePendingTO = null;
    }
    if (this._pendingShots) {
      for (const p of Object.values(this._pendingShots)) this._stopWaitBoom(p);
      this._pendingShots = {};
    }
    this._updateBanner(); this._updateRings();   // 退出即清横幅与环
    clearTimeout(this._stateTimer);
    if (this._pendingShots) {
      for (const p of Object.values(this._pendingShots)) this._stopWaitBoom(p);
      this._pendingShots = {};
    }
    this._execSeen = new Set();
    this.myTurn = false; this.busy = false;
    this.myObjs = []; this.enemyObjs = null;
    this.myMoves = {}; this.enemyMoves = {}; this.otherMoves = {};
    this._sunkByTarget = {}; this.reveals = {}; this._revealSent = false;
    this.dragging = null; this.ghost = null;
    $('game').classList.add('hidden');
    $('shipbar').classList.add('hidden');
    $('exitBtn').classList.add('hidden');
    $('revealBtn').classList.add('hidden');
    $('players').innerHTML = '';
    $('playersWrap').classList.add('hidden');
    $('lobby').classList.remove('hidden');
    $('names').textContent = '';
    $('roomNo').textContent = '';
    this.setStatus(reason || '已返回主界面');
  }

  /* ==================== 五、绘制 ==================== */
  drawAll() {
    if (this._debugOn) this._debugRender();   // 调试面板随重绘刷新
    if (this.mode === 'hs'
        && (this.phase === 'battle' || this.phase === 'over')) {
      this._hsDrawAll(); return;
    }
    this.drawMine(); this._drawDock(); this._drawEnemies();
    this._updateBanner(); this._updateRings();
  }

  _terrainCell(ctx, r, c) {
    ctx.fillStyle = this.terrain[r][c] ? '#e8c877' : '#6fb3d9';
    ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
  }

  _grid(ctx) {
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
    for (let i = 0; i <= A_BOARD; i++) {
      ctx.beginPath();
      ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, A_BOARD * CELL);
      ctx.moveTo(0, i * CELL); ctx.lineTo(A_BOARD * CELL, i * CELL);
      ctx.stroke();
    }
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, A_BOARD * CELL - 2, A_BOARD * CELL - 2);
  }

  _drawObjImg(ctx, key, rot, mirror, r0, c0, alpha, killed) {
    if (key === 'fly') {   // 苍蝇: 1×1 原图直绘(无朝向/镜像)
      const fim = IMG.fly;
      if (alpha != null) ctx.globalAlpha = alpha;
      if (fim && fim.complete && fim.naturalWidth)
        ctx.drawImage(fim, c0 * CELL, r0 * CELL, CELL, CELL);
      else {
        ctx.fillStyle = '#2b2b2b';
        ctx.fillRect(c0 * CELL + 2, r0 * CELL + 2, CELL - 4, CELL - 4);
      }
      if (alpha != null) ctx.globalAlpha = 1;
      return;
    }
    /* 击沉显示图: 被打出来 → killed_img; 没写/未击沉 → 原图 */
    const im0 = IMG[key];
    const kim = killed ? IMG[key + '::killed'] : null;
    const im = (kim && kim.complete && kim.naturalWidth) ? kim : im0;
    const def = OBJECTS.find(d => d.key === key);
    /* 密度兜底: OBJECTS 条目经任何路径重建都可能丢 _gw ——
     * 绘制前从 camp 定义(grid_width)回填, 无定义默认 45 */
    if (def && def._gw == null) {
      const u = (window.ModModern && ModModern.unitByKey)
        ? ModModern.unitByKey(key) : null;
      def._gw = (u && u.grid_width) || 45;
    }
    const base = def ? def.cells : null;
    const cells = transformCells(base, rot, mirror);
    if (alpha != null) ctx.globalAlpha = alpha;
    if (im && im.complete && im.naturalWidth && def) {
      // 整图仿射(按图像自身网格归一化): 不撕裂不裁切
      const def = OBJECTS.find(d => d.key === key);
      drawOriented(ctx, def, rot, mirror, im, CELL, c0, r0);
    } else {
      /* 无图单位的临时示意图: 色块 + 名字首字(白字居中) */
      ctx.fillStyle = key === 'fly' ? '#2b2b2b'
        : key === 'train' ? '#5a8f3c' : '#b07a3f';
      for (const [dr, dc] of cells)
        ctx.fillRect((c0 + dc) * CELL + 2, (r0 + dr) * CELL + 2,
                     CELL - 4, CELL - 4);
      if (cells.length) {   // 定义缺失时 cells 为空: 只画不出, 不崩
        ctx.fillStyle = '#fff';
        ctx.font = 'bold ' + Math.round(CELL * 0.6) + 'px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const nm = (def && def.name) || key;
        ctx.fillText(nm.charAt(0), (c0 + cells[0][1]) * CELL + CELL / 2,
          (r0 + cells[0][0]) * CELL + CELL / 2);
        ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
      }
    }
    if (alpha != null) ctx.globalAlpha = 1;
  }

  /* 火车不平衡: 倾倒动画(左右摇晃的绘制) */
  _drawTilted(ctx, o) {
    const t = (Date.now() % 900) / 900;          // 0..1 循环
    const ang = Math.sin(t * Math.PI * 2) * 0.18; // ±~10°
    ctx.save();
    const cx = o.c * CELL, cy = o.r * CELL;
    ctx.translate(cx + 1.5 * CELL, cy + 1 * CELL);   // 绕物体中心摇
    ctx.rotate(ang);
    ctx.translate(-cx - 1.5 * CELL, -cy - 1 * CELL);
    this._drawObjImg(ctx, o.key, o.rot, o.mirror, o.r, o.c);
    ctx.restore();
    if (!this._tiltAnim) {
      this._tiltAnim = true;
      requestAnimationFrame(() => {
        this._tiltAnim = false;
        if (this.phase === 'deploy') this.drawMine();
      });
    }
  }

  /* 处决动画: 该玩家海图每格依次爆炸(仅客户端展示, 不发网络消息) */
  _execAnim(cv, cb) {
    if (!cv) { if (cb) cb(); return; }
    this._clearBoardFx(cv === this.mineC ? this.uid
      : (cv && cv.dataset && cv.dataset.uid));
    const seq = this._battleSeq || 0;
    const ctx = cv.getContext('2d');
    const t0 = performance.now(), STAG = 14, DUR = 420;
    const total = A_BOARD * A_BOARD, end = t0 + total * STAG + DUR;
    let lastDraw = 0;
    const frame = now => {
      if ((this._battleSeq || 0) !== seq) return;   // 已退出对战: 作废
      if (now - lastDraw > 33) { lastDraw = now; this._redrawBoard(cv); }
      for (let i = 0; i < total; i++) {
        const st = t0 + i * STAG;
        if (now < st || now > st + DUR) continue;
        const p = (now - st) / DUR;
        const x = (i % A_BOARD) * CELL + CELL / 2;
        const y = Math.floor(i / A_BOARD) * CELL + CELL / 2;
        ctx.strokeStyle = 'rgba(255,120,20,' + (1 - p) + ')';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(x, y, 2 + p * CELL * 0.9, 0, 7); ctx.stroke();
        ctx.fillStyle = 'rgba(255,220,80,' + (0.85 * (1 - p)) + ')';
        ctx.beginPath(); ctx.arc(x, y, (1 - p) * CELL * 0.35, 0, 7); ctx.fill();
      }
      if (now < end) return requestAnimationFrame(frame);
      this.drawAll();
      if (cb) cb();
    };
    requestAnimationFrame(frame);
  }

  /* ---------- 开火动画: 炮弹从己方板飞到目标格 + 爆炸扩散 ---------- */
  /* 动画帧专用: 只重绘动画所在的那块板(每帧全场景 drawAll 的 CPU 开销大) */
  _redrawBoard(cv) {
    if (!cv) return;
    if (cv === this.mineC) { this.drawMine(); return; }
    if (this.mode === 'hs' && this.hs && this.hs.boards) {
      const b = this.hs.boards.find(q => q.cv === cv);
      if (b) { this._hsBoard(cv, b.P); return; }
    }
    const uid = cv.dataset && cv.dataset.uid;
    if (uid) this._drawEnemyBoard(uid);
  }

  _shellAnim(cv, r, c, kind, cb, flightOnly) {
    const ctx = cv.getContext('2d');
    const job = { dead: false,
      owner: cv === this.mineC ? this.uid : (cv && cv.dataset && cv.dataset.uid) };
    (this._shellJobs = this._shellJobs || []).push(job);
    const rect = cv.getBoundingClientRect();
    // 起点用指针位置(若有), 否则从板上方落入
    const sx = this._lastShotXY ? this._lastShotXY[0] - rect.left
      : cv.width / 2;
    const sy = this._lastShotXY ? this._lastShotXY[1] - rect.top
      : -CELL;
    const ex = c * CELL + CELL / 2, ey = r * CELL + CELL / 2;
    const t0 = performance.now(), DUR = 260, EXP = 450;
    const seq = this._battleSeq || 0;   // 场次令牌: 退出后回调作废
    let lastDraw = 0;                     // 动画帧降频: 30fps + 只重绘本板
    const fly = now => {
      if (job.dead) return;
      const k = Math.min(1, (now - t0) / DUR);
      const x = sx + (ex - sx) * k, y = sy + (ey - sy) * k;
      if (now - lastDraw > 33) { lastDraw = now; this._redrawBoard(cv); }
      ctx.fillStyle = '#222';
      ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill();
      if (k < 1) return requestAnimationFrame(fly);
      if (flightOnly) {   // 仅飞行: 落定即回调(等回应/爆炸由调用方控制)
        if (cb && (this._battleSeq || 0) === seq) cb();
        return;
      }
      // 爆炸: 扩散圆环 + 闪光
      const boom = n => {
        if (job.dead) return;
        const p = Math.min(1, (n - t0 - DUR) / EXP);
        if (n - lastDraw > 33) { lastDraw = n; this._redrawBoard(cv); }
        ctx.strokeStyle = 'rgba(255,120,20,' + (1 - p) + ')';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(ex, ey, 4 + p * CELL, 0, 7); ctx.stroke();
        ctx.fillStyle = 'rgba(255,220,80,' + (0.9 * (1 - p)) + ')';
        ctx.beginPath();
        ctx.arc(ex, ey, (1 - p) * CELL * 0.4, 0, 7); ctx.fill();
        if (p < 1) return requestAnimationFrame(boom);
        this.drawAll();
        if (cb && (this._battleSeq || 0) === seq) cb();
      };
      requestAnimationFrame(boom);
    };
    requestAnimationFrame(fly);
  }

  _drawMarks(ctx, moves, skip) {
    ctx.lineWidth = 2;
    for (const [key, res] of Object.entries(moves)) {
      if (skip && skip.has(key)) continue;   // 击沉物体格子: 改显图像, 不画圈叉
      const [r, c] = key.split(',').map(Number);
      const x = c * CELL, y = r * CELL;
      if (res === 'hit') {
        // 打中: 亮红叉(加粗+微光, 明显)
        ctx.save();
        ctx.strokeStyle = '#ff2422';
        ctx.lineWidth = 3;
        ctx.shadowColor = 'rgba(255,36,34,.9)';
        ctx.shadowBlur = 5;
        ctx.beginPath();
        ctx.moveTo(x + 8, y + 8); ctx.lineTo(x + CELL - 8, y + CELL - 8);
        ctx.moveTo(x + CELL - 8, y + 8); ctx.lineTo(x + 8, y + CELL - 8);
        ctx.stroke();
        ctx.restore();
      } else {
        // 没打中: 亮红圈(同色系, 稍细以区分叉)
        ctx.save();
        ctx.strokeStyle = '#ff2422';
        ctx.lineWidth = 2.5;
        ctx.shadowColor = 'rgba(255,36,34,.9)';
        ctx.shadowBlur = 5;
        ctx.beginPath();
        ctx.arc(x + CELL / 2, y + CELL / 2, CELL / 3, 0, 7); ctx.stroke();
        ctx.restore();
      }
    }
  }

  drawMine() {
    const ctx = this.mctx;
    if (!this.terrain) return;
    ctx.clearRect(0, 0, A_BOARD * CELL, A_BOARD * CELL);
    for (let r = 0; r < A_BOARD; r++)
      for (let c = 0; c < A_BOARD; c++) this._terrainCell(ctx, r, c);
    this._grid(ctx);
    // 已放置物体(高度分层 z-order, 与 objLayer 单一真源一致); 圈/叉最后画
    const placedAll = this.myObjs.filter(o => o.placed);
    const trec = placedAll.find(o => o.key === 'tree');
    const tset = trec ? new Set(trec.cells().map(p => p.join(','))) : null;
    const _lv = o => o.key === 'tree' ? 2
      : o.key === 'train'
        ? (tset && o.cells().some(p => tset.has(p.join(','))) ? 4 : 1)
        : (objLayer(this.myObjs, o, this.terrain) === 'upper' ? 3 : 0);
    const placed = placedAll.slice().sort((a, b) => _lv(a) - _lv(b));
    // 火车状态刷新: 树/火车移动后重算平衡(防止出错)
    const train = placed.find(o => o.key === 'train');
    if (train) {
      train._tilt = !trainBalanced(this.myObjs, train, this.terrain);
      if (train._tilt && !train._tiltStart) train._tiltStart = Date.now();
      if (!train._tilt) train._tiltStart = null;
      // 摇晃 2 圈(~1.8s)后自动退回物体坞
      if (train._tilt && this.phase === 'deploy' && train._tiltStart
          && Date.now() - train._tiltStart > 1800) {
        train.placed = false; train.r = train.c = null;
        train._tilt = false; train._tiltStart = null;
        const cb = $('confirmBtn');
        if (cb) cb.disabled = this.myObjs.filter(x => !x.placed).length > 0;
        this.setStatus('火车不平衡，已退回物体坞，请重新摆放');
        this.drawAll();
        return;   // stale placed 列表仍含火车(r/c 已 null), 直接返回避免画到左上角
      }
    }
    for (const o of placed) {
      if (o.key === 'train' && o._tilt) this._drawTilted(ctx, o);
      else this._drawObjImg(ctx, o.key, o.rot, o.mirror, o.r, o.c,
        null, o.sunk && o.sunk());   // 击沉的显示 killed_img
    }
    // 圈/叉最上层; 击沉物体的格子不画圈叉(改显物体图像)
    this._drawMarks(ctx, this.enemyMoves,
      _sunkSkip(this.myObjs.filter(o => o.placed && o.sunk())
        .map(o => ({ key: o.key, rot: o.rot, mirror: o.mirror,
                     r: o.r, c: o.c }))));
    // 苍蝇: 画在自己海图上; 出现在已攻击过的格子(有圈叉)时不显示图像
    if (this.flyOn && this.myFly
        && !this.enemyMoves[this.myFly.r + ',' + this.myFly.c])
      this._drawObjImg(ctx, 'fly', 0, 0, this.myFly.r, this.myFly.c);
    // 对战阶段: 未击沉物体半透明(降低"我在哪"的提示), 全击沉不透明(清晰战果)
    // —— 已击沉物体保持放置层的不透明绘制, 只把未沉的低透明度重绘;
    // 部署/终局阶段保持不透明(摆放要清楚, 终局即答案)
    if (this.phase === 'battle') {
      for (const o of this.myObjs) {
        if (!o.placed || o.sunk()) continue;
        this._drawObjImg(ctx, o.key, o.rot, o.mirror, o.r, o.c, 0.45);
      }
    }
    // 拖拽影子: 整体合法全白; 非法才逐格标红(考虑整体重叠豁免)
    if (this.dragging && this.ghost) {
      const { r, c, valid } = this.ghost;
      const o = this.dragging.obj;
      const cells = transformCells(o.base, o.rot, o.mirror)
        .map(([dr, dc]) => [r + dr, c + dc]);
      // 模组模式: 红白格走引擎单一真源(悬空='all' 全红; 否则仅冲突格红)
      // 影子悬出棋盘时跳过引擎计算(内部地形访问会越界抛异常致全板清空)
      const inBoardAll = cells.every(([rr, cc]) =>
        rr >= 0 && rr < A_BOARD && cc >= 0 && cc < A_BOARD);
      let modBad = null;
      if (inBoardAll && Core.rules && Object.keys(Core.rules.layers).length) {
        const or0 = o.r, oc0 = o.c, op0 = o.placed;
        o.r = r; o.c = c; o.placed = true;
        try {
          const view = this.myObjs.includes(o)
            ? this.myObjs : this.myObjs.concat([o]);
          const L = ModEngine.computeLayersRules(view, this.terrain,
            Core.rules, Core.rules.vars);
          modBad = L ? ModEngine.conflictCellsRules(view, L, Core.rules)
            : 'all';
        } catch (x) { modBad = null; }
        finally { o.r = or0; o.c = oc0; o.placed = op0; }
      }
      // 全盘判定(与 canPlace 单一真源): 试放 -> 层级 -> 同层冲突格
      let bad = null;
      if (inBoardAll) {
        const or0 = o.r, oc0 = o.c, op0 = o.placed;
        o.r = r; o.c = c; o.placed = true;
        try {
          const layers = computeLayers(this.myObjs, this.terrain);
          bad = layers ? layerConflictCells(this.myObjs, layers) : null;
        } catch (x) { bad = null; }
        o.r = or0; o.c = oc0; o.placed = op0;
      }
      // 分层模型(与 canPlace 同规则): 车叠树->上层; 下层=地形(或下层车里);
      // 上层=树或上层车支持; 同层动物互不重叠
      const treeRec = this.myObjs.find(x => x.placed && x.key === 'tree' && x !== o);
      const treeSet = treeRec
        ? new Set(treeRec.cells().map(p => p.join(','))) : null;
      const trainRec = this.myObjs.find(x => x.placed && x.key === 'train' && x !== o);
      const trainCells = trainRec
        ? new Set(trainRec.cells().map(p => p.join(','))) : null;
      const trainUpper = !!(trainRec && treeSet
        && trainRec.cells().some(p => treeSet.has(p.join(','))));
      // 火车: 叠树->上层恒平衡; 否则底行 a+c 在陆 或 b 在陆
      const maxR = cells.length
        ? Math.max(...cells.map(p => p[0])) : 0;
      const bottom = cells.filter(([rr]) => rr === maxR);
      const cols = [...new Set(bottom.map(([, c]) => c))].sort((x, y) => x - y);
      const okCol = cc => {
        const p = bottom.find(([, c]) => c === cc);
        // 底行越界(影子悬出棋盘)时地形表无该行 -> 视为不合法, 防崩溃
        return !!p && p[0] >= 0 && p[0] < A_BOARD
          && cc >= 0 && cc < A_BOARD && !!this.terrain[p[0]][cc];
      };
      const balanceOk = o.key !== 'train'
        || (cols.length >= 3
          ? ((okCol(cols[0]) && okCol(cols[cols.length - 1]))
            || okCol(cols[Math.floor(cols.length / 2)]))
          : (okCol(cols[0]) && okCol(cols[cols.length - 1])));
      ctx.globalAlpha = 0.5;
      for (const [rr, cc] of cells) {
        const inB = rr >= 0 && rr < A_BOARD && cc >= 0 && cc < A_BOARD;
        let ok = true;
        if (valid) {                      // 整体合法: 全白
          ok = true;
        } else if (modBad !== null) {     // 模组模式: 引擎单一真源
          ok = modBad !== 'all' && !!(modBad.has && modBad.has(rr + ',' + cc));
        } else if (!inB) {
          ok = false;
        } else if (o.key === 'tree') {
          // 仅树根(基准底行变换后的格)须在陆地, 树冠随意(红标根格)
          const roots = _treeRootsAt(o.base, o.rot, o.mirror, r, c);
          ok = !roots.some(p => p[0] === rr && p[1] === cc)
            || !!this.terrain[rr][cc];
        } else if (o.key === 'train') {
          // 车不平衡(未叠树): 陆格白, 海格红(缺陆基处一目了然)
          ok = !!this.terrain[rr][cc];
        } else {
          // 动物: 支撑格(车/树)或地形格; 同层冲突格标红(与 canPlace 同源)
          const k = rr + ',' + cc;
          const supported = (trainCells && trainCells.has(k))
            || (treeSet && treeSet.has(k))
            || (_landAnimal(o.key) ? !!this.terrain[rr][cc]
              : !this.terrain[rr][cc]);
          ok = supported && !(bad && bad.has(k));
        }
        if (inB) {
          ctx.fillStyle = ok ? '#fff' : '#f66';
          ctx.fillRect(cc * CELL, rr * CELL, CELL, CELL);
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  _drawDock() {
    if (!this._dockIcons) return;
    this._dockIcons.forEach((cv, i) => {
      const d = OBJECTS[i];
      if (!d) return;   // 坞图标与 OBJECTS 数量不同步(重建时序): 跳过越界图标
      const ctx = cv.getContext('2d');
      ctx.clearRect(0, 0, cv.width, cv.height);
      const o = this.myObjs.find(x => x.key === d.key);
      const im = IMG[d.key];
      ctx.globalAlpha = o && o.placed ? 0.25 : 1;
      const s = Math.min(cv.width / 3, cv.height / 3);   // 每格像素(缩略)
      const rot = o ? o.rot : 0, mir = o ? o.mirror : 0;
      const rate = d.dock_rate || 1;
      const dOff = d.dock_offset || [0, 0];
      const dockImg = IMG[d.key + '::dock'];
      const dim = dockImg && dockImg.complete && dockImg.naturalWidth
        ? dockImg : im;
      if (dim && dim.complete && dim.naturalWidth) {
        /* 图片中心 = 图标中心 + dock_offset(px); 跟随旋转/镜像 */
        const pc = dim._pre ? CELL : ensureGw(d);
        const w = dim === dockImg
          ? dim.width * rate                        // dock_img: 自然尺寸 × 倍率
          : dim.width / pc * s * rate;              // 主图: 密度缩放 × 倍率
        const h = dim === dockImg
          ? dim.height * rate
          : dim.height / pc * s * rate;
        const t = orientXform(d, rot, mir, 1, 1);   // 只取线性部分(旋转/镜像)
        ctx.save();
        ctx.translate(cv.width / 2 + dOff[0], cv.height / 2 + dOff[1]);
        ctx.transform(t.a, t.b, t.c, t.d, 0, 0);
        ctx.drawImage(dim, -w / 2, -h / 2, w, h);
        ctx.restore();
      } else {
        /* 无图单位的临时示意图: 色块 + 名字首字 */
        ctx.fillStyle = '#b07a3f';
        for (const [r, c] of d.cells)
          ctx.fillRect(4 + c * s, 4 + r * s, s - 3, s - 3);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold ' + Math.round(s * 0.8) + 'px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText((d.name || d.key || '?').charAt(0),
          cv.width / 2, cv.height / 2);
        ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
      }
      ctx.globalAlpha = 1;
    });
  }

  _enemyCanvas(uid) {
    return document.querySelector('canvas[data-uid="' + uid + '"]');
  }

  _drawEnemies() {
    const ids = [...document.querySelectorAll('#players canvas')]
      .map(cv => cv.dataset.uid);
    for (const uid of ids) this._drawEnemyBoard(uid);
  }

  _drawEnemyBoard(uid) {
    {
      const cv = this._enemyCanvas(uid);
      const ctx = cv.getContext('2d');
      ctx.clearRect(0, 0, A_BOARD * CELL, A_BOARD * CELL);
      for (let r = 0; r < A_BOARD; r++)
        for (let c = 0; c < A_BOARD; c++) this._terrainCell(ctx, r, c);
      this._grid(ctx);
      const moves = uid === 'ai' ? this.myMoves : this._movesFor(uid);
      // 击沉物体图像(AI 从对象状态推导; 网络从回包记录, 兼容旧格式);
      // 先画物体再画标记(标记最上层), 击沉格不画圈叉
      // (部署阶段 enemyObjs 未生成 -> AI 板画空场)
      // 击沉物体图像(AI 从对象状态推导; 网络从回包记录, 兼容旧格式);
      // over 阶段显示该玩家真实部署(自报亮盘/AI 全量), 按图层排序
      // (部署阶段 enemyObjs 未生成 -> AI 板画空场)
      let sunkRecs;
      if (uid === 'ai' && this.enemyObjs) {
        // AI 板: 沉了的画残骸; over/偷看(看答案)画全部部署
        sunkRecs = this.enemyObjs
          .filter(o => o.placed && (o.sunk() || this.phase === 'over'
            || this._peekAI))
          .map(o => ({ key: o.key, rot: o.rot, mirror: o.mirror,
                       r: o.r, c: o.c }));
        // 偷看/终局: 苍蝇位置一并亮出
        if ((this._peekAI || this.phase === 'over')
            && this.flyOn && this.aiFly)
          sunkRecs.push({ key: 'fly', rot: 0, mirror: 0,
                          r: this.aiFly.r, c: this.aiFly.c });
      } else if (this.phase === 'over' && this.reveals
                 && Array.isArray(this.reveals[uid])) {
        sunkRecs = this.reveals[uid].map(a =>
          Array.isArray(a) && OBJECTS[a[0]] ? { key: OBJECTS[a[0]].key,
            rot: ((a[3] % 4) + 4) % 4, mirror: Math.floor(a[3] / 4) ? 1 : 0,
            r: a[1], c: a[2] } : null).filter(Boolean);
      } else {
        sunkRecs = (this._sunkByTarget[uid] || []).map(rec => rec.key ? rec
          : { key: rec.obj && rec.obj.key, rot: rec.obj ? rec.obj.rot : 0,
              mirror: rec.obj ? rec.obj.mirror : 0, r: rec.r, c: rec.c });
        // AI 模式按"看答案": 直接叠加 AI 全部部署(对局继续)
        if (this._peekAI && uid === 'ai' && Array.isArray(this.enemyObjs))
          for (const o of this.enemyObjs)
            if (o && o.placed)
              sunkRecs.push({ key: o.key, rot: o.rot, mirror: o.mirror,
                              r: o.r, c: o.c });
      }
      const recs = _sortSunk(sunkRecs);
      /* 击沉集合: 被打出来的显示 killed_img, 没打出来(含打一半)的显示原图 */
      const sunkSet = new Set((this._sunkByTarget[uid] || [])
        .map(rec => rec.key ? rec.key : (rec.obj && rec.obj.key))
        .filter(Boolean));
      for (const rec of recs)
        if (rec.key) this._drawObjImg(ctx, rec.key, rec.rot, rec.mirror,
                                      rec.r, rec.c, 1,
                                      sunkSet.has(rec.key));
      this._drawMarks(ctx, moves, _sunkSkip(recs.filter(q => q.key)));
    }
  }

  _movesFor(uid) {
    const out = {};
    // 敌板标记: 所有打向该玩家(uid)的落点(不限射手), 按格合并
    // (旧条件 sh===uid && tg===this.uid 写反了 -> 联机敌板从不显示圈叉)
    for (const [k, v] of Object.entries(this.otherMoves)) {
      const [, tg, rc] = k.split('|');
      if (tg === uid) out[rc] = v;
    }
    return out;
  }

  /* ==================== 六、玩家面板 ==================== */
  /* 海图自动排布(两模式共用): 每行 = 列数张海图, 多余换行往下排。
   * 统一 grid 布局: display 显式覆盖 #players CSS 里的 flex, 列数即时生效 */
  _applyBoardGrid(wrap, gap) {
    if (!wrap) return { per: 1, avail: 0, need: 0 };
    const avail = Math.max(600, (document.documentElement.clientWidth
      || window.innerWidth || 600) - 40);
    const need = A_BOARD * CELL + 50;   // 板宽 + 间距余量
    const per = Math.max(1, Math.floor(avail / need));
    /* 被有意隐藏的容器(如部署期的轮战多板 hsWrap)只更新列数,
     * 不强行把 display 改回 grid —— 否则缩放窗口会凭空亮出该隐藏的海图 */
    const hidden = wrap.style.display === 'none';
    if (!hidden) {
      wrap.style.display = 'grid';
      wrap.style.justifyContent = 'start';
      wrap.style.gap = gap + 'px';
      /* 面板占满格位且恰好包住海图: maxWidth 计入左右内边距(40px) */
      for (const box of wrap.querySelectorAll('.boardbox')) {
        box.style.width = '100%';
        box.style.maxWidth = A_BOARD * CELL + 40 + 'px';
        box.style.boxSizing = 'border-box';
      }
      /* 画布随白框收缩(窄屏不溢出) */
      for (const cv of wrap.querySelectorAll('canvas')) {
        cv.style.maxWidth = '100%';
        cv.style.height = 'auto';
      }
    }
    wrap.style.gridTemplateColumns = 'repeat(' + per + ', minmax(0,1fr))';
    return { per, avail, need };
  }

  _layoutGrid() {
    const wrap = $('players');
    if (!wrap) return;
    const { per, avail, need } = this._applyBoardGrid(wrap, 44);
    console.log('[layout] 海图网格: 可用=' + avail + 'px 每板=' + need
      + 'px 列数=' + per);
    /* 网页宽度/缩放变化即时刷新布局(缩小也适应) */
    if (typeof window !== 'undefined' && !window._lgResizeBound) {
      window._lgResizeBound = true;
      window.addEventListener('resize', () => {
        if (window.game && typeof window.game._layoutGrid === 'function') {
          window.game._layoutGrid();
          if (typeof window.game.drawAll === 'function')
            window.game.drawAll();   // 列数变了: emoji 环等贴板组件随位刷新
        }
      });
    }
  }

  _refreshPlayers() {
    // 观战: 自动请求开火历史(未同步到前每 3s 重发)
    if (this.mode === 'net' && this.sess && this.sess.myRole === 'spec'
        && this.phase === 'battle' && !this._specSynced) {
      const now = Date.now();
      if (now - (this._specReqAt || 0) > 3000) {
        this._specReqAt = now;
        this.sess.sendLimited({ t: 'sync_req' });
      }
    }
    const wrap = $('players'), panel = $('playersWrap');
    if (this.mode === 'ai') {
      if (!this._enemyCanvas('ai')) {
        const box = document.createElement('div');
        box.className = 'boardbox';
        const t = document.createElement('div');
        t.className = 'boardtitle'; t.textContent = 'AI';
        const cv = document.createElement('canvas');
        cv.width = cv.height = A_BOARD * CELL;
        cv.dataset.uid = 'ai';
        cv.onclick = () => {};
        box.append(t, cv); wrap.appendChild(box);
        cv.onpointerdown = e => this._clickEnemy('ai', e);
      }
      this._layoutGrid();
      panel.classList.remove('hidden');
      return;
    }
    if (!this.sess) return;
    const s = this.sess;
    const want = [...s.members.entries()]
      .filter(([u, m]) => m.role === 'player'
        && (s.myRole === 'spec' || u !== s.myUid));
    for (const cv of [...wrap.querySelectorAll('canvas')]) {
      if (!want.some(([u]) => u === cv.dataset.uid))
        cv.closest('.boardbox').remove();
    }
    for (const [u, m] of want) {
      let cv = this._enemyCanvas(u);
      if (!cv) {
        const box = document.createElement('div');
        box.className = 'boardbox';
        const t = document.createElement('div');
        t.className = 'boardtitle';
        cv = document.createElement('canvas');
        cv.width = cv.height = A_BOARD * CELL;
        cv.dataset.uid = u;
        box.append(t, cv); wrap.appendChild(box);
        cv._title = t;
        cv.onpointerdown = e => this._clickEnemy(u, e);
      }
      // 处决动画: 有玩家刚出局(仅客户端展示, 每局每板一次)
      if (!m.alive && this.phase === 'battle') {
        this._execSeen = this._execSeen || new Set();
        if (!this._execSeen.has(u)) {
          this._execSeen.add(u);
          this._execAnim(cv);
        }
      }
      const cur = s.current() === u;
      const quota = 1 + (m.kills || 0);
      const kn = m.killedBy && s.members.get(m.killedBy)
        ? s.members.get(m.killedBy).name : null;
      let title = m.alive
        ? m.name + '\n可攻击数:' + quota
        : m.name + ';淘汰者:' + (kn || '?') + '\n可攻击数:' + quota;
      if (this.phase === 'deploy' && !m.deployed)
        title = m.name + ' (部署中)\n可攻击数:' + quota;
      if (!m.alive) title += ' ✖';
      if (cur) title += ' ◀';
      cv._title.style.whiteSpace = 'pre-line';
      cv._title.textContent = title;
      cv._title.classList.toggle('cur', cur);
    }
    // 观战不显示"我的海图"(无己方部署可看)
    const mb = $('mineBox');
    if (mb) mb.classList.toggle('hidden',
      this.mode === 'net' && this.sess && this.sess.myRole === 'spec');
    // 己方海图下方: 我的可攻击数/击沉数(与敌方板标题同口径)
    const mi = $('myInfo');
    if (mi) {
      if (this.mode === 'net' && this.sess && this.sess.myRole === 'player'
          && (this.phase === 'battle' || this.phase === 'over')) {
        const me2 = this.sess.members.get(this.sess.myUid);
        const q2 = 1 + ((me2 && me2.kills) || 0);
        mi.textContent = '可攻击数: ' + q2 + '(淘汰数+1, 未命中消化)';
      } else if (this.mode === 'net' && this.sess
          && this.sess.myRole === 'spec'
          && (this.phase === 'battle' || this.phase === 'over')) {
        mi.textContent = '正在观战';
      } else mi.textContent = '';
    }
    this._layoutGrid();
    if (want.length && ['deploy', 'battle', 'over'].includes(this.phase))
      panel.classList.remove('hidden');
  }

  /* ==================== 七、指针部署 ==================== */
  _cellFromEvent(cv, e) {
    const rect = cv.getBoundingClientRect();
    const scale = cv.width / rect.width;
    return [
      Math.floor((e.clientY - rect.top) * scale / CELL),
      Math.floor((e.clientX - rect.left) * scale / CELL),
    ];
  }

  _pointer() {
    // 我的板:
    //  A) 未抓取时按住已放置物体 -> 拿起重拖(可移动)
    //  B) 粘性抓取(释放未落板)时点击/拖到板上 -> 放置
    if (this.mineC) {
      // 触摸屏: 禁用浏览器滚动手势(否则拖拽被 pointercancel 打断)
      this.mineC.style.touchAction = 'none';
      this.mineC.addEventListener('pointerdown', e => {
        if (this.phase !== 'deploy') return;
        const p = this._cellAt(this.mineC, e);
        if (!p) return;
        if (this.dragging) { this._placeAt(p[0], p[1]); return; }
        const o = this.myObjs.find(x => x.placed
          && x.cells().some(([rr, cc]) => rr === p[0] && cc === p[1]));
        if (!o) return;
        o.placed = false;               // 从原位拿走
        this._refreshLegality();        // 全盘复检: 失支撑物体收回待放
        this.dragging = { obj: o };
        this.ghost = null;
        this._dragFrom = { r: o.r, c: o.c };   // 记住原位, 非法释放弹回
        this._makeGhost(o);
        this._moveGhost(e.clientX, e.clientY);
        this.mineC.setPointerCapture(e.pointerId);
        this.mineC.addEventListener('pointermove', this._onDockMove);
        this.mineC.addEventListener('pointerup', this._onDockUp);
        this.mineC.addEventListener('pointercancel', this._onDockUp);
        this.setStatus('已拿起 ' + o.name + '：拖到新位置释放，空格旋转，M 镜像');
        this.drawAll();
      });
    }
    // 旋转/镜像区: 拖入即变换
    const rz = $('rotZone'), mz = $('mirZone');
    if (rz) rz.onpointerenter = () => this._rotateSel(1);
    if (mz) mz.onpointerenter = () => this._mirrorSel();
  }

  _placeAt(r, c) {
    const o = this.dragging && this.dragging.obj;
    if (!o) return;
    if (!canPlace(this.myObjs, o, r, c, this.terrain)) {
      this.setStatus('此处不能摆放(重叠/地形规则)'); return;
    }
    o.r = r; o.c = c; o.placed = true;
    this.dragging = null; this.ghost = null;
    this._removeGhost(); this._unhookFree();
    const pulled = this._refreshLegality();   // 全盘复检: 布防变化后防非法
    const cb = $('confirmBtn');
    const left = this.myObjs.filter(x => !x.placed).length;
    if (cb) cb.disabled = left > 0;
    if (pulled.length)
      this.setStatus(pulled.join('、') + ' 因布防变化已收回待放');
    else if (left > 0) this.setStatus('还剩 ' + left + ' 个物体待部署');
    else this.setStatus('全部就位，点确认部署');
    this.drawAll();
  }

  /* 全盘复检: 任何物体被移动/放置后, 重验全部已摆物体(先树/车后动物),
   * 非法者收回待放 —— 防止出现不合法部署(如车挪走后猴悬空) */
  _refreshLegality() {
    const pri = k => k === 'tree' ? 0 : k === 'train' ? 1 : 2;
    const bad = [];
    for (const o of [...this.myObjs].sort((a, b) => pri(a.key) - pri(b.key))) {
      if (!o.placed) continue;
      if (!canPlace(this.myObjs, o, o.r, o.c, this.terrain)) {
        o.placed = false;
        bad.push(o.name);
      }
    }
    return bad;
  }

  _cancelDrag() {
    if (!this.dragging) return;
    this.dragging = null; this.ghost = null;
    this._removeGhost(); this._unhookFree();
    this.setStatus('已取消，重新抓取即可');
    this.drawMine();
  }

  /* ==================== 八、开火 ==================== */
  _clickEnemy(uid, e) {
    if (this.phase !== 'battle' || !this.myTurn || this.busy) return;
    const cv = this._enemyCanvas(uid);
    const [r, c] = this._cellFromEvent(cv, e);
    if (r < 0 || r >= A_BOARD || c < 0 || c >= A_BOARD) return;
    // 不可重复开火: 按"我对此板的射击记录"判定(AI=myMoves / 联机=otherMoves)
    this._lastShotXY = [e.clientX, e.clientY];
    if (uid === 'ai') {
      if (this.myMoves[r + ',' + c]) {
        this.setStatus('不能重复开火已打过的位置'); return;
      }
      this.fireAI(r, c); return;
    }
    if (this.otherMoves[this.uid + '|' + uid + '|' + r + ',' + c]) {
      this.setStatus('不能重复开火已打过的位置'); return;
    }
    if (!this.sess.fireAt(r, c, uid)) {
      if (this.sess.phase === 'battle' && this.sess.isMyTurn())
        this.setStatus('无法向该玩家开火(已淘汰/无效目标)');
      return;
    }
    this._startPendingShot(uid, r, c);   // 开火即放炮弹飞行(不等回应)
    this.busy = true; this.myTurn = false;
    this.setStatus('开火…');
    clearTimeout(this._fireTO);
    this._fireTO = setTimeout(() => {
      if (this.busy) { this.busy = false; this.setStatus('未收到判定，请重试'); }
    }, 10000);
  }

  /* 击沉物体记录: 回包 obj=[序号,r,c,ori] 优先, 退化用形状反推 */
  _objRec(obj, sunk) {
    if (!Array.isArray(sunk) || !sunk.length) return null;
    if (Array.isArray(obj) && OBJECTS[obj[0]]) {
      // 锚点必须用回包明示的部署锚点 obj[1]/obj[2](与发送端绘制同一点),
      // sunk[0] 只是包围盒角格, 用它当锚点会把物体画偏(观感如镜像不对)
      return { key: OBJECTS[obj[0]].key,
               rot: ((obj[3] % 4) + 4) % 4,
               mirror: Math.floor(obj[3] / 4) ? 1 : 0,
               r: obj[1], c: obj[2] };
    }
    const r = sunk[0][0], c = sunk[0][1];
    const inf = inferObject(sunk);
    return inf ? { key: inf.key, rot: inf.rot, mirror: inf.mirror, r, c } : null;
  }

  /* 处决动画开始前: 清掉该板上的所有其他动画(炮弹/爆炸覆盖层/等待循环) */
  _clearBoardFx(uid) {
    if (!uid) return;
    (this._fxOverlays || []).forEach(ov => {
      if (ov._fxOwner === uid) ov.remove();
    });
    this._fxOverlays = (this._fxOverlays || []).filter(ov => ov._fxOwner !== uid);
    (this._shellJobs || []).forEach(j => { if (j.owner === uid) j.dead = true; });
    this._shellJobs = (this._shellJobs || []).filter(j => j.owner !== uid);
    if (this._pendingShots) {
      for (const key of Object.keys(this._pendingShots)) {
        if (key.indexOf(uid + '|') === 0) {
          this._stopWaitBoom(this._pendingShots[key]);
          delete this._pendingShots[key];
        }
      }
    }
  }

  /* 击沉显示记录: 按 key|坐标 去重后追加(防消息重放/重复回包重复显示) */
  _sunkPush(target, recs) {
    const arr = (this._sunkByTarget[target] = this._sunkByTarget[target] || []);
    const shown = new Set(arr.map(q => q.key + '|' + q.r + ',' + q.c));
    for (const q of recs) {
      if (!q || !q.key) continue;
      const k = q.key + '|' + q.r + ',' + q.c;
      if (!shown.has(k)) { shown.add(k); arr.push(q); }
    }
  }

  /* 苍蝇: 开局随机位置 + 每回合向四方向随机游走一格(不出边界) */
  _flySpawn() {
    if (Core.flySpawn) return Core.flySpawn(this);   // 模组可覆盖
    return { r: Math.floor(Math.random() * A_BOARD),
             c: Math.floor(Math.random() * A_BOARD) };
  }
  _wanderFly(pos) {
    if (Core.flyWander) return Core.flyWander(pos, this);   // 模组可覆盖
    if (!pos) return pos;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dr, dc]) => [pos.r + dr, pos.c + dc])
      .filter(([fr, fc]) => fr >= 0 && fr < A_BOARD
        && fc >= 0 && fc < A_BOARD);
    if (!dirs.length) return pos;
    const [r, c] = dirs[Math.floor(Math.random() * dirs.length)];
    return { r, c };
  }

  /* 每 3s 刷新对局状态: 自愈回合显示(防卡"等待X开炮") */
  _stateTick() {
    if (this.mode === 'net' && this.sess && this.phase === 'battle') {
      if (!this.busy && this.sess.isMyTurn && this.sess.isMyTurn()
          && !this.myTurn) {
        this.myTurn = true;
        this.setStatus('轮到你开火：点击任意存活玩家的地图');
      }
      this._refreshPlayers();
      this._updateBanner();
      this._updateRings();
    }
    this._stateTimer = setTimeout(() => this._stateTick(), 3000);
  }

  _fireResult(item) {
    const { target, r, c } = item;
    const p = this._pendingShots
      && this._pendingShots[target + '|' + r + ',' + c];
    if (p) {   // 已有预放动画: 回应到了, 炮弹落定后再显示圈/叉
      p.resolved = true;
      if (p.landed) {
        this._stopWaitBoom(p);
        this._fireResultNow(item);
        this.drawAll();
      } else p.item = item;
      return;
    }
    this._fireResultNow(item);   // 无预放动画(晚到/兜底): 直接结算
  }

  /* 跨板炮弹: 从我方海图中心飞到目标格(页面上层覆盖画布, 弧线, 仅飞行) */
  _crossShellAnim(tcv, r, c, cb) {
    const src = this.mineC;
    if (!src || !tcv) { if (cb) cb(); return; }
    const s = src.getBoundingClientRect();
    const t = tcv.getBoundingClientRect();
    const sx = s.left + s.width / 2, sy = s.top + s.height / 2;
    const ex = t.left + (c + 0.5) * (t.width / A_BOARD);
    const ey = t.top + (r + 0.5) * (t.height / A_BOARD);
    const ov = document.createElement('canvas');
    ov.width = window.innerWidth; ov.height = window.innerHeight;
    ov.style.cssText = 'position:fixed;left:0;top:0;'
      + 'pointer-events:none;z-index:300;';
    document.body.appendChild(ov);
    ov._fxOwner = (tcv && tcv.dataset && tcv.dataset.uid) || null;
    if (ov._fxOwner) (this._fxOverlays = this._fxOverlays || []).push(ov);
    const octx = ov.getContext('2d');
    const t0 = performance.now(), DUR = 380;
    const seq = this._battleSeq || 0;
    const fly = now => {
      if ((this._battleSeq || 0) !== seq) { ov.remove(); return; }
      const k = Math.min(1, (now - t0) / DUR);
      const x = sx + (ex - sx) * k;
      const y = sy + (ey - sy) * k - Math.sin(k * Math.PI) * 60;
      octx.clearRect(0, 0, ov.width, ov.height);
      octx.fillStyle = '#222';
      octx.beginPath(); octx.arc(x, y, 6, 0, 7); octx.fill();
      if (k < 1) return requestAnimationFrame(fly);
      ov.remove();
      if (cb && (this._battleSeq || 0) === seq) cb();
    };
    requestAnimationFrame(fly);
  }

  /* 开火即放炮弹飞行(不等回应); 落定后无回应且未超时 -> 该格循环爆炸等待 */
  _startPendingShot(target, r, c) {
    if (!this._pendingShots) this._pendingShots = {};
    const key = target + '|' + r + ',' + c;
    this._stopWaitBoom(this._pendingShots[key]);
    const tcv = this._enemyCanvas(target);
    if (!tcv || !this._shellAnim) return;
    const seq = this._battleSeq || 0;
    const p = this._pendingShots[key] = {
      t0: Date.now(), landed: false, resolved: false, item: null,
      boomTimer: null,
    };
    const onLand = () => {
      if ((this._battleSeq || 0) !== seq) return;
      p.landed = true;
      if (p.item) {   // 回应先到: 落定即结算显示圈/叉 + 一次完整收尾爆炸
        this._fireResultNow(p.item);
        this.drawAll();
        this._boomFx(tcv, r, c, null);
      } else if (!p.resolved) {
        this._waitBoom(tcv, r, c, p, seq);   // 未回应未超时: 原地爆炸等待
      }
    };
    if (this.mineC) this._crossShellAnim(tcv, r, c, onLand);
    else this._shellAnim(tcv, r, c, 'attack', onLand, true);
  }
  _waitBoom(cv, r, c, p, seq) {
    if (p.resolved || (this._battleSeq || 0) !== seq) return;
    if (Date.now() - p.t0 > 6000) {   // 超时: 停止等待(回应晚到仍会补显示)
      p.timedOut = true;
      this.busy = false;
      return;
    }
    this._boomFx(cv, r, c);   // 该格炸一下(纯视觉)
    p.boomTimer = setTimeout(() => this._waitBoom(cv, r, c, p, seq), 700);
  }
  _stopWaitBoom(p) {
    if (p && p.boomTimer) { clearTimeout(p.boomTimer); p.boomTimer = null; }
  }
  /* 单格爆炸特效(页面覆盖层, 不污染棋盘; 回应后/退场即停止并自毁) */
  _boomFx(cv, r, c, p) {
    const t = cv.getBoundingClientRect();
    const cell = t.width / A_BOARD;
    const ov = document.createElement('canvas');
    ov.width = window.innerWidth; ov.height = window.innerHeight;
    ov.style.cssText = 'position:fixed;left:0;top:0;'
      + 'pointer-events:none;z-index:299;';
    document.body.appendChild(ov);
    ov._fxOwner = (cv && cv.dataset && cv.dataset.uid) || null;
    if (ov._fxOwner) (this._fxOverlays = this._fxOverlays || []).push(ov);
    const ctx = ov.getContext('2d');
    const t0 = performance.now(), DUR = 420;
    const x = t.left + (c + 0.5) * cell, y = t.top + (r + 0.5) * cell;
    const seq = this._battleSeq || 0;
    const boom = now => {
      const done = (p && p.resolved) || (this._battleSeq || 0) !== seq;
      const k = Math.min(1, (now - t0) / DUR);
      if (!done) {
        ctx.strokeStyle = 'rgba(255,120,20,' + (1 - k) + ')';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(x, y, 4 + k * cell, 0, 7); ctx.stroke();
        ctx.fillStyle = 'rgba(255,220,80,' + (0.9 * (1 - k)) + ')';
        ctx.beginPath(); ctx.arc(x, y, (1 - k) * cell * 0.4, 0, 7); ctx.fill();
      }
      if (k < 1 && !done) return requestAnimationFrame(boom);
      ov.remove();   // 覆盖层自毁: 棋盘无残留
    };
    requestAnimationFrame(boom);
  }

  _fireResultNow(item) {
    const { target, r, c, res, sunk, obj } = item;
    if (res === 'sunk' && Array.isArray(sunk) && sunk.length) {
      // 击沉: 记录物体信息(回包优先, 旧客户端退化用形状反推),
      // 移除这些格的圈叉标记(改显物体图像)
      const rec = this._objRec(obj, sunk);
      if (rec && target != null) this._sunkPush(target, [rec]);
      // 击中苍蝇: 攻击方亮出苍蝇图像(被击杀凭据)
      if (item.fly && target != null)
        this._sunkPush(target, [{ key: 'fly', rot: 0, mirror: 0,
                                  r: item.r, c: item.c }]);
      // 每层都检: 服务器枚举的已达"全打出"暴露物体一并显示(去重)
      if (Array.isArray(item.exposed) && target != null)
        this._sunkPush(target, item.exposed
          .filter(ex => Array.isArray(ex) && OBJECTS[ex[0]])
          .map(ex => ({ key: OBJECTS[ex[0]].key, rot: ((ex[3] % 4) + 4) % 4,
            mirror: Math.floor(ex[3] / 4) ? 1 : 0, r: ex[1], c: ex[2] })));
      // 圈叉数据保留(不删): 击沉图像绘制时压住这些格(_sunkSkip)
    } else {
      if (target)
        this.otherMoves[this.uid + '|' + target + '|' + r + ',' + c] =
          res === 'miss' ? 'miss' : 'hit';
      this.myMoves[r + ',' + c] = res === 'hit' ? 'hit' : 'miss';
    }
    this.busy = false;
    if (res === 'hit' || res === 'sunk') {
      // 打中成叉不消化配额 -> 连击(权威方只在未命中时换人)
      this.myTurn = true;
      this.setStatus('命中！继续开火');
    } else {
      this.myTurn = false;
      this.setStatus('未命中，按顺序换人…');
    }
    this._refreshPlayers();
    this.drawAll();
  }

  /* 第三方视角: 他人互射的结果 —— 记录标记并在目标板播动画(仅客户端) */
  _otherResult(item) {
    const { target, r, c, res, shooter } = item;
    if (!target) return;
    const tcv = this._enemyCanvas(target);
    const apply = () => {
      this.otherMoves[shooter + '|' + target + '|' + r + ',' + c] =
        res === 'miss' ? 'miss' : 'hit';
      this._refreshPlayers(); this.drawAll();
    };
    if (this._shellAnim && tcv && this.phase === 'battle') {
      this._shellAnim(tcv, r, c, 'attack', apply); return;
    }
    apply();
  }

  /* ================= 线下轮战(热座): 多人一屏轮流操作 ================= */
  startHotseat(n) {
    n = Math.min(16, Math.max(2, n | 0 || 2));
    this.mode = 'hs'; this.phase = 'hs-handoff';
    this.flyOn = _modsFlyEnabled();   // 苍蝇由模组启用(fly_mod)
    this.hs = { n, idx: 0, order: [], turn: 0, boards: [] };
    const hsTerrain = genTerrain();   // 轮战: 全员共用一张地图
    for (let i = 0; i < n; i++)
      this.hs.order.push({
        uid: 'hs' + (i + 1), name: '玩家' + (i + 1),
        terrain: hsTerrain, objs: OBJECTS.map(d => new AObject(d)),
        moves: {}, fly: this.flyOn ? this._flySpawn() : null,
        alive: true,
      });
    this._show('lobby', false); this._show('game', true);
    this._show('shipbar', true); this._show('exitBtn', true);
    this._show('revealBtn', false);
    const cb = $('confirmBtn'); if (cb) cb.disabled = true;
    this._hsPanel();
    this._hsHandoff();
  }

  /* 多板容器: 隐藏"我的海图/敌方海图"两块, 动态建 N 块公开海图 */
  _hsPanel() {
    const bd = $('boards');
    let wrap = $('hsWrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'hsWrap';
      wrap.style.padding = '8px';
    }
    const { per, avail, need } = this._applyBoardGrid(wrap, 44);
    console.log('[hsLayout] 轮战海图网格: 可用=' + avail + 'px 每板='
      + need + 'px 列数=' + per);
    /* 网页宽度/缩放变化即时刷新(仅改列数, 不重建板子) */
    if (typeof window !== 'undefined' && !window._hsGridBound) {
      window._hsGridBound = true;
      window.addEventListener('resize', () => {
        const w2 = document.getElementById('hsWrap');
        if (!w2 || !window.game || !window.game.hs) return;
        window.game._applyBoardGrid(w2, 44);
        window.game.drawAll();   // 列数变了: emoji 环等贴板组件随位刷新
        console.log('[hsLayout] 缩放重排: 列数='
          + w2.style.gridTemplateColumns.match(/\d+/) [0]);
      });
    }
    wrap.innerHTML = '';
    this.hs.boards = [];
    for (const P of this.hs.order) {
      const box = document.createElement('div');
      box.className = 'boardbox';   // 统一由 _applyBoardGrid 约束宽度
      box.style.cssText = 'text-align:center;position:relative;'
        + 'padding:22px 20px 24px;';
      const t = document.createElement('div');
      t.textContent = P.name;
      t.style.cssText = 'font-weight:bold;padding:0 0 20px;color:#cfe0ee;';
      const cv = document.createElement('canvas');
      cv.width = cv.height = A_BOARD * CELL;
      cv.style.touchAction = 'manipulation';
      box.append(t, cv);
      wrap.appendChild(box);
      cv.onpointerdown = e => {
        const p = this._cellAt(cv, e);
        if (p) this._hsClick(P, p[0], p[1]);
      };
      this.hs.boards.push({ P, cv, t, box });
    }
    if (bd) {
      for (const el of bd.children)
        if (el.id !== 'hsWrap' && el.style) el.style.display = 'none';
      bd.appendChild(wrap);
    } else {
      const g = $('game') || document.body;
      g.appendChild(wrap);
    }
    if (this.mineC) {
      const c2 = this.mineC.getContext('2d');
      c2.clearRect(0, 0, this.mineC.width, this.mineC.height);
    }
  }

  /* 热座视图切换: 部署期显示标准双板(mineC), 开战期显示公开多板 */
  _hsShowStd(show) {
    const bd = $('boards');
    if (bd) for (const el of bd.children)
      if (el.id !== 'hsWrap' && el.style)
        el.style.display = show ? '' : 'none';
    const w = $('hsWrap');
    if (w) w.style.display = show ? 'none' : 'flex';
  }

  /* emoji 环: 贴地图外沿 8 枚(不挡格); box 需相对定位 */
  _setRing(box, mark) {
    if (!box) return;
    if (!box.style.position) box.style.position = 'relative';
    const rcv = box.querySelector('canvas');
    if (!rcv) return;
    let ring = box._ring;
    if (!ring) {
      ring = document.createElement('div');
      ring.style.cssText = 'position:absolute;pointer-events:none;'
        + 'font-size:18px;line-height:1;';
      const pos = [
        ['50%', '0', 'translate(-50%,-100%)'],
        ['50%', '100%', 'translate(-50%,100%)'],
        ['0', '50%', 'translate(-100%,-50%)'],
        ['100%', '50%', 'translate(0,-50%)'],
        ['0', '0', 'translate(-100%,-100%)'],
        ['100%', '0', 'translate(0,-100%)'],
        ['0', '100%', 'translate(-100%,100%)'],
        ['100%', '100%', 'translate(0,100%)'],
      ];
      ring._spans = pos.map(([l, t, tr]) => {
        const s = document.createElement('span');
        s.style.cssText = 'position:absolute;left:' + l + ';top:' + t
          + ';transform:' + tr + ';';
        ring.appendChild(s);
        return s;
      });
      box.appendChild(ring);
      box._ring = ring;
    }
    // 紧贴海图边 2px(随 canvas 在 box 内位置; 标题留在环外)
    ring.style.left = (rcv.offsetLeft - 2) + 'px';
    ring.style.top = (rcv.offsetTop - 2) + 'px';
    ring.style.width = (rcv.offsetWidth + 4) + 'px';
    ring.style.height = (rcv.offsetHeight + 4) + 'px';
    if (ring._mark === mark) return;   // 未变化不写 DOM(drawAll 高频调用)
    ring._mark = mark;
    for (const s of ring._spans) s.textContent = mark || '';
  }

  /* 顶部中上常驻提示(全模式): 该谁开炮 */
  _updateBanner() {
    if (typeof document === 'undefined') return;
    let bn = document.getElementById('hsBanner');
    if (this.phase !== 'battle') {
      if (bn) bn.style.display = 'none';
      return;
    }
    if (!bn) {
      bn = document.createElement('div'); bn.id = 'hsBanner';
      bn.style.cssText = 'position:fixed;top:6px;left:50%;'
        + 'transform:translateX(-50%);z-index:150;'
        + 'background:rgba(11,28,44,0.92);color:#ffd54a;'
        + 'padding:6px 18px;border-radius:16px;font-size:15px;'
        + 'font-weight:bold;pointer-events:none;';
      document.body.appendChild(bn);
    }
    let txt = '';
    if (this.mode === 'ai')
      txt = this.myTurn ? '轮到你开炮' : 'AI 正在瞄准…';
    else if (this.mode === 'net' && this.sess) {
      const cu = this.sess.current ? this.sess.current() : null;
      txt = this.myTurn ? '轮到你开炮'
        : (cu && this.sess.members.get(cu)
          ? '等待 ' + this.sess.members.get(cu).name + ' 开炮…'
          : '等待对方开炮…');
    }
    bn.style.display = txt ? 'block' : 'none';
    if (txt) bn.textContent = txt;
  }

  /* AI/联机: 攻击者(当前回合方)周围 ⚔, 可被攻击者周围 💣(仅客户端显示) */
  _updateRings() {
    if (typeof document === 'undefined') return;
    const SWORD = '\u2694\uFE0F', BOMB = '\uD83D\uDCA3';
    if (this.mode === 'ai') {
      const cv = document.querySelector('canvas[data-uid="ai"]');
      if (cv) this._setRing(cv.parentElement, this.myTurn ? BOMB : SWORD);
      if (this.mineC)
        this._setRing(this.mineC.parentElement, this.myTurn ? SWORD : BOMB);
      return;
    }
    if (this.mode === 'net' && this.sess && this.sess.members) {
      const att = this.sess.current ? this.sess.current() : null;
      document.querySelectorAll('canvas[data-uid]').forEach(cv => {
        const u = cv.dataset.uid;
        const m = this.sess.members.get(u);
        const mark = u === att ? SWORD
          : (m && m.role === 'player' && m.alive !== false ? BOMB : '');
        this._setRing(cv.parentElement, mark);
      });
      if (this.mineC)
        this._setRing(this.mineC.parentElement,
          this.myTurn ? SWORD
            : (att && att !== this.sess.myUid ? BOMB : ''));
    }
  }

  _hsCleanup() {
    if (this._hsHandoffKey) {   // 交接遮罩的回车监听一并摘除
      window.removeEventListener('keydown', this._hsHandoffKey);
      this._hsHandoffKey = null;
    }
    const w = $('hsWrap'); if (w) w.remove();
    const ov = $('hsOv'); if (ov) ov.remove();
    const bn = $('hsBanner'); if (bn) bn.remove();
    const bd = $('boards');
    if (bd) for (const el of bd.children)
      if (el.style) el.style.display = '';
    this.hs = null;
  }

  /* 交接遮罩: 防下一位部署被窥视 */
  _hsHandoff() {
    const P = this.hs.order[this.hs.idx];
    this.phase = 'hs-handoff';
    this.terrain = P.terrain; this.myObjs = P.objs;
    this.myMoves = {}; this.enemyMoves = {}; this._sunkByTarget = {};
    // 部署期可见自己苍蝇(开战后各板隐藏)
    this.myFly = this.flyOn ? P.fly : null;
    this.aiFly = null;
    this.dragging = null; this.ghost = null; this._removeGhost();
    const cb = $('confirmBtn'); if (cb) cb.disabled = true;
    let ov = $('hsOv');
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'hsOv';
      ov.style.cssText = 'position:fixed;inset:0;z-index:200;background:#0b1c2c;'
        + 'display:flex;flex-direction:column;gap:14px;align-items:center;'
        + 'justify-content:center;color:#dfe9f3;font-size:18px;';
      document.body.appendChild(ov);
    }
    ov.style.display = 'flex';
    ov.textContent = '';
    const h = document.createElement('div');
    h.textContent = '请把设备交给 ' + P.name + '（其他人回避，不要偷看部署）';
    const b = document.createElement('button');
    b.textContent = '我是' + P.name + '，开始部署';
    b.style.cssText = 'font-size:16px;padding:10px 22px;';
    b.onclick = () => {
      if (this._hsHandoffKey) {
        window.removeEventListener('keydown', this._hsHandoffKey);
        this._hsHandoffKey = null;
      }
      ov.style.display = 'none';
      this.phase = 'deploy';
      this._hsShowStd(true);          // 部署期显示标准"我的海图"板
      this._show('shipbar', true);
      this.setStatus(P.name + '：从下方拖动物体部署，全部就位后点确认部署');
      this.drawAll();
    };
    const x = document.createElement('button');
    x.textContent = '退出对战';
    x.style.cssText = 'font-size:13px;padding:6px 16px;margin-top:4px;'
      + 'background:#26303e;color:#9ab;border:1px solid #456;'
      + 'border-radius:4px;cursor:pointer;';
    x.onclick = () => {
      if (this._hsHandoffKey) {
        window.removeEventListener('keydown', this._hsHandoffKey);
        this._hsHandoffKey = null;
      }
      this._exitGame();
    };
    ov.append(h, b, x);
    // 回车 = "我是玩家n，开始部署"(交接遮罩显示时生效)
    if (this._hsHandoffKey) window.removeEventListener('keydown', this._hsHandoffKey);
    this._hsHandoffKey = e => {
      if (e.key === 'Enter' && this.phase === 'hs-handoff') b.onclick();
    };
    window.addEventListener('keydown', this._hsHandoffKey);
    this._hsDrawAll();
  }

  _hsConfirm() {
    // 统一校验(按钮与 Enter 同路): 全部摆好且合法才进入下一环节, 否则不提交
    this.dragging = null; this.ghost = null; this._removeGhost();
    if (!this._deployCheck()) return;
    if (this.hs.idx + 1 < this.hs.n) { this.hs.idx++; this._hsHandoff(); return; }
    this._hsBattle();
  }

  _hsBattle() {
    this.phase = 'battle'; this.hs.turn = 0;
    try { _modsBarRender(); } catch (e) {}   // 图标条随模式换位
    this._battleFlash();   // 开战 emoji 闪现淡出
    const ov = $('hsOv'); if (ov) ov.style.display = 'none';   // 收起交接遮罩
    this._hsShowStd(false);          // 开战: 收起标准双板, 显示公开多板
    this._show('shipbar', false);
    const cb = $('confirmBtn'); if (cb) cb.disabled = true;
    this._hsSyncTurnUI();
    this.setStatus(this.hs.order[0].name + ' 先手：点任意其他玩家的海图开炮'
      + (this.flyOn ? '（本局含苍蝇：打中苍蝇直接出局，别打自己的苍蝇）' : ''));
    this._hsDrawAll();
  }

  _hsCur() {
    const o = this.hs.order;
    for (let k = 0; k < o.length; k++) {
      const P = o[(this.hs.turn + k) % o.length];
      if (P.alive) return P;
    }
    return null;
  }

  _hsSyncTurnUI() {
    if (!this.hs || !this.hs.boards) return;
    const cur = this._hsCur();
    let bn = $('hsBanner');
    if (!bn) {
      bn = document.createElement('div'); bn.id = 'hsBanner';
      bn.style.cssText = 'position:fixed;top:6px;left:50%;'
        + 'transform:translateX(-50%);z-index:150;'
        + 'background:rgba(11,28,44,0.92);color:#ffd54a;'
        + 'padding:6px 18px;border-radius:16px;font-size:15px;'
        + 'font-weight:bold;pointer-events:none;';
      document.body.appendChild(bn);
    }
    if (this.phase === 'battle' && cur) {
      bn.style.display = 'block';
      bn.textContent = '轮到 ' + cur.name + ' 开炮（点其他玩家的海图）';
    } else bn.style.display = 'none';
    for (const b of this.hs.boards) {
      b.t.textContent = b.P.name + (b.P.alive ? '' : '(出局)')
        + (b.P === cur ? ' ←当前' : '');
      b.t.style.color = b.P === cur ? '#ffd54a' : '#cfe0ee';
      // emoji 环: 当前操作者=⚔, 可被攻击者=💣(地图外沿, 不挡格)
      this._setRing(b.box, b.P === cur ? '\u2694\uFE0F'
        : (b.P.alive ? '\uD83D\uDCA3' : ''));
    }
  }

  _hsClick(P, r, c) {
    if (this.phase !== 'battle' || this.busy) return;
    const me = this._hsCur();
    if (!me) return;
    if (P === me) { this.setStatus('不能打自己的海图'); return; }
    if (!P.alive) return;
    if (P.moves[r + ',' + c]) {
      this.setStatus('不能重复开火已打过的位置'); return;
    }
    this.busy = true;
    // 开炮动画保留: 炮弹落在目标板后再结算
    const hb = this.hs.boards.find(q => q.P === P);
    const hcv = hb && hb.cv;
    if (hcv && this._shellAnim) {
      this._shellAnim(hcv, r, c, 'attack', () => this._hsResolve(P, r, c, me));
      return;
    }
    this._hsResolve(P, r, c, me);
  }

  _hsResolve(P, r, c, me) {
    // 苍蝇: 打中 -> 直接出局(苍蝇位置隐藏, 打到即判)
    if (this.flyOn && P.fly && P.fly.r === r && P.fly.c === c) {
      P.moves[r + ',' + c] = 'hit';
      P.alive = false;
      this.setStatus('打中 ' + P.name + ' 的苍蝇！' + P.name + ' 直接出局');
      const fhb = this.hs.boards.find(q => q.P === P);
      this._execAnim(fhb && fhb.cv, () => this._hsAfterShot(me, false));
      return;
    }
    // 打炮不分层: 落点压着的所有物体一并记命中, 新达标者显示图像
    const covers = P.objs.filter(o => o.placed
      && o.cells().some(([rr, cc]) => rr === r && cc === c));
    const alive = covers.filter(o => !o.sunk());
    for (const o of covers) o.hits.add(r + ',' + c);
    const newly = alive.filter(o => o.sunk());
    const res = alive.length ? (newly.length ? 'sunk' : 'hit') : 'miss';
    // 圈叉数据保留(绘制被击沉图像压住)
    P.moves[r + ',' + c] = res === 'miss' ? 'miss' : 'hit';
    if (newly.length)
      this._sunkPush(P.uid, newly.map(o => ({ key: o.key, rot: o.rot,
        mirror: o.mirror, r: o.r, c: o.c })));
    let msg = me.name + ' -> ' + P.name + '：' + (res === 'miss' ? '未命中'
      : res === 'sunk' ? '击沉 ' + newly.length + ' 个物体！' : '命中！继续开火');
    const dead = res !== 'miss' && P.objs.every(o => !o.placed || o.sunk());
    if (dead) {
      P.alive = false;
      msg += ' —— ' + P.name + ' 出局！';
    }
    this.setStatus(msg);
    const dhb = dead ? this.hs.boards.find(q => q.P === P) : null;
    if (dhb && dhb.cv)
      this._execAnim(dhb.cv, () => this._hsAfterShot(me, false));
    else
      this._hsAfterShot(me, res !== 'miss' && P.alive);
  }

  _hsAfterShot(me, keepTurn) {
    // 每炮结算后: 全场苍蝇各游走一格
    if (this.flyOn)
      for (const p of this.hs.order)
        if (p.alive) p.fly = this._wanderFly(p.fly);
    const aliveN = this.hs.order.filter(p => p.alive).length;
    if (aliveN <= 1) {
      const w = this.hs.order.find(p => p.alive);
      this.busy = false;
      this._endGame(w ? w.name + ' 获胜！' : '平局', w ? w.uid : null);
      return;
    }
    if (!keepTurn) {
      const o = this.hs.order;
      const k = o.indexOf(me);
      for (let i = 1; i <= o.length; i++) {
        const q = o[(k + i) % o.length];
        if (q.alive) { this.hs.turn = o.indexOf(q); break; }
      }
    }
    this.busy = false;
    this._hsSyncTurnUI();
    this._hsDrawAll();
  }

  _hsDrawAll() {
    if (!this.hs || !this.hs.boards) return;
    for (const b of this.hs.boards) this._hsBoard(b.cv, b.P);
    this._hsSyncTurnUI();   // emoji 环由 _setRing 贴图外沿(DOM)
  }

  /* 单板: 公开海图 —— 隐藏部署答案(物体与苍蝇不显示), 仅地形+圈叉保留
   * +击沉图像(打出来才亮) */
  _hsBoard(cv, P) {
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (let r = 0; r < A_BOARD; r++)
      for (let c = 0; c < A_BOARD; c++) {
        ctx.fillStyle = P.terrain[r][c] ? '#e8c877' : '#6fb3d9';
        ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
      }
    // 战败即亮: 玩家出局立即亮出其部署(不等终局); over 全部亮出(含最后战败者与胜者)
    if (this.phase === 'over' || P.alive === false) {
      const sunkKeys = new Set((this._sunkByTarget[P.uid] || [])
        .map(q => q.key).filter(Boolean));
      for (const o of P.objs)
        if (o.placed) this._drawObjImg(ctx, o.key, o.rot, o.mirror, o.r, o.c,
          null, sunkKeys.has(o.key));   // 被打出来的显示 killed_img
      if (this.flyOn && P.fly)
        this._drawObjImg(ctx, 'fly', 0, 0, P.fly.r, P.fly.c);
    }
    const recs = (this._sunkByTarget[P.uid] || []).filter(q => q.key);
    for (const q of recs)
      this._drawObjImg(ctx, q.key, q.rot, q.mirror, q.r, q.c, 1, true);
    this._drawMarks(ctx, P.moves, _sunkSkip(recs));
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
    for (let i = 1; i < A_BOARD; i++) {
      ctx.beginPath();
      ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, A_BOARD * CELL);
      ctx.moveTo(0, i * CELL); ctx.lineTo(A_BOARD * CELL, i * CELL);
      ctx.stroke();
    }
  }

  _applyResult(item) {
    const { r, c } = item;
    // 开炮动画: 炮弹落在我方海图后再结算
    if (this._shellAnim && this.mineC && this.phase === 'battle') {
      this._shellAnim(this.mineC, r, c, 'attack',
        () => this._applyResultNow(item));
      return;
    }
    this._applyResultNow(item);
  }

  _applyResultNow(item) {
    const { r, c, res, shooter, sunk } = item;
    if (item.fly) {   // 我方苍蝇被打中: 不涉及其他物体, 服务器已判阵亡
      this.enemyMoves[r + ',' + c] = 'hit';
      this.setStatus('你的苍蝇被打中，阵亡！');
      this.drawAll();
      return;
    }
    if (res !== 'miss') {
      // 打炮不分层: 落点压着的所有覆盖物体一并记命中(本地显示用,
      // 权威命中以服务器 state 同步为准); 圈叉数据保留不删
      const covers = this.myObjs.filter(o => o.placed
        && o.cells().some(([rr, cc]) => rr === r && cc === c));
      for (const o of covers) o.hits.add(r + ',' + c);
      this.enemyMoves[r + ',' + c] = 'hit';
      if (this._allSunk()) {
        this.sess.eliminateMe('全部物体被击沉', shooter);
        this._execAnim(this.mineC,
          () => this._endGame('你的物体全部被击沉…', shooter));
        return;
      }
    } else {
      this.enemyMoves[r + ',' + c] = 'miss';
    }
    this.setStatus(res === 'sunk' ? '我方一个物体被击沉！'
      : res === 'hit' ? '被命中，攻击方继续开火…' : '对方未命中，按顺序换人…');
    this.drawMine();
  }

  _incomingMove(shooter, r, c) {
    if (this.phase !== 'battle') return;
    if (this.tp && this.tp.kind === 'ws') return;   // 服务器判定等 result
    // 开炮动画: 炮弹落在我方海图后再结算
    if (this._shellAnim && this.mineC) {
      this._shellAnim(this.mineC, r, c, 'attack',
        () => this._incomingMoveNow(shooter, r, c));
      return;
    }
    this._incomingMoveNow(shooter, r, c);
  }

  _incomingMoveNow(shooter, r, c) {
    // 苍蝇(P2P/Mesh 自判): 打中我方苍蝇 -> 我立即被击杀(不管其他物体)
    if (this.flyOn && this.myFly && (Core.flyHit
        ? !!Core.flyHit({ r, c }, this.myFly, this)
        : (r === this.myFly.r && c === this.myFly.c))) {
      this.enemyMoves[r + ',' + c] = 'hit';
      this.setStatus('你的苍蝇被打中，阵亡！');
      this.drawAll();
      this.sess.reportResult(shooter, r, c, 'sunk', [], null, true);
      this.sess.eliminateMe('苍蝇被击中', shooter);
      this._execAnim(this.mineC,
        () => this._endGame('你的苍蝇被打中，你被击杀…', shooter));
      return;
    }
    // 一炮全记: 落点压着的所有物体(跨层)一并记命中; 每物体独立"全打出"
    const covers = this.myObjs.filter(o => o.placed
      && o.cells().some(([rr, cc]) => rr === r && cc === c));
    const alive = covers.filter(o => !o.sunk());
    for (const o of covers) o.hits.add(r + ',' + c);   // 圈叉数据保留不删
    const newly = alive.filter(o => o.sunk() && !o._reported);
    for (const o of newly) o._reported = true;
    const res = alive.length ? (newly.length ? 'sunk' : 'hit') : 'miss';
    this.enemyMoves[r + ',' + c] = res === 'miss' ? 'miss' : 'hit';
    if (this._allSunk()) {
      this.sess.eliminateMe('全部物体被击沉', shooter);
      this._execAnim(this.mineC,
        () => this._endGame('你的物体全部被击沉…', shooter));
      return;
    }
    // 回包: 首个新"全打出"物体(序号/位置/朝向), 其余经 exposed 补报
    const first = newly[0] || null;
    const idx = first ? OBJECTS.findIndex(d => d.key === first.key) : -1;
    const exposed = newly.slice(1).map(o => [
      OBJECTS.findIndex(d => d.key === o.key),
      o.r, o.c, o.rot + o.mirror * 4]);
    this.sess.reportResult(shooter, r, c, res,
      res === 'sunk' && first ? first.cells() : [],
      res === 'sunk' && first && idx >= 0
        ? [idx, first.r, first.c, first.rot + first.mirror * 4] : null,
      false, exposed);
    this.setStatus(res === 'sunk' ? '我方一个物体被击沉！'
      : res === 'hit' ? '被命中，攻击方继续开火…' : '对方未命中，按顺序换人…');
    this.drawMine();
  }

  _allSunk() { return this.myObjs.every(o => !o.placed || o.sunk()); }

  /* ---------- AI 模式 ---------- */
  fireAI(r, c) {
    if (this.phase !== 'battle' || !this.myTurn || this.busy) return;
    if (this.myMoves[r + ',' + c]) return;
    // 苍蝇机制: 打中 AI 的苍蝇 -> AI 立即被击杀(不管其他物体)
    if (this.flyOn && this.aiFly && r === this.aiFly.r
        && c === this.aiFly.c) {
      this.busy = true; this.myTurn = false;
      this.myMoves[r + ',' + c] = 'hit';
      this._sunkPush('ai', [{ key: 'fly', rot: 0, mirror: 0, r, c }]);
      this.setStatus('打中苍蝇！AI 直接阵亡');
      this._execAnim(this._enemyCanvas('ai'),
        () => this._endGame('你击中了 AI 的苍蝇，直接获胜！', 'me'));
      return;
    }
    this.busy = true;   // 动画期间环/开火方不变, 炮弹落定后才切换(见回调)
    // 打炮不分层: 落点压着的所有覆盖物体(同层/跨层)一并记命中;
    // 每个物体独立检测"全打出"(命中覆盖全部格), 新达标者显示图像
    const covers = this.enemyObjs.filter(o => o.placed
      && o.cells().some(([rr, cc]) => rr === r && cc === c));
    const alive = covers.filter(o => !o.sunk());   // 尚未全打出的
    for (const o of covers) o.hits.add(r + ',' + c);   // 记录命中(数据保留)
    const newly = alive.filter(o => o.sunk() && !o._reported);
    for (const o of newly) o._reported = true;
    // 全打完的格子再打: 无新命中 -> 按未命中(消耗配额)
    const res = alive.length ? (newly.length ? 'sunk' : 'hit') : 'miss';
    // 立即记录落点标记(数据保留): 已显示图像的格子因有标记而不可重打
    this.myMoves[r + ',' + c] = res === 'miss' ? 'miss' : 'hit';
    // 先播炮弹动画, 落点爆炸后再结算
    const cv = this._enemyCanvas('ai');
    this._shellAnim(cv, r, c, 'attack', () => {
      if (res === 'sunk') {
        // 新达标物体图像入列显示(去重); 圈叉数据保留 —— 绘制时被图像压住
        this._sunkPush('ai', newly.map(o =>
          ({ key: o.key, rot: o.rot, mirror: o.mirror, r: o.r, c: o.c })));
      } else {
        this.myMoves[r + ',' + c] = res === 'hit' ? 'hit' : 'miss';
      }
    this.drawAll();
    setTimeout(() => {
      if (!this.mode) return;   // 已退出对战: 丢弃上一场结算回调
      this.busy = false;
      if (this.flyOn) {   // 每回合结算后苍蝇游走, 我方海图刷新
        this.myFly = this._wanderFly(this.myFly);
        this.aiFly = this._wanderFly(this.aiFly);
      }
      if (this.enemyObjs.every(o => !o.placed || o.sunk())) {
        this._execAnim(this._enemyCanvas('ai'),
          () => this._endGame('你击沉了对方全部物体，获胜！', 'me'));
        return;
      }
      if (res !== 'miss') {
        this.myTurn = true;
        this.setStatus('命中！继续点击开火');
        this.ai.register(r, c, res, newly.length ? newly[0].cells() : []);
      } else {
        this.myTurn = false;   // 炮弹落定后才切换开火方(动画期间环不变)
        this.setStatus('未命中，AI 回合…');
        this._scheduleAI(600);
      }
      this.drawAll();
      }, 350);
    });
  }

  _scheduleAI(delay) {
    clearTimeout(this.aiJob);
    this.aiJob = setTimeout(() => this._aiTurn(), delay);
  }

  /* AI 瞄准(概率枚举): AI 能合法看见已亮出(击沉)的物体类型与位置 ——
   * 排除这些物体类型与格子(减少候选物体/排除冲突位), 按剩余未结算叉的
   * 周围窗口枚举可能放置(不与未命中/已沉格冲突), 候选>10 或枚举完即停,
   * 优先打不在亮出物体里的覆盖数最大格开火验证 */
  _aiPick() {
    const misses = new Set(), sunkCells = new Set(this._aiSunkCells || []),
      hits = new Set();
    for (const [k, v] of Object.entries(this.enemyMoves)) {
      if (v === 'miss') misses.add(k);
      else if (v === 'hit' && !sunkCells.has(k)) hits.add(k);
    }
    // 只在有未结算命中(叉)时做概率枚举; 开局/无线索交回原策略(省时)
    if (!hits.size) return null;
    const alive = OBJECTS.filter(d =>
      !(this._aiSunkKeys || []).includes(d.key));
    const score = new Map();
    const bump = k => score.set(k, (score.get(k) || 0) + 1);
    // 只枚举叉周围窗口(各向扩 4 格, 覆盖最大形状+支撑链)
    const hr = [], hc = [];
    for (const k of hits) { const p = k.split(','); hr.push(+p[0]); hc.push(+p[1]); }
    const r0 = Math.max(0, Math.min(...hr) - 4);
    const r1 = Math.min(A_BOARD - 1, Math.max(...hr) + 4);
    const c0 = Math.max(0, Math.min(...hc) - 4);
    const c1 = Math.min(A_BOARD - 1, Math.max(...hc) + 4);
    const cands = [];
    const t0 = Date.now();   // 硬上限: 枚举 >2.5s 立即停, 用当前可能性开火
    enumLoop:
    for (const d of alive) {
      const isMonkey = _landAnimal(d.key);
      for (let ori = 0; ori < 8; ori++)
        for (let r = r0; r <= r1; r++)
          for (let c = c0; c <= c1; c++) {
            const o = makeObj(d.key, d.cells, r, c, ori);
            const cells = o.cells().map(p => p.join(','));
            let ok = true;
            for (const k of cells)
              if (misses.has(k) || sunkCells.has(k)) { ok = false; break; }
            if (!ok) continue;
            if (Date.now() - t0 > 2500) break enumLoop;   // 到点即停: 开火验证最佳点位
            // 地形先验: 猴=全陆 / 海物=全海; 压车位未知 ——
            // 非纯地形位仅在有命中线索(必在支撑上)时保留
            const pure = this.terrain && cells.every(([rr, cc]) =>
              isMonkey ? this.terrain[rr][cc] : !this.terrain[rr][cc]);
            let cover = 0;
            for (const k of cells) if (hits.has(k)) cover++;
            if (!pure && !cover) continue;
            cands.push({ cells, cover });
            if (cands.length > 10) break enumLoop;   // 候选足够: 开火验证最佳点位
          }
    }
    if (!cands.length) return null;
    // 有未结算命中: 只枚举能补中的方案(连击优先)
    const hitCands = cands.filter(x => x.cover > 0);
    const pool = hits.size && hitCands.length ? hitCands : cands;
    for (const x of pool) for (const k of x.cells) bump(k);
    // 车支撑区偏置: 车可能出现的格(合法陆基平衡位, 且不与未命中/已沉格冲突)
    // 及其周围 1 格 —— 物体可靠车支撑(车里/上层), 这些未打过的格 +1 偏向;
    // 命中覆盖仍是主导(覆盖数计分更高), 偏置只影响同分或无覆盖时的选择
    const tz = new Set();
    const tD = OBJECTS.find(d => d.key === 'train');
    if (tD && this.terrain) {
      for (let ori = 0; ori < 8; ori++)
        for (let r = 0; r < A_BOARD; r++)
          for (let c = 0; c < A_BOARD; c++) {
            const to = makeObj('train', tD.cells, r, c, ori);
            const tcs = to.cells();
            let tok = true;
            for (const [rr, cc] of tcs) {
              if (rr < 0 || rr >= A_BOARD || cc < 0 || cc >= A_BOARD
                  || misses.has(rr + ',' + cc) || sunkCells.has(rr + ',' + cc)) {
                tok = false; break;
              }
            }
            if (tok && _trainBalanced(tcs, this.terrain))
              for (const [rr, cc] of tcs) tz.add(rr + ',' + cc);
          }
    }
    if (tz.size) {
      const nearTrain = k => {
        if (tz.has(k)) return true;
        const q = k.split(','), r = +q[0], c = +q[1];
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) {
            const rr = r + dr, cc = c + dc;
            if (rr >= 0 && rr < A_BOARD && cc >= 0 && cc < A_BOARD
                && tz.has(rr + ',' + cc)) return true;
          }
        return false;
      };
      for (let r = 0; r < A_BOARD; r++)
        for (let c = 0; c < A_BOARD; c++) {
          const k = r + ',' + c;
          if (!this.enemyMoves[k] && nearTrain(k)) bump(k);
        }
    }
    // 优先打"不在已打出(击沉亮出)物体里"的叉周围可能格 ——
    // 亮出物体的格子再打必是 miss, 不浪费炮弹; 次选任意未打过的可能格
    let best = null, bs = -1, best2 = null, bs2 = -1;
    for (const [k, s] of score) {
      if (this.enemyMoves[k]) continue;
      if (!sunkCells.has(k) && s > bs) { bs = s; best = k; }
      if (s > bs2) { bs2 = s; best2 = k; }
    }
    best = best || best2;
    return best ? best.split(',').map(Number) : null;
  }

  /* 玩家思考期间预计算 AI 下一手(空闲时算好, 轮到 AI 即时开炮) */
  _aiPrecompute() {
    if (this.mode !== 'ai' || this.phase !== 'battle' || this.myTurn) return;
    clearTimeout(this._aiPreJob);
    this._aiPreJob = setTimeout(() => {
      if (this.mode !== 'ai' || this.phase !== 'battle' || this.myTurn) return;
      try { this._aiPreMv = this._aiPick() || this.ai.choose(); }
      catch (e) { this._aiPreMv = null; }
    }, 300);
  }

  _aiTurn() {
    if (this.phase !== 'battle') return;
    let mv = this._aiPreMv; this._aiPreMv = null;   // 优先用预计算结果
    if (!mv) {
      try { mv = this._aiPick(); }          // 概率枚举优先
      catch (e) { mv = null; }              // 枚举异常不挂起回合: 退回原策略
    }
    if (!mv) mv = this.ai.choose();   // 枚举无解时退回原策略
    if (!mv) { this._endGame('AI 无处可点，你获胜！', 'me'); return; }
    let [r, c] = mv;
    // 不可重复开火: 落点已打过则重选未打过的格
    if (this.enemyMoves[r + ',' + c]) {
      let alt = null;
      for (let t = 0; t < 500 && !alt; t++) {
        const rr = Math.floor(Math.random() * A_BOARD);
        const cc = Math.floor(Math.random() * A_BOARD);
        if (!this.enemyMoves[rr + ',' + cc]) alt = [rr, cc];
      }
      if (alt) [r, c] = alt;
    }
    // 苍蝇机制: AI 打中我方苍蝇 -> 我立即被击杀(不管其他物体)
    if (this.flyOn && this.myFly && (Core.flyHit
        ? !!Core.flyHit({ r, c }, this.myFly, this)
        : (r === this.myFly.r && c === this.myFly.c))) {
      this.enemyMoves[r + ',' + c] = 'hit';
      this.setStatus('你的苍蝇被打中！');
      this._execAnim(this.mineC,
        () => this._endGame('你的苍蝇被打中，你被 AI 击杀…', 'ai'));
      return;
    }
    // 开炮动画: 炮弹落在我方海图后再结算
    if (this._shellAnim && this.mineC) {
      this._shellAnim(this.mineC, r, c, 'attack', () => this._aiResolve(r, c));
      return;
    }
    this._aiResolve(r, c);
  }

  _aiResolve(r, c) {
    // 打炮不分层: 落点压着的所有覆盖物体(同层/跨层)一并记命中;
    // 每个物体独立检测"全打出"; 全打完的格子 AI 再打 -> 按未命中
    const covers = this.myObjs.filter(o => o.placed
      && o.cells().some(([rr, cc]) => rr === r && cc === c));
    const alive = covers.filter(o => !o.sunk());
    for (const o of covers) o.hits.add(r + ',' + c);
    const newly = alive.filter(o => o.sunk() && !o._reported);
    for (const o of newly) o._reported = true;
    const res = alive.length ? (newly.length ? 'sunk' : 'hit') : 'miss';
    this.enemyMoves[r + ',' + c] = res;
    this.setStatus(res === 'sunk' ? 'AI 击沉我方 ' + newly.length + ' 个物体！'
      : res === 'hit' ? '我被命中，AI 继续开火…' : 'AI 未命中，轮到你');
    if (this._allSunk()) {
      this._execAnim(this.mineC,
        () => this._endGame('你的物体全部被击沉…', 'ai'));
      return;
    }
    if (newly.length) {   // AI 记录已击沉物体(结果回执的合法信息)
      for (const o of newly) {
        if (!this._aiSunkKeys.includes(o.key)) this._aiSunkKeys.push(o.key);
        for (const [rr, cc] of o.cells())
          this._aiSunkCells.push(rr + ',' + cc);
      }
    }
    this.ai.register(r, c, res, newly.length ? newly[0].cells() : []);
    if (this.flyOn) {   // 每回合结算后苍蝇游走, 我方海图刷新
      this.myFly = this._wanderFly(this.myFly);
      this.aiFly = this._wanderFly(this.aiFly);
    }
    if (res !== 'miss') this._scheduleAI(800);
    else { this.myTurn = true; this._aiPrecompute(); }
    this.drawAll();   // 回合翻转后再重绘, 环/横幅跟随新开火方
  }

  /* ---------- 消息分派 ---------- */
  _onMsg(obj) {
    if (obj.t === 'reveal' && obj.uid && obj.uid !== this.uid) {
      // 终局亮盘: 收到某玩家的真实部署, over 阶段绘于其面板
      if (Array.isArray(obj.ships)) this.reveals[obj.uid] = obj.ships;
      this.drawAll();
      return;
    }
    if (obj.t === 'sys') {   // 服务器/房间通知(进出等)
      if (obj.text) this.setStatus(String(obj.text));
      return;
    }
    if (obj.t === 'result') {
      if (Core.observeResult.length)
        ModEngine.runChain(Core.observeResult, { res: obj, game: this });
      // P2P/Mesh: 每炮结算后己方苍蝇游走一格(刷新我方海图)
      if (this.flyOn && this.myFly && this.tp && this.tp.kind !== 'ws') {
        this.myFly = this._wanderFly(this.myFly);
        this.drawMine();
      }
      if (obj.shooter === this.uid) this._fireResult(obj);
      else if (obj.target === this.uid) this._applyResult(obj);
      else this._otherResult(obj);
      return;
    }
    if (obj.t === 'move' && obj.target === this.uid)
      this._incomingMove(obj.shooter || obj.uid, obj.r, obj.c);
  }
}

/* ==================== 启动 ==================== */
if (typeof window !== 'undefined') {
  window.HB = window.HB || {};   // net.js 在前面已加载并赋值
  window.addEventListener('DOMContentLoaded', async () => {
    document.title += ' ' + GAME_VER;   // 标签页常显版本, 部署核对用
    await _modsDiscover();   // 自动发现并装载 mods/ 下全部模组
    /* 安全参数: ?modreset -> 0 模组启动(模组出错卡死时的逃生口);
     * ?modsonly=a,b -> 只装指定模组(排查是哪个模组的问题)。
     * 均只影响本次装配, 不改动已保存的启用清单 */
    let forced = null;
    try {
      const q = new URLSearchParams(location.search);
      if (q.has('modreset')) {
        forced = [];   // 任意值均视为重置: 0 模组启动
      } else if (q.has('modsonly') || q.has('modeonly')) {
        /* modsonly=a,b: 只装指定模组(正式名; modeonly = 保留的等价别名)。
         * 名字按清单校验: 未知名警告+忽略(不再静默);
         * 空值/全未知 → 0 模组启动(逃生口)但显式 warn 列出可用名 */
        const raw = (q.get('modsonly') || q.get('modeonly') || '');
        const valid = (window.MODS_MANIFEST
          && Array.isArray(window.MODS_MANIFEST.dirs))
          ? window.MODS_MANIFEST.dirs : null;
        const want = raw.split(',')
          .map(s => s.trim()).filter(s => /^[\w-]+$/.test(s));
        if (valid) {
          const bad = want.filter(s => !valid.includes(s));
          if (bad.length)
            console.warn('[mods] modsonly: 未知模组名 "'
              + bad.join('", "') + '" 已忽略; 可用: ' + valid.join(', '));
          forced = want.filter(s => valid.includes(s));
        } else forced = want;
        if (!raw.trim() || !forced.length)
          console.warn('[mods] modsonly: 值里没有可用模组, 按 0 模组启动(逃生口);'
            + ' 可用: ' + (valid ? valid.join(', ') : '(清单未加载)'));
      }
    } catch (e) {
      forced = [];   // URL 解析异常: 也按 0 模组启动
    }
    if (forced) console.log('[mods] 安全参数生效: 本次仅装载 '
      + forced.length + ' 个模组'
      + (forced.length ? ' = ' + forced.join(', ') : ''));
    await _modsBoot(forced);   // 模组装配(Core 补丁管线; 需补装时异步等待)
    console.log('[mods] 实际装配: ' + (MODS.list.join(', ') || '(无)'));
    loadImgs(() => {
      window.game = new Game();
      /* 模组内容就绪: 移除启动遮罩, 放行界面(index.html 5s 兜底自移除) */
      const _bm = document.getElementById('bootMask');
      if (_bm) _bm.remove();
    });
  });
} else {
  module.exports = { genTerrain, canPlace, AObject, OBJECTS, transformCells,
                     A_BOARD, inferObject };
}
