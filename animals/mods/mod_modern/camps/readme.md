# 现代战争模组 · camps/ 目录说明

> v2026.11.01-47 起：阵营文件**自动发现**（部署 API 枚举/目录列表/file://
> 学习清单 + camp_N 顺延探测）、坏文件自动跳过并输出报错原因、装载汇总
> 日志、无阵营时锁定轮战、阵营可带图标、**不再依赖 mode_default
> （标准动物海战）**。本文档面向后续修改者，逐处说明每个文件、每段代码
> 的作用与逻辑。

## 一、目录结构

```
mods/mod_modern/
├── mod.js            壳：模组元信息 + camps 自动发现装载器 + 钩子委托（无游戏逻辑）
├── icon.png          管理器图标
├── camps/
│   ├── load.js       引擎：阵营注册 API、大厅/军火库/选阵营 UI、轮战流程钩子、
│   │                 攻击坞/拖拽/区域攻击（甲弹对抗）、place 摆放校验
│   ├── camp_1.js     阵营 A 数据（自注册，纯数据；文件名仅为约定，可任意起名）
│   ├── camp_2.js ... 阵营 B/C/...（加文件即被发现）
│   └── readme.md     本文档（不参与发现：非 .js）
└── img/              单位/阵营图片（m1.png、ford.png、black.png、A.png…）
```

## 二、阵营文件自动发现（mod.js）

**不靠硬编码清单**，三级策略按序尝试：

1. **部署 API** `/api/mod-files/mod_modern/camps`：服务端 fs 枚举子目录里的
   全部 `.js`（实现于 edgeone `api/[[route]].js`，机制同 `/api/mods`，
   路径段白名单字符防目录穿越）；上传新阵营文件重新部署即被识别；
2. **目录列表解析**：fetch `camps/` 目录页，正则提取 `href="…js"` 链接；
3. **file:// 兜底**（fetch 被 CORS 拒绝）：先装载学习清单
   （localStorage `modModernCamps`，http 发现成功时自动写回，含种子
   `camp_1.js`），再按 `camp_1..camp_99` 命名约定**顺延探测**新文件，
   连续 404 即停。离线无法枚举目录，探测是发现新 camp_N 的唯一手段。

每个候选名字都过 `M.isCampFile()` 过滤：
- 后缀必须是 `.js`；
- 不能以下划线 `_` 开头（`_draft.js` 一律不算阵营文件）；
- 排除引擎 `load.js` 本身；
- `readme.md`、`.json`、`.png` 等非 .js 天然被排除。

**装载与跳过**（`M.loadCampFiles` / 探测链，链式 onload 驱动）：
- `onerror`（404）→ 输出原因跳过，继续下一个；
- `onload` 后核对已注册阵营数（`M.campCount()`）：**没增长 = 脚本执行报错
  或数据坏** → 输出原因跳过（全局 error 捕获器记录报错信息与 `@文件:行号`；
  无捕获到错误则提示"未调用 registerCamp(格式问题)"）。坏文件不影响
  其他阵营，也不会卡住装载链；
- 全部处理完调用 `M.finalize()` 灌容器、输出装载汇总、刷新大厅按钮状态。

**控制台日志**：
- 汇总：`[现代战争] 已装载 N 个阵营: 名称(id, N单位), …`（零阵营时
  `已装载 0 个阵营: 无 —— 轮战不可开始`）；
- 跳过：`[现代战争] 跳过 camps/xxx.js: <原因>`（原因 = 捕获的脚本报错
  +`@文件:行号` / 未调用 registerCamp(格式问题) / 文件不存在或无法加载(404)）；
- 探测停止：`[现代战争] camps/ 探测至 camp_N 为止(404 停止信号, 非错误)`；
- 注册失败：`[现代战争] 阵营注册失败(id): units 不是数组(格式问题)` 等。

## 三、camp_N.js 阵营数据文件（字段全解）

以 `window.ModModern.registerCamp('X', {...})` 自注册（load.js 未就绪时由
mod.js 的装载链保证顺序，不会丢失）：

| 字段 | 说明 |
|---|---|
| `name` | 阵营显示名（选阵营按钮、军火库标题来源） |
| `icon` | **阵营图标**：img/ 下文件名（如 `'A.png'`）。显示在选阵营按钮内、名称上方；没写或图片加载出错 → `onerror` 自动移除，只留名称 |
| `units[]` | 物体表，每项： |
| `units[].id` | **阵营内唯一**即可。全局 id = `阵营id_文件内id`（组合化，如阵营 cs 里的 `A_m1` → `cs_A_m1`），跨阵营天然不冲突 —— camp_2 直接沿用 camp_1 的文件内 id 也没关系。组合 id 同时决定：OBJECTS 的 key、IMG 预载键、place 校验查表键、存档快照键；图片名按**文件内 id** 推导（`A_m1` → `m1.png`），写了 `img` 字段则用之。阵营内重复 id：`registerCamp` 直接拒绝并输出格式原因 |
| `units[].name` | 显示名（军火库卡片、攻击坞列头） |
| `units[].shape` | 占地，相对格坐标 `[[r,c],…]`（[0,0] 起） |
| `units[].place` | **摆放要求**：`'sea'` 全格落海 / `'land'` 全格落陆 / `'both'` 海陆均可（缺省）/ `'balanced'` 跨海陆（足印须同时含海格与陆格）。由 load.js 包裹 `Core.canPlace` 强制执行，摆放预览红绿与提交判定同源 |
| `units[].img` | 单位图片文件名（img/ 下）；省略则按 `id.slice(2).toLowerCase()+'.png'` 推导 |
| `units[].traits` | 特性文案；含「部署：XXX」时确认部署自动追加名为 XXX 的隐藏单位（通用于任意阵营） |
| `units[].stats` | `{ armor 重甲, pierce 破甲, stealth 隐身 }`，区域攻击结算用 |
| `units[].patterns[]` | 攻击/侦查图案 `{ name, type:'attack'\|'recon', w, h }` |
| `units[].desc` | 军火库悬停详情（支持换行） |
| `units[].hidden` | `true` 不进军火库（供「部署：」召唤的单位），且不进 rules 层规则 |

### 新增阵营步骤（不改任何代码）

1. `img/` 放图片（单位图 + 可选的阵营图标如 `B.png`）；
2. `camps/` 放任意名字的 `.js`（不以 `_` 开头），仿照 camp_1.js：
   `registerCamp('B', { name:'阵营 B', icon:'B.png', units:[…] })`。

新玩法/新交互/新攻击类型等**逻辑**改动才需要改 `load.js`。

## 四、无阵营锁（load.js）

- 大厅「开始轮战」按钮由 `M.refreshLobby()` 按状态刷新：
  - 有已注册阵营 → 「开始轮战」可点（绿色）；
  - 无 → 文字换 **「无已装载模组」**、`disabled`、灰底不可点；
- `#mwStart` 的 onclick 首行 `if (!M.campCount()) return;` —— 即使按钮被
  编程方式触发（快捷键/脚本）也直接忽略，轮战无法开始；
- 交接页 Enter 快捷键分支同样有 `if (!M.campCount()) return;` 守卫；
- `finalize()`（阵营装载完成）末尾自动调 `refreshLobby()`：大厅先开、
  阵营后到时会自动解锁。
- 大厅**不显示**「已装载阵营：…」文字（按需求移除；阵营信息只在选阵营页呈现）。

## 五、load.js 引擎（各段作用）

- `M.registerCamp(id, data)`：阵营注册入口（camps 文件调用；含 name/icon/units）。
- `M.campCount()`：已注册阵营数（装载校验 + 无阵营锁共用）。
- `M.unitByKey(key)`：按物体 id 查阵营单位（place 等扩展字段数据源）。
- `ensureCoreCanPlace()`：**place 生效器**。包裹 `Core.canPlace`：先过原规则，
  再按 `unitByKey(o.key).place` 校验落点格（`o.cellsAt(r,c)` 取含旋转/镜像
  的足印；地形 truthy=陆、falsy=海）。Core 热应用会整个重建，所以 bindUI、
  startHotseat 钩子与 finalize 都会重新包裹；`__mwPlace` 标记防重复包裹。
- `M.refreshLobby()`：见「无阵营锁」。
- `M.finalize()`：把全部已注册阵营灌进活容器——可见单位进 `objects`
  （带 `key/name/label/img/place/shape/adj`；boot 重播种读 `d.key`，key 必填）、
  每单位一条 `layers:['lower']` 规则、全体进 `overlap.sameLayer` 一组；
  若 boot 已跑过（Core 已存在），直接补进 Core、重建全局 OBJECTS 并重包
  place 校验；最后刷新大厅按钮。
- `injectFactionUI`：交接页选阵营，为每个已注册阵营生成按钮
  （icon 图片在上、名称在下，onerror 自移除；新阵营自动出现）。
- `showArmory`：军火库（**必须选满 6 个**才能确认；选满 6 后点新卡片
  静默无效、无弹窗；"← 重选阵营"可丢弃勾选回到阵营选择；悬停详情）。
  确认时：

## 出错自修复（控制台命令）

页面异常/绘制崩溃时，无需刷新按钮——在控制台执行：

- `ModModern.recover()` —— **保存当前局面快照并重载页面**；
  重载后现代战争大厅出现 **"恢复上局（实验性）"** 按钮，点击即快进回
  开火阶段（摆位/命中/圈叉/存活/地形/回合游标全部还原，隐藏召唤单位
  按注册表现造）；恢复完成后快照自动清除；
- `ModModern.save()` —— 只保存快照不重载；
- 快照存 localStorage `modModernSave`；人数不符的旧快照拒绝恢复；
  保存/恢复全程 try/catch，失败不影响新局。
  按 selectedIds 过滤 P.objs → 附 traits/patterns/stats/_img →
  处理「部署：XXX」召唤（借第一个单位的构造函数 new 隐藏单位，记 `parentId`）
  → 重建全局 OBJECTS。
- `createModernLobby`：大厅（人数 2-8；开始按钮状态走 refreshLobby；
  无「已载阵营」文字）。
- `updateAttackDock / startAttackDrag / moveAttackGhost / renderAttackCells /
  dropAttack`：攻击坞（每单位每图案一钮，用后禁用）、拖拽 ghost、
  目标板半透明覆盖格预览、落点结算入口。
- `executeAreaAttack`：区域攻击逐格 80ms 结算——
  recon（侦查：隐身单位 `_stealthLeft` 递减，减到 0 才显示）/
  attack（破甲抵重甲：`_armorLeft - pierce > 0` 记 armor 并减甲，否则记 hit）；
  结算后：全灭判出局 → **殉爆**（按 `parentId`：宿主被击毁则召唤物随之沉没，
  通用于任意阵营）→ `_sunkPush` → 每回合各攻击单位限用一次（`_usedCols`），
  全用完才换人。
- `M.hooks`（mod.js 委托进来；**prev 必须用显式参数转发**，见下）：

  | 钩子 | 作用 |
  |---|---|
  | `bindUI(prev)` | 建大厅、绑定 P/Enter 快捷键（Enter 分支带无阵营守卫）；顺手重包 place 校验 |
  | `backToMenu(prev, …reason)` | 清攻击坞、重建大厅 |
  | `startHotseat(prev, n)` | OBJECTS 灌入全部阵营可见单位 → 重包 place → **重建物体坞**（否则 _drawDock 读 OBJECTS[i] 越界崩溃）→ 调原函数 → 各玩家发地形/计数器 → 预载 IMG 后重绘 |
  | `randomDeploy(prev)` | 轮战模式下随机摆放前把全局 OBJECTS 同步为当前玩家物体（核心实现用 OBJECTS 建试摆、应用到 myObjs，键不同步会 "reading 'setOri'" 崩溃）；无可摆放单位直接忽略；非轮战原样放行 |
  | `hsClick(prev, P, r, c)` | 热座模式下拦截原点击（走区域攻击，不走单击开炮） |
  | `hsHandoff(prev)` | 交接按钮换成「选择装备」→ injectFactionUI |
  | `hsBattle / hsAfterShot(prev, me, keepTurn)` | 刷新攻击坞 |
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
- `M.isCampFile(name)`：阵营文件名判定（.js、非 _ 开头、非 load.js）。
- `M.loadCampFiles(names, done)`：顺序装载 + 注册数校验 + 坏文件跳过。
- `discover(done)`：三级发现（list.json → 目录列表 → file:// 探测兜底）。
- 装载链：`load.js → discover → loadCampFiles → finalize`。
- `HOOK` 表 + `patches` 生成循环：8 个 `game.XXX` 补丁统一生成为
  「引擎就绪则委托 ModModern.hooks，未就绪走原函数」的包装。
- `registerMod` 数据：meta/requires(mode_default)/config(棋盘 20、格 22)/
  objects/rules（活容器）/patches。

## 七、时序与坑

0. **不依赖 mode_default（标准动物海战）**：现代战争自带全部物体/层规则/
   重叠规则（finalize 灌活容器）；地形生成用核心内置 `_builtinGenTerrain`；
   奖杯演出是 mode_default 专属（未装它时现代战争不显示奖杯，属预期）。
   管理器里可单独只启用现代战争。
0b. **刷新即时生效**：mod.js/load.js/阵营文件全部带 `?v=Date.now()` 防缓存，
   fetch 一律 `cache:'no-store'`；finalize 末尾刷新大厅按钮 —— 改完文件
   刷新页面即生效，无需清缓存。

1. **boot 早于 camps 装载**（动态 script 是宏任务，boot 是微任务）：
   boot 时 objects/rules 为空是预期 → finalize 在装载链末尾补灌；
   若 Core 已存在则直接补 Core + 重建 OBJECTS + 重包 place。
2. **坏阵营文件**：执行报错（语法错/registerCamp 抛错）时 script 仍会 onload，
   靠「注册数未增长」识别并跳过；不会阻塞后续文件。
3. **图像加载**：startHotseat 钩子按 `M.unitImg(u)` 预载进全局 IMG（键=单位 id），
   全部 onload/onerror 后才重绘；`hidden` 单位不预载（召唤时用 black.png 兜底）；
   阵营 icon 不预载，靠 onerror 自移除。
4. **place 与地形语义**：`terrain[r][c]` truthy=陆、falsy=海（与核心
   `_drawPreview` 的动物支撑判断一致）。
5. **已修回归**（不要再改回去）：
   - 钩子透传（见「转发规约」）；
   - startHotseat 必须重建物体坞（game.js:2126 崩溃根因）；
   - finalize 的 objects 必须带 `key`（boot 重播种 `key: d.key`）；
   - 无阵营锁必须同时盖按钮 onclick 与 Enter 快捷键分支。
