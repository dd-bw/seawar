/* api/[[route]].js —— 联机海战 EdgeOne 服务端(Node Functions + Blob 存储)
 * 路由(GET/POST 均可):
 *   /api/animals/pub  POST {room, msg} -> 权威引擎处理
 *   /api/animals/poll GET  /api/animals/poll/<room>/<uid>/<cursor> -> 拉取新消息
 *   /api/pub          POST {room, msg} -> 经典版引擎(中继+船舶判定+躲船/透图)
 *   /api/poll         GET  /api/poll/<room>/<uid>/<cursor>
 * 房间状态与消息日志全存 Blob(强一致读) —— 地图数据在服务端, 天然防作弊。
 * 引擎移植自 树莓派二版/server.py v2026.10.18-1(动物 E2E 39/39 验证过的协议)。
 */
'use strict';

const BOARD = 10;
const CHEAT_TOKEN = 'ddbw-token-v1';

/* ==================== 动物版权威引擎(与客户端 game.js 同规则) ==================== */
const OBJECTS = [
  { key: 'monkey', cells: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2]] },
  { key: 'train',  cells: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]] },
  { key: 'tree',   cells: [[0, 0], [0, 1], [0, 2], [1, 1], [2, 1]] },
  { key: 'octopus', cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
  { key: 'squid',  cells: [[0, 0], [0, 1], [0, 2], [1, 0]] },
];
const KEY_BY_IDX = OBJECTS.map(d => d.key);
const ANIMALS = new Set(['monkey', 'octopus', 'squid']);

function transformCells(base, ori) {
  const rot = ((ori % 4) + 4) % 4, mirror = ori >= 4 ? 1 : 0;
  let pts = base.map(([r, c]) => (mirror ? [r, -c] : [r, c]));
  for (let i = 0; i < rot; i++) pts = pts.map(([r, c]) => [c, -r]);
  const mR = Math.min(...pts.map(p => p[0]));
  const mC = Math.min(...pts.map(p => p[1]));
  pts = pts.map(([r, c]) => [r - mR, c - mC]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return pts;
}

function treeRootsAt(base, ori, r, c) {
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
function trainBalanced(cells, terrain) {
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

function makeObj(key, base, r, c, ori) {
  return { key, base, ori, r, c, placed: true, hits: new Set(),
    cellsAt(rr, cc) { return transformCells(this.base, this.ori)
      .map(([dr, dc]) => [rr + dr, cc + dc]); },
    cells() { return this.cellsAt(this.r, this.c); } };
}

function treeSetOf(objs, exclude) {
  const rec = objs.find(x => x !== exclude && x.placed && x.key === 'tree');
  return rec ? new Set(rec.cells().map(p => p.join(','))) : null;
}

function validCellSet(others, o, objs, terrain, oUpper) {
  const all = others.concat([o]);
  let t = 0, tr = 0;
  const animals = [];
  for (const x of all) {
    if (x.key === 'tree') t++;
    else if (x.key === 'train') tr++;
    else animals.push(x);
  }
  if (t > 1 || tr > 1) return false;
  // 仅同层动物不可重叠; 不同层可共格
  // (下层章鱼/鱿鱼不影响上层猴的摆放)
  const layerOf = x => x === o
    ? (oUpper ? 'upper' : 'lower')
    : objLayerOf(objs, x, terrain);
  let lo = 0, up = 0;
  for (const x of animals)
    if (layerOf(x) === 'upper') up++; else lo++;
  return lo <= 1 && up <= 1;
}

function upperLegal(objs, x, terrain) {
  const treeSet = treeSetOf(objs, x);
  const xc = x.cells();
  if (x.key === 'train')
    return !!(treeSet && xc.some(p => treeSet.has(p.join(','))));
  // 动物: 仅树上猴为上层; 压车恒为下层(车提供支撑, 不论车是否叠树)
  if (x.key === 'monkey')
    return !!(treeSet && xc.some(p => treeSet.has(p.join(','))));
  return false;
}

function objLayerOf(objs, o, terrain) {
  const trainRec = objs.find(x => x !== o && x.placed && x.key === 'train');
  const trainCells = trainRec
    ? new Set(trainRec.cells().map(p => p.join(','))) : null;
  const treeSet = treeSetOf(objs, o);
  const trainUpper = !!(trainRec && treeSet
    && trainRec.cells().some(p => treeSet.has(p.join(','))));
  const oc = o.cells();
  const trainHit = !!trainCells
    && oc.some(p => trainCells.has(p.join(',')));
  if (o.key === 'train') return trainHit ? 'upper' : 'lower';
  // 新规则: 压车恒为下层(车提供支撑, 不论车是否叠树); 仅树上猴为上层
  if (o.key === 'monkey')
    return (treeSet && oc.some(p => treeSet.has(p.join(',')))) ? 'upper'
      : 'lower';
  return 'lower';
}

function canPlaceAt(objs, o, r, c, terrain) {
  const cells = o.cellsAt(r, c);
  if (cells.some(([rr, cc]) => rr < 0 || rr >= BOARD
      || cc < 0 || cc >= BOARD)) return false;
  const occ = new Map();
  for (const x of objs) {
    if (x === o || !x.placed) continue;
    for (const p of x.cells()) {
      const k = p.join(',');
      if (!occ.has(k)) occ.set(k, []);
      occ.get(k).push(x);
    }
  }
  const treeSet = treeSetOf(objs, o);
  const trainRec = objs.find(x => x !== o && x.placed && x.key === 'train');
  const trainCells = trainRec
    ? new Set(trainRec.cells().map(p => p.join(','))) : null;
  const trainUpper = !!(trainRec && treeSet
    && trainRec.cells().some(p => treeSet.has(p.join(','))));
  const cset = new Set(cells.map(p => p.join(',')));
  const treeHit = !!(treeSet && cells.some(p => treeSet.has(p.join(','))));
  const cellOthers = (rr, cc) => occ.get(rr + ',' + cc) || [];

  if (o.key === 'tree') {
    if (!treeRootsAt(o.base, o.ori, r, c)
        .every(([rr, cc]) => terrain[rr][cc])) return false;
    // 树: 只受根部地形约束; 任意层动物可与树共格
    // (同层动物互斥由 validCellSet 分层判定保证)
    for (const [rr, cc] of cells)
      if (!validCellSet(cellOthers(rr, cc), o, objs, terrain, false))
        return false;
    return true;
  }
  if (o.key === 'train') {
    if (!treeHit && !trainBalanced(cells, terrain)) return false;
    // 压车动物恒为下层(车提供支撑) —— 叠树放车不再要求格上动物为上层
    for (const [rr, cc] of cells)
      if (!validCellSet(cellOthers(rr, cc), o, objs, terrain, false))
        return false;
    return true;
  }
  // 动物: 先看下层能不能摆, 不能摆就尝试摆上面(苍蝇不参与)
  // 1) 下层: 与车有交集(车提供支撑) 或 纯地形(猴全陆/海物全海)
  // 2) 上层: 与车有交集即合法 或 树上猴; 同层动物互不交集
  const isMonkey = o.key === 'monkey';
  const trainHitAny = !!trainCells
    && cells.some(([rr, cc]) => trainCells.has(rr + ',' + cc));
  const terrainOk = cells.every(([rr, cc]) =>
    isMonkey ? !!terrain[rr][cc] : !terrain[rr][cc]);
  // 同层动物互不交集(同层两动物有交格即不合法)
  const animalClash = layer => cells.some(([rr, cc]) => objs.some(x =>
    x !== o && x.placed && x.key !== 'tree' && x.key !== 'train'
    && objLayerOf(objs, x, terrain) === layer
    && x.cells().some(([xr, xc]) => xr === rr && xc === cc)));
  const chainOk = upper => {
    for (const [rr, cc] of cells)
      if (!validCellSet(cellOthers(rr, cc), o, objs, terrain, upper))
        return false;
    return true;
  };
  // 1) 先试下层
  if ((trainHitAny || terrainOk) && !animalClash('lower')
      && chainOk(false)) return true;
  // 2) 下层摆不了 -> 试上层: 与车有交集 或 树上猴
  const oUpper = trainHitAny || (isMonkey && !!treeSet
    && cells.some(([rr, cc]) => treeSet.has(rr + ',' + cc)));
  if (oUpper && !animalClash('upper') && chainOk(true)) return true;
  return false;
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

const CAN_ALL_CACHE = new Map();

function canPlaceAll(terrain) {
  const key = JSON.stringify(terrain);
  if (CAN_ALL_CACHE.has(key)) return CAN_ALL_CACHE.get(key);
  const order = OBJECTS.map((d, i) => i)
    .sort((a, b) => (KEY_BY_IDX[a] === 'tree' ? 0
      : KEY_BY_IDX[a] === 'train' ? 1 : 2)
      - (KEY_BY_IDX[b] === 'tree' ? 0
      : KEY_BY_IDX[b] === 'train' ? 1 : 2));
  const tries = [];
  for (let r = 0; r < BOARD; r++)
    for (let c = 0; c < BOARD; c++)
      for (let ori = 0; ori < 8; ori++) tries.push([r, c, ori]);
  let ok = false;
  for (let attempt = 0; attempt < 250 && !ok; attempt++) {
    const objs = [];
    let good = true;
    for (const i of order) {
      const o = makeObj(OBJECTS[i].key, OBJECTS[i].cells, 0, 0, 0);
      const off = Math.floor(Math.random() * tries.length);
      let placed = false;
      for (let k = 0; k < tries.length; k++) {
        const [r, c, ori] = tries[(off + k) % tries.length];
        o.ori = ori;
        if (canPlaceAt(objs, o, r, c, terrain)) {
          o.r = r; o.c = c; objs.push(o); placed = true; break;
        }
      }
      if (!placed) { good = false; break; }
    }
    if (good) ok = true;
  }
  CAN_ALL_CACHE.set(key, ok);
  return ok;
}

/* 服务器统一随机海图: 4x4 控制点双线性插值, 陆/海最大连通块均 >=20 */
function genTerrain() {
  const gN = 4, step = BOARD / (gN - 1);
  for (let t = 0; t < 200; t++) {
    const gp = [];
    for (let i = 0; i < gN * gN; i++) gp.push(Math.random());
    const val = (r, c) => {
      const gi = r / step, gj = c / step;
      const i0 = Math.min(gN - 2, Math.floor(gi));
      const j0 = Math.min(gN - 2, Math.floor(gj));
      const i1 = i0 + 1, j1 = j0 + 1;
      const fr = gi - i0, fc = gj - j0;
      return gp[i0 * gN + j0] * (1 - fr) * (1 - fc)
        + gp[i0 * gN + j1] * (1 - fr) * fc
        + gp[i1 * gN + j0] * fr * (1 - fc)
        + gp[i1 * gN + j1] * fr * fc;
    };
    const t2 = [];
    for (let r = 0; r < BOARD; r++) {
      const row = [];
      for (let c = 0; c < BOARD; c++) row.push(val(r, c) >= 0.5);
      t2.push(row);
    }
    if (largestBlock(t2, true) >= 20 && largestBlock(t2, false) >= 20
        && canPlaceAll(t2)) return t2;
  }
  const fallback = [];
  for (let r = 0; r < BOARD; r++) {
    const row = [];
    for (let c = 0; c < BOARD; c++) row.push(c >= BOARD / 2);
    fallback.push(row);
  }
  return fallback;
}

/* 部署校验: 形状/朝向/边界/规则(树->车->动物固定序)/地形连通性 */
function validDeploy(ships, terrain) {
  if (!Array.isArray(ships) || ships.length !== OBJECTS.length) return false;
  if (!Array.isArray(terrain) || terrain.length !== BOARD
      || terrain.some(row => !Array.isArray(row) || row.length !== BOARD
        || row.some(v => typeof v !== 'boolean'))) return false;
  if (largestBlock(terrain, true) < 20 || largestBlock(terrain, false) < 20)
    return false;
  if (!canPlaceAll(terrain)) return false;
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
  const order = OBJECTS.map((d, i) => i)
    .sort((a, b) => (KEY_BY_IDX[a] === 'tree' ? 0
      : KEY_BY_IDX[a] === 'train' ? 1 : 2)
      - (KEY_BY_IDX[b] === 'tree' ? 0
      : KEY_BY_IDX[b] === 'train' ? 1 : 2));
  const objs = [];
  for (const i of order) {
    const [r, c, ori] = byIdx[i];
    const o = makeObj(OBJECTS[i].key, OBJECTS[i].cells, r, c, ori);
    if (!canPlaceAt(objs, o, r, c, terrain)) return false;
    objs.push(o);
  }
  return true;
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

/* 全部击沉判定(唯一真源): 每个物体命中数覆盖其全部格
 * -> 效应器: handleMove 里的 authEliminate(淘汰/可能终局) */
function allObjectsSunk(objs) {
  return objs.every(o => o.hits.size >= o.cells().length);
}

function dodgePlayerMap(objs, terrain, shotR, shotC, fired) {
  let moved = false;
  const layer = o => objLayerOf(objs, o, terrain);
  const upper = objs.filter(o => layer(o) === 'upper');
  const lower = objs.filter(o => layer(o) === 'lower');
  for (const o of upper.concat(lower)) {
    if (!o.placed || !o.cells().some(([rr, cc]) => rr === shotR
        && cc === shotC)) continue;
    if (dodgeOne(objs, o, shotR, shotC, terrain, fired)) moved = true;
  }
  return moved;
}

/* ==================== 房间状态(Blob 序列化形态) ==================== */
/* room = { v: 2, kind: 'animals'|'classic', terrain, phase, order, turnIdx,
 *          misses: {uid:n}, winner,
 *          players: { uid: { name, role, alive, deployed, kills, killedBy,
 *                            dodge, cheat, shipObjs: [{key,base,ori,r,c,hits:[..]}] } },
 *          log: [msg...], logId: n, members: {uid: {lastSeen}}  (classic)
 *          battle (classic) } */

function cleanName(raw) {
  let s = String(raw == null ? '' : raw);
  s = [...s].filter(ch => {
    const code = ch.codePointAt(0);
    return code >= 32 && code !== 127 && ch.trim() !== '';
  }).join('').trim().slice(0, 20);
  return s || '玩家';
}

function terrainFp(t) {
  let s = 0;
  for (const row of t) for (const v of row) s = (s * 2 + (v ? 1 : 0)) % 1000000007;
  return String(s);
}

function newPlayer(name) {
  return { name: cleanName(name), role: 'undecided', alive: true,
    deployed: false, kills: 0, killedBy: null, dodge: false, cheat: false,
    shipObjs: null };
}

function objToStore(o) {
  return { key: o.key, base: o.base, ori: o.ori, r: o.r, c: o.c,
           hits: [...o.hits].map(k => k.split(',').map(Number)) };
}
function objFromStore(d) {
  if (!d) return null;
  const o = makeObj(d.key, d.base, d.r, d.c, d.ori);
  for (const [r, c] of (d.hits || [])) o.hits.add(r + ',' + c);
  return o;
}
function roomToStore(room) {
  const players = {};
  for (const [uid, p] of Object.entries(room.players || {})) {
    const q = Object.assign({}, p);
    delete q._uid;
    q.shipObjs = p.shipObjs ? p.shipObjs.map(objToStore) : null;
    players[uid] = q;
  }
  const out = Object.assign({}, room, { players });
  delete out._stateAll; delete out._now; delete out._logPending;
  return out;
}
function roomFromStore(d) {
  const players = {};
  for (const [uid, p] of Object.entries(d.players || {})) {
    const q = Object.assign({}, p);
    q.shipObjs = p.shipObjs ? p.shipObjs.map(objFromStore) : null;
    players[uid] = q;
  }
  const room = Object.assign({}, d, { players });
  room.seen = room.seen || {};
  room.cheatUids = room.cheatUids || {};
  room.fix = room.fix || {};
  room.log = room.log || [];
  room.logId = room.logId || 0;
  room.misses = room.misses || {};
  room.revMark = room.revMark || {};
  return room;
}

function shipAt(objs, r, c, terrain) {
  // 覆盖物体中未沉者按层吸收: 上层先挨打(数组序可能是下层, 叠放检测会错);
  // 已击沉的物体不再遮挡: 炮火穿透到下层(否则叠放的动物永远差格, 对局死锁)
  let lowerHit = null;
  for (const o of objs) {
    if (!o.placed || !o.cells().some(([rr, cc]) => rr === r && cc === c))
      continue;
    if (o.hits.size >= o.cells().length) continue;   // 已沉: 穿透到下层
    if (terrain && objLayerOf(objs, o, terrain) === 'upper') return o;
    if (!lowerHit) lowerHit = o;
  }
  return lowerHit;
}

function stateHash(room) {
  const parts = [String(room.phase)];
  for (const u of Object.keys(room.players).sort()) {
    const p = room.players[u];
    let sunkN = 0;
    if (p.shipObjs)
      sunkN = p.shipObjs.filter(o => o.placed
        && o.hits.size === transformCells(o.base, o.ori).length).length;
    parts.push([u, cleanName(p.name), p.role, p.alive ? 1 : 0,
      p.deployed ? 1 : 0, p.kills || 0, p.killedBy || '-', sunkN].join('|'));
  }
  if (room.order && room.order.length) parts.push('order:' + room.order.join(','));
  parts.push('ti:' + (room.turnIdx | 0));
  parts.push('map:' + (room.terrain ? terrainFp(room.terrain) : '-'));
  const s = parts.join(';');
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  let n = h >>> 0;
  if (n === 0) return '0';
  const digs = '0123456789abcdefghijklmnopqrstuvwxyz';
  let out = '';
  while (n) { const r = n % 36; out = digs[r] + out; n = (n - r) / 36; }
  return out;
}

function roster(room) {
  const out = {};
  for (const [uid, p] of Object.entries(room.players)) {
    let sunkN = 0;
    if (p.shipObjs)
      sunkN = p.shipObjs.filter(o => o.placed
        && o.hits.size === transformCells(o.base, o.ori).length).length;
    out[uid] = { name: p.name, role: p.role, alive: p.alive,
      deployed: p.deployed, kills: p.kills || 0,
      killedBy: p.killedBy || null, sunkN,
      online: isOnline(room, uid) };
  }
  return out;
}

function stateMsg(room, target) {
  // 苍蝇: flyOn 随地图广播告知所有人; 位置只发给苍蝇主人本人
  const tp = target && (room.players || {})[target];
  return { t: 'state', uid: 'srv', target: target || '',
    terrain: room.terrain, players: roster(room), phase: room.phase,
    order: room.order, turnIdx: room.turnIdx, winner: room.winner || '',
    flyOn: !!room.flyOn,
    fly: (room.flyOn && tp && tp.fly) || null,
    hash: stateHash(room) };
}

function currentTurn(room) {
  if (!room.order || !room.order.length || room.phase !== 'battle') return null;
  return room.order[room.turnIdx % room.order.length];
}

function startIfReady(room, log) {
  if (room.phase !== 'room' && room.phase !== 'deploy') return;
  const ps = Object.entries(room.players)
    .filter(([u, p]) => p.role === 'player' && isOnline(room, u));
  if (ps.length < 2 || !ps.every(([, p]) => p.deployed)) return;
  room.order = ps.map(([u]) => u).sort();
  room.turnIdx = 0;
  room.misses = {};
  room.phase = 'battle';
  room.winner = null;
  // 苍蝇机制: 开战时每方在随机位置生成 1×1 苍蝇(不由玩家放置)
  if (room.flyOn)
    for (const [, p] of ps)
      p.fly = { r: Math.floor(Math.random() * BOARD),
                c: Math.floor(Math.random() * BOARD) };
  log.push({ t: 'start', uid: 'srv', order: room.order });
  log.push({ t: 'turn', uid: 'srv', who: room.order[0], fresh: true });
  room._stateAll = true;
  sendReveals(room, log);
}

function authRotate(room, log) {
  const alive = new Set(Object.entries(room.players)
    .filter(([, p]) => p.role === 'player' && p.alive).map(([u]) => u));
  const n = room.order.length;
  if (!n) return;
  for (let i = 0; i < n; i++) {
    room.turnIdx = (room.turnIdx + 1) % n;
    if (alive.has(room.order[room.turnIdx])) break;
  }
  room.misses = {};
  log.push({ t: 'turn', uid: 'srv', who: room.order[room.turnIdx], fresh: true });
}

function authEliminate(room, uid, reason, killer, log) {
  const pl = room.players[uid];
  if (!pl || !pl.alive) return;
  pl.alive = false;
  if (killer && killer !== uid && room.players[killer])
    room.players[killer].kills++;
  pl.killedBy = killer || null;   // 击败者可为退出者自己(断联判负)
  log.push({ t: 'bye', uid: 'srv', target: uid,
    reason: String(reason).slice(0, 40), remove: false, killer: killer || '' });
  room._stateAll = true;
  authAdvance(room, log);
}

function authAdvance(room, log) {
  if (room.phase !== 'battle') return;
  const alive = Object.keys(room.players)
    .filter(u => room.players[u].role === 'player' && room.players[u].alive);
  if (alive.length <= 1) {
    room.phase = 'over';
    const w = alive[0] || null;
    room.winner = w;
    const nm = w ? room.players[w].name : null;
    const text = nm ? ('对局结束，' + nm + ' 获胜！') : '对局结束';
    log.push({ t: 'sys', uid: 'srv', text });
    // 终局亮盘: 附所有参战玩家真实部署([物体序号,r,c,ori])
    const reveals = {};
    for (const [u, p] of Object.entries(room.players)) {
      if (p.role !== 'player' || !p.shipObjs) continue;
      reveals[u] = p.shipObjs.map(o =>
        [OBJECTS.findIndex(d => d.key === o.key), o.r, o.c, o.ori]);
    }
    log.push({ t: 'over', uid: 'srv', winner: w || '', text, reveals });
    room._stateAll = true;
    return;
  }
  if (alive.includes(currentTurn(room))) return;
  authRotate(room, log);
}

function resetForRedeploy(room) {
  room.terrain = genTerrain();
  room.phase = 'room';
  room.order = [];
  room.turnIdx = 0;
  room.misses = {};
  room.winner = null;
  for (const p of Object.values(room.players)) {
    p.deployed = false; p.kills = 0; p.killedBy = null;
    p.alive = true; p.shipObjs = null; p.dodge = false;
  }
}

function removePlayer(room, uid, reason, log) {
  const pl = room.players[uid];
  if (!pl) return;
  delete room.players[uid];
  if (room.order && room.order.includes(uid)) {
    const cur = currentTurn(room);
    room.order = room.order.filter(u => u !== uid);
    if (room.order && cur && room.order.includes(cur))
      room.turnIdx = room.order.indexOf(cur);
    else room.turnIdx = 0;
  }
  log.push({ t: 'bye', uid: 'srv', target: uid,
    reason: String(reason || '离开').slice(0, 40), remove: true });
  room._stateAll = true;
  authAdvance(room, log);
  startIfReady(room, log);
}

/* 在线判定: HTTP 轮询无持久连接, 以 seen[uid] 最后活跃时间戳为准(轮询/发消息
 * 均刷新; 超过 STALE_MS 视为离线, 由看门狗统一剔除) */
const STALE_MS = 5000;   // 断联 5s = 点击退出

function isOnline(room, uid) {
  const ts = room.seen && room.seen[uid];
  return !!ts && room._now - ts < STALE_MS;
}

/* 作弊连接(?ck= 暗号): 私发全量透视(cheat_reveal), 只进该 uid 的投递。
 * 接收方 = room.cheatUids(作弊页带暗号 pub/poll 时登记, 持久化) */
function sendReveals(room, log) {
  for (const uid of Object.keys(room.cheatUids || {})) {
    for (const [u2, p] of Object.entries(room.players)) {
      if (u2 === uid || !p.shipObjs || !p.deployed) continue;
      log.push({ to: uid, m: { t: 'cheat_reveal', uid: 'srv', owner: u2,
        name: p.name,
        ships: p.shipObjs.map(o =>
          [OBJECTS.findIndex(d => d.key === o.key), o.r, o.c, o.ori]) } });
    }
  }
}

/* ==================== 动物版消息处理(协议同 树莓派二版 server.py) ==================== */
function checkHash(room, msg, uid, log) {
  const hs = msg.hs;
  if (typeof hs !== 'string' || !hs) return;
  if (hs === stateHash(room)) return;
  // 哈希不一致 -> 定向下发全量快照(私发, 2s 节流防快照风暴; sync_req 不节流)
  room.fix = room.fix || {};
  if (room._now - (room.fix[uid] || 0) < 2000) return;
  room.fix[uid] = room._now;
  log.push({ to: uid, m: stateMsg(room, uid) });
}

function handleJoin(room, msg, conn, log) {
  const uid = String(msg.uid || '').slice(0, 32);
  if (!uid) return;
  conn.uid = uid;
  // 苍蝇开关: 由决定地图的人(建房者——房间尚无任何玩家时)决定,
  // 之后随 state 快照同步给所有后来者
  if (!Object.keys(room.players || {}).length) room.flyOn = !!msg.fly;
  const base0 = cleanName(msg.name);
  const taken = new Set(Object.entries(room.players)
    .filter(([pu]) => pu !== uid).map(([, p]) => cleanName(p.name)));
  let base = base0;
  if (taken.has(base)) {
    let n = 2;
    while (taken.has(base + '·' + n)) n++;
    base = base + '·' + n;
  }
  const pl = room.players[uid];
  if (!pl) {
    room.players[uid] = newPlayer(base);
    if (room.phase === 'battle') room.players[uid].role = 'spec';
    log.push({ t: 'sys', uid: 'srv', text: '[' + base + '] 加入了房间' });
  } else {
    pl.name = base;
    log.push({ t: 'sys', uid: 'srv', text: '[' + base + '] 重新连接' });
  }
  room._stateAll = true;
  sendReveals(room, log);
}

function handleRole(room, uid, msg, log) {
  const pl = room.players[uid];
  if (!pl) return;
  let role = msg.role;
  if (role !== 'player' && role !== 'spec') return;
  if (room.phase === 'battle' && role === 'player') role = 'spec';
  if (pl.role === role) return;
  pl.role = role;
  log.push({ t: 'sys', uid: 'srv',
    text: '[' + pl.name + '] ' + (role === 'player' ? '参战' : '观战') });
  room._stateAll = true;
  startIfReady(room, log);
}

function handleDeploy(room, uid, msg, log) {
  const pl = room.players[uid];
  if (!pl || room.phase === 'battle') return;
  if (room.phase === 'over') {
    resetForRedeploy(room);
    log.push({ t: 'sys', uid: 'srv', text: '新一局开始，海图已重新生成' });
    room._stateAll = true;
  }
  if (pl.deployed) return;
  if (!validDeploy(msg.ships, room.terrain)) {
    log.push({ to: uid, m: { t: 'sys', uid: 'srv',
      text: '部署不符合规则(服务器校验未通过)，请调整后重新提交' } });
    return;
  }
  const byIdx = {};
  for (const s of (msg.ships || []))
    if (Array.isArray(s) && s.length === 4)
      byIdx[s[0] | 0] = [s[1] | 0, s[2] | 0, s[3] | 0];
  pl.shipObjs = [];
  for (let i = 0; i < OBJECTS.length; i++) {
    if (!(i in byIdx)) continue;
    const [r, c, ori] = byIdx[i];
    pl.shipObjs.push(makeObj(OBJECTS[i].key, OBJECTS[i].cells, r, c, ori));
  }
  pl.deployed = true;
  if (room.phase === 'room') room.phase = 'deploy';
  log.push({ t: 'sys', uid: 'srv',
    text: '[' + pl.name + '] 部署完成(服务器校验通过)' });
  log.push({ t: 'deploy_done', uid, name: pl.name });
  room._stateAll = true;
  sendReveals(room, log);
  startIfReady(room, log);
}

function handleMove(room, uid, msg, log) {
  if (room.phase !== 'battle' || currentTurn(room) !== uid) return;
  const target = String(msg.target || '');
  const r = msg.r | 0, c = msg.c | 0;
  if (!Number.isInteger(msg.r) || !Number.isInteger(msg.c)
      || r < 0 || r >= BOARD || c < 0 || c >= BOARD) return;
  const tgt = room.players[target];
  const me = room.players[uid];
  if (!tgt || target === uid || !tgt.alive || tgt.role !== 'player'
      || !tgt.shipObjs || !me) return;
  // 配额 = 淘汰数+1(炸弹数); 只有未命中才消化, 打中(成叉)不消化 -> 连击
  const used = room.misses[uid] || 0;
  if (used >= 1 + me.kills) return;
  // 不可重复开火: 已打过的位置按未命中(不白送连击, 回合照常推进)
  if (tgt.fired && tgt.fired[r + ',' + c]) {
    log.push({ t: 'move', uid: 'srv', shooter: uid, r, c, target });
    log.push({ t: 'result', uid: 'srv', shooter: uid, target, r, c,
      res: 'miss', sunk: [], obj: null, exposed: [] });
    room.misses[uid] = used + 1;
    if (room.phase === 'battle' && currentTurn(room) === uid
        && (room.misses[uid] || 0) >= 1 + me.kills)
      authRotate(room, log);
    return;
  }
  // 作弊防御: 被打方开了作弊 -> 服务端先移物再判定
  // 作弊躲避连带苍蝇: 开躲避且苍蝇在落点 -> 先随机移一格避开落点
  // (躲不开才判苍蝇被击中; 新位置经 poll 下发主人)
  if (room.flyOn && tgt.fly && r === tgt.fly.r && c === tgt.fly.c
      && room.cheatUids[target] && tgt.dodge) {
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
  const flyHit = room.flyOn && tgt.fly
    && r === tgt.fly.r && c === tgt.fly.c;
  if (flyHit) {
    log.push({ t: 'move', uid: 'srv', shooter: uid, r, c, target });
    log.push({ t: 'result', uid: 'srv', shooter: uid, target, r, c,
      res: 'sunk', sunk: [[r, c]], obj: null, exposed: [], fly: true });
    authEliminate(room, target, '苍蝇被击中', uid, log);
  }
  // fired = 该目标被打过的所有格(躲避不得再躲上去, 圈/叉都不行)
  // 用普通对象而非 Set: 房间经 Blob 序列化, Set 存取后不再是 Set
  if (!flyHit) {
    if (!tgt.fired || typeof tgt.fired !== 'object') tgt.fired = {};
    tgt.fired[r + ',' + c] = 1;
  }
  if (!flyHit && room.cheatUids[target] && tgt.dodge && tgt.shipObjs
      && dodgePlayerMap(tgt.shipObjs, room.terrain, r, c,
                        Object.keys(tgt.fired))) {
    const objs = tgt.shipObjs.map((o, i) => ({ i, r: o.r, c: o.c, ori: o.ori,
      hits: [...o.hits].map(k => k.split(',').map(Number)) }));
    log.push({ to: target, m: { t: 'dodged', uid: 'srv', objs } });
  }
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
  if (!flyHit) {
    log.push({ t: 'move', uid: 'srv', shooter: uid, r, c, target });
    log.push({ t: 'result', uid: 'srv', shooter: uid, target, r, c, res,
      sunk: first ? first.cells() : [],
      obj: (first && idx >= 0)
        ? [idx, first.r, first.c, first.ori] : null,
      exposed });
  }
  if (res === 'miss') room.misses[uid] = used + 1;
  // 全部击沉判定(唯一真源): 每个物体命中数覆盖其全部格
  // -> 效应器: authEliminate(淘汰/可能终局)
  if (allObjectsSunk(tgt.shipObjs))
    authEliminate(room, target, '全部物体被击沉', uid, log);
  if (room.phase === 'battle' && currentTurn(room) === uid
      && (room.misses[uid] || 0) >= 1 + me.kills)
    authRotate(room, log);
  // 苍蝇游走: 每回合(每次开火结算后)全场苍蝇向四方向随机移动一格(不出界)
  if (room.flyOn)
    for (const p of Object.values(room.players))
      if (p.fly) {
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
          .map(([dr, dc]) => [p.fly.r + dr, p.fly.c + dc])
          .filter(([fr, fc]) => fr >= 0 && fr < BOARD
            && fc >= 0 && fc < BOARD);
        if (dirs.length) {
          const [fr, fc] = dirs[Math.floor(Math.random() * dirs.length)];
          p.fly = { r: fr, c: fc };
        }
      }
}

function handleCheat(room, uid, msg, conn, log) {
  if (!conn.cheat) return;
  const pl = room.players[uid];
  if (!pl) return;
  pl.cheat = true;
  const act = msg.act;
  if (act === 'dodge_on') {
    pl.dodge = true;
    log.push({ to: uid, m: { t: 'sys', uid: 'srv',
      text: '[' + pl.name + '] 自动躲避: 开' } });
  } else if (act === 'dodge_off') {
    pl.dodge = false;
    log.push({ to: uid, m: { t: 'sys', uid: 'srv',
      text: '[' + pl.name + '] 自动躲避: 关' } });
  } else if (act === 'reveal_all') {
    // 透视主动拉取: 私发全部已部署玩家的真实部署(仅暗号连接)
    for (const [u2, p2] of Object.entries(room.players)) {
      if (u2 === uid || p2.role !== 'player' || !p2.deployed
          || !Array.isArray(p2.shipObjs)) continue;
      log.push({ to: uid, m: { t: 'cheat_reveal', owner: u2,
        ships: p2.shipObjs.map((o, i) => [i, o.r, o.c, o.ori]) } });
    }
  } else if (act === 'reveal') {
    const target = String(msg.target || '');
    const tm = room.players[target];
    log.push({ to: uid, m: { t: 'cheat_reveal', uid: 'srv', owner: target,
      ships: tm && tm.shipObjs
        ? tm.shipObjs.map(o =>
            [OBJECTS.findIndex(d => d.key === o.key), o.r, o.c, o.ori])
        : [] } });
  }
}

/* 动物版消息入口(语义同 二版 server.py handle_msg) */
function animalsHandle(room, conn, msg, log) {
  const t = msg.t;
  const uid = String(msg.uid || '').slice(0, 32);
  if (conn.cheat && uid) room.cheatUids[uid] = true;   // 作弊页登记(透视接收方)
  if (uid) room.seen[uid] = room._now;                 // 最后活跃时间(在线判定)
  if ('hs' in msg) checkHash(room, msg, uid, log);
  if (t === 'noop' || t === 'pong') return;   // 心跳不入日志(peers 在线表驱动存活显示)
  if (t === 'ping') {                          // 服务器代答 pong(私发, 保客户端静默检测语义)
    log.push({ to: uid, m: { t: 'pong', uid: 'srv' } });
    return;
  }
  if (t === 'sync_req') {
    log.push({ to: uid, m: stateMsg(room, uid) });
    return;
  }
  if (t === 'join') { handleJoin(room, msg, conn, log); return; }
  if (!uid || !room.players[uid]) return;
  if (t === 'role') { handleRole(room, uid, msg, log); return; }
  if (t === 'deploy') { handleDeploy(room, uid, msg, log); return; }
  if (t === 'move') { handleMove(room, uid, msg, log); return; }
  if (t === 'cheat') { handleCheat(room, uid, msg, conn, log); return; }
  if (t === 'bye') {
    const tgt = String(msg.target || uid).slice(0, 32);
    const reason = String(msg.reason || '离开');
    if (msg.remove) removePlayer(room, tgt, reason, log);
    else {
      const pl2 = room.players[tgt];
      if (pl2 && pl2.alive && room.phase === 'battle')
        authEliminate(room, tgt, reason, String(msg.killer || ''), log);
    }
    return;
  }
  if (t === 'name') {
    const pl = room.players[uid];
    const clean = cleanName(msg.name);
    if (pl && clean && clean !== pl.name) {
      const old = pl.name;
      pl.name = clean;
      log.push({ t: 'sys', uid: 'srv', text: '[' + old + '] 改名为 [' + clean + ']' });
      room._stateAll = true;
    }
    return;
  }
  // deploy_done/restart_* 等其余类型: 原样中继给他人
  log.push(Object.assign({}, msg, { uid }));
}

/* ==================== 经典版引擎(8x8 船舶: 中继+判定+躲船/透图) ==================== */
const NBOARD = 8;

function nShipCells(r, c, len, horiz) {
  const out = [];
  for (let i = 0; i < len; i++)
    out.push(horiz ? [r, c + i] : [r + i, c]);
  return out;
}
function nInBoard(cells) {
  return cells.every(([r, c]) => r >= 0 && r < NBOARD && c >= 0 && c < NBOARD);
}
function nCellShip(m, r, c) {
  for (const s of m.ships)
    if (nShipCells(s.r, s.c, s.len, s.horiz)
        .some(([rr, cc]) => rr === r && cc === c)) return s;
  return null;
}
/* 普通版躲船: 规则与网页作弊版 _dodgeShips 一致(300 次随机重放) */
function nDodgeShips(m, shotR, shotC) {
  const target = nCellShip(m, shotR, shotC);
  if (!target || target.hits.length >= target.len) return null;
  const misses = new Set(m.misses);
  misses.delete(shotR + ',' + shotC);
  const mustCover = target.hits.filter(k => k !== shotR + ',' + shotC);
  const others = new Set();
  for (const s of m.ships) {
    if (s === target) continue;
    for (const [rr, cc] of nShipCells(s.r, s.c, s.len, s.horiz))
      others.add(rr + ',' + cc);
  }
  for (let t = 0; t < 300; t++) {
    const horiz = Math.random() < 0.5;
    const r = Math.floor(Math.random() * NBOARD);
    const c = Math.floor(Math.random() * NBOARD);
    const cells = nShipCells(r, c, target.len, horiz);
    if (!nInBoard(cells)) continue;
    const keys = cells.map(([rr, cc]) => rr + ',' + cc);
    if (mustCover.some(k => !keys.includes(k))) continue;
    if (keys.some(k => misses.has(k) || others.has(k)
        || k === shotR + ',' + shotC)) continue;
    const old = [target.r, target.c, target.horiz ? 1 : 0];
    target.r = r; target.c = c; target.horiz = horiz;
    return [old, target];
  }
  return null;
}

function nHandleDeploy(room, msg, log) {
  const uid = String(msg.uid || '');
  const shipsIn = msg.ships;
  if (!uid || !Array.isArray(shipsIn) || shipsIn.length < 1
      || shipsIn.length > 8) return;
  const ships = [];
  const seen = new Set();
  for (const s of shipsIn) {
    if (!Array.isArray(s) || s.length < 4) return;
    const r = s[0] | 0, c = s[1] | 0, horiz = !!s[2], len = s[3] | 0;
    if (len < 1 || len > NBOARD) return;
    const cells = nShipCells(r, c, len, horiz);
    if (!nInBoard(cells)) return;
    for (const [rr, cc] of cells) {
      const k = rr + ',' + cc;
      if (seen.has(k)) return;
      seen.add(k);
    }
    ships.push({ r, c, horiz, len, hits: [] });
  }
  let m = room.members[uid];
  if (!m) { m = { ships: [], misses: [], cheat: false, dodge: false };
    room.members[uid] = m; }
  m.ships = ships;
  m.misses = [];
}

function nHandleMove(room, msg, log) {
  const uid = String(msg.uid || '');
  const target = String(msg.target || '');
  const tm = room.members[target];
  if (!uid || !tm || !tm.ships.length) return;
  const r = msg.r | 0, c = msg.c | 0;
  if (!Number.isInteger(msg.r) || !Number.isInteger(msg.c)
      || r < 0 || r >= NBOARD || c < 0 || c >= NBOARD) return;
  let dodged = null;
  if (tm.cheat && tm.dodge) {
    const sh = nCellShip(tm, r, c);
    if (sh && sh.hits.length < sh.len) dodged = nDodgeShips(tm, r, c);
  }
  const sh = nCellShip(tm, r, c);
  let res, sunk = [];
  if (sh) {
    const k = r + ',' + c;
    if (!sh.hits.includes(k)) sh.hits.push(k);
    if (sh.hits.length >= sh.len) {
      res = 'sunk';
      sunk = nShipCells(sh.r, sh.c, sh.len, sh.horiz);
    } else res = 'hit';
  } else {
    res = 'miss';
    if (!tm.misses.includes(r + ',' + c)) tm.misses.push(r + ',' + c);
  }
  log.push({ t: 'move', r, c, target, uid });
  log.push({ t: 'result', r, c, res, sunk, shooter: uid, target, uid: 'srv' });
  if (dodged) {
    const [old, ns] = dodged;
    log.push({ to: target, m: { t: 'dodged', r, c, old,
      ship: [ns.r, ns.c, ns.horiz ? 1 : 0, ns.len], uid: 'srv' } });
  }
}

function nHandleCheat(room, msg, conn, log) {
  if (!conn.cheat) return;
  const uid = String(msg.uid || '');
  const m = room.members[uid];
  if (!m) return;
  m.cheat = true;
  const act = msg.act;
  if (act === 'dodge_on') m.dodge = true;
  else if (act === 'dodge_off') m.dodge = false;
  else if (act === 'reveal_all') {
    // 经典版透视主动拉取: 私发全部已部署成员的船位(仅暗号连接)
    for (const [u2, m2] of Object.entries(room.members)) {
      if (u2 === uid || !m2.ships || !m2.ships.length) continue;
      log.push({ to: uid, m: { t: 'cheat_reveal', target: u2,
        ships: m2.ships.map(s => [s.r, s.c, s.horiz ? 1 : 0, s.len]),
        uid: 'srv' } });
    }
  }
  else if (act === 'reveal') {
    const target = String(msg.target || '');
    const tm = room.members[target];
    log.push({ to: uid, m: { t: 'cheat_reveal', target,
      ships: tm && tm.ships.length
        ? tm.ships.map(s => [s.r, s.c, s.horiz ? 1 : 0, s.len]) : [],
      uid: 'srv' } });
  }
}

/* 经典版消息入口(语义同 二版 n_ws_loop: deploy/move/cheat 服务器处理,
 * 其余原样中继; start 开战标记, 开战后 role=player 降级观战) */
function classicHandle(room, conn, msg, log) {
  const t = msg.t;
  const uid = String(msg.uid || '').slice(0, 32);
  if (conn.cheat && uid) room.cheatUids[uid] = true;   // 作弊页登记(透视接收方)
  if (uid) room.seen[uid] = room._now;                 // 最后活跃时间(在线判定)
  if (t === 'noop' || t === 'pong') return;   // 心跳不入日志
  if (t === 'ping') {                          // 服务器代答 pong
    log.push({ to: uid, m: { t: 'pong', uid: 'srv' } });
    return;
  }
  if (t === 'deploy') { nHandleDeploy(room, msg, log); return; }
  if (t === 'move') { nHandleMove(room, msg, log); return; }
  if (t === 'cheat') { nHandleCheat(room, msg, conn, log); return; }
  if (t === 'start') { room.battle = true; }
  if (t === 'role' && room.battle && msg.role === 'player')
    msg = Object.assign({}, msg, { role: 'spec' });
  if (t === 'bye') {
    const tgt = String(msg.target || '');
    if (tgt && room.members[tgt] && msg.remove) delete room.members[tgt];
  }
  if (t === 'over') { room.members = {}; room.battle = false; }
  log.push(Object.assign({}, msg, { uid }));
}

/* ==================== 看门狗/日志/存储/路由 ==================== */
// 本地 E2E 可注入内存版存储(globalThis.__SEAWARE_STORE__); 线上用 Blob
let STORE = null;
async function initStore() {
  if (STORE) return STORE;
  if (globalThis.__SEAWARE_STORE__)
    return (STORE = globalThis.__SEAWARE_STORE__);
  const { getStore } = await import('@edgeone/pages-blob');
  return (STORE = getStore({ name: 'seawar', consistency: 'strong' }));
}
const ROOM_EMPTY_MS = 90000;   // 全员离线超过 90s -> 删除房间

function watchDog(room, kind, log) {
  if (kind === 'animals') {
    for (const uid of Object.keys(room.players)) {
      if (isOnline(room, uid)) continue;
      // 断联 5s = 点击退出: 开战前直接清除(不留海图);
      // 开战后算被击败, 击败者是退出者自己(killer=uid, 不给他人涨配额)
      if (room.phase === 'battle' && room.order && room.order.includes(uid))
        authEliminate(room, uid, '断联超时(5s)', uid, log);
      else
        removePlayer(room, uid, '无响应(超时)', log);
    }
  } else {
    for (const uid of Object.keys(room.members)) {
      if (isOnline(room, uid)) continue;
      delete room.members[uid];
      log.push({ t: 'bye', target: uid, reason: '无响应(超时)',
        remove: true, uid: 'srv' });
    }
  }
}

/* 日志收尾: 分配全局递增 id(客户端游标续传), 裁剪旧条目 */
function sealLog(room, log) {
  for (const e of log) {
    e.id = ++room.logId;
    e.ts = room._now;
    room.log.push(e);
  }
  if (room.log.length > 400)
    room.log = room.log.slice(room.log.length - 400);
}

function sanitize(s, max) {
  return String(s || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, max || 32);
}

async function loadRoom(kind, key, lite) {
  const rk = (kind === 'animals' ? 'a:' : 'c:') + key;
  const raw = await STORE.get(rk, { type: 'json', consistency: 'strong' });
  if (raw) return [rk, roomFromStore(raw)];
  // lite(仅 poll 路径): 房间不存在时不生成海图(避免开房前轮询的 CPU 开销)
  const room = roomFromStore(kind === 'animals'
    ? { v: 2, kind: 'animals',
        terrain: lite ? null : genTerrain(), phase: 'room',
        order: [], turnIdx: 0, misses: {}, winner: null, players: {} }
    : { v: 2, kind: 'classic', members: {}, battle: false });
  return [rk, room];
}

function loadSeen(sk) { return STORE.get(sk, { type: 'json', consistency: 'strong' }); }
function saveSeen(sk, seen) { return STORE.setJSON(sk, seen); }

/* ---------------- POST /api/{pub,animals/pub}/<kind房间> ---------------- */
/* body: {room, uid, msg}; 房间状态+日志全部服务端持有(防作弊) */
async function handlePub(kind, roomKey, body) {
  await initStore();
  const msg = body && body.msg;
  if (!msg || typeof msg !== 'object') return json({ ok: false, e: 'bad msg' }, 400);
  const [rk, room] = await loadRoom2(kind, roomKey);
  const now = Date.now();
  room._now = now;
  const conn = { cid: 'c' + Math.random().toString(36).slice(2, 8),
    cheat: body.ck === CHEAT_TOKEN,
    uid: String((body && body.uid) || msg.uid || '').slice(0, 32) };
  const log = [];
  if (kind === 'animals') animalsHandle(room, conn, msg, log);
  else classicHandle(room, conn, msg, log);
  watchDog(room, kind, log);
  // 状态变化 -> 给每个成员定向推送全量快照(自愈, 等价原版 state_all)
  if (room._stateAll) {
    for (const tu of new Set([...Object.keys(room.players || {}),
        ...Object.keys(room.members || {})]))
      log.push({ to: tu, m: stateMsg(room, tu) });
  }
  sealLog(room, log);
  const empty = !Object.keys(room.players).length
    && !Object.keys(room.members).length;
  if (empty) {
    await STORE.delete(rk);
    await STORE.delete(seenKey(rk)).catch(() => {});
    return json({ ok: true, dead: true });
  }
  await STORE.setJSON(rk, roomToStore(room));
  // seen 更新独立键(poll 共写此键, 与房间键分离防互相覆盖)
  const sk = seenKey(rk);
  const seen = (await loadSeen(sk)) || {};
  seen[conn.uid || ''] = now;
  if (conn.cheat && conn.uid) seen.cheat = Object.assign({}, seen.cheat,
    { [conn.uid]: true });
  for (const uid of Object.keys(seen))
    if (uid !== 'cheat' && now - seen[uid] > ROOM_EMPTY_MS) delete seen[uid];
  await saveSeen(sk, seen);
  return json({ ok: true });
}

/* ---------------- GET /api/{poll,animals/poll}/<room>/<uid>/<cursor> ----------------
 * 只读房间键(绝不写回, 防止与 pub 的读写竞态覆盖消息);
 * 返回: 新消息 + 在线表 + 己方权威棋板(自愈己方击中标记) */
async function handlePoll(kind, roomKey, uid, cursor, ck) {
  await initStore();
  const [rk, room] = await loadRoom2(kind, roomKey, true);
  const now = Date.now();
  room._now = now;
  const sk = seenKey(rk);
  const seen = (await loadSeen(sk)) || {};
  const wasOnline = isOnline(room, uid);
  seen[uid] = now;   // poll 也算活跃(心跳由客户端周期性 pub, 此处兜底)
  if (ck === CHEAT_TOKEN)
    seen.cheat = Object.assign({}, seen.cheat || {}, { [uid]: true });
  await saveSeen(sk, seen);
  room.seen = seen;   // isOnline 用最新 seen
  const cur = Number(cursor) || 0;
  const items = room.log
    .filter(e => e.id > cur && (!e.to || e.to === uid))
    .map(e => {
      const m = Object.assign({}, e.to ? e.m : e);
      delete m.id;
      return { id: e.id, m };
    });
  // 己方权威棋板(仅动物版; 修复极端竞态下丢失的 result 击中标记)
  let myHits = null;
  const me = (room.players || {})[uid];
  if (kind === 'animals' && me && Array.isArray(me.shipObjs))
    myHits = me.shipObjs.map(objToStore);
  const peers = Object.keys(seen)
    .filter(u => u !== 'cheat' && u !== uid)
    .map(u => ({ uid: u, online: now - seen[u] < STALE_MS }));
  // 作弊页(暗号通过): 随 poll 附全部已部署玩家真实部署
  // —— 不再依赖 join/deploy 事件推送, 透视开关由客户端控制显示
  let reveals = null;
  if (ck === CHEAT_TOKEN && kind === 'animals') {
    reveals = {};
    for (const [u2, p2] of Object.entries(room.players || {}))
      if (p2.role === 'player' && p2.deployed && Array.isArray(p2.shipObjs))
        reveals[u2] = p2.shipObjs.map((o, i) => [i, o.r, o.c, o.ori]);
  }
  return json({ ok: true, items, peers, myHits, reveals,
    fly: (me && me.fly) || null,
    phase: room.phase, dead: Object.keys(room.players).length === 0
      && Object.keys(room.members).length === 0 });
}

function seenKey(rk) { return rk + '~seen'; }

/* loadRoom + seen 合并: seen 存 isOnline 所需时间戳 */
async function loadRoom2(kind, roomKey, lite) {
  const [rk, room] = await loadRoom(kind, roomKey, lite);
  const seen = (await loadSeen(seenKey(rk))) || {};
  room.seen = seen;
  room.cheatUids = seen.cheat || {};
  return [rk, room];
}

/* ---------------- 路由入口 ---------------- */
function json(obj, code) {
  return new Response(JSON.stringify(obj), {
    status: code || 200,
    headers: { 'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store' } });
}

export async function onRequest({ request }) {
  const u = new URL(request.url);
  const p = u.pathname;
  try {
    if (p === '/api/health') return json({ ok: true, ver: 'v2026.10.27-2' });
    if (p === '/api/mods') {
      /* 模组自动发现: 实时枚举部署树里 mods/ 目录(含 mod.js 的子目录)。
       * 上传新模组文件夹重新部署后即被识别, 无需改任何代码。
       * 依次探测多个常见根(函数目录上溯/工作目录), 命中即扫;
       * 全部落空(打包只读/文件不可见)退回内置清单。 */
      const builtin = ['mode_default', 'fly_mod', 'mod_example', 'bigmap'];
      try {
        const fs = await import('node:fs');
        const path = await import('node:path');
        const url = await import('node:url');
        const here = path.dirname(url.fileURLToPath(import.meta.url));
        const roots = [here, path.resolve(here, '../mods'),
          path.resolve(here, '../../mods'),
          path.resolve(here, '../../animals/mods'),
          path.resolve(here, '../../../animals/mods'),
          process.cwd(), path.resolve(process.cwd(), 'mods'),
          path.resolve(process.cwd(), 'animals/mods')];
        const found = new Set();
        for (const root of roots) {
          try {
            for (const ent of fs.readdirSync(root, { withFileTypes: true }))
              if (ent.isDirectory()
                && fs.existsSync(path.join(root, ent.name, 'mod.js')))
                found.add(ent.name);
            if (found.size) break;   // 首个命中根即用(免标记, 支持任意模组集)
          } catch (e) {}
        }
        if (found.size) return json({ dirs: [...found], src: 'fs' });
      } catch (e) {}
      /* fs 扫描不可用: 返 404 让客户端落到下一候选
       * (构建期生成的 mods/list.json), 避免内置清单遮蔽真实模组集 */
      return json({ dirs: builtin, src: 'builtin' }, 404);
    }
    if (p.startsWith('/api/mod-files/')) {
      /* 模组子目录文件枚举: /api/mod-files/<mod>/<sub> -> { files: ["x.js",...] }
       * 供模组自带子清单(如现代战争 camps 阵营文件)自动发现, 同 /api/mods 机制。
       * 只列 .js; 路径段白名单字符防目录穿越。 */
      const parts = p.slice('/api/mod-files/'.length)
        .split('/').filter(Boolean)
        .map(s => s.replace(/[^A-Za-z0-9_-]/g, ''));
      if (parts.length !== 2) return json({ error: 'bad path' }, 400);
      const [modDir, subDir] = parts;
      try {
        const fs = await import('node:fs');
        const path = await import('node:path');
        const url = await import('node:url');
        const here = path.dirname(url.fileURLToPath(import.meta.url));
        const roots = [here, path.resolve(here, '../mods'),
          path.resolve(here, '../../mods'),
          path.resolve(here, '../../animals/mods'),
          path.resolve(here, '../../../animals/mods'),
          process.cwd(), path.resolve(process.cwd(), 'mods'),
          path.resolve(process.cwd(), 'animals/mods')];
        for (const root of roots) {
          try {
            const dir = path.join(root, modDir, subDir);
            const files = fs.readdirSync(dir, { withFileTypes: true })
              .filter(e => e.isFile() && /\.js$/.test(e.name))
              .map(e => e.name);
            if (files.length) return json({ files, src: 'fs' });
          } catch (e) {}
        }
      } catch (e) {}
      return json({ files: [] }, 404);
    }
    let m = p.match(/^\/api\/(animals\/)?pub\/([A-Za-z0-9_-]{1,32})$/);
    if (m) {
      const kind = m[1] ? 'animals' : 'classic';
      const body = await request.json().catch(() => null);
      return handlePub(kind, m[2], body);
    }
    m = p.match(/^\/api\/(animals\/)?poll\/([A-Za-z0-9_-]{1,32})\/([A-Za-z0-9_-]{1,32})\/(\d+)$/);
    if (m) {
      const kind = m[1] ? 'animals' : 'classic';
      return handlePoll(kind, m[2], m[3], m[4], u.searchParams.get('ck'));
    }
    return json({ ok: false, e: 'not found' }, 404);
  } catch (err) {
    return json({ ok: false, e: String(err && err.message || err) }, 500);
  }
}

/* 测试钩子: E2E 用同源引擎构造合法部署/海图(不暴露玩家数据) */
export const __test = { genTerrain, validDeploy, canPlaceAt, makeObj, OBJECTS, KEY_BY_IDX };
