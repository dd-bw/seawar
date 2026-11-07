/* game.js —— 联机动物版(全新重写, 自包含单文件)
 * 内嵌: 物体形状/地形/规则 + 游戏 + GUI; 仅依赖 net.js(传输/会话)
 * 物体: 猴子/绿皮火车/树/八爪鱼/鱿鱼, 可旋转+镜像, 图像按格贴图
 */
'use strict';

const GAME_VER = 'v2026.11.01-61c';   // 构建标签: 控制台/标签页可见, 核对部署版本
if (typeof window !== 'undefined')
  console.log('[animals] game.js ' + GAME_VER);

/* ==================== 一、物体核心 ==================== */
var A_BOARD = 10, CELL = 36;   // 可被模组 Core.config 覆盖(_modsBoot 赋值)
const OBJECTS = [
  { key: 'monkey', name: '猴子', _adj: [0, 0],
    cells: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2]] },
  { key: 'train', name: '绿皮火车', _adj: [0, 0],
    cells: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]] },
  { key: 'tree', name: '树', _adj: [2, 0],   // png 为窄顶宽底, 需转 180°
    cells: [[0, 0], [0, 1], [0, 2], [1, 1], [2, 1]] },
  { key: 'octopus', name: '八爪鱼', _adj: [0, 0],
    cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
  { key: 'squid', name: '鱿鱼', _adj: [1, 1], // png 为 ·x/·x/xx, 需 rot1+mirror
    cells: [[0, 0], [0, 1], [0, 2], [1, 0]] },
];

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
    im.onerror = () => { cell.style.background = '#000'; };   // 无 icon.png: 纯黑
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
/* 模组自动发现: 优先服务器动态枚举(本地 /mods/list.json;
 * EdgeOne 部署版 /api/mods —— 实时扫描 animals/mods/ 子目录, 上传新模组
 * 文件夹重新部署即识别); file:// 双击(fetch 被 CORS 禁)静默跳过 fetch,
 * 用内置清单 + 曾在 HTTP 下学到的清单(localStorage)兜底(离线可用) */
const _MODS_BUILTIN = ['mode_default', 'fly_mod', 'mod_example', 'bigmap',
  'fly_deathrattle', 'mod_modern', 'math_disguise', 'skill_mod',
  'board_games'];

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
  if (_isHttp()) {
    for (const p of ['/api/mods', 'mods/list.json', '/mods/list.json',
        '../mods/list.json']) {
      try {
        const r = await fetch(p, { cache: 'no-cache' });
        if (!r.ok) continue;
        const j = await r.json();
        if (j && Array.isArray(j.dirs)) { dirs = j.dirs; break; }
      } catch (e) {}
    }
  }
  if (!dirs) {
    // file:// 双击: 无法枚举目录, 内置清单 + 记忆清单合并兜底
    // (记忆清单 = 上次走 HTTP 时服务器枚举到的真实模组集, 新模组不丢)
    const seen = _modsLearned();
    dirs = _MODS_BUILTIN.slice();
    for (const d of seen) if (!dirs.includes(d)) dirs.push(d);
  } else {
    // 走 HTTP: 把服务器枚举结果记下来, 供下次 file:// 离线双击使用
    try { localStorage.setItem('seawarModsSeen', JSON.stringify(dirs)); }
    catch (e) {}
  }
  /* 元数据协议: http 下先只读各模组的 mod.json 小文件(名称/图标/前置/
   * 默认开关), 管理器展示与依赖解析够用; mod.js 全量延迟到装配时才拉。
   * file:// fetch 被 CORS 拒绝 → loadModMeta 返 0, 走旧路径全量装载。 */
  const metaN = await ModEngine.loadModMeta(dirs);
  let loadDirs = dirs;
  if (metaN > 0) {
    // 预装脚本范围 = 默认启用 ∪ 用户已保存启用(seawarMods2)
    let en = null;
    try { en = JSON.parse(localStorage.getItem('seawarMods2') || 'null'); }
    catch (e) {}
    const defOn = dirs.filter(d => {
      const m = ModEngine.metaOf(d); return m && m.defaultOn;
    });
    loadDirs = Array.isArray(en) ? en.filter(d => dirs.includes(d)) : defOn;
    if (!loadDirs.length) loadDirs = defOn;
  }
  const loaded = await ModEngine.loadModScripts(loadDirs);
  const okN = loaded.filter(Boolean).length;
  console.log('[mods] 自动发现: ' + dirs.length + ' 个模组(元数据 '
    + (metaN > 0 ? 'mod.json×' + metaN : '随脚本') + '), 脚本已载 '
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
  /* 元数据协议: 仅持 mod.json 的模组在此补装 mod.js 全量(确认应用才拉)。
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
    /* 快照原始物体表: 第三方模组可能原地清空重塞占位符,
     * 卸载/复位时还原(_resetUIForMods 9c) */
    if (typeof OBJECTS !== 'undefined' && !window._OBJECTS_BASE)
      window._OBJECTS_BASE = OBJECTS.map(o =>
        JSON.parse(JSON.stringify(o)));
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
        _adj: d.adj, img: d.img });
  }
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

/* 管理器"应用": 不刷新页面, 热重建 Core 与游戏实例(对局中拒绝) */
async function _modsHotApply(order) {
  try {
    if (typeof window === 'undefined' || !window.Game) return ['页面未就绪'];
    if (window.game && window.game.phase !== 'menu')
      return ['请先退出对局/房间后再应用模组'];
    await _modsBoot(order);
    loadImgs(() => { window.game = new Game(); });   // 重载图片+重建实例
    return MODS.errors || [];
  } catch (e) { return [String(e && e.message || e)]; }
}

function transformCells(base, rot, mirror) {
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

/* 在 ctx 上按朝向整图绘制 im(每格 s 像素, 网格偏移 c0,r0) */
function drawOriented(ctx, def, rot, mirror, im, s, c0, r0) {
  const pw = Math.round(im.width / PCELL), ph = Math.round(im.height / PCELL);
  const t = orientXform(def, rot, mirror, pw, ph);
  ctx.save();
  ctx.transform(t.a, t.b, t.c, t.d, (c0 + t.e) * s, (r0 + t.f) * s);
  ctx.drawImage(im, 0, 0, im.width, im.height, 0, 0, pw * s, ph * s);
  ctx.restore();
}

/* 变换后图像包围盒(像素, 含归一化平移), 用于画布内居中 */
function orientBBox(def, rot, mirror, im, s) {
  const pw = Math.round(im.width / PCELL), ph = Math.round(im.height / PCELL);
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

const OVERLAP_OK = new Set([
  'monkey|tree', 'tree|monkey', 'monkey|train', 'train|monkey',
  'octopus|train', 'train|octopus', 'squid|train', 'train|squid',
  'train|tree', 'tree|train',
  'octopus|tree', 'tree|octopus', 'squid|tree', 'tree|squid',   // 海洋生物可与树重叠
]);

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

/* 击沉图像图层序(底->顶): 树 < 火车 < 猴 < 海物 —— 重叠物体按物理图层
 * 绘制, 避免后击沉的物体图像遮住先击沉的重叠物体(误判为未打出) */
const _LAYER_Z = { tree: 0, train: 1, monkey: 2, octopus: 3, squid: 4 };
function _sortSunk(recs) {
  return [...recs].sort((a, b) =>
    ((_LAYER_Z[a.key] != null ? _LAYER_Z[a.key] : 9) -
     (_LAYER_Z[b.key] != null ? _LAYER_Z[b.key] : 9)));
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
    if (o.key === 'monkey' ? (hitTree || hitUpTrain) : hitUpTrain) {
      layers.set(o, 'upper'); continue;
    }
    const pure = cells.every(([rr, cc]) =>
      o.key === 'monkey' ? !!terrain[rr][cc] : !terrain[rr][cc]);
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
const IMG = {};
/* 内嵌 base64(构建时由 _embed_imgs.js 注入): 服务器 img/ 请求失败时的兜底 */
const EMBED_IMGS = {
  fly: 'data:image/png;base64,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',
  octopus: 'data:image/png;base64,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',
  tree: 'data:image/png;base64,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',
  monkey: 'data:image/png;base64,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',
  train: 'data:image/png;base64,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',
  squid: 'data:image/png;base64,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',
};
const IMGERR = {};   // 诊断: key -> 最后一次失败的路径/原因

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
  const setImg = (d, url) => {
    const im = new Image();
    IMG[d.key] = im;   // 先入表(防同步 onload 竞态)
    im.onload = finish;
    im.onerror = () => { failed.push(d.name); finish(); };
    im.src = url;
  };
  // 多候选路径: 相对页(兼容 /cheat-mode_ddbw/ 子目录)/中文显式编码/域名根
  const paths = d => [
    ...(d.img ? [d.img] : []),   // 模组物品: mods/<dir>/img/xx.png
    'img/' + d.name + '.png',
    'img/' + encodeURIComponent(d.name) + '.png',
    './img/' + d.name + '.png',
    '/img/' + d.name + '.png',
  ];
  const tryFetch = (d, ps, i) => {
    if (i >= ps.length) {           // 显式请求全失败 -> 内嵌兜底 -> 色块
      if (EMBED_IMGS[d.key]) { setImg(d, EMBED_IMGS[d.key]); return; }
      failed.push(d.name + (IMGERR[d.key] ? '[' + IMGERR[d.key] + ']' : ''));
      finish();
      return;
    }
    // 显式请求图片(带 HTTP 状态诊断), 取回后转 dataURL 喂给 Image
    fetch(ps[i], { cache: 'no-cache' })
      .then(r => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.blob();
      })
      .then(b => new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = () => rej(new Error('blob-read'));
        fr.readAsDataURL(b);
      }))
      .then(url => setImg(d, url))
      .catch(e => {
        IMGERR[d.key] = ps[i] + ':' + (e && e.message || 'fetch');
        tryFetch(d, ps, i + 1);
      });
  };
  for (const d of OBJECTS) {
    // 1) 内嵌 base64 优先(不依赖网络路径, 部署最稳)
    if (EMBED_IMGS[d.key]) { setImg(d, EMBED_IMGS[d.key]); continue; }
    // 2) 多候选路径显式请求
    tryFetch(d, paths(d), 0);
  }
  // 苍蝇图: 与其他图片同处理(内嵌 base64 优先, img/苍蝇.png 兜底)——仅无放置
  const flyD = { key: 'fly', name: '苍蝇' };
  if (EMBED_IMGS[flyD.key]) setImg(flyD, EMBED_IMGS[flyD.key]);
  else tryFetch(flyD, paths(flyD), 0);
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
    this.roomShots = {};   // 全房间弹点: '射手|目标|r,c' -> hit/miss
    this._sunkByTarget = {}; this.reveals = {}; this._revealSent = false;
    this._revealShips = {};   // 透图: 服务器转发的他人海图(uid -> ships)
    this.dragging = null; this.ghost = null;
    this.myTurn = false; this.busy = false;
    this.ai = null; this.aiJob = null;
    this.sess = null; this.tp = null; this.hb = null;
    this.uid = null;
    this.cheatReveal = false;           // 观察透视(隐身面板开关控制)
    this.cheatDodge = false;            // 自动规避(隐身面板开关控制)
    this._revealsCache = {};            // 部署图缓存(cheat_reveal 拉取回包)
    this._panelTimer = null;            // 隐身面板自动隐藏定时
    this._revealJob = null;             // WS 链路的周期拉取定时
    this.aiMap = {};
    this._bindUI();
  }

  /* ---------- 作弊(仅作弊页): 隐身面板 + 躲避 + 观察透视 ---------- */
  /* 面板默认隐身: Q 键/双晃/摇树调出, 5 秒无操作自动隐藏 */
  _toggleCheatPanel() {
    const old = document.getElementById('cheatPanel');
    if (old) { old.remove(); return; }
    const p = document.createElement('div');
    p.id = 'cheatPanel';
    p.style.cssText = 'position:fixed;top:8px;right:8px;z-index:999;'
      + 'background:rgba(20,24,30,.92);color:#dfe6ee;padding:10px 14px;'
      + 'border-radius:8px;font:13px/1.9 sans-serif;box-shadow:0 4px 16px #0008';
    const mk = (label, get, set) => {
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;gap:8px;align-items:center;cursor:pointer';
      const box = document.createElement('input');
      box.type = 'checkbox'; box.checked = get();
      box.onchange = () => set(box.checked);
      row.appendChild(box);
      row.appendChild(document.createTextNode(label));
      p.appendChild(row);
    };
    mk('自动规避(被打前暗移)', () => this.cheatDodge, v => this._setDodge(v));
    // 网页版按需求不带透视(观察)功能, 面板只保留自动规避
    document.body.appendChild(p);
    clearTimeout(this._panelTimer);
    this._panelTimer = setTimeout(() => {
      const el = document.getElementById('cheatPanel');
      if (el) el.remove();
    }, 5000);
  }
  _setDodge(on) {
    this.cheatDodge = on;
    if (this.sess && this.sess.sendCheat)
      this.sess.sendCheat(on ? 'dodge_on' : 'dodge_off');
    this.setStatus('自动规避: ' + (on ? '开' : '关'));
  }
  /* 观察透视: 开=周期向服务器拉取对方部署并放映; 关=立即清空 */
  _setReveal(on) {
    this.cheatReveal = on;
    if (on) {
      if (this.mode === 'ai' && Array.isArray(this.enemyObjs))
        this._revealShips.ai = this.enemyObjs.filter(o => o.placed)
          .map(o => [OBJECTS.findIndex(d => d.key === o.key), o.r, o.c, o.ori]);
      if (this.sess && this.sess.sendCheat) {
        this.sess.sendCheat('reveal_all');
        this._revealJob = setInterval(() => {
          if (this.cheatReveal && this.sess) this.sess.sendCheat('reveal_all');
        }, 2000);
      }
    } else {
      this._revealShips = {};
      if (this._revealJob) { clearInterval(this._revealJob); this._revealJob = null; }
    }
    this.drawAll();
  }

  _aiFor(uid) {
    if (!this.aiMap[uid]) this.aiMap[uid] = new AI();
    return this.aiMap[uid];
  }

  /* ---------- UI 绑定(防御式: 元素缺失不崩, 收集并提示) ---------- */
  _bindUI() {
    const miss = [];
    const bind = (id, fn) => {
      const el = $(id);
      if (el) el.onclick = fn; else miss.push(id);
    };
    // 大厅三按钮已移除(入口=门户页带参直连), 不再绑定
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
    // 大厅三入口(与普通版一致): 加入 / 局域网加入 / 单机 AI
    bind('btnJoin', () => this.joinNet(false));
    bind('btnLanJoin', () => this.joinNet(true));
    bind('btnAi', () => this.startAI(_modsFlyEnabled()));   // 苍蝇由模组启用
    bind('btnRand', () => this._randomDeploy());
    bind('btnMods', () => this._openMods());   // 模组管理器
    // 线下轮战(热座): 2-16 人一屏轮流部署/操作
    bind('btnHs', () => this.startHotseat(
      parseInt(($('hsCount') || {}).value, 10) || 2));
    // 作弊页隐身面板: Q 键或双晃设备调出(界面无常驻作弊元素)
    window.addEventListener('keydown', e => {
      if (e.key === 'q' || e.key === 'Q') this._toggleCheatPanel();
    });
    let _shA = 0, _shB = 0;
    window.addEventListener('devicemotion', e => {
      const a = e.accelerationIncludingGravity;
      if (!a) return;
      const mag = Math.abs(a.x || 0) + Math.abs(a.y || 0) + Math.abs(a.z || 0);
      const t = Date.now();
      if (mag > 28) { if (t - _shA < 400) _shB = t; _shA = t; }
      if (_shB && t - _shB < 400) { _shB = 0; this._toggleCheatPanel(); }
    });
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
    // 透视开关走隐身面板(Q/双晃/摇树调出); 摇树手势改为调出面板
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
    // 画布取 3x3(最大朝向包围盒), 变换后图形按 bbox 居中, 不裁切
    const S = 3 * CELL;
    const div = document.createElement('canvas');
    div.width = S; div.height = S;
    div.id = 'dragGhost';
    div.style.cssText = 'position:fixed;z-index:99;pointer-events:none;'
      + 'opacity:0.85;transform:translate(-50%,-50%);left:-999px;top:-999px;';
    const g = div.getContext('2d');
    const def = OBJECTS.find(d => d.key === o.key);
    const im = IMG[o.key];
    if (im && im.complete && im.naturalWidth) {
      // 变换后包围盒居中绘制(按图像自身网格归一化, 不裁切)
      const bb = orientBBox(def, o.rot, o.mirror, im, CELL);
      const ox = S / 2 - bb.bw / 2, oy = S / 2 - bb.bh / 2;
      g.save();
      g.translate(ox, oy);
      drawOriented(g, def, o.rot, o.mirror, im, CELL, 0, 0);
      g.restore();
    } else {
      const ox = S / 2 - tw * CELL / 2, oy = S / 2 - th * CELL / 2;
      g.fillStyle = '#b07a3f';
      for (const [dr, dc] of cells)
        g.fillRect(ox + dc * CELL, oy + dr * CELL, CELL - 2, CELL - 2);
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

  /* 快速拖拽摇晃树满 5 秒(窗口内 ≥20 荡) -> 切换透视; 坞里/图上拖树均生效 */
  _shakeTree(x, y) {
    const o = this.dragging && this.dragging.obj;
    if (!o || o.key !== 'tree') { this._shake = null; return; }
    const now = Date.now();
    const s = this._shake
      || (this._shake = { lx: null, ly: null, cnt: 0, t0: now });
    if (s.lx != null) {
      const dx = x - s.lx, dy = y - s.ly;
      if (dx * dx + dy * dy >= 640) {   // 一荡: 位移≥8px 记一次
        s.lx = x; s.ly = y; s.cnt++;
      }
    } else { s.lx = x; s.ly = y; }
    if (s.cnt >= 20 && now - s.t0 >= 5000) {
      this._shake = null;
      this._toggleCheatPanel();   // 摇树手势: 调出隐身面板
      return;
    }
    if (now - s.t0 > 5500) {   // 超窗未摇够(慢拖) -> 重开一窗
      s.t0 = now; s.cnt = 0; s.lx = null; s.ly = null;
    }
  }

  _onDockMove = (e) => {
    if (!this.dragging) return;
    this._moveGhost(e.clientX, e.clientY);
    this._shakeTree(e.clientX, e.clientY);   // 摇树 5 秒切换透视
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
    this._shake = null;   // 松手即结束摇树计时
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

  joinNet(lan, nameArg, roomArg) {
    // 页面串联: 参数优先(门户带入), 兼容旧输入框; 缺房间号回门户
    let name = (nameArg || '').trim();
    let room = (roomArg || '').trim();
    if (!name && $('inName')) name = ($('inName').value || '').trim();
    if (!room && $('inRoom')) room = ($('inRoom').value || '').trim();
    name = name || '玩家';
    if (!room) {
      this.setStatus('缺少房间号，返回大厅…');
      setTimeout(() => { location.href = '../'; }, 800);
      return;
    }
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
    this.setStatus('正在连接房间 ' + room + '…');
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
        this.setStatus('连接失败: ' + (e.message || e) + '，返回大厅…');
        setTimeout(() => { location.href = '../'; }, 1500);
      });
  }

  _enterDeploy(name, room) {
    this.myName = name; this.myRoom = room;   // 结算重开: 同房间同名重连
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
    this.roomShots = {};   // 全房间弹点: '射手|目标|r,c' -> hit/miss
    this._sunkByTarget = {}; this.reveals = {}; this._revealSent = false; this._revealShips = {};
    this.myTurn = false; this.busy = false;
    this._show('lobby', false); this._show('game', true);
    this._show('shipbar', true); this._show('exitBtn', true);
    const cb = $('confirmBtn'); if (cb) cb.disabled = false;
    this._setText('mineTitle', '我的地图(部署/对方攻击记录)');
    this._setText('roomNo', '房间 ' + room);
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
    this._setText('mineTitle', '我的地图(部署/对方攻击记录)');
    this._setText('roomNo', '');
    this._setText('names', '');
    this.setStatus('部署物体：从下方点击抓取拖到地图，空格旋转，M 镜像');
    this._refreshPlayers();
    this.drawAll();
  }

  /* 防御式视图/文本工具: 元素缺失时静默跳过 */
  _show(id, on) {
    const el = $(id);
    if (el) el.classList.toggle('hidden', !on);
  }
  _setText(id, txt) {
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
    // 服务器统一海图: welcome 携带时优先采用(服务器为准, 防各自造图)
    if (obj.t === 'welcome' && Array.isArray(obj.terrain)) {
      this._terrainMine = false;
      this._onTerrainMsg({ terrain: obj.terrain });
    }
    // 新玩家加入/花名册请求: 海图发放者补发统一海图(join 定向, sync_req 广播,
    // 仅云端 P2P 无服务器时兜底)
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
    if (this.terrain && JSON.stringify(this.terrain) === JSON.stringify(t))
      return;   // 与当前海图一致(服务器重发 welcome), 静默
    this.terrain = t.map(row => row.map(v => !!v));
    // 海图指纹写入会话: 心跳哈希据此与服务器校验地图一致性
    if (this.sess && HB.NetSession && HB.NetSession.terrainFp)
      this.sess.mapFp = HB.NetSession.terrainFp(this.terrain);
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
      this._battleIntro();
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
    } else if (this.phase === 'battle' && !s.isMyTurn() && !this.busy) {
      this.myTurn = false;   // 服务器回合通知: 轮到别人时立即收回开火权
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

  /* 开战动画: 全屏「开战!」短暂播放 */
  _battleIntro() {
    if (typeof document === 'undefined') return;
    const d = document.createElement('div');
    d.textContent = '⚔ 开战！';
    d.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;'
      + 'display:flex;align-items:center;justify-content:center;z-index:9999;'
      + 'font-size:64px;font-weight:bold;color:#ffd400;'
      + 'text-shadow:0 0 24px #ff6600,0 2px 8px #000;'
      + 'background:rgba(0,20,10,.55);pointer-events:none;'
      + 'animation:hbIntro 1.6s ease-out forwards;';
    if (!document.getElementById('hbIntroStyle')) {
      const st = document.createElement('style');
      st.id = 'hbIntroStyle';
      st.textContent = '@keyframes hbIntro{0%{opacity:0;transform:scale(2.2)}'
        + '25%{opacity:1;transform:scale(1)}75%{opacity:1}100%{opacity:0}}';
      document.head.appendChild(st);
    }
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 1700);
    this.setStatus('开战！');
  }

  /* 可开火时: 鼠标悬停格显示灰色炮弹图标 */
  _bindHover(cv) {
    cv.onpointermove = e => {
      if (typeof this._cellFromEvent !== 'function') return;
      const p = this._cellFromEvent(cv, e);
      if (!p || p[0] < 0 || p[0] >= A_BOARD || p[1] < 0 || p[1] >= A_BOARD)
        return;
      if (!cv._hover || cv._hover[0] !== p[0] || cv._hover[1] !== p[1]) {
        cv._hover = p;
        this.drawAll();
      }
    };
    cv.onpointerleave = () => {
      if (cv._hover) { cv._hover = null; this.drawAll(); }
    };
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
    // 对局结束: 服务器已断开全员连接 -> 停心跳/停重连, 弹结算框
    if (this.hb) { this.hb.stop(); this.hb = null; }
    if (this.tp) {
      const tp = this.tp; this.tp = null;
      setTimeout(() => { try { tp.close(); } catch (e) {} }, 150);
    }
    this._showOverDlg(msg);
  }

  /* 赢家名条: 热座=棋盘标题, AI=我的/对方板标题, 联网=对应板标题 */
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

  /* 结算弹窗: 再来一局(同房间同名重连) / 退出回门户(仅联机模式) */
  _showOverDlg(msg) {
    if (typeof document === 'undefined' || this.mode !== 'net') return;
    const old = document.getElementById('overDlg');
    if (old) old.remove();
    const d = document.createElement('div');
    d.id = 'overDlg';
    d.style.cssText = 'position:fixed;inset:0;background:rgba(0,20,10,.6);'
      + 'display:flex;align-items:center;justify-content:center;z-index:9998;';
    const card = document.createElement('div');
    card.style.cssText = 'background:#fff;padding:26px 34px;border-radius:12px;'
      + 'text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.35);';
    const h = document.createElement('h3');
    h.textContent = msg || '对局结束';
    h.style.cssText = 'margin:0 0 18px;color:#2a4d2e;font-size:20px;';
    const again = document.createElement('button');
    again.textContent = '再来一局';
    again.style.cssText = 'padding:10px 24px;margin:0 6px;border:0;'
      + 'border-radius:6px;background:#2d7a3a;color:#fff;'
      + 'font-size:16px;cursor:pointer;';
    const out = document.createElement('button');
    out.textContent = '退出到大厅';
    out.style.cssText = 'padding:10px 24px;margin:0 6px;border:0;'
      + 'border-radius:6px;background:#2d5aa0;color:#fff;'
      + 'font-size:16px;cursor:pointer;';
    again.onclick = () => {
      // 同房间同名字重连(服务器已清理房间, 重进即新开局新海图)
      const q = new URLSearchParams();
      if (this.myName) q.set('name', this.myName);
      if (this.myRoom) q.set('room', this.myRoom);
      location.href = 'index.html?' + q.toString();
    };
    out.onclick = () => { location.href = '../'; };
    card.append(h, again, out);
    d.appendChild(card);
    document.body.appendChild(d);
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
    this.roomShots = {};   // 全房间弹点: '射手|目标|r,c' -> hit/miss
    this._sunkByTarget = {}; this.reveals = {}; this._revealSent = false; this._revealShips = {};
    this.dragging = null; this.ghost = null;
    $('game').classList.add('hidden');
    $('shipbar').classList.add('hidden');
    $('exitBtn').classList.add('hidden');
    $('revealBtn').classList.add('hidden');
    $('players').innerHTML = '';
    $('playersWrap').classList.add('hidden');
    $('names').textContent = '';
    $('roomNo').textContent = '';
    this.setStatus(reason || '已返回主界面');
    // 退出/离房: 就地回到大厅(与普通版一致, 不再跳转上级目录)
    this.showLobby();
  }

  showLobby() {
    // GUI 与普通版一致: 静态大厅(加入/局域网加入/单机 AI), 就地显示
    const box = $('lobby');
    if (!box) return;
    box.classList.remove('hidden');
    try {
      const q = new URLSearchParams(location.search);
      const n = $('inName'), rm = $('inRoom');
      if (q.get('name') && n && !n.value) n.value = q.get('name').slice(0, 20);
      if (q.get('room') && rm && !rm.value) rm.value = q.get('room').slice(0, 24);
    } catch (e) {}
    this.setStatus('选择入口：加入 / 局域网加入 / 单机 AI');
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

  _drawObjImg(ctx, key, rot, mirror, r0, c0, alpha) {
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
    const im = IMG[key];
    const base = OBJECTS.find(d => d.key === key).cells;
    const cells = transformCells(base, rot, mirror);
    if (alpha != null) ctx.globalAlpha = alpha;
    if (im && im.complete && im.naturalWidth) {
      // 整图仿射(按图像自身网格归一化): 不撕裂不裁切
      const def = OBJECTS.find(d => d.key === key);
      drawOriented(ctx, def, rot, mirror, im, CELL, c0, r0);
    } else {
      ctx.fillStyle = key === 'fly' ? '#2b2b2b'
        : key === 'train' ? '#5a8f3c' : '#b07a3f';
      for (const [dr, dc] of cells)
        ctx.fillRect((c0 + dc) * CELL + 2, (r0 + dr) * CELL + 2,
                     CELL - 4, CELL - 4);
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
      else this._drawObjImg(ctx, o.key, o.rot, o.mirror, o.r, o.c);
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
    // 躲避落点提示: 刚被躲避移位的物体新位置黄框高亮(数秒后消失)
    if (this._dodgeHint) {
      ctx.save();
      ctx.strokeStyle = '#ffd400';
      ctx.lineWidth = 3;
      for (const [rr, cc] of this._dodgeHint.cells) {
        if (rr < 0 || rr >= A_BOARD || cc < 0 || cc >= A_BOARD) continue;
        ctx.strokeRect(cc * CELL + 2, rr * CELL + 2, CELL - 4, CELL - 4);
      }
      ctx.restore();
    }
    // 拖拽影子: 整体合法全白; 非法才逐格标红(与 canPlace 同规则:
    // 树根离地/同层动物重叠 都标红)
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
      const treeRec = this.myObjs.find(x => x.placed && x.key === 'tree' && x !== o);
      const treeSet = treeRec
        ? new Set(treeRec.cells().map(p => p.join(','))) : null;
      const trainRec = this.myObjs.find(x => x.placed && x.key === 'train' && x !== o);
      const trainCells = trainRec
        ? new Set(trainRec.cells().map(p => p.join(','))) : null;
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
            || (o.key === 'monkey' ? !!this.terrain[rr][cc]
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
      const ctx = cv.getContext('2d');
      ctx.clearRect(0, 0, cv.width, cv.height);
      const o = this.myObjs.find(x => x.key === d.key);
      const im = IMG[d.key];
      ctx.globalAlpha = o && o.placed ? 0.25 : 1;
      const s = Math.min(cv.width / 3, cv.height / 3);   // 每格像素(缩略)
      if (im && im.complete && im.naturalWidth) {
        const rot = o ? o.rot : 0, mir = o ? o.mirror : 0;
        // 整图仿射(按图像自身网格归一化), 包围盒居中不裁切
        const bb = orientBBox(d, rot, mir, im, s);
        const ox = cv.width / 2 - bb.bw / 2;
        const oy = cv.height / 2 - bb.bh / 2;
        ctx.save();
        ctx.translate(ox, oy);
        drawOriented(ctx, d, rot, mir, im, s, 0, 0);
        ctx.restore();
      } else {
        ctx.fillStyle = '#b07a3f';
        for (const [r, c] of d.cells)
          ctx.fillRect(4 + c * s, 4 + r * s, s - 3, s - 3);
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
      // 透图(服务器版): 开作弊时叠加服务器转发的海图(与自己的图同样显示)
      const rev = this._revealShips[uid];
      if (this.cheatReveal && rev)
        for (const s of rev)
          if (OBJECTS[s[0]])
            recs.push({ key: OBJECTS[s[0]].key, rot: s[3] % 4,
              mirror: s[3] >= 4 ? 1 : 0, r: s[1], c: s[2] });
      for (const rec of recs)
        if (rec.key) this._drawObjImg(ctx, rec.key, rec.rot, rec.mirror,
                                      rec.r, rec.c, this.cheatReveal ? 1 : 0.35);
      this._drawMarks(ctx, moves, _sunkSkip(recs.filter(q => q.key)));
      // 可开火时: 鼠标悬停格显示灰色炮弹图标(不可开火不显示)
      if (this.myTurn && this.phase === 'battle' && cv._hover) {
        const [hr, hc] = cv._hover;
        if (hr >= 0 && hr < A_BOARD && hc >= 0 && hc < A_BOARD) {
          const x = hc * CELL + CELL / 2, y = hr * CELL + CELL / 2;
          ctx.save();
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = '#8a8f94';
          ctx.strokeStyle = '#565b60';
          ctx.lineWidth = 2;
          ctx.beginPath();   // 弹体
          ctx.arc(x, y + 4, CELL * 0.26, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();   // 弹头尖
          ctx.moveTo(x - CELL * 0.18, y - CELL * 0.10);
          ctx.quadraticCurveTo(x, y - CELL * 0.40, x + CELL * 0.18, y - CELL * 0.10);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
      // 透视层: 推荐开火点(绿圈)
      if (this.cheatReveal && this.phase === 'battle') {
        const rec = this._aiFor(uid).choose();
        if (rec) {
          const [rr, cc] = rec;
          ctx.strokeStyle = '#0a0';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(cc * CELL + CELL / 2, rr * CELL + CELL / 2,
                  CELL / 2 - 4, 0, 7);
          ctx.stroke();
        }
      }
    }
  }

  /* 全房间弹点记录: 任何 result(自己开火/被打/旁观)都按被打方归档,
   * 攻击方与观战方在被打方海图上同样看到圈叉(服务器已全房间广播) */
  _recordRoomShot(obj) {
    const { shooter, target, r, c, res, sunk } = obj;
    if (!target || !['hit', 'miss', 'sunk'].includes(res)) return;
    if (res === 'sunk' && Array.isArray(sunk)) {
      // 击沉物体图像: 全房间可见(不只攻击方); 圈叉数据保留, 绘制被图像压住
      const rec = this._objRec(obj, sunk);
      if (rec) this._sunkPush(target, [rec]);
      // 每层都检: 服务器枚举的已达"全打出"暴露物体一并显示(去重)
      if (Array.isArray(obj.exposed) && target != null)
        this._sunkPush(target, obj.exposed
          .filter(ex => Array.isArray(ex) && OBJECTS[ex[0]])
          .map(ex => ({ key: OBJECTS[ex[0]].key, rot: ((ex[3] % 4) + 4) % 4,
            mirror: Math.floor(ex[3] / 4) ? 1 : 0, r: ex[1], c: ex[2] })));
      return;
    }
    this.roomShots[shooter + '|' + target + '|' + r + ',' + c] =
      res === 'miss' ? 'miss' : 'hit';
  }

  _movesFor(uid) {
    const out = {};
    for (const [k, v] of Object.entries(this.roomShots)) {
      const [, tg, rc] = k.split('|');
      if (tg === uid) out[rc] = v;
    }
    return out;
  }

  /* ==================== 六、玩家面板 ==================== */
  _layoutGrid() {
    const wrap = $('players');
    if (!wrap) return;
    /* 视口宽度: 缩放/窗口变化都准确, 面板隐藏时也有效
     * (playersWrap 隐藏时 clientWidth=0 会误判成一排一个) */
    const avail = Math.max(600, (document.documentElement.clientWidth
      || window.innerWidth || 600) - 40);
    /* 按网页宽度尽可能一排多图; 每板预留 50px 间距,
     * 保证 emoji 环等贴边元素不与相邻海图挤压 */
    const need = A_BOARD * CELL + 50;
    const per = Math.max(1, Math.floor(avail / need));
    wrap.style.gridTemplateColumns = 'repeat(' + per + ', minmax(0,1fr))';
    wrap.style.justifyContent = 'start';
    console.log('[layout] 海图网格: 可用=' + avail + 'px 每板=' + need
      + 'px 列数=' + per);
    /* 网页宽度/缩放变化即时刷新布局(缩小也适应) */
    if (typeof window !== 'undefined' && !window._lgResizeBound) {
      window._lgResizeBound = true;
      window.addEventListener('resize', () => {
        if (window.game && typeof window.game._layoutGrid === 'function')
          window.game._layoutGrid();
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
        this._bindHover(cv);
      }
      this._layoutGrid();
      panel.classList.remove('hidden');
      return;
    }
    if (!this.sess) return;
    const s = this.sess;
    // 面板=所有非观战成员(含未选身份者, 标注未参战); 观战者无海图不显示
    const want = [...s.members.entries()]
      .filter(([u, m]) => m.role !== 'spec'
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
        this._bindHover(cv);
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
      let title = m.role !== 'player'
        ? m.name + ' (未参战)'
        : m.alive
          ? m.name + '\n可攻击数:' + quota
          : m.name + ';淘汰者:' + (kn || '?') + '\n可攻击数:' + quota;
      if (m.role === 'player' && this.phase === 'deploy' && !m.deployed)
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
    if (target) this._aiFor(target).register(r, c, res,
      res === 'sunk' ? sunk : []);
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
    const need = A_BOARD * CELL + 50;
    const avail = Math.max(600, (document.documentElement.clientWidth
      || window.innerWidth || 600) - 40);
    const per = Math.max(1, Math.floor(avail / need));
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'hsWrap';
      wrap.style.cssText = 'display:grid;gap:44px;justify-content:start;'
        + 'align-items:flex-start;padding:8px;';
    }
    wrap.style.gridTemplateColumns = 'repeat(' + per + ', minmax(0,1fr))';
    console.log('[hsLayout] 轮战海图网格: 可用=' + avail + 'px 每板='
      + need + 'px 列数=' + per);
    /* 网页宽度/缩放变化即时刷新(仅改列数, 不重建板子) */
    if (typeof window !== 'undefined' && !window._hsGridBound) {
      window._hsGridBound = true;
      window.addEventListener('resize', () => {
        const w2 = document.getElementById('hsWrap');
        if (!w2 || !window.game || !window.game.hs) return;
        const a2 = Math.max(600,
          (document.documentElement.clientWidth
            || window.innerWidth || 600) - 40);
        const p2 = Math.max(1, Math.floor(a2
          / (A_BOARD * CELL + 50)));
        w2.style.gridTemplateColumns = 'repeat(' + p2
          + ', minmax(0,1fr))';
        console.log('[hsLayout] 缩放重排: 列数=' + p2);
      });
    }
    wrap.innerHTML = '';
    this.hs.boards = [];
    for (const P of this.hs.order) {
      const box = document.createElement('div');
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
      for (const o of P.objs)
        if (o.placed) this._drawObjImg(ctx, o.key, o.rot, o.mirror, o.r, o.c);
      if (this.flyOn && P.fly)
        this._drawObjImg(ctx, 'fly', 0, 0, P.fly.r, P.fly.c);
    }
    const recs = (this._sunkByTarget[P.uid] || []).filter(q => q.key);
    for (const q of recs)
      this._drawObjImg(ctx, q.key, q.rot, q.mirror, q.r, q.c, 1);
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
    // 作弊: 受击判定前先尝试躲这一炮
    if (this.cheatDodge) this._dodgeObj(r, c);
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

  /* ---------- 作弊: 自动躲避(从上到下逐层, 每层多物体检测要不要躲;
   * 新位置必须通过 canPlace 全部规则, 命中标记随物体一起移动) ---------- */
  _dodgeObj(shotR, shotC) {
    // 从上到下: 先上层后下层; 层归属用 objLayer 单一真源判定;
    // 压中弹点的每个物体都各自尝试躲避(跨层共存时多物体一起躲)
    const upper = this.myObjs.filter(o => o.placed
      && objLayer(this.myObjs, o, this.terrain) === 'upper');
    const lower = this.myObjs.filter(o => o.placed
      && objLayer(this.myObjs, o, this.terrain) === 'lower');
    let moved = false;
    const movedObjs = [];
    for (const o of [...upper, ...lower]) {
      // 要不要躲: 这一炮没打到它就不动它
      if (!o.cells().some(([rr, cc]) => rr === shotR && cc === shotC))
        continue;
      if (this._dodgeOne(o, shotR, shotC)) { moved = true; movedObjs.push(o); }
    }
    if (movedObjs.length) {
      this.setStatus('自动躲避：物体已移到安全位置');
      this._setDodgeHint(movedObjs);
    }
    return moved;
  }
  _dodgeOne(target, shotR, shotC) {
    const or0 = target.r, oc0 = target.c,
          orot = target.rot, omi = target.mirror;
    const keep = new Set(target.hits);
    // 不能躲到已开过火的格(圈/叉)上: 例外是自身命中标记(随物移动);
    // 找不到合法位就不躲(保持原位挨打)
    const avoid = Object.keys(this.enemyMoves).filter(k => !keep.has(k));
    // 从当前朝向开始轮换: 能平移躲就不旋转
    const oris = [];
    for (let i = 0; i < 4; i++)
      for (let mi = 0; mi < 2; mi++)
        oris.push([(target.rot + i) % 4, mi]);
    for (const [rot, mi] of oris)
      for (let r = 0; r < A_BOARD; r++)
        for (let c = 0; c < A_BOARD; c++) {
          target.setOri(rot, mi);
          const cells = target.cellsAt(r, c);
          if (cells.some(([rr, cc]) => rr === shotR && cc === shotC))
            continue;
          if (keep.size && ![...keep].every(k =>
              cells.some(([rr, cc]) => rr + ',' + cc === k)))
            continue;
          if (avoid.length && cells.some(([rr, cc]) =>
              avoid.indexOf(rr + ',' + cc) >= 0))
            continue;
          if (canPlace(this.myObjs, target, r, c, this.terrain)) {
            target.r = r; target.c = c;
            if (this._othersStillOk(target)) return true;
            target.r = or0; target.c = oc0;   // 撤回, 继续找下一个候选
          }
        }
    target.setOri(orot, omi);   // 全失败: 还原朝向(防意外旋转)
    return false;
  }

  /* 躲避移位后, 其余所有已放置物体(含树/车)都必须仍然合法:
   * 全量 canPlace 复检 —— 车挪走后上层动物不得悬空, 树挪走后猴不得落空 */
  _othersStillOk(moved) {
    return this.myObjs.every(o => !o.placed || o === moved
      || canPlace(this.myObjs, o, o.r, o.c, this.terrain));
  }

  /* 躲避落点提示: 自己海图上高亮被移位物体的新位置, 约 4 秒后淡出 */
  _setDodgeHint(objs) {
    const cells = [];
    for (const o of objs) if (o && o.placed) cells.push(...o.cells());
    if (!cells.length) return;
    this._dodgeHint = { cells, until: Date.now() + 4000 };
    const tick = () => {
      if (!this._dodgeHint || Date.now() >= this._dodgeHint.until) {
        this._dodgeHint = null; this.drawMine(); return;
      }
      this.drawMine();
      setTimeout(tick, 700);
    };
    tick();
  }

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
      const isMonkey = d.key === 'monkey';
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
      // 作弊躲避: 苍蝇也躲(随机移一格避开落点); 躲不开才被击杀
      let dodgedFly = false;
      if (this.cheatDodge) {
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
          .map(([dr, dc]) => [this.myFly.r + dr, this.myFly.c + dc])
          .filter(([fr, fc]) => fr >= 0 && fr < A_BOARD
            && fc >= 0 && fc < A_BOARD && !(fr === r && fc === c));
        if (dirs.length) {
          const [fr, fc] = dirs[Math.floor(Math.random() * dirs.length)];
          this.myFly = { r: fr, c: fc };
          dodgedFly = true;
          this.setStatus('苍蝇躲避成功！');
        }
      }
      if (!dodgedFly) {
        this.enemyMoves[r + ',' + c] = 'hit';
        this.setStatus('你的苍蝇被打中！');
        this._execAnim(this.mineC,
          () => this._endGame('你的苍蝇被打中，你被 AI 击杀…', 'ai'));
        return;
      }
      // 苍蝇躲开: 落点若无物体覆盖则按未命中继续走正常判定
    }
    // 作弊: AI 落点确定后先躲, 再按同一落点执行
    if (this.cheatDodge) this._dodgeObj(r, c);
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
    if (obj.t === 'cheat_reveal' && obj.target === this.uid
        && obj.owner && Array.isArray(obj.ships)) {
      // 服务器版透视: 存下该玩家海图, 画到其敌图上(_drawEnemies 消费)
      this._revealShips[obj.owner] = obj.ships;
      this.drawAll();
      return;
    }
    if (obj.t === 'dodged' && Array.isArray(obj.objs)) {
      // 服务器版自动躲避: 服务器已移动物体, 按回包同步本地海图
      for (const d of obj.objs) {
        const o = this.myObjs[d.i];
        if (!o) continue;
        o.r = d.r; o.c = d.c;
        o.rot = ((d.ori % 4) + 4) % 4; o.mirror = d.ori >= 4 ? 1 : 0;
        o.hits = new Set((d.hits || []).map(p => p.join(',')));
      }
      this.setStatus('自动躲避：物体已移动(服务器同步)');
      this._setDodgeHint(obj.objs.map(d => this.myObjs[d.i]));
      this.drawMine();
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
      this._recordRoomShot(obj);   // 全房间弹点: 攻击方/观战方也看得到
      if (obj.shooter === this.uid) this._fireResult(obj);
      else if (obj.target === this.uid) this._applyResult(obj);
      else this._otherResult(obj);   // 旁观/观战: 记录+目标板开炮动画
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
      } else if (q.has('modsonly')) {
        /* 只保留合法目录名; 参数不合法(空/全非法字符)也按 0 模组启动 */
        forced = (q.get('modsonly') || '').split(',')
          .map(s => s.trim()).filter(s => /^[\w-]+$/.test(s));
      }
    } catch (e) {
      forced = [];   // URL 解析异常: 也按 0 模组启动
    }
    if (forced) console.log('[mods] 安全参数生效: 本次仅装载 '
      + forced.length + ' 个模组');
    await _modsBoot(forced);   // 模组装配(Core 补丁管线; 需补装时异步等待)
    loadImgs(() => {
      window.game = new Game();
      // 名称/房间号齐全 -> 直接进经典模式(同源局域网服务器优先)
      try {
        const q = new URLSearchParams(location.search);
        const n = q.get('name'), r = q.get('room');
        if (n && r)
          setTimeout(() => window.game.joinNet(false, n, r), 60);
        else
          window.game.showLobby();   // 无参: 本页面即起始页, 就地显示大厅(扁平部署下 '../' 会指回自己造成死循环)
      } catch (e) {}
    });
  });
} else {
  module.exports = { genTerrain, canPlace, AObject, OBJECTS, transformCells,
                     A_BOARD, inferObject };
}
