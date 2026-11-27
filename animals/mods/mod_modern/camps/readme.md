# 现代战争模组 · camps/ 目录说明

> v2026.11.01-61 起：阵营文件**纯顺延探测**（camp_N.js 从 1 逐个装载，
> 404/加载失败/未注册即停，http 与 file:// 同策略）、单位 **id 组合化**
> （全局 id = `阵营id_文件内id`）、回车键**绑定函数本体**（我是玩家n /
> 确认部署）、**出错自修复**（控制台命令 + 刷新自动存档）、部署坞与
> 全集 OBJECTS 双语义、奖杯演出移植进本模组、**装载即预请求全部图片**。
> 本文档面向后续修改者，逐处说明每个文件、每段代码的作用与逻辑。

## 一、目录结构

```
mods/mod_modern/
├── mod.js            壳：模组元信息 + camps 顺延探测装载器 + 钩子委托（无游戏逻辑）
├── icon.png          管理器图标
├── camps/
│   ├── load.js       引擎：阵营注册 API、大厅/军火库/选阵营 UI、轮战流程钩子、
│   │                 攻击坞/拖拽/区域攻击（甲弹对抗）、place 摆放校验、
│   │                 OBJECTS 语义管理（部署坞/全集）、自修复快照、图片预加载
│   ├── load.js 后按 camp_1.js、camp_2.js、camp_3.js … 顺延命名放阵营数据
│   └── readme.md     本文档（不参与发现：非 camp_N.js）
└── img/              单位/阵营图片（m1.png、ford.png、black.png、A.png…）
```

## 二、阵营文件自动发现（mod.js，纯顺延探测）

**无硬编码清单、无枚举请求、无学习清单**，http 与 file:// 同一策略：

- 从 `camp_1.js` 起逐个注入 `<script>` 装载；
- `onload` 后核对已注册阵营数（`M.campCount()`）：**增长了才算成功**，
  继续探测 `camp_(N+1).js`；
- `onerror`（404）→ 输出 `[现代战争] camps/ 探测至 camp_(N-1) 为止
  (404 停止信号, 非错误)` 并结束；`onload` 但注册数没增长（脚本执行报错
  /数据坏/未调用 registerCamp）→ 输出原因后同样结束；
- 探测安全上限 999（防意外死循环，实际不会触到）；
- **新增阵营 = camps/ 里接着已有最大编号放 `camp_3.js`、`camp_4.js`…**，
  中间不能有空号（`camp_2` 缺失时 `camp_3` 不会被探测到）；
- 报错文件信息由全局 error 捕获器记录（`@文件:行号`）；
- `M.loadCampFiles(names, done)` 仍保留导出（顺序装载+逐个校验），
  但主装载链已由探测内联，不再经过它。

**控制台日志**：
- 汇总：`[现代战争] 已装载 N 个阵营: 名称(id, N单位), …`（零阵营时
  `已装载 0 个阵营: 无 —— 轮战不可开始`）；
- 跳过：`[现代战争] 跳过 camps/camp_N.js: <原因>`（原因 = 捕获的脚本报错
  +`@文件:行号` / 未调用 registerCamp(格式问题)）；
- 探测停止：`[现代战争] camps/ 探测至 camp_N 为止(404 停止信号, 非错误)`；
- 注册失败：`[现代战争] 阵营注册失败(id): units 不是数组(格式问题)` 等。

## 三、camp_N.js 阵营数据文件（字段全解）

以 `window.ModModern.registerCamp('X', {...})` 自注册（load.js 未就绪时由
mod.js 的装载链保证顺序，不会丢失）：

| 字段 | 说明 |
|---|---|
| `name` | 阵营显示名（选阵营按钮、军火库标题来源） |
| `icon` | **阵营图标**：img/ 下文件名（如 `'A.png'`）。显示在选阵营按钮内、名称上方；没写或图片加载出错 → `onerror` 自动移除，只留名称。装载时随单位图片一并预载 |
| `units[]` | 物体表，每项： |
| `units[].id` | **阵营内唯一**即可。全局 id = `阵营id_文件内id`（组合化，如阵营 cs 里的 `A_m1` → `cs_A_m1`），跨阵营天然不冲突 —— camp_2 直接沿用 camp_1 的文件内 id 也没关系。组合 id 同时决定：OBJECTS 的 key、IMG 预载键、place 校验查表键、存档快照键。阵营内重复 id：`registerCamp` 直接拒绝并输出格式原因 |
| `units[].name` | 显示名（军火库卡片、攻击坞列头） |
| `units[].shape` | 占地，相对格坐标 `[[r,c],…]`（[0,0] 起） |
| `units[].place` | **摆放要求**：`'sea'` 全格落海 / `'land'` 全格落陆 / `'both'` 海陆均可（缺省）/ `'balanced'` 跨海陆（足印须同时含海格与陆格）。由 load.js 包裹 `Core.canPlace` 强制执行，摆放预览红绿与提交判定同源 |
| `units[].img` | 单位图片文件名（img/ 下）；省略则按**文件内 id** 推导（`A_m1` → `m1.png`），组合 id 不影响推导（内部记 `_fileId`） |
| `units[].grid_width` | 图片里**多少像素对应一格**；不填默认 45。载入时预缩放到 CELL 像素/格（密度缩放基准） |
| `units[].offset` | 图片平移 `[x,y]`（单位：格，正=向右下、负=向左上，默认 `[0,0]`）。棋盘上图片**左上角对齐**形状外接框后按此平移；物体坞/拖拽缩略图则按形状中心摆放，不用 offset |
| `units[].dock_img` | 物体坞**专用图**（只显示于物体坞，缺省用主图）。按自然尺寸绘制，中心=图标中心，跟随旋转/镜像 |
| `units[].dock_rate` | 物体坞图片缩放倍率（直接按倍率缩放，`0.5`=一半、`2`=一倍，默认 `1`）。无 dock_img 时作用于密度缩放后的主图，有 dock_img 时作用于其自然尺寸 |
| `units[].dock_offset` | 物体坞图片偏移 `[x,y]`（单位：px，相对图标中心，默认 `[0,0]`） |
| `units[].killed_img` | **击沉显示图**（img/ 下文件名，缺省用主图）。被打出来（击沉）的海图上显示此图；没被打出来（含打出来一半）的显示原图。与主图同密度（`grid_width`）缩放 |
| `units[].summon` | **概率召唤**：`{ target, chance }`。确认部署时按 `chance` 概率（0~1，缺省 1）召唤 `target` 单位（hidden 隐藏单位）。`target` 写文件内 id（如 `'A_alien'`）或全局组合 id 均可 |
| `units[].traits` | 特性文案；含「部署：XXX」时确认部署自动追加名为 XXX 的隐藏单位（通用于任意阵营） |
| `units[].stats` | `{ armor 重甲, pierce 破甲, stealth 隐身 }`，区域攻击结算用 |
| `units[].patterns[]` | 攻击/侦查图案 `{ name, type:'attack'\|'recon', w, h }` |
| `units[].desc` | 军火库悬停详情（支持换行） |
| `units[].hidden` | `true` 不进军火库（供「部署：」召唤的单位），且不进 rules 层规则；图片随全体一并预载 |

### 新增阵营步骤（不改任何代码）

1. `img/` 放图片（单位图 + 可选的阵营图标如 `B.png`）；
2. `camps/` 放 `camp_3.js`（编号接着已有最大值往下排），仿照 camp_1.js：
   `registerCamp('B', { name:'阵营 B', icon:'B.png', units:[…] })`；
   文件内单位 id 只要在**本阵营内**不重复即可。

新玩法/新交互/新攻击类型等**逻辑**改动才需要改 `load.js`。

## 四、无阵营锁（load.js）

- 大厅「开始轮战」按钮由 `M.refreshLobby()` 按状态刷新：
  - 有已注册阵营 → 「开始轮战」可点（绿色）；
  - 无 → 文字换 **「无已装载模组」**、`disabled`、灰底不可点；
- `#mwStart` 的 onclick 首行 `if (!M.campCount()) return;` —— 即使按钮被
  编程方式触发（快捷键/脚本）也直接忽略，轮战无法开始；
- 回车路由（见「五、回车统一路由」）进入任何分支前同样有
  `if (!M.campCount()) return;` 守卫；
- `finalize()`（阵营装载完成）末尾自动调 `refreshLobby()`：大厅先开、
  阵营后到时会自动解锁；
- `finalize()` 末尾还会**补触发一次大厅覆写** `createModernLobby()`：
  camps 装载链是异步宏任务、常晚于 boot，若 `_bindUI` 钩子执行时
  hooks 尚未就绪而错过覆写，这里补上（修复"主界面无模组状态"）；
- 大厅**不显示**「已装载阵营：…」文字（阵营信息只在选阵营页呈现）。

## 五、load.js 引擎（各段作用）

- `M.registerCamp(id, data)`：阵营注册入口；**id 组合化**在此完成
  （`id = 阵营id_文件内id`，原 id 记 `_fileId`），阵营内重复直接拒绝。
- `M.campCount()`：已注册阵营数（装载校验 + 无阵营锁 + 探测成功判定共用）。
- `M.unitByKey(key)`：按组合 id 查阵营单位（place 等扩展字段数据源）。
- `M.unitImg(u)`：单位图片路径；`u.img` 优先，否则按 `_fileId` 推导
  （`A_m1` → `m1.png`）。
- `M.preloadCampImages(onDone)`：**装载即预请求全部所需图片**——
  全体单位（可见+隐藏召唤）+ 阵营图标；IMG 已有同 key 则跳过（幂等，
  可重复调用）。finalize 与 startHotseat 都会调用。
- `ensureCoreCanPlace()`：**place 生效器**。包裹 `Core.canPlace`：先过原规则，
  再按 `unitByKey(o.key).place` 校验落点格（`o.cellsAt(r,c)` 取含旋转/镜像
  的足印；地形 truthy=陆、falsy=海）。Core 热应用会整个重建，所以 bindUI、
  startHotseat 钩子与 finalize 都会重新包裹；`__mwPlace` 标记防重复包裹。
- `M.refreshLobby()`：见「无阵营锁」。
- `M.finalize()`：把全部已注册阵营灌进活容器——可见单位进 `objects`
  （带 `key/name/label/img/place/shape/adj`；boot 重播种读 `d.key`，key 必填）、
  每单位一条 `layers:['lower']` 规则、全体进 `overlap.sameLayer` 一组；
  若 boot 已跑过（Core 已存在），直接补进 Core、重建全局 OBJECTS 并重包
  place 校验；最后：补触发大厅覆写 + 刷新大厅按钮 + 预加载全部图片。

### OBJECTS 双语义（部署坞/全集，改绘制相关代码必读）

核心 `_drawDock`/`_grab` 都**按下标取 `OBJECTS[i]`**，战斗绘制
（`_drawObjImg` → `OBJECTS.find(key).cells`）按 **key 查表**，两者诉求不同：

- **部署期**：`M.buildDockFor(game)` 把 OBJECTS **持久**设为当前玩家
  的物体（含召唤小队）并重建物体坞——坞图标 ↔ OBJECTS[i] ↔ myObjs
  三方对齐，保证每个图标都能抓到、画对；
- **战斗期**：`M.ensureSuperset(game)` 把 OBJECTS 恢复为**全部阵营全部
  单位（可见+隐藏召唤）的全集**——其他玩家的击沉图像/摆位绘制随时可查表；
- `drawAllHeal` 钩子在每次绘制前廉价检查并自愈：部署期坞与 myObjs 键集
  不一致 → buildDockFor；战斗期任一玩家物体的 key 查不到 → ensureSuperset。
  **不要**在部署期收缩 OBJECTS、也不要在战斗期让 OBJECTS 只含本方单位
  （会分别导致"拖不动"与 `reading 'cells'` 崩溃）。

### 回车统一路由（单一权威）

`bindUI` 里注册**唯一**一个 window keydown 监听（capture），仅作用于
现代战争（`g2._isModern`）且仅**交接期**（`phase === 'hs-handoff'`）生效：

- 军火库可见 → 模拟点击 **#confirm-armory「确认部署」按钮**；按钮不可用
  （未选满 6）时回车**无效**（不强制提交）；
- 否则 → 「我是玩家n」按钮的函数本体（`M._handoffGo`）；
- **选阵营页不接管**：回车不再自动选阵营/跳过；
- **部署期不接管**：Enter=确认部署由核心 `_bindUI` 独家处理（走同一
  `_deployCheck` 门控）；
- P 键拦截收窄到现代战争实例；
- 标准海战（无 `_isModern`）完全不受路由影响。

### 出错自修复（控制台命令 + 刷新自动存档）

- `ModModern.recover()` 已移除（恢复上局功能删除）。
- `ModModern.save()` —— 只保存快照不重载；
- `beforeunload`（刷新/关闭）时**自动保存**：仅现代战争实例
  （`startHotseat` 钩子打的 `g._isModern` 标记）且处于 battle/deploy 阶段；
  标准海战不存；
- 重载后现代战争大厅出现 **"恢复上局（实验性）"** 按钮（快照存在时才显示），
  点击即按快照人数 `startHotseat` 重建新局 → `M.tryRestore` 应用快照 →
  快进回开火阶段；恢复完成后快照自动清除；
- 快照存 localStorage `modModernSave`，内容：人数、回合游标（idx/turn）、
  **共用地形**、各玩家物体（组合 id/旋转/镜像/摆位/命中格/存活/parentId）、
  圈叉记录；隐藏召唤单位按注册表现造；人数不符的旧快照拒绝恢复；
  保存/恢复全程 try/catch，失败不影响新局。

### 其余引擎段

- `injectFactionUI`：交接页选阵营，为每个已注册阵营生成按钮
  （icon 图片在上、名称在下，onerror 自移除；新阵营自动出现）；
  底部「退出对战」按钮 → `game._exitGame()`；
- `showArmory`：军火库（**必须选满 6 个**才能确认；选满 6 后点新卡片
  静默无效、无弹窗；"← 重选阵营"可丢弃勾选回到阵营选择；悬停详情）。
  确认逻辑在 `doConfirm` 函数内（内含条件检测）：按 selectedIds 过滤
  P.objs → 附 traits/patterns/stats/_img → 处理「部署：XXX」召唤
  （借第一个单位的构造函数 new 隐藏单位，记 `parentId`）→ **OBJECTS 只补
  缺失定义不收缩** → `buildDockFor` 重建本方坞；按钮 onclick 与回车路由
  绑定同一函数；
- `createModernLobby`：大厅（人数 2-8；开始按钮状态走 refreshLobby；
  快照存在时显示「恢复上局（实验性）」）；
- `updateAttackDock / startAttackDrag / moveAttackGhost / renderAttackCells /
  dropAttack`：攻击坞（每单位每图案一钮，用后禁用）、拖拽 ghost、
  目标板半透明覆盖格预览、落点结算入口；
- `executeAreaAttack`：区域攻击逐格 80ms 结算——
  recon（侦查：隐身单位 `_stealthLeft` 递减，减到 0 才显示）/
  attack（破甲抵重甲：`_armorLeft - pierce > 0` 记 armor 并减甲，否则记 hit）；
  结算后：全灭判出局 → **殉爆**（按 `parentId`：宿主被击毁则召唤物随之沉没，
  通用于任意阵营）→ `_sunkPush` → 每回合各攻击单位限用一次（`_usedCols`），
  全用完才换人；
- **胜利奖杯**（自标准动物海战移植）：`endGame` 钩子在对局结束后触发
  `crownFly`——🏆 从屏幕中央巨大淡入，飞到赢家名条上方落位常驻
  （文档坐标随滚动；退出对战由核心 `_backToMenu` 清理 `.winTrophy`）；
- `M.hooks`（mod.js 委托进来；**prev 必须用显式参数转发**，见下）：

  | 钩子 | 作用 |
  |---|---|
  | `bindUI(prev)` | 重包 place 校验；注册回车统一路由；注册 beforeunload 自动存档；延迟建大厅 |
  | `backToMenu(prev, …reason)` | 清攻击坞、清理底部滚动余量、重建大厅 |
  | `startHotseat(prev, n)` | OBJECTS 灌入全部阵营可见单位 → 重包 place → **重建物体坞** → 调原函数 → 打 `_isModern` 标记、初始化各玩家计数器（**不重生成地形**，沿用核心共用图）→ 统一预加载图片后重绘 |
  | `randomDeploy(prev)` | 部署期把全局 OBJECTS 同步为当前玩家物体（核心用 OBJECTS 建试摆、应用到 myObjs，键不同步会 "reading 'setOri'" 崩溃）；无可摆放单位直接忽略；非轮战原样放行 |
  | `deployCheck / refreshLegality` | 部署确认门控：已摆 ≥1 即可确认（未摆的不上场）；0 个已摆/非轮战走原逻辑 |
  | `drawAllHeal(prev)` | 绘制前自愈：部署期坞与 myObjs 对齐（buildDockFor）；战斗期全集补全（ensureSuperset） |
  | `hsClick(prev, P, r, c)` | 热座模式下拦截原点击（走区域攻击，不走单击开炮） |
  | `hsHandoff(prev)` | **移除核心 `_hsHandoffKey`**（回车由本地路由独家接管）；按钮换「我是玩家n」（`goSelect` 函数，暴露给路由）→ 选阵营页 |
  | `hsBattle / hsAfterShot(prev, me, keepTurn)` | 恢复全集（ensureSuperset）→ 刷新攻击坞 |
  | `endGame(prev, msg, winnerUid)` | 调原函数后触发 `_crownFly(winnerUid)`（奖杯演出） |
  | `crownFly(winnerUid)` | 🏆 中央淡入 → 飞至赢家名条上方常驻（mod.js 以**整段替换**补丁注册，核心无此函数） |
  | `drawMarks(prev, ctx, moves, skip)` | 自绘圈叉：hit ✕ / miss ○ / armor □ / recon △，不调 prev |

### ⚠ 钩子转发规约（改 load.js 必读）

mod.js 的委托是 `H[hook].apply(this, [prev].concat(args))` —— 钩子的
`arguments[0]` 是 **prev 本身**。转发原函数必须**显式传参**：
`prev.call(this, me, keepTurn)`、`prev.apply(this, Array.prototype.slice.call(arguments, 1))`。
写 `prev.apply(this, arguments)` 会把 prev 当作原函数第一个参数传入
—— 曾导致：`_hsAfterShot` 的 `me=prev函数` → `indexOf=-1` → 回合永远轮到
第一个玩家；`_hsClick` 收到函数当 P → 点击静默失效。

## 六、mod.js 壳（各段作用）

- 活容器 `M._reg`：先于 registerMod 建好，boot 前后同一份引用（无时序竞态）。
- `script(src, ok, fail)`：动态 `<script>` 注入（时间戳防缓存；node 无头跳过）。
- `M.isCampFile(name)`：阵营文件名判定（.js、非 _ 开头、非 load.js）；
  主探测链用固定名，此函数保留供外部/工具使用。
- `M.loadCampFiles(names, done)`：顺序装载 + 注册数校验 + 坏文件跳过
  （主链不再经过，保留导出）。
- `discover(done)`：**纯顺延探测**（camp_1.js 起逐个装载，注册数增长才继续，
  404/失败即停；见「二」）。
- 装载链：`load.js → discover（探测即装载）→ finalize`。
- `HOOK` 表 + `patches` 生成循环：全部 `game.XXX` 补丁统一生成为
  「引擎就绪则委托 ModModern.hooks，未就绪走原函数」的包装；
  另有 `game._crownFly` **整段替换**补丁（核心无此函数，奖杯演出移植）。
- `registerMod` 数据：meta/requires([['mode_default','mod_modern']] 二选一，
  **可选模组** defaultOn:false)/config(棋盘 20、格 22)/objects/rules（活容器）/
  patches。

## 七、时序与坑

0. **不依赖 mode_default（标准动物海战）**：现代战争自带全部物体/层规则/
   重叠规则（finalize 灌活容器）；地形生成用核心内置 `_builtinGenTerrain`；
   **奖杯演出已移植**（endGame/crownFly），未装标准海战也照常播放；
   苍蝇机制对本模组是**二选一前置**（requires 项组: 标准海战/现代战争任一）。
0b. **刷新即时生效**：mod.js/load.js/阵营文件全部带 `?v=Date.now()` 防缓存；
   finalize 末尾补触发大厅覆写 + 刷新大厅按钮 —— 改完文件刷新页面即生效。

1. **boot 早于 camps 装载**（动态 script 是宏任务，boot 是微任务）：
   boot 时 objects/rules 为空是预期 → finalize 在装载链末尾补灌；
   若 Core 已存在则直接补 Core + 重建 OBJECTS + 重包 place；
   **并补触发 createModernLobby**（否则主界面停留在标准大厅——已修，
   不要删掉 finalize 末尾那次覆写调用）。
2. **坏阵营文件**：执行报错（语法错/registerCamp 抛错）时 script 仍会 onload，
   靠「注册数未增长」识别；探测链遇到即**停止**（后续编号不再探测），
   所以阵营文件编号要连续。
3. **图像加载**：统一走 `M.preloadCampImages`——finalize（装载完成）即预请求
   全部单位图（**含 hidden 召唤单位**）与阵营图标；IMG 已有则跳过；
   startHotseat 复用同一函数，全部就绪后才 drawAll。不要回退成
   "只预载可见单位"（召唤时会现载白图）。
4. **place 与地形语义**：`terrain[r][c]` truthy=陆、falsy=海（与核心
   `_drawPreview` 的动物支撑判断一致）。轮战全员共用核心生成的一张图；
   **不要在 startHotseat 钩子里逐玩家重生成地形**——genTerrain 是拒绝采样
   +全量摆位校验，单次数百 ms，重复生成 N 次即"开始轮战"数秒卡顿（已修）。
5. **OBJECTS 语义**（见「五」专节）：部署期=当前玩家坞内容（拖动链依赖
   下标对齐）；战斗期=全集（击沉图像查表依赖 key 可解析）。收缩/错位会
   分别导致"拖不动"与 `reading 'cells'` 崩溃——drawAllHeal 自愈兜底，
   但别把不变量改坏。
6. **已修回归**（不要再改回去）：
   - 钩子透传（见「转发规约」）；
   - startHotseat 必须重建物体坞（game.js `reading 'key'` 崩溃根因）；
   - finalize 的 objects 必须带 `key`（boot 重播种 `key: d.key`）；
   - 无阵营锁必须同时盖按钮 onclick 与回车路由；
   - 交接页必须移除核心 `_hsHandoffKey`（双触发错乱）；
   - 自动存档仅限 `_isModern` 实例（标准海战刷新不存档）。
