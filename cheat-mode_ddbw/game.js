/* game.js —— 海战网页版 UI 层
 * 棋盘 Canvas 绘制、拖拽部署(pointer events)、开火/混战轮转、AI 单机
 * 依赖 net.js (NetSession/MqttTransport/Heartbeat)
 */
'use strict';
const HB = (typeof window !== 'undefined')
  ? (window.HB = window.HB || require('./net.js'))
  : require('./net.js');
const { BOARD, SHIPS, TOTAL, cellOk, NetSession, MqttTransport,
        createTransport, Heartbeat, setLanMode } = HB;

const CELL = 40;                 // 8*40 = 320
const $ = id => document.getElementById(id);

/* ---------- 船只 ---------- */
class Ship {
  constructor(length) {
    this.length = length;
    this.r = null; this.c = null;
    this.horizontal = true;
    this.placed = false;
    this.hits = new Set();
  }
  cells() {
    const out = [];
    for (let i = 0; i < this.length; i++) {
      out.push(this.horizontal ? [this.r, this.c + i] : [this.r + i, this.c]);
    }
    return out;
  }
  sunk() { return this.hits.size >= this.length; }
}

function shipCells(r, c, len, horiz) {
  const out = [];
  for (let i = 0; i < len; i++) out.push(horiz ? [r, c + i] : [r + i, c]);
  return out;
}
function inBoard(cells) {
  return cells.every(([r, c]) => r >= 0 && r < BOARD && c >= 0 && c < BOARD);
}
function randomDeploy() {
  for (;;) {
    const ships = SHIPS.map(l => new Ship(l));
    const taken = new Set();
    let ok = true;
    for (const sh of ships) {
      let done = false;
      for (let t = 0; t < 300 && !done; t++) {
        const horiz = Math.random() < 0.5;
        const r = Math.floor(Math.random() * BOARD);
        const c = Math.floor(Math.random() * BOARD);
        const cells = shipCells(r, c, sh.length, horiz);
        if (!inBoard(cells)) continue;
        if (cells.some(([rr, cc]) => taken.has(rr + ',' + cc))) continue;
        cells.forEach(([rr, cc]) => taken.add(rr + ',' + cc));
        Object.assign(sh, { r, c, horizontal: horiz, placed: true });
        done = true;
      }
      if (!done) { ok = false; break; }
    }
    if (ok) return ships;
  }
}

/* ---------- 简单 AI(随机+命中追击) ---------- */
class AI {
  constructor() {
    this.tried = new Set();
    this.queue = [];
    this.lastHit = null;
  }
  choose() {
    let mv = null;
    while (this.queue.length) {
      const [r, c] = this.queue.shift();
      if (!this.tried.has(r + ',' + c) && cellOk(r, c)) { mv = [r, c]; break; }
    }
    if (!mv) {
      const cand = [];
      for (let r = 0; r < BOARD; r++)
        for (let c = 0; c < BOARD; c++)
          if (!this.tried.has(r + ',' + c)) cand.push([r, c]);
      if (!cand.length) return null;
      mv = cand[Math.floor(Math.random() * cand.length)];
    }
    this.tried.add(mv[0] + ',' + mv[1]);
    return mv;
  }
  register(r, c, res, sunkCells) {
    if (res === 'sunk' && Array.isArray(sunkCells) && sunkCells.length) {
      // 击沉: 追击队列作废, 该船及周边一圈不可能再有船, 全部标记已试
      this.queue = [];
      this.lastHit = null;
      for (const [sr, sc] of sunkCells) {
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) {
            const rr = sr + dr, cc = sc + dc;
            if (cellOk(rr, cc)) this.tried.add(rr + ',' + cc);
          }
      }
      return;
    }
    if (res !== 'miss') {
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dr, dc]) => {
        const nr = r + dr, nc = c + dc;
        if (cellOk(nr, nc) && !this.tried.has(nr + ',' + nc))
          this.queue.push([nr, nc]);
      });
    }
  }
}

/* ---------- 游戏主类 ---------- */
class Game {
  constructor() {
    this.mode = null;
    this.phase = 'menu';
    this.myShips = [];
    this.enemyShips = [];
    this.myMoves = {};
    this.enemyMoves = {};
    this.otherMoves = {};
    this.enemySunk = [];
    this.dragging = null;
    this.ghost = null;
    this.myTurn = false;
    this.busy = false;
    this.ai = null;
    this.aiJob = null;
    this.sess = null;
    this.tp = null;
    this.hb = null;
    this.uid = null;
    this.isCheat = (typeof HB !== 'undefined') && HB.IS_CHEAT;
    this.cheatDodge = false;   // 作弊开关(Q 键): 躲船 + 透视
    this.revealed = {};        // 作弊: uid -> 服务器私发的船位(蓝色显示)
    this._bindUI();
    // 隐身要求: 界面不出现任何作弊相关文字(晃动手势/Q 键静默切换)
  }

  _bindUI() {
    $('btnJoin').onclick = () => this.joinNet(false);
    $('btnLanJoin').onclick = () => this.joinNet(true);
    $('btnAi').onclick = () => this.startAI();
    $('btnPlayer').onclick = () => this._chooseRole('player');
    $('btnSpec').onclick = () => this._chooseRole('spec');
    $('confirmBtn').onclick = () => this.confirmDeploy();
    $('restartBtn').onclick = () => this._askRestart();
    $('agreeBtn').onclick = () => this._agreeRestart();
    $('exitBtn').onclick = () => this._exitGame();
    this.mineC = $('mineC');
    this.mctx = this.mineC.getContext('2d');
    this.dockC = $('dockC');
    this.dctx = this.dockC.getContext('2d');
    this._pointer();
    window.addEventListener('keydown', e => {
      if (this.isCheat && (e.key === 'q' || e.key === 'Q')) {
        if (this.mode) this._toggleDodge();
        return;
      }
      if (e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        if (e.repeat) return;
        if (this.dragging) {
          this.dragging.horizontal = !this.dragging.horizontal;
          this._renderGhostEl();                  // 船影同步换向
          if (this._lastPointer) {
            const [lx, ly] = this._lastPointer;
            this._moveGhostEl({ clientX: lx, clientY: ly });
            this._updatePreview({ clientX: lx, clientY: ly });  // 吸附预览同步
          }
          this.drawAll();
        }
      }
    });
    window.addEventListener('resize', () => {
      this._layoutPlayersGrid();
      this.drawAll();
    });
  }

  /* 状态栏: 显示最新消息; 若 6 秒内无新消息覆写则自动清空(不留干扰) */
  setStatus(t) {
    const el = $('status');
    const text = String(t);
    el.textContent = text;
    this._statusSeq = (this._statusSeq || 0) + 1;
    const seq = this._statusSeq;
    clearTimeout(this._statusTimer);
    this._statusTimer = setTimeout(() => {
      if (this._statusSeq === seq && el.textContent === text)
        el.textContent = '';
    }, 6000);
  }

  /* ---------- 作弊: Q 键 = 躲船 + 透视(看全部玩家地图) ---------- */
  _toggleDodge(silent) {
    if (this.mode !== 'net' && this.mode !== 'ai') return;
    this.cheatDodge = !this.cheatDodge;
    // 透视开关同步给会话: 他人部署完成时自动重取船位(deploy_done 钩子)
    if (this.sess) this.sess.autoReveal = this.cheatDodge;
    if (this.mode === 'net' && this.sess
        && this.tp && this.tp.kind === 'ws') {
      this.sess.sendCheat(this.cheatDodge ? 'dodge_on' : 'dodge_off');
      if (this.cheatDodge) {
        for (const [u, m] of this.sess.members) {
          if (u !== this.sess.myUid && m.role === 'player')
            this.sess.sendCheat('reveal', u);
        }
      } else {
        this.revealed = {};
      }
      this._refreshPlayers();
      this.drawAll();
    }
    // 晃动手势触发时(silent)界面无任何文字提示
    if (!silent) {
      this.setStatus(this.cheatDodge
        ? '作弊已开启：躲船 + 透视(再按 Q 关闭)'
        : '作弊已关闭');
    }
  }
  _revealTarget(uid) {
    if (this.mode !== 'net' || !this.sess) return;
    if (!(this.tp && this.tp.kind === 'ws')) return;
    this.sess.sendCheat('reveal', uid);
  }
  /* 作弊手势(隐身): 拖住长度4的船快速晃动 -> 切换作弊开关, 界面无任何提示
   * 5 秒滑动窗口内横向折返 >=6 次(幅度>8px)即触发一次 */
  _shakeDetect(e) {
    if (!this.isCheat || !this.dragging
        || this.dragging.length !== 4) {
      this._shake = null;
      return;
    }
    const now = Date.now();
    if (!this._shake) this._shake = { turns: 0, lastDir: 0, lastX: e.clientX, start: now };
    const s = this._shake;
    if (now - s.start > 5000) { s.turns = 0; s.start = now; }
    const dx = e.clientX - s.lastX;
    if (Math.abs(dx) < 8) return;          // 过滤微小抖动
    const dir = dx > 0 ? 1 : -1;
    if (s.lastDir && dir !== s.lastDir) s.turns++;
    s.lastDir = dir;
    s.lastX = e.clientX;
    if (s.turns >= 6) {
      s.turns = 0;                          // 触发一次后重置, 防连续触发
      this._toggleDodge();                  // 带提示切换
    }
  }
  _dodgeShips(shotR, shotC) {
    // 与网页作弊版规则一致(AI 模式本地躲船用; 联机躲船在服务器端)
    const target = this._shipAt(shotR, shotC);
    if (!target || target.sunk()) return false;
    const misses = new Set(Object.keys(this.enemyMoves)
      .filter(k => this.enemyMoves[k] === 'miss'));
    misses.delete(shotR + ',' + shotC);
    const mustCover = [...target.hits].filter(k => k !== shotR + ',' + shotC);
    const othersSet = new Set();
    for (const s of this.myShips) {
      if (s.placed && s !== target)
        for (const [r, c] of s.cells()) othersSet.add(r + ',' + c);
    }
    const avoid = new Set([...misses, shotR + ',' + shotC]);
    for (let t = 0; t < 300; t++) {
      const horiz = Math.random() < 0.5;
      const r = Math.floor(Math.random() * BOARD);
      const c = Math.floor(Math.random() * BOARD);
      const cells = shipCells(r, c, target.length, horiz);
      if (!inBoard(cells)) continue;
      const keys = cells.map(([rr, cc]) => rr + ',' + cc);
      if (!mustCover.every(k => keys.includes(k))) continue;
      if (keys.some(k => avoid.has(k) || othersSet.has(k))) continue;
      target.r = r; target.c = c; target.horizontal = horiz;
      return true;
    }
    return false;
  }

  /* ---------- 入口 ---------- */
  startAI() {
    this.mode = 'ai';
    this.phase = 'deploy';
    this.uid = 'me';
    this.ai = new AI();
    this.myShips = SHIPS.map(l => new Ship(l));
    this.myMoves = {}; this.enemyMoves = {}; this.enemySunk = [];
    this.myTurn = false; this.busy = false;
    $('lobby').classList.add('hidden');
    $('game').classList.remove('hidden');
    $('confirmBtn').disabled = false;
    $('mineTitle').textContent = '我的海图(部署/对方攻击记录)';
    $('names').textContent = '我：你    对方：AI';
    this.setStatus('部署舰队：拖动船只到海图，右键旋转，点确认部署');
    this._applyPhaseView();
    this._refreshPlayers();
    this.drawAll();
  }

  async joinNet(lan) {
    const name = NetSession.cleanName($('inName').value);
    const room = ($('inRoom').value || '').trim().replace(/[^A-Za-z0-9_-]/g, '');
    if (!name) { this.setStatus('请输入昵称'); return; }
    if (!room) { this.setStatus('请输入房间号'); return; }
    // 局域网加入: 本局通信只走局域网直连(WebRTC host 候选), 不经公网, 逻辑不变
    setLanMode(!!lan);
    this.setStatus('连接中…');
    try {
      this.tp = await createTransport(room, obj => this._onNet(obj),
        s => {
          this.setStatus('房间 ' + room + '：' + s);
          // 断联自动退出对战(延迟 1.5s, 避开瞬时抖动提示)
          if (/断开/.test(s) && this.sess) {
            setTimeout(() => { if (this.sess) this._exitGame(); }, 1500);
          }
        });
    } catch (e) {
      this.setStatus('连接失败: ' + (e.message || e));
      this.tp = null; return;
    }
    this.uid = 'web_' + Math.random().toString(36).slice(2, 10);
    this.mode = 'net';
    this.phase = 'deploy';
    this.sess = new NetSession(this.uid, name,
      m => this.tp.publish(m),
      () => this._onState(),
      item => this._onSessionMsg(item));
    this.hb = new Heartbeat(this.sess, this.tp);
    this.myShips = SHIPS.map(l => new Ship(l));
    this.myMoves = {}; this.enemyMoves = {}; this.otherMoves = {};
    this.enemySunk = [];
    this.myTurn = false; this.busy = false;
    $('lobby').classList.add('hidden');
    $('game').classList.remove('hidden');
    $('confirmBtn').disabled = false;
    $('mineTitle').textContent = name + '我的海图(部署/对方攻击记录)';
    this.setStatus('已连接：正在进入房间…');
    $('roomNo').textContent = `房间 ${room}`;
    this._applyPhaseView();
    this._refreshPlayers();
    this.drawAll();
    this.hb.start();
    // 加入房间: 连接建立后立即广播 join(不延迟), 尽快让主机回全量花名册
    this.sess.requestJoin();
    this._maybeRoleDialog();
    // roster 自愈: 阶梯重发 sync_req(0.5/1.5/3/5s), 直到花名册出现他人;
    // 每次主机响应 welcome 都会整体刷新花名册, 保证后加入者一定同步
    const syncSteps = [500, 1500, 3000, 5000];
    for (const delay of syncSteps) {
      setTimeout(() => {
        if (this.sess && this.sess.members.size <= 1) {
          this.sess.sendLimited({ t: 'sync_req' });
        }
      }, delay);
    }
  }

  _maybeRoleDialog() {
    if (this.sess && this.sess.myRole === 'undecided')
      $('roleDlg').classList.remove('hidden');
  }
  _chooseRole(role) {
    $('roleDlg').classList.add('hidden');
    if (this.sess) this.sess.chooseRole(role);
    // 与海战.py pick() 一致: 选完身份立即刷新布局/状态
    if (role === 'spec') {
      this._applyRoleView();
      this._refreshPlayers();
      this.drawAll();
      this.setStatus('已选择观战：只看别人对战');
    } else {
      this.setStatus('已选择参战：请部署舰队后点"确认部署"');
    }
  }

  /* ---------- 吸附预览计算 ---------- */
  _updatePreview(e) {
    if (!this.dragging || this.phase !== 'deploy') {
      this.previewCells = null; this.previewOk = false;
      return;
    }
    const mine = this.mineC;
    const rect = mine.getBoundingClientRect();
    this.ghost = [e.clientY - rect.top, e.clientX - rect.left];
    const r = Math.floor((e.clientY - rect.top) / (rect.height / BOARD));
    const c = Math.floor((e.clientX - rect.left) / (rect.width / BOARD));
    const sh = this.dragging;
    this.previewCells = null; this.previewOk = false;
    const offsets = [[0, 0], [0, -(sh.length - 1)], [-(sh.length - 1), 0]];
    for (const [dr, dc] of offsets) {
      const cells = shipCells(r + dr, c + dc, sh.length, sh.horizontal);
      if (!inBoard(cells)) continue;
      const occupied = cells.some(([rr, cc]) => {
        const other = this._shipAt(rr, cc);
        return other && other !== sh;
      });
      this.previewCells = cells;
      this.previewOk = !occupied;
      break;
    }
  }

  /* ---------- 网络事件 ---------- */
  _onNet(obj) {
    if (!obj || typeof obj !== 'object') return;
    if (obj.uid === this.uid) return;
    if (this.hb) this.hb.touch(obj.uid);
    if (this.sess) this.sess.handle(obj, obj.uid);
  }
  _onState() {
    const s = this.sess;
    if (!s) return;
    if (!s.members.has(s.myUid)) {
      this._backToMenu('你已离开房间');
      return;
    }
    const names = [...s.members.values()]
      .map(m => m.uid === s.myUid ? m.name + '(我)' : m.name).join(' ');
    $('names').textContent =
      `${s.players().length}人参战 ${s.specs().length}观战 | ${names}`;
    if (s.phase === 'battle' && this.phase !== 'battle') {
      this.phase = 'battle';
      this._applyRoleView();
    }
    if (s.phase === 'over' && this.phase === 'battle') {
      const w = s.winner;
      const wn = w && s.members.get(w) ? s.members.get(w).name : '?';
      this._endGame(w === s.myUid
        ? '你获胜！' : `游戏结束，胜者: [${wn}]`);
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

  /* ---------- 退出对战 ---------- */
  _exitGame() {
    if (this.hb) { this.hb.stop(); this.hb = null; }
    if (this.sess && this.tp) {
      try { this.sess.leave('主动退出'); } catch (e) {}
    }
    const tp = this.tp;
    this.tp = null;
    this.sess = null;
    if (tp) setTimeout(() => { try { tp.close(); } catch (e) {} }, 150);
    clearTimeout(this.aiJob); clearTimeout(this._fireTO);
    this._backToMenu('已退出对战');
  }

  _backToMenu(reason) {
    this.sess = null;
    this.mode = null;
    this.phase = 'menu';
    this.myTurn = false; this.busy = false;
    this.myShips = []; this.enemyShips = [];
    this.myMoves = {}; this.enemyMoves = {}; this.otherMoves = {};
    this.enemySunk = [];
    this.dragging = null; this.ghost = null;
    this.previewCells = null;
    $('game').classList.add('hidden');
    $('players').innerHTML = '';
    $('lobby').classList.remove('hidden');
    $('restartBtn').classList.add('hidden');
    $('agreeBtn').classList.add('hidden');
    $('exitBtn').classList.add('hidden');
    $('names').textContent = '';
    $('roomNo').textContent = '';
    this.setStatus(reason || '已返回主界面');
  }

  /* ---------- 统一阶段视图 ---------- */
  _applyPhaseView() {
    const deploy = this.phase === 'deploy';
    const spec = this.mode === 'net' && this.sess
      && this.sess.myRole === 'spec';
    $('mineBox').classList.toggle('hidden', !!spec);
    $('shipbar').classList.toggle('hidden', !(deploy && !spec));
    // 旋转区: 部署中才显示
    $('rotZone').classList.toggle('hidden', !(deploy && !spec));
    const showPlayers = (deploy || this.phase === 'battle'
      || this.phase === 'over') && this.mode;
    $('playersWrap').classList.toggle('hidden', !showPlayers);
    $('exitBtn').classList.toggle('hidden', !this.mode);
    if (this.phase === 'over') this._showRestartUI();
    else {
      $('restartBtn').classList.add('hidden');
      $('agreeBtn').classList.add('hidden');
    }
  }
  _applyRoleView() { this._applyPhaseView(); }
  _onSessionMsg(item) {
    if (typeof item === 'string') { this.setStatus(item); return; }
    if (item.t === 'move') {
      this._incomingMove(item.shooter, item.r, item.c);
    } else if (item.t === 'move_other') {
      const cv = this._enemyCanvas(item.target);
      if (cv) this._shellAnim(cv, item.r, item.c, null, 'enemy', item.target);
    } else if (item.t === 'result') {
      // 服务器模式: result 为权威判定, 目标是自己 -> 更新己方海图
      if (this.tp && this.tp.kind === 'ws' && item.target === this.uid) {
        this._applyResult(item);
      }
      if (item.shooter === this.uid) this._fireResult(item);
      else this._otherResult(item);
    } else if (item.t === 'restart_req' || item.t === 'restart_ok') {
      this._onRestartMsg(item);
    } else if (item.t === 'dodged') {
      // 服务器为本方躲船后私发同步: 移动本地船显示, 该格记 miss
      this._applyDodge(item);
    } else if (item.t === 'cheat_reveal') {
      // 透视/偷看到的船位: 与自己的海图一样用蓝色画出
      this.revealed[item.target] = item.ships || [];
      this._refreshPlayers();
      this.drawAll();
    }
  }
  _applyDodge(item) {
    const [nr, nc, nh, len] = item.ship;
    const [or_, oc, oh] = item.old;
    for (const sh of this.myShips) {
      if (sh.length !== len) continue;
      const oldCells = shipCells(or_, oc, len, !!oh).map(x => x.join(','));
      if (!sh.placed) continue;
      const cur = sh.cells().map(x => x.join(','));
      if (!cur.some(k => oldCells.includes(k))) continue;
      sh.r = nr; sh.c = nc; sh.horizontal = !!nh;
      break;
    }
    this.enemyMoves[`${item.r},${item.c}`] = 'miss';
    this.setStatus('躲船成功！');
    this.drawMine();
  }

  /* ---------- 重开 ---------- */
  _askRestart() {
    if (this.mode === 'ai') { this.startAI(); return; }
    if (this.sess && this.phase === 'over') this.sess.requestRestart();
  }
  _agreeRestart() {
    if (this.sess && this.phase === 'over') this.sess.agreeRestart();
  }
  _showRestartUI() {
    const over = this.phase === 'over';
    const canRestart = over && (this.mode === 'net' || this.mode === 'ai');
    $('restartBtn').classList.toggle('hidden', !canRestart);
    $('agreeBtn').classList.add('hidden');
  }
  _onRestartMsg(item) {
    if (item.t === 'restart_req') {
      $('agreeBtn').classList.remove('hidden');
      this.setStatus('对方申请重开，请选择是否同意');
    } else if (item.t === 'restart_ok') {
      this._doRestart();
    }
  }
  _doRestart() {
    if (!this.sess) return;
    this.sess.resetForRestart();
    this.phase = 'deploy';
    this.myShips = SHIPS.map(l => new Ship(l));
    this.myMoves = {}; this.enemyMoves = {}; this.otherMoves = {};
    this.enemySunk = [];
    this.dragging = null; this.ghost = null;
    this.myTurn = false; this.busy = false;
    $('confirmBtn').disabled = false;
    $('agreeBtn').classList.add('hidden');
    this._applyRoleView();
    this._refreshPlayers();
    this.drawAll();
    this.setStatus('双方同意，重开！请重新部署舰队');
  }

  /* ---------- 部署 ---------- */
  confirmDeploy() {
    if (this.phase !== 'deploy') return;
    if (!this.myShips.every(s => s.placed)) { this.setStatus('还有船未放置'); return; }
    if (this.mode === 'ai') {
      this.enemyShips = randomDeploy();
      this.phase = 'battle';
      this.myTurn = Math.random() < 0.5;
      this.setStatus(this.myTurn ? '轮到你了，点对方海图开火' : 'AI 回合…');
      this._applyPhaseView();
      this._refreshPlayers();
      if (!this.myTurn) this._scheduleAI(600);
    } else if (this.sess && this.sess.myRole === 'player') {
      // 服务器模式: 部署船位上报服务器保存(权威判定)
      if (this.tp && this.tp.kind === 'ws') {
        this.sess.sendDeploy(this.myShips.filter(s => s.placed)
          .map(s => [s.r, s.c, s.horizontal ? 1 : 0, s.length]));
      }
      this.sess.markDeployed();
      this.setStatus('已确认部署，等待其他玩家…');
      this._applyPhaseView();
    }
    this.drawAll();
  }

  /* ---------- 指针交互 ---------- */
  _pointer() {
    const mine = this.mineC;
    const cellPos = (cv, e) => {
      const rect = cv.getBoundingClientRect();
      return [Math.floor((e.clientY - rect.top) / (rect.height / BOARD)),
              Math.floor((e.clientX - rect.left) / (rect.width / BOARD))];
    };
    this.dockC.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      if (this.phase !== 'deploy' || this._isLocked()) return;
      const rect = this.dockC.getBoundingClientRect();
      const scale = this.dockC.width / rect.width;
      const px = (e.clientX - rect.left) * scale;
      let x = 6;
      let hit = null;
      for (const sh of this.myShips) {
        const w = sh.length * 30;
        if (!sh.placed && px >= x && px <= x + w) { hit = sh; break; }
        x += w + 18;
      }
      if (hit) {
        this.dragging = hit;
        this.dockC.setPointerCapture(e.pointerId);
        this._showGhostEl(e, hit);
        this.drawAll();
      }
    });
    mine.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      if (this.phase !== 'deploy' || this._isLocked()) return;
      const [r, c] = cellPos(mine, e);
      const sh = this._shipAt(r, c);
      if (sh) {
        this.dragging = sh;
        sh.r = sh.c = null; sh.placed = false;
        mine.setPointerCapture(e.pointerId);
        this._showGhostEl(e, sh);
        this.drawAll();
      }
    });
    window.addEventListener('contextmenu', e => {
      if (this.phase === 'deploy') e.preventDefault();
    });
    window.addEventListener('pointerdown', e => {
      if (e.button !== 2 || this.phase !== 'deploy') return;
      if (this.dragging) {
        e.preventDefault();
        this.dragging.horizontal = !this.dragging.horizontal;
        this._renderGhostEl();
        if (this._lastPointer) {
          const [lx, ly] = this._lastPointer;
          this._moveGhostEl({ clientX: lx, clientY: ly });
          this._updatePreview({ clientX: lx, clientY: ly });
        }
        this.drawAll();
        return;
      }
      const rect = mine.getBoundingClientRect();
      if (e.clientX >= rect.left && e.clientX <= rect.right
          && e.clientY >= rect.top && e.clientY <= rect.bottom) {
        const [r, c] = cellPos(mine, e);
        const sh = this._shipAt(r, c);
        if (!sh) return;
        e.preventDefault();
        const old = sh.horizontal;
        sh.horizontal = !sh.horizontal;
        if (!this._tryPlace(sh, r, c)) {
          sh.horizontal = old;
          this._tryPlace(sh, r, c);
          this.setStatus('该位置转向后放不下');
        }
        this.drawAll();
      }
    });
    window.addEventListener('pointermove', e => {
      if (!this.dragging || this.phase !== 'deploy') return;
      const rect = mine.getBoundingClientRect();
      this.ghost = [e.clientY - rect.top, e.clientX - rect.left];
      this._lastPointer = [e.clientX, e.clientY];
      // 作弊手势: 拖住长度4的船快速晃动(3秒内横向折返>=6次)切换作弊开关
      this._shakeDetect(e);
      // 旋转区: 拖入即旋转(无需松手), 移出后再次进入可再转
      const rz = $('rotZone');
      if (rz && !rz.classList.contains('hidden')) {
        const rr = rz.getBoundingClientRect();
        const inZone = e.clientX >= rr.left && e.clientX <= rr.right
          && e.clientY >= rr.top && e.clientY <= rr.bottom;
        if (inZone && !this._rotFired) {
          this._rotFired = true;
          this.dragging.horizontal = !this.dragging.horizontal;
          this.dragging.placed = false;
          this.dragging.r = this.dragging.c = null;
          this._renderGhostEl();
          this._updatePreview(e);
          this.setStatus('已旋转方向，拖回海图放置');
        } else if (!inZone && this._rotFired) {
          this._rotFired = false;       // 移出后重新武装
        }
      }
      this._updatePreview(e);
      this._moveGhostEl(e);
      this.drawMine();
      this.drawDock();
    });
    window.addEventListener('pointerup', e => {
      if (!this.dragging) return;
      const rect = mine.getBoundingClientRect();
      const inside = e.clientX >= rect.left && e.clientX <= rect.right
        && e.clientY >= rect.top && e.clientY <= rect.bottom;
      const sh = this.dragging;
      this.dragging = null; this.ghost = null;
      this.previewCells = null;
      this._hideGhostEl();
      if (inside) {
        const [r, c] = cellPos(mine, e);
        this._tryPlace(sh, r, c);
        if (sh.placed) this.setStatus('已放置，右键旋转方向');
      } else {
        this.setStatus('拖到海图上放置');
      }
      this.drawAll();
    });
    document.getElementById('players').addEventListener('pointerdown', e => {
      const cv = e.target.closest('canvas');
      if (!cv || this.phase !== 'battle' || !this.myTurn || this.busy) return;
      const [r, c] = cellPos(cv, e);
      if (!cellOk(r, c)) return;
      const uid = cv.dataset.uid;
      if (uid === 'ai') this.fireAI(r, c);
      else if (this.sess) this._fireNet(uid, r, c);
    });
  }
  /* ---------- 浮动船影: 拖动时跟随鼠标的小方块(随方向横/竖) ---------- */
  _showGhostEl(e, sh) {
    let el = this._ghostEl;
    if (!el) {
      el = document.createElement('div');
      el.style.cssText = 'position:fixed;z-index:99;pointer-events:none;'
        + 'display:flex;gap:2px;left:0;top:0;';
      document.body.appendChild(el);
      this._ghostEl = el;
    }
    this._ghostLen = sh.length;
    this._renderGhostEl();
    this._moveGhostEl(e);
  }
  _renderGhostEl() {
    const el = this._ghostEl;
    if (!el) return;
    const horiz = this.dragging ? this.dragging.horizontal : true;
    el.innerHTML = '';
    el.style.flexDirection = horiz ? 'row' : 'column';
    for (let i = 0; i < this._ghostLen; i++) {
      const b = document.createElement('div');
      b.style.cssText = 'width:18px;height:18px;border-radius:3px;'
        + 'background:#7fb3e0;border:1px solid #2d5aa0;';
      el.appendChild(b);
    }
  }
  _moveGhostEl(e) {
    const el = this._ghostEl;
    if (!el) return;
    // 船中心跟随光标(横竖方向都居中)
    const horiz = this.dragging ? this.dragging.horizontal : true;
    const w = horiz ? this._ghostLen * 20 - 2 : 18;
    const h = horiz ? 18 : this._ghostLen * 20 - 2;
    el.style.left = (e.clientX - w / 2) + 'px';
    el.style.top = (e.clientY - h / 2) + 'px';
  }
  _hideGhostEl() {
    if (this._ghostEl) {
      this._ghostEl.remove();
      this._ghostEl = null;
    }
  }

  _isLocked() { return this._deployLocked; }
  _shipAt(r, c) {
    for (const sh of this.myShips) {
      if (!sh.placed) continue;
      if (sh.cells().some(([rr, cc]) => rr === r && cc === c)) return sh;
    }
    return null;
  }
  _tryPlace(sh, r, c) {
    const offsets = [[0, 0], [0, -(sh.length - 1)], [-(sh.length - 1), 0]];
    for (const [dr, dc] of offsets) {
      const cells = shipCells(r + dr, c + dc, sh.length, sh.horizontal);
      if (!inBoard(cells)) continue;
      if (cells.some(([rr, cc]) => {
        const other = this._shipAt(rr, cc);
        return other && other !== sh;
      })) continue;
      sh.r = r + dr; sh.c = c + dc; sh.placed = true;
      return true;
    }
    sh.placed = false; sh.r = sh.c = null;
    return false;
  }

  /* ---------- 开火 ---------- */
  _fireNet(uid, r, c) {
    const key = this.sess.fireAt(r, c, uid);
    if (!key) {
      if (this.sess.phase === 'battle' && this.sess.isMyTurn())
        this.setStatus('无法向该玩家开火(已淘汰/无效目标)');
      return;
    }
    this._lastTarget = uid;
    this.busy = true; this.myTurn = false;
    this.setStatus('开火…');
    const cv = this._enemyCanvas(uid);
    this._shellAnim(cv || this.mineC, r, c, null, 'enemy', uid);
    clearTimeout(this._fireTO);
    this._fireTO = setTimeout(() => {
      if (this.busy) { this.busy = false; this.setStatus('未收到判定，请重试'); }
    }, 10000);
  }
  _fireResult(item) {
    const { target, r, c, res, sunk } = item;
    const multi = this.sess && this.sess.turnOrder.length > 1;
    const key = multi && target ? `${target}|${r},${c}` : `${r},${c}`;
    this.myMoves[key] = (res === 'hit' || res === 'sunk') ? 'hit' : 'miss';
    if (res === 'sunk' && sunk && sunk.length) {
      this.enemySunk.push(sunk.map(x => [x[0], x[1]]));
    }
    this.busy = false;
    if (this._sunkAllEnemy()) { this._endGame('你击沉了对方全部船，获胜！'); return; }
    if (res === 'hit' || res === 'sunk') {
      // 每回合配额 = 淘汰数+1: 配额内命中继续开火, 用完换人
      const q = 1 + ((this.sess.members.get(this.uid) || {}).kills || 0);
      const used = (this.sess._shots && this.sess._shots[this.uid]) || 0;
      if (used < q) {
        this.myTurn = true;
        this.setStatus(`命中！本回合还可开火 ${q - used} 次`);
      } else {
        this.myTurn = false;
        this.setStatus('本回合开火次数用完，按顺序换人…');
      }
    } else {
      this.myTurn = false;
      this.setStatus('未命中，按顺序换人…');
    }
    this._refreshPlayers();
    this.drawAll();
  }
  _otherResult(item) {
    if (!item.target || item.target === this.uid) return;
    this.otherMoves[`${item.shooter}|${item.target}|${item.r},${item.c}`] =
      (item.res === 'hit' || item.res === 'sunk') ? 'hit' : 'miss';
    const cv = this._enemyCanvas(item.target);
    if (cv) this._shellAnim(cv, item.r, item.c, null, 'enemy', item.target);
    this._refreshPlayers();
  }
  _incomingMove(shooter, r, c) {
    if (this.phase !== 'battle') return;
    // 服务器模式: 判定由服务端完成(躲船也在服务端), 本端等 result
    if (this.tp && this.tp.kind === 'ws') return;
    // 本地模式: 被击中方自判并上报; 作弊: 判定前先尝试躲
    if (this.cheatDodge) this._dodgeShips(r, c);
    const sh = this._shipAt(r, c);
    const res = sh ? (sh.sunk() ? 'sunk' : 'hit') : 'miss';
    this.enemyMoves[`${r},${c}`] = res;
    if (res !== 'miss') sh.hits.add(r + ',' + c);
    const sunk = (res === 'sunk') ? sh.cells() : [];
    if (res === 'sunk') this.setStatus('我方一艘船被击沉！');
    else if (res === 'hit') this.setStatus('被命中，攻击方继续开火…');
    else this.setStatus('对方未命中，按顺序换人…');
    if (this._sunkAllMine()) {
      this.sess.eliminateMe('全部船被击沉');
      this._endGame('你的船全部被击沉…');
      return;
    }
    this.sess.reportResult(shooter, r, c, res, sunk);
    this.drawAll();
  }
  /* 服务器模式: 应用服务端权威判定结果到己方海图 */
  _applyResult(item) {
    const { r, c, res } = item;
    const key = `${r},${c}`;
    this.enemyMoves[key] = (res === 'hit' || res === 'sunk') ? 'hit' : 'miss';
    if (res === 'miss') {
      this.setStatus('对方未命中，按顺序换人…');
    } else {
      const sh = this._shipAt(r, c);
      if (sh) sh.hits.add(key);
      if (res === 'sunk') this.setStatus('我方一艘船被击沉！');
      else this.setStatus('被命中，攻击方继续开火…');
    }
    if (this._sunkAllMine()) {
      this.sess.eliminateMe('全部船被击沉');
      this._endGame('你的船全部被击沉…');
      return;
    }
    this.drawMine();
  }

  /* ---------- AI 模式开火 ---------- */
  fireAI(r, c) {
    if (this.phase !== 'battle' || !this.myTurn || this.busy) return;
    if (!cellOk(r, c) || this.myMoves[`${r},${c}`]) return;
    this.busy = true; this.myTurn = false;
    this.setStatus('开火…');
    const sh = this.enemyShips.find(s =>
      s.placed && s.cells().some(([rr, cc]) => rr === r && cc === c));
    if (sh) {
      sh.hits.add(r + ',' + c);
      this.myMoves[`${r},${c}`] = 'hit';
      if (sh.sunk()) this.enemySunk.push(sh.cells());
    } else this.myMoves[`${r},${c}`] = 'miss';
    this.drawAll();
    this._shellAnim(this._aiBoard(), r, c, () => {
      if (this._sunkAllEnemy()) { this._endGame('你击沉了对方全部船，获胜！'); return; }
      if (sh) {
        this.busy = false; this.myTurn = true;
        this.setStatus('命中！继续点击开火');
      } else {
        this.busy = true;
        this.setStatus('未命中，AI 回合…');
        this._scheduleAI(600);
      }
    }, 'enemy', 'ai');
  }
  _scheduleAI(delay) {
    clearTimeout(this.aiJob);
    this.aiJob = setTimeout(() => this._aiTurn(), delay);
  }
  _aiTurn() {
    if (this.phase !== 'battle') return;
    const mv = this.ai.choose();
    if (!mv) { this._endGame('AI 无处可点，你获胜！'); return; }
    const [r, c] = mv;
    // 作弊: AI 落点确定后先躲, 再按同一落点执行
    if (this.cheatDodge) this._dodgeShips(r, c);
    const sh = this._shipAt(r, c);
    if (sh) {
      sh.hits.add(r + ',' + c);
      this.enemyMoves[`${r},${c}`] = 'hit';
      this.ai.register(r, c, 'hit', sh.sunk() ? sh.cells() : []);
    } else {
      this.enemyMoves[`${r},${c}`] = 'miss';
      this.ai.register(r, c, 'miss', []);
    }
    this.drawAll();
    this._shellAnim(this.mineC, r, c, () => {
      if (this._sunkAllMine()) { this._endGame('AI 击沉了你全部船，你输了…'); return; }
      if (sh) {
        this.setStatus('AI 命中，继续攻击');
        this._scheduleAI(700);
      } else {
        this.busy = false;
        this.myTurn = true;
        this.setStatus('轮到你了，点对方海图开火');
      }
    }, 'mine', null);
  }

  /* ---------- 绘制 ---------- */
  _sunkAllMine() { return this.myShips.every(s => s.sunk()); }
  _sunkAllEnemy() {
    return this.enemySunk.reduce((a, cells) => a + cells.length, 0) >= TOTAL;
  }
  _shellAnim(cv, r, c, done, kind, uid) {
    if (!cv) { if (done) done(); return; }
    const ctx = cv.getContext('2d');
    const drawKind = kind || 'mine';
    const drawUid = uid !== undefined ? uid : null;
    const cx = c * CELL + CELL / 2, cy = r * CELL + CELL / 2;
    const steps = [[3, '#333'], [7, '#f80'], [11, '#fc3'], [8, '#e55']];
    let i = 0;
    const step = () => {
      this._drawBoardTo(ctx, drawKind, drawUid);
      if (i < steps.length) {
        const [rad, color] = steps[i++];
        ctx.save();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, 7);
        ctx.fill();
        ctx.restore();
        setTimeout(step, 80);
      } else if (done) done();
    };
    step();
  }
  _enemyCanvas(uid) {
    return document.querySelector(`canvas[data-uid="${uid}"]`);
  }
  _aiBoard() { return this._enemyCanvas('ai'); }

  _drawBoardTo(ctx, kind, uid) {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.strokeStyle = '#b8b8b8';
    for (let i = 0; i <= BOARD; i++) {
      ctx.beginPath(); ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, BOARD * CELL); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * CELL); ctx.lineTo(BOARD * CELL, i * CELL); ctx.stroke();
    }
    const isMine = kind === 'mine';
    if (isMine) {
      for (const sh of this.myShips) {
        if (!sh.placed) continue;
        ctx.fillStyle = '#7fb3e0';
        for (const [r, c] of sh.cells()) {
          ctx.fillRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
        }
      }
      for (const [key, res] of Object.entries(this.enemyMoves)) {
        const [r, c] = key.split(',').map(Number);
        if (res === 'miss') this._circle(ctx, r, c);
        else this._cross(ctx, r, c, '#b00');
      }
      if (this.previewCells) {
        ctx.fillStyle = this.previewOk ? '#9fd0a0' : '#e8a0a0';
        ctx.strokeStyle = this.previewOk ? '#3a7a45' : '#a03030';
        ctx.lineWidth = 2;
        for (const [r, c] of this.previewCells) {
          ctx.fillRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
          ctx.strokeRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
        }
        ctx.lineWidth = 1;
      }
      if (!this.previewCells && this.dragging && this.ghost) {
        const [y, x] = this.ghost;
        const sh = this.dragging;
        ctx.fillStyle = 'rgba(127,179,224,.35)';
        for (let i = 0; i < sh.length; i++) {
          const px = x + (sh.horizontal ? i * CELL : 0);
          const py = y + (sh.horizontal ? 0 : i * CELL);
          ctx.fillRect(px + 2, py + 2, CELL - 4, CELL - 4);
        }
      }
    } else {
      const prefix = uid === 'ai' ? '' : (uid + '|');
      // 作弊: 透视船位蓝色显示(与己方海图同色); 开火圈/叉画在其上覆盖
      const rev = this.revealed && this.revealed[uid];
      if (rev && rev.length) {
        ctx.fillStyle = '#7fb3e0';
        for (const [rr, cc, hh, ll] of rev) {
          for (const [r2, c2] of shipCells(rr, cc, ll, !!hh))
            ctx.fillRect(c2 * CELL + 2, r2 * CELL + 2, CELL - 4, CELL - 4);
        }
      }
      for (const [key, res] of Object.entries(this.myMoves)) {
        if (uid !== 'ai' && !key.startsWith(prefix)) continue;
        const rc = key.split('|').pop();
        const [r, c] = rc.split(',').map(Number);
        if (res === 'miss') this._circle(ctx, r, c);
        else this._cross(ctx, r, c, '#b00');
      }
      for (const [key, res] of Object.entries(this.otherMoves)) {
        const parts = key.split('|');
        if (parts[1] !== uid) continue;
        const [r, c] = parts[2].split(',').map(Number);
        if (res === 'miss') this._circle(ctx, r, c);
        else this._cross(ctx, r, c, '#b00');
      }
      for (const cells of this.enemySunk) {
        ctx.fillStyle = '#7fd88f';
        for (const [r, c] of cells)
          ctx.fillRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
        const rs = cells.map(x => x[0]), cs = cells.map(x => x[1]);
        ctx.strokeStyle = '#2d7a3a'; ctx.lineWidth = 3;
        if (Math.min(...rs) === Math.max(...rs)) {
          const r = rs[0];
          ctx.beginPath();
          ctx.moveTo(Math.min(...cs) * CELL + 4, r * CELL + CELL / 2);
          ctx.lineTo((Math.max(...cs) + 1) * CELL - 4, r * CELL + CELL / 2);
          ctx.stroke();
        } else {
          const c = cs[0];
          ctx.beginPath();
          ctx.moveTo(c * CELL + CELL / 2, Math.min(...rs) * CELL + 4);
          ctx.lineTo(c * CELL + CELL / 2, (Math.max(...rs) + 1) * CELL - 4);
          ctx.stroke();
        }
        ctx.lineWidth = 1;
      }
    }
  }
  _circle(ctx, r, c) {
    ctx.strokeStyle = '#1a6fb0'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c * CELL + CELL / 2, r * CELL + CELL / 2, CELL / 2 - 10, 0, 7);
    ctx.stroke();
    ctx.lineWidth = 1;
  }
  _cross(ctx, r, c, color) {
    ctx.strokeStyle = color; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(c * CELL + 10, r * CELL + 10);
    ctx.lineTo(c * CELL + CELL - 10, r * CELL + CELL - 10);
    ctx.moveTo(c * CELL + CELL - 10, r * CELL + 10);
    ctx.lineTo(c * CELL + 10, r * CELL + CELL - 10);
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  drawMine() { this._drawBoardTo(this.mctx, 'mine', null); }
  drawDock() {
    const ctx = this.dctx;
    ctx.clearRect(0, 0, this.dockC.width, this.dockC.height);
    let x = 6;
    for (const sh of this.myShips) {
      const w = sh.length * 30, h = 24;
      ctx.fillStyle = sh.placed ? '#aeb8c2' : '#7fb3e0';
      ctx.fillRect(x, 14, w, h);
      ctx.strokeStyle = '#2d5aa0';
      ctx.strokeRect(x, 14, w, h);
      x += w + 18;
    }
  }
  _refreshPlayers() {
    const wrap = $('players'), panel = $('playersWrap');
    if (this.mode === 'ai') {
      if (!this._enemyCanvas('ai')) {
        const box = document.createElement('div');
        box.className = 'boardbox';
        const t = document.createElement('div');
        t.className = 'boardtitle'; t.textContent = 'AI';
        const cv = document.createElement('canvas');
        cv.width = cv.height = BOARD * CELL;
        cv.dataset.uid = 'ai'; cv._kind = 'enemy';
        box.append(t, cv); wrap.appendChild(box);
      }
      this._layoutPlayersGrid();
      panel.classList.remove('hidden');
      return;
    }
    if (!this.sess) return;
    const s = this.sess;
    // 只显示仍在花名册里的参战者(被移除的成员已从 members 删除, 棋盘自动消失)
    const want = [...s.members.entries()]
      .filter(([u, m]) => m.role === 'player'
              && (s.myRole === 'spec' || u !== s.myUid));
    // 删除已不在 want 里的棋盘(玩家离开 -> 棋盘消失, 像没来过)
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
        cv.width = cv.height = BOARD * CELL;
        cv.dataset.uid = u; cv._kind = 'enemy';
        box.append(t, cv); wrap.appendChild(box);
        cv._title = t;
      }
      const cur = s.current() === u;
      // 淘汰数 n -> 每回合可攻击数 n+1; 淘汰者显示击杀者名字(两行标题)
      const quota = 1 + (m.kills || 0);
      const kn = m.killedBy && s.members.get(m.killedBy)
        ? s.members.get(m.killedBy).name : null;
      let title = m.alive
        ? `${m.name}\n可攻击数:${quota}`
        : `${m.name};淘汰者:${kn || '?'}\n可攻击数:${quota}`;
      if (this.phase === 'deploy' && m.role === 'player' && !m.deployed) {
        title = `${m.name} (部署中)\n可攻击数:${quota}`;
      }
      if (!m.alive) title += ' ✖';
      if (cur) title += ' ◀';
      cv._title.style.whiteSpace = 'pre-line';
      cv._title.textContent = title;
      cv._title.classList.toggle('cur', cur);
      // 作弊: 点击棋盘标题向服务器索取该玩家船位(私发, 他人不可见)
      if (this.isCheat && !cv._revealBound) {
        cv._revealBound = true;
        t.addEventListener('pointerdown', e => {
          e.stopPropagation();
          this._revealTarget(u);
        });
      }
    }
    this._layoutPlayersGrid();
    // 我的海图下方: 当前玩家 / 我的开火数量(本回合配额=淘汰数+1)
    if (this.mode === 'net' && s.phase === 'battle') {
      const me = s.members.get(s.myUid);
      const quota = me ? 1 + (me.kills || 0) : 1;
      const used = (s._shots && s._shots[s.myUid]) || 0;
      const cur = s.current();
      const curName = cur && s.members.get(cur) ? s.members.get(cur).name : '?';
      $('myInfo').textContent =
        `当前玩家：${curName}\n我的开火数量：${used} / ${quota}`;
    } else {
      $('myInfo').textContent = '';
    }
    if (want.length && ['deploy', 'battle', 'over'].includes(this.phase))
      panel.classList.remove('hidden');
  }

  /* 按 #players 实际可用宽度算列数: 每格最小 MIN_W, 铺满为止 */
  _layoutPlayersGrid() {
    const wrap = $('players');
    if (!wrap) return;
    const MIN_W = BOARD * CELL + 18;      // 棋盘 320 + 标题/内边距
    const avail = wrap.clientWidth || wrap.parentElement.clientWidth || MIN_W;
    let cols = Math.max(1, Math.floor((avail + 12) / (MIN_W + 12)));
    const n = wrap.children.length;
    if (n > 0) cols = Math.min(cols, n);
    wrap.style.gridTemplateColumns = `repeat(${cols}, ${MIN_W}px)`;
  }

  drawAll() {
    this.drawMine();
    this.drawDock();
    for (const cv of document.querySelectorAll('#players canvas')) {
      this._drawBoardTo(cv.getContext('2d'), 'enemy', cv.dataset.uid);
    }
  }
  _endGame(msg) {
    this.phase = 'over';
    this.myTurn = false; this.busy = false;
    this.setStatus(msg);
    this._applyPhaseView();
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => { window.game = new Game(); });
}
if (typeof module !== 'undefined' && typeof window === 'undefined') {
  module.exports = { Ship, shipCells, inBoard, randomDeploy, AI, Game };
}