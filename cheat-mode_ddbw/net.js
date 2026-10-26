/* net.js —— 联机协议核心: netgame.py 的 JS 移植 + MQTT 接入 + 发送限速
 * 消息集与 Python 版一致: join/welcome/role/deploy_done/start/move/result/bye
 * 回合推进为确定性规则: miss 按顺序换人(全网各推进一次), hit/sunk 连击
 */
'use strict';

(function (global) {

const BOARD = 8;
const SHIPS = [4, 3, 3, 2];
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
// 作弊模式: 页面路径含 cheat-mode_ddbw 才启用(仅客户端识别, 与他人无关)
const CHEAT_PATH = 'cheat-mode_ddbw';
const IS_CHEAT = typeof location !== 'undefined'
  && location.pathname.indexOf(CHEAT_PATH) >= 0;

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

  requestJoin() { this.sendLimited({ t: 'join', name: this.myName }); }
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
  /* 作弊指令(仅暗号连接被服务器接受): dodge_on/off / reveal */
  sendCheat(act, target) {
    this.sendLimited({ t: 'cheat', act, target: target || '' });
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
      // 服务器私密消息: 本方躲船同步 / 偷看到的船位
      case 'dodged': case 'cheat_reveal': this.say(msg); break;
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
                       phase: this.phase, target });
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
    if (!uid || uid === this.myUid || this.members.has(uid)) return;
    const name = NetSession.cleanName(msg.name);
    const m = new Member(uid, name);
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
      this.sendLimited({ t: 'join', name: this.myName });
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
    // 作弊: 他人部署完成(含重开重部署)后自动重取其船位, 透视保持最新
    if (IS_CHEAT && this.autoReveal && uid && uid !== this.myUid) {
      this.sendCheat('reveal', uid);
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
      this.say({ t: 'move', shooter: uid, r, c });
    } else if (uid !== this.myUid) {
      this.say({ t: 'move_other', shooter: uid, target, r, c });
    }
  }
  reportResult(shooter, r, c, res, sunk) {
    this.sendLimited({ t: 'result', r, c, res,
                       sunk: sunk || [], shooter, target: this.myUid });
    this._advanceOnResult(res, shooter);
  }
  _onResult(msg) {
    if (!['hit', 'miss', 'sunk'].includes(msg.res)) return;
    if (!cellOk(msg.r, msg.c)) return;
    const shooter = String(msg.shooter || '').slice(0, 32);
    const target = String(msg.target || '').slice(0, 32);
    const sunk = Array.isArray(msg.sunk) && msg.sunk.length <= BOARD * BOARD
      ? msg.sunk.filter(x => Array.isArray(x) && x.length === 2)
      : [];
    this.say({ t: 'result', shooter, target, r: msg.r, c: msg.c,
               res: msg.res, sunk });
    this._advanceOnResult(msg.res, shooter);
  }
  _advanceOnResult(res, shooter) {
    if (this.phase !== 'battle' || !shooter || this.current() !== shooter) return;
    // 每回合配额 = 淘汰数 n + 1: 命中可继续打到配额用完, 未命中立即换人
    const m = this.members.get(shooter);
    const quota = 1 + ((m && m.kills) || 0);
    const used = (this._shots[shooter] = (this._shots[shooter] || 0) + 1);
    if (res === 'miss' || used >= quota) this._advance();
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
    m.killedBy = (killer && killer !== uid) ? killer : null;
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
        if (settled) this.onStatus('连接断开(服务器)');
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
    try { if (this.client) this.client.close(); } catch (e) {}
    this.connected = false;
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
    this.conns = new Set();     // 主机: 各客户端连接; 客户端: 仅自己到主机
    this.hostConn = null;       // 客户端: 到主机的连接
    this.connected = false;
  }
  _hostId() { return 'hbrt-' + this.channel; }   // 房间主机的 PeerJS id
  _deliver(text) {
    try {
      const m = JSON.parse(typeof text === 'string' ? text : JSON.stringify(text));
      if (m && typeof m === 'object') this.onMsg(m);
    } catch (e) {}
  }
  _wire(conn) {
    conn.on('data', d => {
      const text = typeof d === 'string' ? d : JSON.stringify(d);
      // 主机: 转发给房间其他成员(星型广播, 不回显给发送者)
      if (this.isHost) {
        for (const c of this.conns) {
          if (c !== conn && c.open) { try { c.send(text); } catch (e) {} }
        }
      }
      this._deliver(text);
    });
    conn.on('close', () => {
      this.conns.delete(conn);
      if (conn === this.hostConn) {
        this.hostConn = null;
        this.connected = false;
        this.onStatus('主机断开');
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
    const text = JSON.stringify(obj);
    if (this.isHost) {
      for (const c of this.conns) {
        if (c.open) { try { c.send(text); } catch (e) {} }
      }
    } else if (this.hostConn && this.hostConn.open) {
      try { this.hostConn.send(text); } catch (e) {}
    }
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
  // 页面由局域网服务器提供(主机是私有 IPv4) -> 直接走服务器 WS(防作弊判定)
  if (typeof location !== 'undefined'
      && isPrivateIPv4(location.hostname)) {
    try {
      const ws = new WsTransport(channel, onMsg, onStatus, dbg);
      await ws.connect(8000);
      return ws;
    } catch (e1) {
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
    this.s = session;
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
    // 按需补发心跳: 距上次实际发包 >= HB_INTERVAL 才发 noop,
    // 有真实消息(move/result/role/...)时 _rawSend 已刷新 _lastSendAt, 不补发
    const noop = () => {
      const since = Date.now() - (this.s._lastSendAt || 0);
      if (since >= this.HB_INTERVAL) {
        this.s._rawSend({ t: 'noop', name: this.s.myName,
                          hs: this.s._rosterHash() });
      }
      this.noopTimer = setTimeout(noop, this.HB_INTERVAL);
    };
    this.noopTimer = setTimeout(noop, 1800);
    const tick = () => {
      const now = Date.now();
      for (const uid of this.s.members.keys()) {
        if (uid === this.s.myUid) continue;
        const m = this.s.members.get(uid);
        if (!m || (!m.alive && this.s.phase === 'battle')) continue;
        if (!this.lastSeen.has(uid)) { this.lastSeen.set(uid, now); continue; }
        const silent = now - this.lastSeen.get(uid);
        const st = this.pingState.get(uid);
        if (silent > this.SILENT) {
          if (!st) {
            this.pingState.set(uid, { sent: now });
            this.s._rawSend({ t: 'ping' });
          } else if (now - st.sent > this.WAIT) {
            this.pingState.delete(uid);
            if (this.s.phase === 'room' || this.s.phase === 'deploy') {
              this.s.removeMember(uid);
              this.s.say(`[${m.name}] 长时间无响应，已移出房间`);
            } else {
              this.s.eliminate(uid, '长时间无响应');
            }
          } else if (now - st.sent > 2000) {
            st.sent = now;
            this.s._rawSend({ t: 'ping' });
          }
        } else if (st) this.pingState.delete(uid);
        // 在场检测: 15 秒无 here 回应 = 断联剔除(所有成员互相检测)
        const lastHere = m._lastHere || 0;
        if (now - lastHere > 15000 && this.s.members.has(uid)) {
          if (this.s.phase === 'room' || this.s.phase === 'deploy') {
            this.s.removeMember(uid);
            this.s.say(`[${m.name}] 15秒未报告在场，已移出房间`);
          } else {
            this.s.eliminate(uid, '15秒未报告在场');
          }
        }
      }
      this.timer = setTimeout(tick, 2000);
    };
    this.timer = setTimeout(tick, 2500);
    // 在场心跳: 每 5 秒向所有人报告自己在
    const here = () => {
      this.s._rawSend({ t: 'here', name: this.s.myName });
      this.hereTimer = setTimeout(here, 5000);
    };
    this.hereTimer = setTimeout(here, 1000);
  }
  stop() {
    clearTimeout(this.timer); clearTimeout(this.noopTimer);
    clearTimeout(this.hereTimer);
  }
}

const HB = { BOARD, SHIPS, TOTAL, cellOk, Member, NetSession,
             PeerTransport, MqttTransport, createTransport, Heartbeat,
             relayBase, setLanMode, isLanMode, IS_CHEAT };

if (typeof module !== 'undefined' && module.exports) {
  module.exports = HB;
} else {
  global.HB = HB;
}

})(typeof window !== 'undefined' ? window : globalThis);