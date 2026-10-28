/* server.js —— 动物海战局域网服务器(零依赖, Node >= 14)
 * 模式:
 *   node server.js            服务版: 静态托管 + 房间消息中继 + 进出通知。
 *                             游戏逻辑仍在各客户端(与网页版一致), 服务器只做
 *                             局域网内的消息管道, 仅局域网可达, 无跨网加入。
 *   node server.js --auth     服务器版: 权威判定 —— 海图提交锁定(服务器按摆放
 *                             规则校验部署)、开火打没打中由服务器结算、回合/
 *                             淘汰/胜负服务器管理、玩家只与服务器连接; 作弊
 *                             连接(?ck=ddbw-token-v1)提供他人海图透传与
 *                             服务端自动躲避。
 * 用法: node server.js [--auth] [--port=8787]
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* ===== 模组系统 v2: require 各模组 mod.js 自注册 + 补丁管线装配 =====
 * 拖入即用: mod.js 与 mods/index.js 均 UMD, node 下注册到 global,
 * 与浏览器同源同数据。/mods/list.json 每次请求都重扫 mods/ ——
 * 新模组文件夹拖进来即被识别(免重启); 无进行中对局时立即重建权威 Core。 */
let ModEngine = null;
let SRV_MODS = null;
try { ModEngine = require('./mod_engine.js'); } catch (e) {}

/* 扫描 mods/ 下含 mod.js 的子目录(模组 = 文件夹, 零注册) */
function scanModDirs() {
    const modsDir = path.join(__dirname, 'mods');
    try {
        return fs.readdirSync(modsDir, { withFileTypes: true })
            .filter(e => e.isDirectory()
                && fs.existsSync(path.join(modsDir, e.name, 'mod.js')))
            .map(e => e.name);
    } catch (e) { return []; }
}

/* 装载目录清单进注册表(清 require 缓存: 同名目录内容更新也生效) */
function loadModsIntoReg(dirs) {
    const modsDir = path.join(__dirname, 'mods');
    const reg = global.MODS_REG = global.MODS_REG || {};
    for (const dir of dirs) {
        const f = path.join(modsDir, dir, 'mod.js');
        try { delete require.cache[require.resolve(f)]; } catch (e) {}
        delete reg[dir];
        try { require(f); }
        catch (e) { console.log('[mods] ' + dir + ' 装载失败: ' + e.message); }
    }
}

/* 从注册表重建权威 Core(默认启用集 = meta.defaultOn) */
function rebuildCore() {
    const reg = global.MODS_REG = global.MODS_REG || {};
    /* Core 重置为默认值再应用模组(防上次组合的 config 残留) */
    const C = global.Core = global.Core || {};
    C.config = { boardSize: 10, terrain: { grid: 4, minLand: 20, minSea: 20 } };
    C.rules = { layers: {}, overlap: { sameLayer: [] }, preview: {}, vars: {} };
    C.objects = [];
    C.flySpawn = null; C.flyWander = null; C.flyHit = null;
    C.hookOnShot = []; C.__patched = new Set();
    const want = Object.keys(reg)
        .filter(id => reg[id].meta && reg[id].meta.defaultOn);
    const res = ModEngine.resolveOrder(want, reg);
    if (res.errors.length) {
        console.log('[mods] 装载失败, 用内置规则: ' + res.errors.join('; '));
        return;
    }
    const r2 = ModEngine.applyMods(res.order, reg, C, null);
    if (r2.errors.length)
        console.log('[mods] 部分应用失败: ' + r2.errors.join('; '));
    if (!C.__patched.has('canPlace'))
        C.canPlace = (objs, o, r, c, t) =>
            ModEngine.canPlaceMod(objs, o, r, c, t, C.rules,
                C.rules.vars || {});
    if (!C.__patched.has('layerOf'))
        C.layerOf = (objs, o, t) => {
            const L = ModEngine.computeLayersRules(objs, t, C.rules,
                C.rules.vars || {});
            return L && L.get(o) === 'upper' ? 'upper' : 'lower';
        };
    SRV_MODS = C;
    console.log('[mods] 已装载: ' + res.order.join(','));
}

/* 重扫: 新增目录装载/移除目录清注册(拖入拖走都即时生效);
 * 装载失败的目录下次重试; 无进行中对局时刷新权威规则 */
const _knownDirs = new Set();
const _failedDirs = new Set();
function rescanMods() {
    const dirs = scanModDirs();
    const fresh = dirs.filter(d => !_knownDirs.has(d) || _failedDirs.has(d));
    const gone = [..._knownDirs].filter(d => !dirs.includes(d));
    if (!fresh.length && !gone.length) return dirs;
    if (fresh.length) loadModsIntoReg(fresh);
    const reg = global.MODS_REG || {};
    fresh.forEach(d => {
        _knownDirs.add(d);
        if (reg[d]) _failedDirs.delete(d); else _failedDirs.add(d);
    });
    gone.forEach(d => {
        delete reg[d];
        _knownDirs.delete(d); _failedDirs.delete(d);
    });
    console.log('[mods] 变更 -> 新增: ' + (fresh.join(',') || '(无)')
        + ' 移除: ' + (gone.join(',') || '(无)'));
    let busy = 0;
    for (const r of rooms.values())
        if (r.game && r.game.players && r.game.players.size) busy++;
    if (busy) console.log('[mods] 有进行中对局, 新规则将于新房间生效');
    else { rebuildCore(); console.log('[mods] 权威规则已刷新'); }
    return dirs;
}

/* 启动: 首次装载 */
try {
    if (!ModEngine) throw new Error('mod_engine.js 加载失败');
    const dirs0 = scanModDirs();
    loadModsIntoReg(dirs0);
    dirs0.forEach(d => _knownDirs.add(d));
    rebuildCore();
} catch (e) { console.log('[mods] 装载失败, 用内置规则: ' + e.message); }
function _modsHash(list) {
  let h = 5381;
  for (const ch of [...(list || [])].sort().join('|'))
    h = (((h * 33) ^ ch.charCodeAt(0)) >>> 0);
  return h.toString(16);
}

const AUTH = process.argv.includes('--auth');
const PORT = Number((process.argv.find(a => a.startsWith('--port='))
  || '--port=8787').split('=')[1]) || 8787;
// 静态根: 同目录有 web/ 则服务 web/(树莓派部署), 否则服务所在目录(网页版)
const ROOT = fs.realpathSync(fs.existsSync(path.join(__dirname, 'web'))
  ? path.join(__dirname, 'web') : __dirname);
const CHEAT_TOKEN = 'ddbw-token-v1';
let BOARD = 10;   // 可被模组 Core.config.boardSize 覆盖(装配块声明在前, 此处赋值)
if (SRV_MODS && SRV_MODS.config && SRV_MODS.config.boardSize)
    BOARD = (SRV_MODS.config.boardSize | 0) || BOARD;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
};

/* ==================== 静态文件 ==================== */
function serveStatic(req, res) {
  let p;
  try { p = decodeURIComponent((req.url || '/').split('?')[0]); }
  catch (e) { res.writeHead(400); return res.end('bad request'); }
  if (p === '/') p = '/index.html';
  /* 模组自动发现: 每次请求都重扫 mods/ —— 新模组文件夹拖进来
   * (或 git 同步进来)即被识别, 免重启; 并联动刷新权威规则 */
  if (p === '/mods/list.json') {
    try {
      const dirs = ModEngine ? rescanMods() : scanModDirs();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache' });
      return res.end(JSON.stringify({ dirs }));
    } catch (e) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ dirs: [] }));
    }
  }
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('forbidden'); }
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) {
      // 无斜杠目录 -> 补斜杠(相对路径才能正确解析)
      if (!p.endsWith('/')) {
        res.writeHead(301, { Location: p + '/' });
        return res.end();
      }
      return serveFile(req, res, path.join(file, 'index.html'));
    }
    if (err) return serveFile(req, res, file, req);
    serveFile(req, res, file);
  });
}
function serveFile(req, res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

/* ==================== 最小 WebSocket(文本帧) ==================== */
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
class WsConn {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.alive = true;
    this.onText = null; this.onClose = null;
    socket.on('data', d => this._feed(d));
    socket.on('close', () => this._gone());
    socket.on('error', () => this._gone());
    socket.setNoDelay(true);
  }
  _gone() {
    if (!this.alive) return;
    this.alive = false;
    if (this.onClose) this.onClose();
    try { this.socket.destroy(); } catch (e) {}
  }
  _feed(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (true) {
      const f = this._frame();
      if (!f) break;
      if (f.op === 0x1) {
        if (this.onText) this.onText(f.data.toString('utf8'));
      } else if (f.op === 0x8) {          // close
        this._sendRaw(0x8, f.data);       // 回关
        this._gone(); return;
      } else if (f.op === 0x9) {          // ping -> pong
        this._sendRaw(0xA, f.data);
      }
    }
  }
  _frame() {
    const b = this.buf;
    if (b.length < 2) return null;
    const fin = !!(b[0] & 0x80);
    const op = b[0] & 0x0f;
    const masked = !!(b[1] & 0x80);
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) {
      if (b.length < 4) return null;
      len = b.readUInt16BE(2); off = 4;
    } else if (len === 127) {
      if (b.length < 10) return null;
      const big = b.readBigUInt64BE(2);
      if (big > 1048576n) { this._gone(); return null; }
      len = Number(big); off = 10;
    }
    if (len > 1048576) { this._gone(); return null; }
    const maskLen = masked ? 4 : 0;
    if (b.length < off + maskLen + len) return null;
    let data = b.slice(off + maskLen, off + maskLen + len);
    if (masked) {
      const key = b.slice(off, off + 4);
      const out = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) out[i] = data[i] ^ key[i & 3];
      data = out;
    }
    this.buf = b.slice(off + maskLen + len);
    return { fin, op, data };   // 分片帧(浏览器文本不会分片)按整帧处理
  }
  _sendRaw(op, payload) {
    if (!this.alive) return;
    const len = payload.length;
    let head;
    if (len < 126) {
      head = Buffer.from([0x80 | op, len]);
    } else if (len < 65536) {
      head = Buffer.alloc(4);
      head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(len, 2);
    } else {
      head = Buffer.alloc(10);
      head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2);
    }
    try { this.socket.write(Buffer.concat([head, payload])); } catch (e) {}
  }
  sendText(s) { this._sendRaw(0x1, Buffer.from(s, 'utf8')); }
  sendJson(o) { this.sendText(JSON.stringify(o)); }
  close() {
    this._sendRaw(0x8, Buffer.alloc(0));
    this._gone();
  }
}

/* ==================== 房间 ==================== */
const rooms = new Map();   // room -> { conns: Map<WsConn, Ctx> }
/* 断联看门狗: 静默 5s = 点击退出(开战前清除不留海图; 开战后判负, 击败者=自己) */
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const g = room.game;
    if (!g || !g.players) continue;
    for (const [conn, ctx] of room.conns) {
      const uid = ctx && ctx.uid;
      const pl = uid && g.players.get(uid);
      if (!pl || !pl.alive || pl.role !== 'player') continue;
      if (conn._lastAt && now - conn._lastAt > 5000) {
        conn._lastAt = now;   // 防重复触发
        if (g.phase === 'battle') authEliminate(room, uid, '断联超时(5s)', uid);
        else { notice(room, `[${pl.name}] 断联超时(5s)，已移出房间`);
               g.players.delete(uid); }
      }
    }
  }
}, 1000);
function roomOf(name) {
  let r = rooms.get(name);
  if (!r) { r = { conns: new Map(), game: AUTH ? newGame() : null,
            dodgeUids: new Set() };   // 权威模式: 开了自动规避的玩家 uid
            rooms.set(name, r); }
  return r;
}
function broadcast(room, msg, except) {
  const s = JSON.stringify(msg);
  for (const [conn] of room.conns)
    if (conn !== except && conn.alive) conn.sendText(s);
}
function toUid(room, uid) {   // 找某 uid 的连接(服务器版私发用)
  for (const [conn, ctx] of room.conns)
    if (ctx.uid === uid) return conn;
  return null;
}
function roster(room) {       // 花名册(uid -> view), 兼容 sess._onWelcome
  const players = {};
  if (AUTH) {
    for (const [uid, pl] of room.game.players)
      players[uid] = { name: pl.name, role: pl.role, alive: pl.alive,
                       deployed: pl.deployed, kills: pl.kills,
                       killedBy: pl.killedBy || null };
  } else {
    for (const [, ctx] of room.conns)
      if (ctx.uid) players[ctx.uid] = { name: ctx.name, role: 'undecided',
                                        alive: true, deployed: false,
                                        kills: 0, killedBy: null };
  }
  return players;
}
function welcomeAll(room, phase) {
  // 客户端 _onWelcome 只采纳 target=自己 uid 的快照 -> 逐连接定向发送
  for (const [conn, ctx] of room.conns) {
    if (!ctx.uid || !conn.alive) continue;
    conn.sendJson({ t: 'welcome', uid: 'srv', auth: true,
                    players: roster(room),
                    phase: phase || room.game.phase, target: ctx.uid,
                    mods: (SRV_MODS && SRV_MODS.modDirs) || [],
                    modsHash: SRV_MODS
                      ? _modsHash(SRV_MODS.modDirs) : '' });
  }
}

/* ==================== 连接生命周期 ==================== */
const server = http.createServer(serveStatic);
server.on('upgrade', (req, socket) => {
  const u = new URL(req.url, 'http://x');
  const m = /^\/ws\/([A-Za-z0-9%._-]{1,160})$/.exec(u.pathname);
  const key = req.headers['sec-websocket-key'];
  if (!m || !key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.destroy(); return;
  }
  let channel;
  try { channel = decodeURIComponent(m[1]); } catch (e) { socket.destroy(); return; }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(channel)) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\n'
    + 'Upgrade: websocket\r\nConnection: Upgrade\r\n'
    + 'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  const conn = new WsConn(socket);
  const room = roomOf(m[1]);
  const ctx = { uid: null, name: '', cheat: AUTH
    && u.searchParams.get('ck') === CHEAT_TOKEN };
  room.conns.set(conn, ctx);
  conn.onText = s => onMsg(room, conn, ctx, s);
  conn.onClose = () => {
    room.conns.delete(conn);
    if (AUTH) onLeaveAuth(room, ctx);
    else if (ctx.uid) notice(room, `[${ctx.name || ctx.uid}] 已离开房间`);
    if (!room.conns.size) rooms.delete(m[1]);
  };
  // 连接即提示(进出通知, 服务版即时 / 服务器版在 join 后提示)
  if (!AUTH) notice(room, `[${ctx.name || '有玩家'}] 正在连接…`);
});
function notice(room, text) {
  broadcast(room, { t: 'sys', text });
  console.log('[room] ' + text);
}

/* ==================== 消息入口 ==================== */
function onMsg(room, conn, ctx, s) {
  let m;
  try { m = JSON.parse(s); } catch (e) { return; }
  if (!m || typeof m !== 'object') return;
  if (AUTH) return onAuthMsg(room, conn, ctx, m);
  // 服务版: 纯中继(原样转发给房间所有人, 客户端自行过滤自己的消息)
  if (m.t === 'join' && !ctx.uid) {
    ctx.uid = String(m.uid || '').slice(0, 32) || null;
    ctx.name = String(m.name || '').slice(0, 16);
    notice(room, `[${ctx.name || ctx.uid}] 加入了房间`);
  }
  broadcast(room, m);
}

/* ==================== 服务器版(权威) ==================== */
/* 引擎移植: 与客户端 game.js 完全一致的形状/规则(只读判定用) */
const OBJECTS = [
  { key: 'monkey', cells: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2]] },
  { key: 'train',  cells: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]] },
  { key: 'tree',   cells: [[0, 0], [0, 1], [0, 2], [1, 1], [2, 1]] },
  { key: 'octopus', cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
  { key: 'squid',  cells: [[0, 0], [0, 1], [0, 2], [1, 0]] },
];
const KEY_BY_IDX = OBJECTS.map(d => d.key);
/* 模组装配: 用模组物体替换内置 OBJECTS(SRV_MODS 头部已同步装配) */
if (SRV_MODS && SRV_MODS.objects.length) {
    const pl = SRV_MODS.objects.filter(d => d.placeable !== false);
    if (pl.length) {
        OBJECTS.length = 0;
        for (const d of pl)
            OBJECTS.push({ key: d.key, cells: d.cells });
        KEY_BY_IDX.length = 0;
        KEY_BY_IDX.push(...OBJECTS.map(x => x.key));
    }
}
function transformCells(base, ori) {   // ori = rot + mirror*4
  const rot = ((ori % 4) + 4) % 4, mirror = ori >= 4 ? 1 : 0;
  let pts = base.map(([r, c]) => (mirror ? [r, -c] : [r, c]));
  for (let i = 0; i < rot; i++) pts = pts.map(([r, c]) => [c, -r]);
  const mR = Math.min(...pts.map(p => p[0]));
  const mC = Math.min(...pts.map(p => p[1]));
  pts = pts.map(([r, c]) => [r - mR, c - mC]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return pts;
}
function _treeRootsAt(base, ori, r, c) {
  const rot = ((ori % 4) + 4) % 4, mirror = ori >= 4 ? 1 : 0;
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
/* 下层火车平衡(与客户端同规则): 车体 2x3, 沿长轴分三段(每段 2 格);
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

/* ---- 权威引擎: 与客户端 game.js 同规则的判定(只读) ---- */
/* ===== 分层模型(与客户端 game.js 同规则, 单一真源) =====
 * 树: 占上下两层, 仅树根须在陆。
 * 车: 与树有交集 -> 上层(不管平衡); 否则须平衡 -> 下层; 都不满足 -> 不合法。
 * 猴子: 与树或上层车有交集 -> 上层; 否则全陆 或 与下层车有交集 -> 下层; 否则不合法。
 * 海物: 与上层车有交集 -> 上层; 否则全海 或 与下层车有交集 -> 下层; 否则不合法。
 * 同层动物互不重叠(树/车不算动物, 可跨层支撑); 不同层可共格; 苍蝇不参与。 */
function computeLayersOf(objs, terrain) {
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
/* 同层动物重叠: 返回冲突格集合(只查动物) */
function layerConflictCellsOf(objs, layers) {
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
/* 兼容封装: 单物体层查询(躲避/共用格穿透用) */
function objLayerOf(objs, o, terrain) {
  if (SRV_MODS) return SRV_MODS.layerOf(objs, o, terrain);
  const layers = computeLayersOf(objs, terrain);
  const l = layers && layers.get(o);
  return l === 'upper' ? 'upper' : 'lower';
}
function canPlaceAt(objs, o, r, c, terrain) {
  if (SRV_MODS) return SRV_MODS.canPlace(objs, o, r, c, terrain);
  const cells = o.cellsAt(r, c);
  if (cells.some(([rr, cc]) => rr < 0 || rr >= BOARD
      || cc < 0 || cc >= BOARD)) return false;
  const orp = o.r, ocp = o.c, opp = o.placed;
  o.r = r; o.c = c; o.placed = true;
  try {
    // 树: 根须在陆(树冠随意)
    if (o.key === 'tree'
        && !_treeRootsAt(o.base, o.ori, r, c)
          .every(([rr, cc]) => terrain[rr][cc])) return false;
    // 全盘层级判定 + 同层动物不重叠(与客户端同源);
    // 候选物体必须进入视图(validDeploy 回溯时它还不在 objs 里)
    const view = objs.includes(o) ? objs : objs.concat([o]);
    const layers = computeLayersOf(view, terrain);
    if (!layers) return false;
    if (layerConflictCellsOf(view, layers).size) return false;
    return true;
  } finally { o.r = orp; o.c = ocp; o.placed = opp; }
}
function makeObj(def, r, c, ori) {
  return { key: def.key, base: def.cells, ori, r, c, placed: true,
    hits: new Set(),
    cellsAt(rr, cc) { return transformCells(this.base, this.ori)
      .map(([dr, dc]) => [rr + dr, cc + dc]); },
    cells() { return this.cellsAt(this.r, this.c); } };
}
function largestBlock(t, want) {
  const seen = new Set(); let best = 0;
  for (let r = 0; r < BOARD; r++)
    for (let c = 0; c < BOARD; c++) {
      if (t[r][c] !== want || seen.has(r + ',' + c)) continue;
      let n = 0; const st = [[r, c]]; seen.add(r + ',' + c);
      while (st.length) {
        const [rr, cc] = st.pop(); n++;
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const r2 = rr + dr, c2 = cc + dc;
          if (r2 >= 0 && r2 < BOARD && c2 >= 0 && c2 < BOARD
              && t[r2][c2] === want && !seen.has(r2 + ',' + c2)) {
            seen.add(r2 + ',' + c2); st.push([r2, c2]);
          }
        }
      }
      best = Math.max(best, n);
    }
  return best;
}
function canPlaceAll(terrain, mkObj) {
  const objs = OBJECTS.map(d => mkObj(d, 0, 0, 0));
  for (const o of objs) { o.placed = false; }
  const go = i => {
    if (i >= objs.length) return true;
    const o = objs[i];
    for (let r = 0; r < BOARD; r++)
      for (let c = 0; c < BOARD; c++)
        for (let ori = 0; ori < 8; ori++) {
          o.ori = ori;
          if (canPlaceAt(objs, o, r, c, terrain)) {
            o.r = r; o.c = c; o.placed = true;
            if (go(i + 1)) return true;
            o.placed = false;
          }
        }
    return false;
  };
  return go(0);
}
/* 部署校验: 形状/朝向/边界/摆放规则(固定树->车->动物顺序)/地形可用性 */
function validDeploy(ships, terrain) {
  if (!Array.isArray(ships) || ships.length !== OBJECTS.length) return false;
  if (!Array.isArray(terrain) || terrain.length !== BOARD
      || terrain.some(row => !Array.isArray(row) || row.length !== BOARD
        || row.some(v => typeof v !== 'boolean'))) return false;
  if (largestBlock(terrain, true) < 20 || largestBlock(terrain, false) < 20)
    return false;
  if (!canPlaceAll(terrain, (d) => makeObj(d, 0, 0, 0))) return false;
  const byIdx = {};
  for (const s of ships) {
    if (!Array.isArray(s) || s.length !== 4) return false;
    const [i, r, c, ori] = s;
    if (!Number.isInteger(i) || i < 0 || i >= OBJECTS.length
        || !Number.isInteger(r) || !Number.isInteger(c)
        || !Number.isInteger(ori) || ori < 0 || ori > 7) return false;
    if (byIdx[i] !== undefined) return false;
    byIdx[i] = [r, c, ori];
  }
  if (Object.keys(byIdx).length !== OBJECTS.length) return false;
  // 固定校验顺序: 树(根) -> 车(平衡/叠树) -> 动物(层支撑)
  const order = OBJECTS.map((d, i) => i)
    .sort((a, b) => (KEY_BY_IDX[a] === 'tree' ? -1
      : KEY_BY_IDX[b] === 'tree' ? 1
      : KEY_BY_IDX[a] === 'train' ? -1
      : KEY_BY_IDX[b] === 'train' ? 1 : 0));
  const objs = [];
  for (const i of order) {
    const [r, c, ori] = byIdx[i];
    const o = makeObj(OBJECTS[i], r, c, ori);
    if (!canPlaceAt(objs, o, r, c, terrain)) return false;
    objs.push(o);
  }
  return true;
}
/* 服务端自动躲避: 与作弊版 _dodgeObj 同规则(上层->下层, 逐物体) */
function dodgePlayerMap(pl, shotR, shotC, fired) {
  const objs = pl.shipObjs;
  const layer = o => objLayerOf(objs, o, pl.terrain);
  const upper = objs.filter(o => layer(o) === 'upper');
  const lower = objs.filter(o => layer(o) === 'lower');
  let moved = false;
  for (const o of [...upper, ...lower]) {
    if (!o.cells().some(([rr, cc]) => rr === shotR && cc === shotC)) continue;
    if (dodgeOne(objs, o, shotR, shotC, pl.terrain, fired)) moved = true;
  }
  return moved;
}
function dodgeOne(objs, target, shotR, shotC, terrain, fired) {
  const or0 = target.r, oc0 = target.c, oori = target.ori;
  const keep = new Set(target.hits);
  // 不能躲到已开过火的格(圈/叉)上: 例外是自身命中标记(随物移动)
  const avoid = fired ? [...fired].filter(k => !keep.has(k)) : [];
  const oris = [];
  for (let i = 0; i < 4; i++)
    for (let mi = 0; mi < 2; mi++)
      oris.push(((oori % 4) + i) % 4 + (mi ? 4 : 0));
  for (const ori of oris)
    for (let r = 0; r < BOARD; r++)
      for (let c = 0; c < BOARD; c++) {
        target.ori = ori;
        const cells = target.cellsAt(r, c);
        if (cells.some(([rr, cc]) => rr === shotR && cc === shotC)) continue;
        if (keep.size && ![...keep].every(k =>
            cells.some(p => p.join(',') === k))) continue;
        if (avoid.length && cells.some(p => avoid.indexOf(p.join(',')) >= 0))
          continue;   // 找不到合法位就不躲(保持原位挨打)
        if (canPlaceAt(objs, target, r, c, terrain)) {
          target.r = r; target.c = c;
          if (othersStillOk(objs, target, terrain)) return true;
          target.r = or0; target.c = oc0;
        }
      }
  target.ori = oori;
  return false;
}
function othersStillOk(objs, moved, terrain) {
  // 全量复检: 被移动物是树/车时, 依赖它的车/动物会失支撑 ——
  // 不能跳过树/车, 否则躲避会产生悬空车的非法局面
  return objs.every(o => o === moved
    || canPlaceAt(objs, o, o.r, o.c, terrain));
}

/* ---- 房间对局状态(权威) ---- */
function newGame() {
  return { phase: 'room',
           players: new Map(),   // uid -> {name,role,alive,deployed,kills,
                                 //        killedBy,terrain,ships,shipObjs}
           order: [], turnIdx: 0, shots: {}, misses: {} };
}
function plView(pl) {
  return { name: pl.name, role: pl.role, alive: pl.alive,
           deployed: pl.deployed, kills: pl.kills,
           killedBy: pl.killedBy || null };
}
function authStartIfReady(room) {
  const g = room.game;
  if (g.phase !== 'room' && g.phase !== 'deploy') return;
  const ps = [...g.players.entries()].filter(([, p]) => p.role === 'player');
  if (ps.length < 2 || !ps.every(([, p]) => p.deployed)) return;
  g.order = ps.map(([u]) => u).sort();
  g.turnIdx = 0; g.shots = {};
  g.phase = 'battle';
  // 苍蝇机制: 开战时每方在随机位置生成 1×1 苍蝇(不由玩家放置)
  if (g.flyOn)
    for (const [, p] of ps)
      p.fly = (SRV_MODS && SRV_MODS.flySpawn)
        ? SRV_MODS.flySpawn(null)
        : { r: Math.floor(Math.random() * BOARD),
            c: Math.floor(Math.random() * BOARD) };
  broadcast(room, { t: 'start', uid: 'srv', order: g.order });
  // 开战即苍蝇生效: 各主人收到自己苍蝇的初始位置
  for (const [u2, p2] of g.players)
    if (p2.fly) {
      const rc2 = toUid(room, u2);
      if (rc2) rc2.sendJson({ t: 'fly_pos', uid: 'srv', flyOn: true,
        fly: p2.fly });
    }
  sendReveals(room);
  console.log('[auth] 开战: ' + g.order.join(','));
}
function sendReveals(room) {   // 作弊连接: 自动下发全部已部署玩家的海图
  for (const [conn, ctx] of room.conns) {
    if (!ctx.cheat || !ctx.uid) continue;
    for (const [uid, pl] of room.game.players) {
      if (uid === ctx.uid || !pl.ships) continue;
      conn.sendJson({ t: 'cheat_reveal', uid: 'srv', owner: uid,
                      target: ctx.uid, ships: pl.ships });
    }
  }
}
function currentTurn(room) {
  const g = room.game;
  if (!g.order.length || g.phase !== 'battle') return null;
  return g.order[g.turnIdx % g.order.length];
}
function authRotate(room) {   // 对应客户端 _advance: 纯轮转到下一位存活者
  const g = room.game;
  const alive = [...g.players.entries()]
    .filter(([, p]) => p.role === 'player' && p.alive).map(([u]) => u);
  const n = g.order.length;
  if (!n) return;
  for (let i = 0; i < n; i++) {
    g.turnIdx = (g.turnIdx + 1) % n;
    if (alive.includes(g.order[g.turnIdx])) break;
  }
  g.misses = {};   // 换人重置未命中计数(配额按回合)
}
function authAdvance(room) {   // 对应客户端 _advanceIfBattle: 淘汰/断线后推进
  const g = room.game;
  const alive = [...g.players.entries()]
    .filter(([, p]) => p.role === 'player' && p.alive)
    .map(([u]) => u);
  if (alive.length <= 1) {
    g.phase = 'over';
    const w = alive[0];
    const nm = w ? (g.players.get(w).name || w) : null;
    broadcast(room, { t: 'sys', uid: 'srv',
      text: nm ? `对局结束，${nm} 获胜！` : '对局结束' });
    console.log('[auth] 胜者: ' + (w || '无'));
    return;
  }
  if (alive.includes(currentTurn(room))) return;
  authRotate(room);
}
function authEliminate(room, uid, reason, killer) {
  const g = room.game, pl = g.players.get(uid);
  if (!pl || !pl.alive) return;
  pl.alive = false;
  if (killer && killer !== uid && g.players.has(killer))
    g.players.get(killer).kills++;
  pl.killedBy = killer || null;   // 击败者可为退出者自己(断联判负)
  broadcast(room, { t: 'bye', uid: 'srv', target: uid,
                    reason: String(reason).slice(0, 40),
                    remove: false, killer: killer || '' });
  welcomeAll(room);
  authAdvance(room);
}
function shipAt(pl, r, c) {
  // 覆盖物体中未沉者按层吸收: 上层先挨打(数组序可能是下层, 叠放检测会错);
  // 已击沉的物体不再遮挡: 炮火穿透到下层(原实现连穿透都没有, 叠放永远差格)
  const objs = pl.shipObjs;
  let lowerHit = null;
  for (const o of objs) {
    if (!o.placed || !o.cells().some(([rr, cc]) => rr === r && cc === c))
      continue;
    if (o.hits.size >= o.cells().length) continue;   // 已沉: 穿透到下层
    if (objLayerOf(objs, o, pl.terrain) === 'upper') return o;
    if (!lowerHit) lowerHit = o;
  }
  return lowerHit;
}
function removePlayer(room, uid, remove, reason) {
  const g = room.game, pl = g.players.get(uid);
  if (!pl) return;
  if (remove) g.players.delete(uid);
  broadcast(room, { t: 'bye', uid: 'srv', target: uid,
    reason: String(reason || '离开').slice(0, 40), remove: !!remove });
  welcomeAll(room);
  authAdvance(room);
}

function onAuthMsg(room, conn, ctx, m) {
  conn._lastAt = Date.now();   // 活跃时间戳(断联看门狗用)
  const g = room.game;
  const t = m.t;
  /* 心跳/社交类: 中继给其他客户端(保活客户端互检, 拓扑仍是星型) */
  if (t === 'noop' || t === 'ping' || t === 'pong' || t === 'here'
      || t === 'name' || t === 'restart_req' || t === 'restart_ok'
      || t === 'terrain') {
    if (t === 'terrain') m.flyOn = !!g.flyOn;   // 苍蝇开关随地图一起走
    broadcast(room, m, conn);
    return;
  }
  if (t === 'join') {
    ctx.uid = String(m.uid || '').slice(0, 32);
    ctx.name = String(m.name || '').slice(0, 16);
    // 苍蝇开关: 由决定地图的人(建房者——房间尚无玩家时)决定, 随 state 同步
    // 苍蝇开关: 房间创建者 join 消息决定; 缺省由 fly_mod 模组启用与否决定
    if (!g.players.size)
      g.flyOn = (m.fly !== undefined) ? !!m.fly
        : !!(SRV_MODS && (SRV_MODS.flySpawn || SRV_MODS.flyWander
          || SRV_MODS.hookOnShot.length));
    if (!g.players.has(ctx.uid)) {
      g.players.set(ctx.uid, { name: ctx.name, role: 'undecided',
        alive: true, deployed: false, kills: 0, killedBy: null,
        terrain: null, ships: null, shipObjs: null });
      notice(room, `[${ctx.name || ctx.uid}] 加入了房间`);
    } else {
      g.players.get(ctx.uid).name = ctx.name;   // 断线重连同 uid 复用
      notice(room, `[${ctx.name || ctx.uid}] 重新连接`);
    }
    // 苍蝇机制告知(随加入下发): flyOn + 本人苍蝇位置(仅主人可见)
    {
      const me0 = g.players.get(ctx.uid);
      conn.sendJson({ t: 'fly_pos', uid: 'srv', flyOn: !!g.flyOn,
        fly: (g.flyOn && me0 && me0.fly) || null });
    }
    conn.sendJson({ t: 'welcome', uid: 'srv', auth: true, phase: g.phase,
                    players: roster(room), target: ctx.uid,
                    maker: g.players.size === 1 });   // 首个加入者=地图/苍蝇决定者
    welcomeAll(room, g.phase);
    sendReveals(room);
    return;
  }
  if (!ctx.uid || !g.players.has(ctx.uid)) return;
  const me = g.players.get(ctx.uid);
  if (t === 'role') {
    if (m.role === 'player' || m.role === 'spec') {
      // 对局开始后新进入/后选者只能观战(与 EdgeOne 服务器一致)
      if (g.phase === 'battle' && m.role === 'player') m.role = 'spec';
      me.role = m.role;
      notice(room, `[${me.name}] ${m.role === 'player' ? '参战' : '观战'}`);
      welcomeAll(room);
      authStartIfReady(room);
    }
    return;
  }
  if (t === 'deploy') {
    // 海图提交: 服务器按摆放规则校验后锁定保存(防更改);
    // 对局结束(over)后重开: 首个重部署触发全员重置(重开共识走客户端消息)
    if (me.deployed || g.phase === 'battle') return;
    if (g.phase === 'over') {
      g.phase = 'deploy'; g.order = []; g.turnIdx = 0; g.shots = {};
      for (const p of g.players.values()) {
        p.deployed = false; p.kills = 0; p.killedBy = null;
      }
    }
    if (!validDeploy(m.ships, m.terrain)) {
      conn.sendJson({ t: 'sys', uid: 'srv',
        text: '部署不符合规则(服务器校验未通过)，请调整后重新提交' });
      return;
    }
    me.terrain = m.terrain;
    me.ships = m.ships.map(([i, r, c, ori]) => [i, r, c, ori]);
    me.shipObjs = me.ships.map(([i, r, c, ori]) =>
      makeObj(OBJECTS[i], r, c, ori));
    me.deployed = true;
    if (g.phase === 'room') g.phase = 'deploy';
    notice(room, `[${me.name}] 部署完成(已提交服务器锁定)`);
    broadcast(room, { t: 'deploy_done', uid: 'srv' });
    welcomeAll(room);
    sendReveals(room);
    authStartIfReady(room);
    return;
  }
  if (t === 'deploy_done') return;   // 权威模式: 以 deploy 消息(过校验)为准
  if (t === 'bye') { removePlayer(room, ctx.uid, true, '主动退出'); return; }
  if (t === 'cheat') {
    // 作弊连接(暗号校验): 自动规避开关 + 透视按需拉取(reveal_all)
    if (!ctx.cheat || !ctx.uid) return;
    const act = m.act;
    if (act === 'dodge_on') room.dodgeUids.add(ctx.uid);
    else if (act === 'dodge_off') room.dodgeUids.delete(ctx.uid);
    else if (act === 'reveal_all') sendReveals(room);
    return;
  }
  if (t === 'move') {
    // 开火: 只信服务器判定。校验回合/配额/目标, 结算后广播权威 result
    if (g.phase !== 'battle' || currentTurn(room) !== ctx.uid) return;
    const r = m.r, c = m.c, target = String(m.target || '');
    if (!Number.isInteger(r) || !Number.isInteger(c)
        || r < 0 || r >= BOARD || c < 0 || c >= BOARD) return;
    const tgt = g.players.get(target);
    if (!tgt || target === ctx.uid || !tgt.alive
        || tgt.role !== 'player' || !tgt.ships) return;
    const sm = g.players.get(ctx.uid);
    const quota = 1 + sm.kills;
    // 配额只计未命中: 打中成叉不消化 -> 连击; 未命中即换人
    if ((g.misses[ctx.uid] || 0) >= quota) return;
    // 不可重复开火: 已打过的位置按未命中(不白送连击, 回合照常推进)
    if (!tgt.fired) tgt.fired = new Set();
    if (tgt.fired.has(r + ',' + c)) {
      broadcast(room, { t: 'move', uid: 'srv', shooter: ctx.uid,
                        r, c, target });
      broadcast(room, { t: 'result', uid: 'srv', shooter: ctx.uid, target,
        r, c, res: 'miss', sunk: [], obj: null, exposed: [] });
      g.misses[ctx.uid] = (g.misses[ctx.uid] || 0) + 1;
      if (g.phase === 'battle' && currentTurn(room) === ctx.uid
          && (g.misses[ctx.uid] || 0) >= 1 + sm.kills)
        authRotate(room);
      return;
    }
    // 作弊防御: 被打方开了自动规避 -> 服务端先移物再判定
    const cheatVictim = room.dodgeUids.has(target);
    let dodgeInfo = null;
    if (cheatVictim && tgt.shipObjs) {
      // fired = 该目标被打过的所有格(躲避不得再躲上去, 圈/叉都不行)
      if (!tgt.fired) tgt.fired = new Set();
      tgt.fired.add(r + ',' + c);
      if (dodgePlayerMap(tgt, r, c, tgt.fired)) {
        dodgeInfo = tgt.shipObjs.map((o, i) =>
          ({ i, r: o.r, c: o.c, ori: o.ori,
             hits: [...o.hits].map(k => k.split(',').map(Number)) }));
        const vc = toUid(room, target);
        if (vc) vc.sendJson({ t: 'dodged', uid: 'srv', objs: dodgeInfo });
      }
    }
    // 作弊躲避连带苍蝇: 开躲避且苍蝇在落点 -> 先随机移一格避开落点
    // (躲不开才判苍蝇被击中; 新位置经 fly_pos 私发主人)
    if (g.flyOn && tgt.fly && r === tgt.fly.r && c === tgt.fly.c
        && room.dodgeUids && room.dodgeUids.has(target)) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .map(([dr, dc]) => [tgt.fly.r + dr, tgt.fly.c + dc])
        .filter(([fr, fc]) => fr >= 0 && fr < BOARD && fc >= 0 && fc < BOARD
          && !(fr === r && fc === c));
      if (dirs.length) {
        const [fr, fc] = dirs[Math.floor(Math.random() * dirs.length)];
        tgt.fly = { r: fr, c: fc };
      }
    }
    // 苍蝇机制: 打中被打方的苍蝇 -> 被打方立即被攻击者击杀(不管其他物体)
    const flyHit = g.flyOn && tgt.fly
      && r === tgt.fly.r && c === tgt.fly.c;
    if (flyHit) authEliminate(room, target, '苍蝇被击中', ctx.uid);
    // 打炮不分层: 落点压着的所有覆盖物体(同层/跨层)一并记命中;
    // 每个物体独立检测"全打出"(命中覆盖全部格), 新达标者随回包列出
    const covers = flyHit ? [] : tgt.shipObjs.filter(o => o.placed
      && o.cells().some(([rr, cc]) => rr === r && cc === c));
    const alive = covers.filter(o => o.hits.size < o.cells().length);   // 尚未全打出
    for (const o of covers) o.hits.add(r + ',' + c);   // 记录命中(数据保留)
    const newly = alive.filter(o => o.hits.size >= o.cells().length
      && !o.reported);
    for (const o of newly) o.reported = true;
    // 全打完的格子再打: 无任何物体被新命中 -> 按未命中(不白送连击)
    const res = flyHit ? 'sunk'
      : (alive.length ? (newly.length ? 'sunk' : 'hit') : 'miss');
    const first = newly[0] || null;
    const idx = first ? OBJECTS.findIndex(d => d.key === first.key) : -1;
    const exposed = newly.slice(1)
      .map(o => [OBJECTS.findIndex(d => d.key === o.key), o.r, o.c, o.ori])
      .filter(e => e[0] >= 0);
    const result = { t: 'result', uid: 'srv', shooter: ctx.uid, target,
      r, c, res,
      sunk: first ? first.cells() : (flyHit ? [[r, c]] : []),
      obj: (first && idx >= 0)
        ? [idx, first.r, first.c, first.ori] : null,
      exposed, fly: flyHit || undefined };
    broadcast(room, { t: 'move', uid: 'srv', shooter: ctx.uid,
                      r, c, target });
    broadcast(room, result);
    console.log(`[auth] ${ctx.uid} -> ${target} (${r},${c}) = ${res}`);
    // 击沉 -> 淘汰判定(唯一真源: 每物体命中覆盖全部格); 回合推进与客户端同规则(miss 即换人, 配额=淘汰数+1)
    if (tgt.shipObjs.every(o => o.hits.size >= o.cells().length))
      authEliminate(room, target, '全部物体被击沉', ctx.uid);
    if (res === 'miss')
      g.misses[ctx.uid] = (g.misses[ctx.uid] || 0) + 1;
    if (g.phase === 'battle' && currentTurn(room) === ctx.uid
        && res === 'miss' && (g.misses[ctx.uid] || 0) >= 1 + sm.kills)
      authRotate(room);   // miss 即换人 / 配额用完换人(淘汰由 authEliminate 推进)
    // 苍蝇游走: 每回合(每次开火结算后)全场苍蝇随机移动一格(不出界),
    // 新位置私发主人刷新其海图
    if (g.flyOn)
      for (const [u2, p2] of g.players)
        if (p2.fly) {
          const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
            .map(([dr, dc]) => [p2.fly.r + dr, p2.fly.c + dc])
            .filter(([fr, fc]) => fr >= 0 && fr < BOARD
              && fc >= 0 && fc < BOARD);
          if (dirs.length) {
            const [fr, fc] = dirs[Math.floor(Math.random() * dirs.length)];
            p2.fly = { r: fr, c: fc };
          }
          const rc = toUid(room, u2);
          if (rc) rc.sendJson({ t: 'fly_pos', uid: 'srv', fly: p2.fly });
        }
    return;
  }
  /* 其余客户端消息(欢迎/start/result 等权威消息)一律不中继: 服务器是唯一来源 */
}
function onLeaveAuth(room, ctx) {
  if (!ctx.uid || !room.game.players.has(ctx.uid)) return;
  const g = room.game;
  const pl = g.players.get(ctx.uid);
  if (g.phase === 'room' || g.phase === 'deploy' || !pl.role
      || pl.role !== 'player') {
    removePlayer(room, ctx.uid, true, '离开');
  } else {
    authEliminate(room, ctx.uid, '断线', null);
  }
}

/* ==================== 启动 ==================== */
if (require.main === module) {
  server.listen(PORT, () => {
    console.log('[animals] 服务器已启动 http://0.0.0.0:' + PORT);
    console.log('  模式: ' + (AUTH
      ? '服务器版(权威判定 + 海图提交锁定 + 作弊透图 + 自动躲避)'
      : '服务版(局域网中继 + 进出通知, 游戏逻辑在客户端)'));
    console.log('  游戏:   http://<本机IP>:' + PORT + '/');
    console.log('  作弊页: http://<本机IP>:' + PORT + '/cheat-mode_ddbw/');
  });
} else {
  module.exports = { transformCells, _treeRootsAt, _trainBalanced,
    objLayerOf, canPlaceAt, validDeploy, dodgePlayerMap, makeObj, OBJECTS };
}
