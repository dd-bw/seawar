/* net.js —— 联机协议核心: netgame.py 的 JS 移植 + MQTT 接入 + 发送限速
 * 消息集与 Python 版一致: join/welcome/role/deploy_done/start/move/result/bye
 * 回合推进为确定性规则: miss 按顺序换人(全网各推进一次), hit/sunk 连击
 */
'use strict';

(function (global) {

const BOARD = 10;
const SHIPS = [5, 6, 5, 4, 4];   // 五物体格数: 猴/火车/树/八爪鱼/鱿鱼
const TOTAL = SHIPS.reduce((a, b) => a + b, 0);
// WS 中转: 部署在 EdgeOne Pages 时同源 /ws/<房间号>(functions/ws/[[room]].js);
// node 测试/本地调试可用 global.HB_WS_BASE 覆盖(如 ws://localhost:8787/ws/)
function relayBase() {
  if (typeof global.HB_WS_BASE === 'string') return global.HB_WS_BASE;
  if (typeof location !== 'undefined' && location.host) {
    return (location.protocol === 'https:' ? 'wss://' : 'ws://')
      + location.host + '/ws/';
  }
  return 'ws://localhost:8787/ws/';
}
const RATE_MAX = 4.5, RATE_REFILL = 4.0;

function cellOk(r, c) {
  return Number.isInteger(r) && Number.isInteger(c)
    && r >= 0 && r < BOARD && c >= 0 && c < BOARD;
}

class Member {
  constructor(uid, name) {
    this.uid = uid; this.name = name;
    this.role = 'undecided'; this.alive = true; this.deployed = false;
    this.kills = 0; this.killedBy = null;   // 淘汰数/最终淘汰者(全员共同记录防作弊)
    this._lastHere = Date.now();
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
    this._tokens = RATE_MAX;
    this._lastRefill = Date.now();
    this._pending = [];
    this._flushTimer = null;
    this._lastSendAt = 0;
  }

  _refill() {
    const now = Date.now();
    this._tokens = Math.min(RATE_MAX,
      this._tokens + (now - this._lastRefill) / 1000 * RATE_REFILL);
    this._lastRefill = now;
  }
  _rawSend(msg) {
    msg = Object.assign({}, msg, { uid: this.myUid });
    this._lastSendAt = Date.now();
    try { this._send(msg); } catch (e) {}
  }
  /* 传输挂载: 拿到传输后调用, 之后所有发送都走该传输 */
  setTransport(tp) {
    this._tp = tp;
    this._send = msg => { try { tp.publish(msg); } catch (e) {} };
  }
  sendLimited(msg) {
    if (msg.t === 'noop' || msg.t === 'ping' || msg.t === 'pong'
        || msg.t === 'join' || msg.t === 'welcome' || msg.t === 'role'
        || msg.t === 'deploy_done' || msg.t === 'start' || msg.t === 'bye') {
      this._rawSend(msg);
      return;
    }
    this._refill();
    if (this._tokens >= 1 && !this._pending.length) {
      this._tokens -= 1;
      this._rawSend(msg);
      return;
    }
    this._pending.push(msg);
    if (!this._flushTimer) this._scheduleFlush();
  }
  _scheduleFlush() {
    this._flushTimer = setTimeout(() => {
      this._flushTimer = null;
      this._refill();
      while (this._pending.length && this._tokens >= 1) {
        this._tokens -= 1;
        this._rawSend(this._pending.shift());
      }
      if (this._pending.length) this._scheduleFlush();
    }, 220);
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
    this.sendLimited({ t: 'bye', target: uid, reason: 'invalid', remove: true });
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
    this.sendLimited({ t: 'join', name: this.myName, fly: !!this.flyOn,
      mods: this.modsList || [], modsHash: this.modsHash || '' });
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
  /* 部署上报: 船位交服务器保存(权威判定), 仅服务器模式使用 */
  sendDeploy(ships) {
    this.sendLimited({ t: 'deploy', ships });
  }

  handle(msg, fromUid) {
    if (!msg || typeof msg !== 'object') return;
    const t = msg.t;
    const uid = String(fromUid != null ? fromUid : (msg.uid || '')).slice(0, 32);
    if (t === 'noop') { this._noteName(uid, msg.name);
      this._checkHash(msg.hs, uid);
      this.say({ t: 'seen', uid }); return; }
    if (t === 'ping') { this._rawSend({ t: 'pong', name: this.myName,
      hs: this._rosterHash() }); return; }
    if (t === 'pong') { this._noteName(uid, msg.name);
      this._checkHash(msg.hs, uid);
      this.say({ t: 'seen', uid }); return; }
    switch (t) {
      case 'join': this._onJoin(uid, msg); break;
      case 'welcome': this._onWelcome(msg, fromUid); break;
      case 'role': this._onRole(uid, msg); break;
      case 'deploy_done': this._onDeployDone(uid); break;
      case 'start': this._onStart(msg); break;
      case 'move': this._onMove(uid, msg); break;
      case 'result': this._onResult(msg); break;
      case 'bye': this._onBye(uid, msg); break;
      case 'restart_req': case 'restart_ok':
        this._onRestartMsg(uid, msg); break;
      case 'name': this._onName(uid, msg); break;
      case 'sync_req': this._onSyncReq(uid); break;
      case 'here': {
        // 在场心跳: 每 5s 报告自己在; 未知成员自愈补入花名册(修复不同步)
        this._noteName(uid, msg.name);
        const hm = this.members.get(uid);
        if (hm) {
          hm._lastHere = Date.now();
        } else if (uid) {
          const nm = new Member(uid, NetSession.cleanName(msg.name));
          this.members.set(uid, nm);
          this.say(`[${nm.name}] 回到房间(自愈补入)`);
          this.notify();
        }
        break;
      }
    }
  }

  /* roster 自愈: 任何人可广播 sync_req, 主机回 welcome(全量花名册+阶段) */
  _onSyncReq(uid) {
    if (!uid || uid === this.myUid) return;
    // 任何成员都回定向全量快照(模仿树莓派服务器逐条自愈), 接收方并集合并
    this._sendWelcome(uid);
  }
  _sendWelcome(target) {
    const players = {};
    for (const [u, mm] of this.members) players[u] = mm.view();
    this.sendLimited({ t: 'welcome', players,
                       phase: this.phase, target,
                       mods: this.modsList || [],
                       modsHash: this.modsHash || '' });
  }
  /* 花名册状态哈希: 阶段 + 成员(uid/name/role/alive/deployed) 的确定性摘要,
   * 随心跳广播; 与他人不一致 -> 触发 sync_req 重新拉取全量花名册 */
  _rosterHash() {
    const parts = [this.phase];
    for (const [u, m] of [...this.members.entries()]
        .sort((a, b) => String(a[0]) < String(b[0]) ? -1 : 1)) {
      parts.push(`${u}|${m.name}|${m.role}|${m.alive ? 1 : 0}|${m.deployed ? 1 : 0}|${m.kills}|${m.killedBy || '-'}`);
    }
    const s = parts.join(';');
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }
  _checkHash(hs, fromUid) {
    if (!hs || typeof hs !== 'string') return;
    if (hs === this._rosterHash()) { this._badHashAt = 0; return; }
    // 不一致(模仿树莓派版): 立即向该成员定向推送全量快照自愈,
    // 并节流(>=4s 一次)广播 sync_req, 避免风暴
    const now = Date.now();
    if (fromUid && fromUid !== this.myUid
        && now - (this._snapPushAt || 0) >= 2000) {
      this._snapPushAt = now;
      this._sendWelcome(fromUid);
    }
    if (!this._badHashAt) this._badHashAt = now;
    if (now - this._badHashAt >= 4000) {
      this._badHashAt = now;
      this.sendLimited({ t: 'sync_req' });
      this.say('成员状态与他人不一致，正在重新同步花名册…');
    }
  }

  /* ---------- 重名检测 ---------- */
  _noteName(uid, name) {
    if (!name) return;
    const m = this.members.get(uid);
    if (!m || uid === this.myUid) return;
    const clean = NetSession.cleanName(name);
    if (clean && m.name !== clean) {
      m.name = clean;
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

  _onJoin(uid, msg) {
    // 模组哈希: 主机未定(首个加入者)时采纳加入者的列表(苍蝇同款语义)
    if (!this.modsHash && msg.modsHash) {
      this.modsHash = msg.modsHash;
      this.modsList = msg.mods || [];
    }
    if (!uid || uid === this.myUid || this.members.has(uid)) return;
    const name = NetSession.cleanName(msg.name);
    const m = new Member(uid, name);
    // 对局已开战: 新成员直接建为观战(参战请求忽视)
    if (this.phase === 'battle' || this.phase === 'over') m.role = 'spec';
    this.members.set(uid, m);
    this.say(`[${name}] 加入房间`);
    this.notify();
    // 花名册快照同步: 任何老成员都向新玩家回全量快照(新玩家按 uid 最小者采纳)
    const players = {};
    for (const [u2, mm] of this.members) players[u2] = mm.view();
    this.sendLimited({ t: 'welcome', players, phase: this.phase, target: uid });
  }
  /* 加入后等待全员 iam 回应; 未在时限内回应的成员视为断联移除 */
  _scheduleJoinCheck() {
    clearTimeout(this._joinCheckTO);
    this._joinCheckTO = setTimeout(() => {
      for (const [u, m] of [...this.members]) {
        if (u === this.myUid) continue;
        if (!this._joinAck) this._joinAck = new Set();
        if (!this._joinAck.has(u)) {
          this._joinAck.add(u);   // 首轮放宽: 只警告一次
          this.say(`[${m.name}] 未回应同步(可能网络不佳)`);
          continue;
        }
        this._purgeMember(u, '同步超时无回应');
        this.turnOrder = this.turnOrder.filter(x => x !== u);
        this._advanceIfBattle();
      }
      this.notify();
    }, 4000);
  }
  _onWelcome(msg, fromUid) {
    if (msg.target !== this.myUid) return;
    this._phaseKnown = true;   // 房间状态已确认(身份选择解除"加载中")
    if (msg.modsHash) {   // 房间模组哈希同步(苍蝇同款: 以主机/服务器为准)
      this.modsHash = msg.modsHash;
      this.modsList = msg.mods || this.modsList || [];
    }
    if (msg.auth) this._srvAuth = true;   // 权威服务器模式: 开局/结果以服务器为准
    // 对局已开战: 本地若还挂着"参战"(welcome 未达前自封), 强制降级观战 ——
    // 必须在 adopt 循环前执行, 否则循环会把这个越权角色再广播给全房
    if ((msg.phase === 'battle' || msg.phase === 'over')
        && this.myRole !== 'spec') {
      this.myRole = 'spec';
      const me0 = this.members.get(this.myUid);
      if (me0) me0.role = 'spec';
      this.say('房间已开战，你以观战身份进入');
    }
    // 任何老成员的快照都采纳, 做并集合并(只新增/更新, 不删除已有成员) ——
    // 保证后加入者无论 uid 大小都能看到先进入的玩家(修复拒收 welcome 的不同步)
    void fromUid;
    const players = msg.players;
    if (!players || typeof players !== 'object') return;
    for (const [u, info] of Object.entries(players)) {
      if (!info || typeof info !== 'object') continue;
      if (u === this.myUid) {
        // 自己的条目也采纳: 弱网下 role/join 可能被限速丢弃,
        // 以花名册(主机视角)为准纠正自己的状态, 保证计数与地图面板一致
        const me = this.members.get(this.myUid);
        if (me) {
          me.name = NetSession.cleanName(info.name) || me.name;
          me.alive = info.alive;
          me.deployed = info.deployed;
          if (info.role === 'player' || info.role === 'spec') {
            me.role = info.role;
            this.myRole = info.role;
          } else if (this.myRole !== 'undecided') {
            // 主机还不知道我的角色(role 消息丢失) -> 重发
            this.sendLimited({ t: 'role', role: this.myRole });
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
      this.members.set(u, m);
    }
    this.sanitizeRoster();
    // 自我校验: 花名册必须有自己, 缺失则补上并重新 join(欢迎丢失自愈)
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
    this.notify();
  }
  _onRole(uid, msg) {
    const m = this.members.get(uid);
    if (m && (msg.role === 'player' || msg.role === 'spec')) {
      // 对局已开战: 参战请求忽视, 一律降级观战
      if (this.phase === 'battle' && msg.role === 'player') {
        this.say(`[${m.name}] 对局已开战，只能观战`);
        msg.role = 'spec';
      }
      m.role = msg.role;
      if (uid === this.myUid) this.myRole = m.role;
      this.say(`[${m.name}] ${m.role === 'player' ? '参战' : '观战'}`);
      this.notify();
      this._maybeStart();
    }
  }
  _onDeployDone(uid) {
    const m = this.members.get(uid);
    if (m) {
      m.deployed = true;
      this.say(`[${m.name}] 已部署完成`);
      this.notify();
      this._maybeStart();
    }
  }
  _onStart(msg) {
    if (this.phase === 'battle') return;
    if (this.phase !== 'room' && this.phase !== 'deploy') return;
    if (!Array.isArray(msg.order)) return;
    const order = msg.order.map(String);
    if (!order.length
        || new Set(order).size !== new Set(this.players()).size
        || !order.every(u => this.players().includes(u))) return;
    this.turnOrder = order;
    this.turnIdx = 0;
    this._shots = {};
    this.phase = 'battle';
    this.notify();
  }

  _maybeStart() {
    if (this.phase !== 'room' && this.phase !== 'deploy') return;
    if (this._srvAuth) return;   // 权威服务器模式: 由服务器下达 start
    const ps = this.players();
    if (ps.length < 2) return;
    if (!ps.every(u => this.members.get(u).deployed)) return;
    if (!this.amHost()) return;
    const order = [...ps].sort();
    this.turnOrder = order;
    this.turnIdx = 0;
    this._shots = {};   // 本轮每人已开火数(配额 = 淘汰数+1)
    this.phase = 'battle';
    this.sendLimited({ t: 'start', order });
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
      // 非法请求静默忽略: 超过本回合配额(淘汰数+1)/已淘汰/非参战者不回应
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
    this._advanceOnResult(res, shooter);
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
    this._advanceOnResult(msg.res, shooter);
  }
  _advanceOnResult(res, shooter) {
    if (this.phase !== 'battle' || !shooter || this.current() !== shooter) return;
    // 配额 = 淘汰数+1; 只计未命中(打中成叉不消化 -> 连击), 未命中即换人
    const m = this.members.get(shooter);
    const quota = 1 + ((m && m.kills) || 0);
    if (res !== 'miss') return;
    const used = (this._shots[shooter] = (this._shots[shooter] || 0) + 1);
    if (used >= quota) this._advance();
  }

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
    // 淘汰记录: 击杀者淘汰数+1(全员一致记录), 记入花名册哈希防篡改
    if (killer && killer !== uid && this.members.has(killer))
      this.members.get(killer).kills++;
    m.killedBy = killer || null;   // 击败者可为退出者自己(断联判负)
    this.sendLimited({ t: 'bye', target: uid, reason: String(reason).slice(0, 40),
                       remove: false, killer });
    this.notify();
    this._advanceIfBattle();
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
    // 收到他人广播的淘汰: 同步击杀者淘汰数(仅首次, 防重复 bye 重复计数)
    const killer = msg.killer ? String(msg.killer).slice(0, 32) : '';
    if (first && killer && killer !== uid && this.members.has(killer)) {
      this.members.get(killer).kills++;
      m.killedBy = killer;
    }
    this.notify();
    this._advanceIfBattle();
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

  _advanceIfBattle() {
    if (this.phase !== 'battle') return;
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
}

/* ---------- 传输层 ----------
 * 1) WsTransport: 局域网服务器模式(页面由 服务器/server.py 提供, 主机为
 *    私有 IP 时自动启用) —— 船位上报服务器权威判定, 防作弊;
 * 2) PeerTransport: WebRTC 点对点直连(PeerJS 免费信令), 房间首位成员当主机,
 *    其余成员连主机形成星型, 主机负责转发 —— 延迟最低;
 * 3) MqttTransport: 公共 MQTT broker(wss) 兜底, 前两者失败时自动切换。
 * 接口统一: connect(timeout)/publish(obj)/close(), 各实例带 kind 字段。 */

const CHEAT_TOKEN = 'ddbw-token-v1';
/* 局域网联机模式: 加入房间的通信只走局域网直连(WebRTC host 候选),
 * 不经公网中继(STUN/TURN/MQTT), 房间逻辑不变 */
let LAN_MODE = false;
function setLanMode(on) { LAN_MODE = !!on; }
function isLanMode() { return LAN_MODE; }
function isPrivateIPv4(host) {
  return /^(\d+\.\d+\.\d+\.\d+)$/.test(host)
    && !/^127\./.test(host)
    && (host.startsWith('10.') || host.startsWith('192.168.')
        || /^172\.(1[6-9]|2\d|3[01])\./.test(host));
}

class WsTransport {
  constructor(channel, onMsg, onStatus, dbg) {
    this.kind = 'ws';
    this.channel = channel;
    this.onMsg = onMsg;
    this.onStatus = onStatus || (() => {});
    this.dbg = dbg || (() => {});
    this.client = null;
    this.connected = false;
  }
  connect(timeoutMs = 8000) {
    let url = (location.protocol === 'https:' ? 'wss://' : 'ws://')
      + location.host + '/ws/' + encodeURIComponent(this.channel);
    // 服务器模式同样识别作弊路径(暗号校验在服务器)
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
        this.onStatus('已连接(服务器)');
        if (!settled) { settled = true; clearTimeout(timer); resolve(); }
      };
      ws.onmessage = (ev) => {
        try { this.onMsg(JSON.parse(String(ev.data))); } catch (e) {}
      };
      ws.onclose = () => {
        this.connected = false;
        if (settled) this.onStatus('连接断开(服务器)，重连中…');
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
  /* 断线自动重连: 指数退避(0.5s 起, 上限 8s), 成功后回调 onReconnect */
  _reconn() {
    if (this._reconnTimer || this._closed) return;
    const n = (this._rcN = (this._rcN || 0) + 1);
    this._reconnTimer = setTimeout(() => {
      this._reconnTimer = null;
      this.connect(6000).then(() => {
        this._rcN = 0;
        if (this.onReconnect) this.onReconnect();
      }).catch(() => {});
    }, Math.min(8000, 500 * Math.pow(2, n - 1)));
  }
}

class PeerTransport {
  constructor(channel, onMsg, onStatus, dbg) {
    this.channel = channel;
    this.onMsg = onMsg;
    this.onStatus = onStatus || (() => {});
    this.dbg = dbg || (() => {});
    this.peer = null;
    this.isHost = false;
    this.conns = new Set();     // 网状: 与所有已知成员的直连(含引导主机)
    this.hostConn = null;       // 引导连接(首个主机)
    this.connected = false;
    // 网状 gossip: 每条消息全房唯一 id, 重复收到只投递一次
    this._seen = new Set();
    this._midSeq = 0;
    this._midPre = Math.random().toString(36).slice(2, 8);
    this._pids = new Set();     // 已知成员 peer id(建立网状直连)
  }
  _hostId() { return 'hbrt-' + this.channel; }   // 房间主机的 PeerJS id
  _mid() { return this._midPre + '-' + (this._midSeq++); }
  /* 网状直连: 获知新成员 peer id 后主动拨号(信令走 PeerJS 云/局域网) */
  _remember(pid) {
    if (!pid || pid === (this.peer && this.peer.id)
        || this._pids.has(pid) || !this.peer) return;
    this._pids.add(pid);
    try {
      const c = this.peer.connect(pid, { reliable: true });
      if (!c) return;
      c.on('open', () => { this.conns.add(c); this._wire(c); });
      c.on('error', () => {});
    } catch (e) {}
  }
  _deliver(text) {
    try {
      const m = JSON.parse(typeof text === 'string' ? text : JSON.stringify(text));
      if (m && typeof m === 'object') this.onMsg(m);
    } catch (e) {}
  }
  _wire(conn) {
    conn.on('data', d => {
      let m;
      try {
        m = JSON.parse(typeof d === 'string' ? d : JSON.stringify(d));
      } catch (e) { return; }
      if (!m || typeof m !== 'object') return;
      // 网状去重: 重复收到只投递一次并继续扩散
      if (m._mid) {
        if (this._seen.has(m._mid)) return;
        this._seen.add(m._mid);
        if (this._seen.size > 4000)
          this._seen = new Set([...this._seen].slice(-2000));
      }
      if (m._pid) this._remember(m._pid);
      // gossip: 扩散给其他直连(不回发来源; 主机/成员一视同仁)
      const text = JSON.stringify(m);
      for (const c of this.conns) {
        if (c !== conn && c.open) { try { c.send(text); } catch (e) {} }
      }
      this._deliver(m);
    });
    conn.on('close', () => {
      this.conns.delete(conn);
      if (conn === this.hostConn) {
        this.hostConn = null;
        // 网状: 引导主机断了不代表失联, 其他直连仍在 -> 仅降级提示
        this.connected = this.conns.size > 0;
        if (!this.connected) this.onStatus('主机断开');
      }
    });
    conn.on('error', () => { this.conns.delete(conn); });
  }
  connect(timeoutMs = 10000) {
    if (typeof Peer === 'undefined') return Promise.reject(new Error('PeerJS 未加载'));
    // 局域网联机: 空 iceServers -> 只收集 host 候选, 流量仅走局域网
    const cfg = isLanMode() ? { config: { iceServers: [] } } : {};
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;
      const ok = () => {
        if (settled) return;
        settled = true; clearTimeout(timer); resolve();
      };
      const fail = (err) => {
        if (settled) return;
        settled = true; clearTimeout(timer); reject(err);
      };
      timer = setTimeout(() => fail(new Error('P2P 连接超时')), timeoutMs);

      const becomeHost = () => {
        const p = new Peer(this._hostId(), cfg);
        this.peer = p; this.isHost = false;
        p.on('open', () => {
          this.isHost = true; this.connected = true;
          this.dbg('[p2p] 成为房间主机' + (isLanMode() ? '(局域网)' : ''));
          this.onStatus(isLanMode() ? '已连接(局域网主机)' : '已连接(P2P 主机)');
          ok();
        });
        p.on('connection', c => { this.conns.add(c); this._wire(c); });
        p.on('disconnected', () => { try { p.reconnect(); } catch (e) {} });
        p.on('error', err => {
          // 主机 id 被占(两人同时建房竞争) -> 退回尝试加入对方
          if (!settled && err && err.type === 'unavailable-id') {
            try { p.destroy(); } catch (e) {}
            tryJoin();
            return;
          }
          if (!settled) fail(err || new Error('P2P 主机失败'));
          else this.dbg('[p2p] ' + (err && err.type));
        });
      };
      const tryJoin = () => {
        const p = new Peer(cfg);
        this.peer = p; this.isHost = false;
        p.on('open', () => {
          const c = p.connect(this._hostId(), { reliable: true });
          const boom = setTimeout(() => {
            if (!c.open) { try { p.destroy(); } catch (e) {} becomeHost(); }
          }, 6000);
          c.on('open', () => {
            clearTimeout(boom);
            this.hostConn = c; this.conns.add(c); this._wire(c);
            this.connected = true;
            this.onStatus(isLanMode() ? '已连接(局域网直连)' : '已连接(P2P 直连)');
            ok();
          });
          c.on('error', () => {});
        });
        p.on('error', err => {
          if (settled) { this.dbg('[p2p] ' + (err && err.type)); return; }
          if (err && err.type === 'peer-unavailable') {
            // 房间里还没有主机 -> 自己当主机
            try { p.destroy(); } catch (e) {}
            becomeHost();
          } else {
            fail(err || new Error('P2P 失败'));
          }
        });
      };
      tryJoin();
    });
  }
  publish(obj) {
    // 网状: 每条原发消息打唯一 id + 本端 peer id, 发给所有直连,
    // 收到方去重后继续扩散(重复连接由去重兜底)
    if (obj && typeof obj === 'object' && !obj._mid) {
      obj._mid = this._mid();
      obj._pid = this.peer && this.peer.id;
      if (this.isHost) obj._host = 1;   // 主机(第一参战者)标记, gossip 保留
    }
    const text = JSON.stringify(obj);
    let sent = false;
    for (const c of this.conns) {
      if (c.open) { try { c.send(text); sent = true; } catch (e) {} }
    }
    if (!sent && this.hostConn && this.hostConn.open)
      try { this.hostConn.send(text); } catch (e) {}
  }
  close() {
    try { if (this.hostConn) this.hostConn.close(); } catch (e) {}
    try { for (const c of this.conns) c.close(); } catch (e) {}
    try { if (this.peer) this.peer.destroy(); } catch (e) {}
    this.connected = false;
  }
}

class MqttTransport {
  /* 兜底: 公共 MQTT broker 中转(同一房间订阅同一 topic)。
   * 自己发的消息会被回显, 由 game._onNet 的 uid 过滤忽略。 */
  constructor(channel, onMsg, onStatus, dbg) {
    this.channel = channel;
    this.onMsg = onMsg;
    this.onStatus = onStatus || (() => {});
    this.dbg = dbg || (() => {});
    this.client = null;
    this.topic = '';
    this.connected = false;
  }
  connect(timeoutMs = 10000) {
    if (typeof mqtt === 'undefined') return Promise.reject(new Error('mqtt 库未加载'));
    const url = 'wss://broker.emqx.io:8084/mqtt';
    this.topic = 'seabattle-x/' + this.channel;
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) { settled = true; reject(new Error('MQTT 连接超时')); }
      }, timeoutMs);
      let client;
      try {
        client = mqtt.connect(url, {
          clientId: 'hb_' + Math.random().toString(36).slice(2, 10),
          connectTimeout: timeoutMs,
          reconnectPeriod: 3000,
        });
      } catch (e) { clearTimeout(timer); return reject(e); }
      this.client = client;
      client.on('connect', () => {
        clearTimeout(timer);
        this.connected = true;
        try { client.subscribe(this.topic); } catch (e) {}
        this.onStatus('已连接(中继)');
        if (!settled) { settled = true; resolve(); }
      });
      client.on('message', (tp, payload) => {
        try { const m = JSON.parse(payload.toString()); this.onMsg(m); }
        catch (e) {}
      });
      client.on('error', (err) => {
        if (!settled) { settled = true; clearTimeout(timer); reject(err); }
      });
      client.on('close', () => {
        if (this.connected) {
          this.connected = false;
          this.onStatus('连接断开(重连中…)');
        }
      });
    });
  }
  publish(obj) {
    if (!this.client || !this.connected) return;
    try { this.client.publish(this.topic, JSON.stringify(obj)); } catch (e) {}
  }
  close() {
    try { if (this.client) this.client.end(true); } catch (e) {}
    this.connected = false;
  }
}

/* 依次尝试: 局域网服务器(私有 IP 页面) -> P2P 直连 -> 公共 MQTT 中继 */
async function createTransport(channel, onMsg, onStatus, dbg) {
  dbg = dbg || (() => {});
  // 局域网加入: 与普通 P2P 相同(无服务器), 仅强制只收集局域网候选,
  // 且房间号加 lan- 前缀与公网 P2P 房间完全隔离; 失败即报错不落 MQTT
  if (isLanMode()) {
    const t = new PeerTransport('lan-' + channel, onMsg, onStatus, dbg);
    await t.connect(9000);
    return t;
  }
  // 服务器版: 同源服务器 WS 优先(页面由 node server.js 提供), 失败回退 P2P
  let wsHint = false;
  try { wsHint = typeof localStorage !== 'undefined'
    && localStorage.getItem('HB_WS_OK') === '1'; } catch (e) {}
  if (typeof location !== 'undefined' && location.host
      && (isPrivateIPv4(location.hostname) || wsHint)) {
    try {
      const ws = new WsTransport(channel, onMsg, onStatus, dbg);
      await ws.connect(4000);
      try { localStorage.setItem('HB_WS_OK', '1'); } catch (e) {}
      return ws;
    } catch (e1) {
      try { localStorage.removeItem('HB_WS_OK'); } catch (e) {}
      dbg('[net] 服务器 WS 失败(' + (e1.message || e1) + '), 转入 P2P');
    }
  }
  try {
    const t = new PeerTransport(channel, onMsg, onStatus, dbg);
    await t.connect(9000);
    return t;
  } catch (e1) {
    // 局域网联机: 不经公网中继, P2P 失败即失败(不回退 MQTT)
    if (isLanMode()) throw e1;
    dbg('[net] P2P 失败(' + (e1.message || e1) + '), 切换 MQTT 中继');
    const t = new MqttTransport(channel, onMsg, onStatus, dbg);
    await t.connect(9000);
    return t;
  }
}

class Heartbeat {
  constructor(session, transport) {
    // 兼容传值或传 getter(游戏层以 () => sess 形式延迟解引用)
    this.s = typeof session === 'function' ? session() : session;
    this.tp = transport;
    this.lastSeen = new Map();
    this.pingState = new Map();
    // 局域网快速判定: 2s 无消息 -> 发 ping; 再 3s 无回应 -> 判定离线(共 5s)
    this.SILENT = 2000; this.WAIT = 3000;
    // 心跳空消息间隔: 若期间发过真实消息, 则跳过本次 noop
    this.HB_INTERVAL = 1200;
    this.timer = null;
    this.noopTimer = null;
  }
  touch(uid) { this.lastSeen.set(uid, Date.now()); }
  start() {
    this._stopped = false;
    // Web Worker 计时: 后台标签页的定时器被浏览器节流, worker 不受影响
    // -> 标签页放后台心跳照常(不掉线/不被判断联)
    try {
      const src = 'let t=null;onmessage=e=>{if(e.data==="stop"){'
        + 'if(t){clearInterval(t);t=null;}}else if(!t&&e.data>0){'
        + 't=setInterval(()=>postMessage(0),e.data);}};';
      this.worker = new Worker(URL.createObjectURL(
        new Blob([src], { type: 'application/javascript' })));
      this.worker.onmessage = () => this._beat();
      this.worker.postMessage(1000);
      return;
    } catch (e) {}
    this.timer = setInterval(() => this._beat(), 1000);   // 无 Worker 退化
  }
  /* 每秒一拍: noop 补发 / 断联检测(静默 5s = 点退出) / 在场报告(5s 一次) */
  _beat() {
    if (this._stopped) return;
    const s = this.s, now = Date.now();
    if (!s || !s.members) return;
    const since = now - (s._lastSendAt || 0);
    if (since >= this.HB_INTERVAL)
      s._rawSend({ t: 'noop', name: s.myName, hs: s._rosterHash() });
    for (const uid of s.members.keys()) {
      if (uid === s.myUid) continue;
      const m = s.members.get(uid);
      if (!m || (!m.alive && s.phase === 'battle')) continue;
      if (!this.lastSeen.has(uid)) { this.lastSeen.set(uid, now); continue; }
      if (now - this.lastSeen.get(uid) > 5000) {   // 断联 5s = 点击退出
        this.lastSeen.delete(uid);
        if (s.phase === 'room' || s.phase === 'deploy') {
          s.removeMember(uid);   // 开战前: 直接清除, 不留海图
          s.say(`[${m.name}] 断联超时(5s)，已移出房间`);
        } else {
          s.eliminate(uid, '断联超时(5s)', uid);   // 开战后: 判负, 击败者=自己
        }
      }
    }
    if (now - (this._lastHereAt || 0) >= 5000) {
      this._lastHereAt = now;
      s._rawSend({ t: 'here', name: s.myName });
    }
  }
  stop() {
    this._stopped = true;
    if (this.worker) {
      try { this.worker.postMessage('stop'); this.worker.terminate(); }
      catch (e) {}
      this.worker = null;
    }
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }
}

const HB = { BOARD, SHIPS, TOTAL, cellOk, Member, NetSession,
             PeerTransport, MqttTransport, createTransport, Heartbeat,
             relayBase, setLanMode, isLanMode };

if (typeof module !== 'undefined' && module.exports) {
  module.exports = HB;
} else {
  global.HB = HB;
}

})(typeof window !== 'undefined' ? window : globalThis);