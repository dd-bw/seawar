/* net.js —— 联机层(重写版 v2026.10.15c)
 * 只保留一条通道: 同源 WebSocket(树莓派 server.py / EdgeOne 边缘函数 / node server.js)。
 * 服务器是唯一权威: 海图/开局/回合/结果/终局全由服务器下发, 客户端零本地推算。
 * 可靠层极简: 发送附加 sid+seq, 接收方回 ack{seq,sid}, 2.5s 未确认重发(至多 5 次),
 * 接收按序号单调去重 —— 不再做消息指纹, 避免跨语言哈希对不齐的整类问题。
 */
'use strict';

(function (global) {

const BOARD = 10;
const SHIPS = [5, 6, 5, 4, 4];   // 五物体格数: 猴/火车/树/八爪鱼/鱿鱼
const TOTAL = SHIPS.reduce((a, b) => a + b, 0);

/* WS 基址: 同源 /ws/<房间号>; node 测试可用 global.HB_WS_BASE 覆盖 */
function relayBase() {
  if (typeof global.HB_WS_BASE === 'string') return global.HB_WS_BASE;
  if (typeof location !== 'undefined' && location.host) {
    return (location.protocol === 'https:' ? 'wss://' : 'ws://')
      + location.host + '/ws/';
  }
  return 'ws://localhost:8787/ws/';
}

const HB_INTERVAL = 1800;        // 心跳 noop 间隔(<服务器 3s 断线阈值)

function cellOk(r, c) {
  return Number.isInteger(r) && Number.isInteger(c)
    && r >= 0 && r < BOARD && c >= 0 && c < BOARD;
}

class Member {
  constructor(uid, name) {
    this.uid = uid; this.name = name;
    this.role = 'undecided'; this.alive = true; this.deployed = false;
    this.kills = 0; this.killedBy = null;
    this.online = true;   // 服务器快照实时推导(掉线成员保留在花名册)
  }
  view() {
    return { name: this.name, role: this.role,
             alive: this.alive, deployed: this.deployed,
             kills: this.kills, killedBy: this.killedBy };
  }
}

class NetSession {
  constructor(myUid, myName, send, onState, onMsg) {
    this.myUid = myUid;
    this.myName = myName;
    this._send = send;
    this.onState = onState || (() => {});
    this.onMsg = onMsg || (() => {});
    this.members = new Map([[myUid, new Member(myUid, myName)]]);
    this.phase = 'room';
    this.turnOrder = [];
    this.turnIdx = 0;
    this.myRole = 'undecided';
    this.myDeployed = false;
    this.winner = null;
    this.mapFp = '-';
    this._srvAuth = false;        // 收到服务器 welcome 后置真
    this._shots = {};             // 本轮每人已开火数(配额 = 淘汰数+1)
    this._lastSendAt = 0;
    /* 可靠层: 会话号 + 单调序号 */
    this._sid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    this._seq = 0;
    this._pendAcks = new Map();   // seq -> { msg, at, tries }
    this._srvSeq = 0;             // 服务器可靠消息去重(已处理的最大 seq)
  }

  _rawSend(msg) {
    msg = Object.assign({}, msg, { uid: this.myUid });
    this._lastSendAt = Date.now();
    try { this._send(msg); } catch (e) {}
  }
  setTransport(tp) {
    this._tp = tp;
    this._send = msg => { try { tp.publish(msg); } catch (e) {} };
  }
  /* 可靠发送: 附加 sid/seq, 2.5s 无 ack 则重发(至多 5 次) */
  _sendReliable(msg) {
    msg = Object.assign({}, msg, { uid: this.myUid });
    msg.sid = this._sid;
    msg.seq = ++this._seq;
    this._pendAcks.set(msg.seq, { msg, at: Date.now(), tries: 0 });
    this._reliableTick();
  }
  _reliableTick() {
    const now = Date.now();
    for (const [seq, p] of this._pendAcks) {
      if (p.at && now - p.at < 2500) continue;
      if (p.tries >= 5) { this._pendAcks.delete(seq); continue; }
      p.tries += 1;
      p.at = now;
      this._rawSend(p.msg);
    }
  }
  sendLimited(msg) {
    /* 心跳类直发, 业务消息一律走可靠层 */
    if (msg.t === 'noop' || msg.t === 'ping' || msg.t === 'pong') {
      this._rawSend(msg);
      return;
    }
    this._sendReliable(msg);
  }

  players() {
    return [...this.members.values()].filter(m => m.role === 'player')
      .map(m => m.uid);
  }
  specs() {
    return [...this.members.values()].filter(m => m.role === 'spec')
      .map(m => m.uid);
  }
  alivePlayers() {
    return this.turnOrder.filter(u => {
      const m = this.members.get(u);
      return m && m.role === 'player' && m.alive;
    });
  }
  current() {
    if (!this.turnOrder.length || this.phase !== 'battle') return null;
    return this.turnOrder[this.turnIdx % this.turnOrder.length];
  }
  isMyTurn() { return this.current() === this.myUid; }
  hostUid() {
    const ps = this.players();
    const all = ps.length ? ps : [this.myUid, ...this.members.keys()];
    return all.reduce((a, b) => (String(a) < String(b) ? a : b));
  }
  amHost() { return this.hostUid() === this.myUid; }
  notify() { this.onState(); }
  say(x) { this.onMsg(x); }

  /* 海图指纹: 逐格 0/1 拼成二进制流 mod 1e9+7(与服务器 terrain_fp 同算法) */
  static terrainFp(t) {
    if (!Array.isArray(t)) return '-';
    let s = 0;
    for (const row of t) {
      if (!Array.isArray(row)) continue;
      for (const v of row) s = (s * 2 + (v ? 1 : 0)) % 1000000007;
    }
    return String(s);
  }
  static cleanName(raw) {
    let s = String(raw == null ? '' : raw);
    s = [...s].filter(ch => {
      const code = ch.codePointAt(0);
      return code >= 32 && code !== 127 && ch.trim() !== '';
    }).join('').trim().slice(0, 20);
    return s || '玩家';
  }
  _purgeMember(uid, reason) {
    const m = this.members.get(uid);
    if (!m) return;
    this.members.delete(uid);
    this.say(`移除无效成员 [${m.name}](${reason})`);
    this.turnOrder = this.turnOrder.filter(u => u !== uid);
    this._advanceIfBattle();
    this.notify();
  }
  sanitizeRoster() {
    for (const uid of [...this.members.keys()]) {
      if (uid === this.myUid) continue;
      const m = this.members.get(uid);
      if (!m) continue;
      const bad = !uid || uid.length > 32
        || !m.name || !([...m.name].every(ch => ch.codePointAt(0) >= 32))
        || !['player', 'spec', 'undecided'].includes(m.role)
        || typeof m.alive !== 'boolean' || typeof m.deployed !== 'boolean';
      if (bad) this._purgeMember(uid, '信息不合规');
    }
  }

  requestJoin() {
    this.sendLimited({ t: 'join', name: this.myName, fly: !!this.flyOn });
  }
  chooseRole(role) {
    if (role !== 'player' && role !== 'spec') return;
    if (this.phase !== 'room' && this.phase !== 'deploy') role = 'spec';
    this.members.get(this.myUid).role = role;
    this.myRole = role;
    this.sendLimited({ t: 'role', role });
    this.notify();
  }
  markDeployed() {
    this.myDeployed = true;
    this.members.get(this.myUid).deployed = true;
    this.sendLimited({ t: 'deploy_done' });
    this._maybeStart();
  }
  /* 部署上报: 船位交服务器保存(权威判定) */
  sendDeploy(ships) {
    this.sendLimited({ t: 'deploy', ships });
  }

  /* ---------- 消息入口 ---------- */
  handle(msg, fromUid) {
    if (!msg || typeof msg !== 'object') return;
    const t = msg.t;
    const uid = String(fromUid != null ? fromUid : (msg.uid || '')).slice(0, 32);
    /* ACK 回执: 清待确认表(服务器按 seq+sid 确认) */
    if (t === 'ack') {
      if (msg.to && msg.to !== this.myUid) return;
      const p = this._pendAcks.get(msg.seq | 0);
      if (p && (!msg.sid || msg.sid === p.msg.sid))
        this._pendAcks.delete(msg.seq | 0);
      return;
    }
    /* 服务器可靠消息(seq 单调递增): 回 ACK + 单调去重 */
    if (msg.seq) {
      this._rawSend({ t: 'ack', to: 'srv', sid: msg.sid || '',
                      seq: msg.seq | 0 });
      if ((msg.seq | 0) <= this._srvSeq) return;   // 重复消息
      this._srvSeq = msg.seq | 0;
    }
    switch (t) {
      case 'noop': case 'ping': case 'pong': case 'here':
        return;                                   // 心跳/在场报文: 无需处理
      case 'name': this._onName(uid, msg); break;
      case 'join': this._onJoin(uid, msg); break;
      case 'welcome': this._onWelcome(msg); break;
      case 'role': this._onRole(uid, msg); break;
      case 'deploy_done': this._onDeployDone(uid); break;
      case 'start': this._onStart(msg); break;
      case 'turn': this._onTurn(msg); break;
      case 'over': this._onOver(msg); break;
      case 'move': this._onMove(uid, msg); break;
      case 'result': this._onResult(msg); break;
      case 'bye': this._onBye(uid, msg); break;
      case 'restart_req': case 'restart_ok':
        this._onRestartMsg(uid, msg); break;
    }
  }

  _onName(uid, msg) {
    const m = this.members.get(uid);
    if (!m) return;
    const clean = NetSession.cleanName(msg.name);
    if (clean && m.name !== clean) {
      const old = m.name;
      m.name = clean;
      this.say(`[${old}] 改名为 [${clean}]`);
      this._maybeRename();
      this.notify();
    }
  }
  _maybeRename() {
    const me = this.members.get(this.myUid);
    if (!me) return;
    for (const [u, m] of this.members) {
      if (u === this.myUid) continue;
      if (m.name === me.name && String(u) < String(this.myUid)) {
        this._doRename();
        return;
      }
    }
  }
  _doRename() {
    const taken = new Set();
    for (const [u, m] of this.members)
      if (u !== this.myUid) taken.add(m.name);
    const base = this.myName.replace(/\(\d+\)$/, '');
    let n = base, i = 2;
    while (taken.has(n)) n = `${base}(${i++})`;
    this.myName = n;
    this.members.get(this.myUid).name = n;
    this.sendLimited({ t: 'name', name: n });
    this.say(`你的昵称与房间内成员重名，已改名为 [${n}]`);
    this.notify();
  }

  _onJoin(uid, msg) {
    if (!uid || uid === this.myUid || this.members.has(uid)) return;
    const name = NetSession.cleanName(msg.name);
    const m = new Member(uid, name);
    this.members.set(uid, m);
    this.say(`[${name}] 加入房间`);
    this.notify();
  }

  /* 服务器全量快照: 花名册/阶段/开战顺序/回合唯一来源 */
  _onWelcome(msg) {
    if (msg.target && msg.target !== this.myUid) return;
    this._srvAuth = true;
    const players = msg.players;
    if (!players || typeof players !== 'object') return;
    for (const [u, info] of Object.entries(players)) {
      if (!info || typeof info !== 'object') continue;
      if (u === this.myUid) {
        const me = this.members.get(this.myUid);
        if (me) {
          me.name = NetSession.cleanName(info.name) || me.name;
          me.alive = info.alive;
          me.deployed = info.deployed;
          me.kills = (info.kills | 0) || 0;
          me.killedBy = info.killedBy ? String(info.killedBy).slice(0, 32) : null;
          me.online = info.online !== false;
          if (info.role === 'player' || info.role === 'spec') {
            me.role = info.role;
            this.myRole = info.role;
          } else if (this.myRole !== 'undecided') {
            this.sendLimited({ t: 'role', role: this.myRole });   // 补发角色
          }
        }
        continue;
      }
      const m = new Member(u, NetSession.cleanName(info.name));
      m.role = info.role;
      m.alive = info.alive;
      m.deployed = info.deployed;
      m.kills = (info.kills | 0) || 0;
      m.killedBy = info.killedBy ? String(info.killedBy).slice(0, 32) : null;
      m.online = info.online !== false;
      this.members.set(u, m);
    }
    // 服务器为准: 清掉服务器已移除的幽灵成员
    for (const u of [...this.members.keys()]) {
      if (u !== this.myUid && !players[u]) this.members.delete(u);
    }
    this.sanitizeRoster();
    // 花名册必须有自己, 缺失则补上并重新 join(welcome 丢失自愈)
    if (!this.members.has(this.myUid)) {
      const me = new Member(this.myUid, this.myName);
      me.role = this.myRole;
      this.members.set(this.myUid, me);
      this.sendLimited({ t: 'join', name: this.myName, fly: !!this.flyOn });
      this.say('花名册中缺少自己，已重新加入');
    }
    if ((msg.phase === 'battle' || msg.phase === 'over')
        && this.myRole === 'undecided') {
      this.chooseRole('spec');
      this.say('房间已开战，你以观战身份进入');
    }
    // 阶段/开战顺序/当前回合以服务器快照为准(重连后不失步)
    if (msg.phase === 'battle' || msg.phase === 'over') this.phase = msg.phase;
    this._phaseKnown = true;   // 房间状态已确认(身份选择解除"加载中")
    if (msg.phase === 'battle' && Array.isArray(msg.order)) {
      this.turnOrder = msg.order.map(String);
      this.turnIdx = (msg.turnIdx | 0) || 0;
    }
    this.notify();
  }

  _onRole(uid, msg) {
    const m = this.members.get(uid);
    if (m && (msg.role === 'player' || msg.role === 'spec')) {
      m.role = msg.role;
      if (uid === this.myUid) this.myRole = m.role;
      this.say(`[${m.name}] ${m.role === 'player' ? '参战' : '观战'}`);
      this.notify();
    }
  }
  _onDeployDone(uid) {
    const m = this.members.get(uid);
    if (m) {
      m.deployed = true;
      this.say(`[${m.name}] 已部署完成`);
      this.notify();
    }
  }
  _onStart(msg) {
    if (this.phase === 'battle') return;
    if (this.phase !== 'room' && this.phase !== 'deploy') return;
    if (!Array.isArray(msg.order)) return;
    // 服务器是唯一判定源, 直接采纳(本地花名册可能有未及时同步的差异)
    this.turnOrder = msg.order.map(String);
    this.turnIdx = 0;
    this._shots = {};
    this.phase = 'battle';
    this.notify();
  }

  /* 服务器终局通知: 一局结束(唯一终局来源) */
  _onOver(msg) {
    this.phase = 'over';
    this.winner = String(msg.winner || '').slice(0, 32) || null;
    this.notify();
  }

  /* 服务器回合通知: 轮到谁开火由服务器决定 */
  _onTurn(msg) {
    const who = String(msg.who || '').slice(0, 32);
    if (!who) return;
    if (!this.turnOrder.includes(who)) {
      if (!this.phase) return;
      this.turnOrder = [...this.turnOrder, who];   // 刚重连兜底接纳
    }
    this.turnIdx = this.turnOrder.indexOf(who);
    this.notify();
  }

  fireAt(r, c, target) {
    if (this.phase !== 'battle' || !this.isMyTurn()) return null;
    const tm = this.members.get(target);
    if (!tm || target === this.myUid
        || !(tm.role === 'player' && tm.alive)) return null;
    if (!cellOk(r, c)) return null;
    this.sendLimited({ t: 'move', r, c, target });
    return { target, r, c };
  }
  _onMove(uid, msg) {
    const r = msg.r, c = msg.c, target = msg.target;
    if (!cellOk(r, c)) return;
    if (target === this.myUid) {
      if (this.phase !== 'battle' || uid === this.myUid) return;
      // 非法请求静默忽略: 超过本回合配额/已淘汰/非参战者不回应
      const sm = this.members.get(uid);
      if (!sm || !sm.alive || sm.role !== 'player') return;
      const quota = 1 + ((sm && sm.kills) || 0);
      if ((this._shots[uid] || 0) >= quota) return;
      this.say({ t: 'move', shooter: uid, r, c });
    } else if (uid !== this.myUid) {
      this.say({ t: 'move_other', shooter: uid, target, r, c });
    }
  }
  reportResult(shooter, r, c, res, sunk, objInfo, fly, exposed) {
    this.sendLimited({ t: 'result', r, c, res,
                       sunk: sunk || [], shooter, target: this.myUid,
                       obj: objInfo || null, fly: fly || undefined,
                       exposed: exposed || undefined });
  }
  _onResult(msg) {
    if (!['hit', 'miss', 'sunk'].includes(msg.res)) return;
    if (!cellOk(msg.r, msg.c)) return;
    const shooter = String(msg.shooter || '').slice(0, 32);
    const target = String(msg.target || '').slice(0, 32);
    // 不合规数据包静默不应答: 射手/目标必须是房内参战者
    const sm2 = this.members.get(shooter);
    const tm2 = this.members.get(target);
    if (!sm2 || sm2.role !== 'player' || !tm2 || tm2.role !== 'player') return;
    const sunk = Array.isArray(msg.sunk) && msg.sunk.length <= BOARD * BOARD
      ? msg.sunk.filter(x => Array.isArray(x) && x.length === 2)
      : [];
    // 击沉物体信息: [物体序号, r, c, ori], 校验后透传
    let obj = null;
    if (Array.isArray(msg.obj) && msg.obj.length === 4
        && Number.isInteger(msg.obj[0]) && msg.obj[0] >= 0 && msg.obj[0] < 8
        && Number.isInteger(msg.obj[3]) && msg.obj[3] >= 0 && msg.obj[3] < 8
        && cellOk(msg.obj[1], msg.obj[2]))
      obj = [msg.obj[0], msg.obj[1] | 0, msg.obj[2] | 0, msg.obj[3]];
    const exposed = Array.isArray(msg.exposed) && msg.exposed.length <= 8
      ? msg.exposed.filter(x => Array.isArray(x) && x.length === 4
          && Number.isInteger(x[0]) && x[0] >= 0 && x[0] < 8
          && Number.isInteger(x[3]) && x[3] >= 0 && x[3] < 8
          && cellOk(x[1], x[2]))
      : [];
    this.say({ t: 'result', shooter, target, r: msg.r, c: msg.c,
               res: msg.res, sunk, obj, exposed });
  }

  /* ---------- 离开/淘汰 ---------- */
  removeMember(uid) {
    if (!this.members.has(uid)) return;
    const m = this.members.get(uid);
    this.members.delete(uid);
    this.say(`[${m.name}] 已离开房间`);
    this.sendLimited({ t: 'bye', target: uid, reason: 'left', remove: true });
    this.turnOrder = this.turnOrder.filter(u => u !== uid);
    this._advanceIfBattle();
    this.notify();
  }
  eliminate(uid, reason, killer) {
    const m = this.members.get(uid);
    if (!m || !m.alive) return;
    m.alive = false;
    killer = killer ? String(killer).slice(0, 32) : '';
    if (killer && killer !== uid && this.members.has(killer))
      this.members.get(killer).kills++;
    m.killedBy = (killer && killer !== uid) ? killer : null;
    this.sendLimited({ t: 'bye', target: uid, reason: String(reason).slice(0, 40),
                       remove: false, killer });
    this.notify();
  }
  eliminateMe(reason, killer) { this.eliminate(this.myUid, reason, killer); }
  _onBye(uid, msg) {
    const target = String(msg.target || '').slice(0, 32);
    const m = this.members.get(target);
    if (!m) return;
    if (msg.remove) {
      this.members.delete(target);
      this.turnOrder = this.turnOrder.filter(u => u !== target);
      this.say(`[${m.name}] 已离开房间`);
      this.notify();
      this._advanceIfBattle();
      return;
    }
    const first = m.alive;
    m.alive = false;
    const killer = msg.killer ? String(msg.killer).slice(0, 32) : '';
    if (first && killer && killer !== uid && this.members.has(killer)) {
      this.members.get(killer).kills++;
      m.killedBy = killer;
    }
    this.notify();
  }
  leave(reason) {
    if (this.phase === 'room' || this.phase === 'deploy') {
      this.removeMember(this.myUid);
    } else {
      this.eliminate(this.myUid, reason || '离开房间');
    }
  }

  /* ---------- 重开 ---------- */
  requestRestart() {
    if (this.phase !== 'over') return;
    this._restartVotes = new Set([this.myUid]);
    this.sendLimited({ t: 'restart_req' });
    this.say('已申请重开，等待对方同意…');
  }
  agreeRestart() {
    if (this.phase !== 'over') return;
    this._restartAgreed = true;
    this.sendLimited({ t: 'restart_ok' });
    this.say('已同意重开，等待申请方重置…');
  }
  _onRestartMsg(uid, msg) {
    if (this.phase !== 'over' || uid === this.myUid) return;
    if (msg.t === 'restart_req') {
      if (!this._restartVotes) this._restartVotes = new Set();
      this.say({ t: 'restart_req', from: uid });
    } else if (msg.t === 'restart_ok') {
      this.say({ t: 'restart_ok', from: uid });
    }
  }
  resetForRestart() {
    this.phase = 'deploy';
    this.turnOrder = [];
    this.turnIdx = 0;
    this._shots = {};
    this.winner = null;
    this.myDeployed = false;
    this._restartVotes = null;
    this._restartAgreed = false;
    for (const m of this.members.values()) { m.deployed = false; m.kills = 0; m.killedBy = null; }
    this.notify();
  }

  /* ---------- 回合推进(仅非权威模式兜底) ---------- */
  _advanceIfBattle() {
    if (this.phase !== 'battle' || this._srvAuth) return;
    const alive = this.alivePlayers();
    if (alive.length <= 1) {
      this.phase = 'over';
      this.winner = alive[0] || null;
      this.notify();
      return;
    }
    if (alive.includes(this.current())) return;
    this._advance();
  }
  _advance() {
    const n = this.turnOrder.length;
    if (!n) return;
    for (let i = 0; i < n; i++) {
      this.turnIdx = (this.turnIdx + 1) % n;
      if (this.alivePlayers().includes(this.turnOrder[this.turnIdx])) break;
    }
    this._shots = {};   // 换人重置未命中计数(配额按回合)
    this.notify();
  }
  _maybeStart() {
    if (this._srvAuth) return;   // 权威模式: 由服务器下达 start
  }
}

/* ---------- 传输层: 同源 WebSocket(唯一通道) ----------
 * 树莓派 server.py / node server.js / EdgeOne 边缘函数统一走 /ws/<房间号>。
 * 断线自动重连(指数退避 0.5s 起, 上限 8s), 重连成功回调 onReconnect
 * (游戏层在回调里重发 join/role 同步状态)。 */
const CHEAT_TOKEN = 'ddbw-token-v1';

class WsTransport {
  constructor(channel, onMsg, onStatus, dbg) {
    this.kind = 'ws';
    this.channel = channel;
    this.onMsg = onMsg;
    this.onStatus = onStatus || (() => {});
    this.dbg = dbg || (() => {});
    this.client = null;
    this.connected = false;
    this.onReconnect = null;
    this._reconnTimer = null;
    this._rcN = 0;
    this._closed = false;
  }
  connect(timeoutMs = 6000) {
    let url = relayBase() + encodeURIComponent(this.channel);
    // 服务器识别作弊路径(暗号校验在服务器)
    if (typeof IS_CHEAT !== 'undefined' && IS_CHEAT)
      url += '?ck=' + CHEAT_TOKEN;
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) { settled = true; reject(new Error('服务器连接超时')); }
      }, timeoutMs);
      let ws;
      try { ws = new WebSocket(url); }
      catch (e) { clearTimeout(timer); return reject(e); }
      this.client = ws;
      ws.onopen = () => {
        this.connected = true;
        this._rcN = 0;
        this.onStatus('已连接(服务器)');
        if (!settled) { settled = true; clearTimeout(timer); resolve(); }
      };
      ws.onmessage = (ev) => {
        try { this.onMsg(JSON.parse(String(ev.data))); } catch (e) {}
      };
      ws.onclose = () => {
        this.connected = false;
        if (settled && !this._closed) this.onStatus('连接断开(服务器)，重连中…');
        this._reconn();
      };
      ws.onerror = () => {
        if (!settled) { settled = true; clearTimeout(timer); reject(new Error('服务器连接失败')); }
      };
    });
  }
  publish(obj) {
    if (!this.client || this.client.readyState !== 1) return;
    try { this.client.send(JSON.stringify(obj)); } catch (e) {}
  }
  close() {
    this._closed = true;
    clearTimeout(this._reconnTimer);
    try { if (this.client) this.client.close(); } catch (e) {}
    this.connected = false;
  }
  _reconn() {
    if (this._reconnTimer || this._closed) return;
    const n = (this._rcN = (this._rcN || 0) + 1);
    this._reconnTimer = setTimeout(() => {
      this._reconnTimer = null;
      this.connect(6000).then(() => {
        if (this.onReconnect) this.onReconnect();
      }).catch(() => {});
    }, Math.min(8000, 500 * Math.pow(2, n - 1)));
  }
}

/* 唯一通道: 同源 WS。失败即报错(游戏层会提示并回门户), 不再回退 P2P/MQTT */
async function createTransport(channel, onMsg, onStatus, dbg) {
  const ws = new WsTransport(channel, onMsg, onStatus, dbg);
  await ws.connect(6000);
  return ws;
}

class Heartbeat {
  constructor(session, transport) {
    // 兼容传值或传 getter(游戏层以 () => sess 形式延迟解引用)
    this.s = typeof session === 'function' ? session() : session;
    this.tp = typeof transport === 'function' ? transport() : transport;
    this.lastSeen = new Map();
    this.noopTimer = null;
    this.timer = null;
  }
  touch(uid) { this.lastSeen.set(uid, Date.now()); }
  start() {
    // Web Worker 计时: 后台标签页定时器被节流, worker 不受影响 -> 心跳照常
    try {
      const src = 'let t=null;onmessage=e=>{if(e.data==="stop"){'
        + 'if(t){clearInterval(t);t=null;}}else if(!t&&e.data>0){'
        + 't=setInterval(()=>postMessage(0),e.data);}};';
      this.worker = new Worker(URL.createObjectURL(
        new Blob([src], { type: 'application/javascript' })));
      this.worker.onmessage = () => this._beat();
      this.worker.postMessage(HB_INTERVAL);
      return;
    } catch (e) {}
    this.noopTimer = setTimeout(() => this._beat(), HB_INTERVAL);   // 退化
  }
  _beat() {
    const s = this.s;
    if (s) {
      // 距上次实际发包 >= HB_INTERVAL 才补发心跳(真实消息已刷新 _lastSendAt)
      // noop 纯保活: 不携带状态哈希, 状态同步由服务器周期快照(3s)保证
      const since = Date.now() - (s._lastSendAt || 0);
      if (since >= HB_INTERVAL)
        s._rawSend({ t: 'noop', name: s.myName });
      // 顺带扫描可靠层待确认表, 超时未 ACK 的消息重发
      if (s._reliableTick) s._reliableTick();
    }
  }
  stop() {
    if (this.worker) {
      try { this.worker.postMessage('stop'); this.worker.terminate(); }
      catch (e) {}
      this.worker = null;
    }
    clearTimeout(this.timer); clearTimeout(this.noopTimer);
  }
}

/* 兼容保留: 联机统一走服务器, 局域网开关不再有区分作用 */
function setLanMode() {}
function isLanMode() { return false; }

const HB = { BOARD, SHIPS, TOTAL, cellOk, Member, NetSession,
             WsTransport, createTransport, Heartbeat,
             relayBase, setLanMode, isLanMode };

if (typeof module !== 'undefined' && module.exports) {
  module.exports = HB;
} else {
  global.HB = HB;
}

})(typeof window !== 'undefined' ? window : globalThis);
