# mod_example — 示例模组 (v2 完整接口演示)

演示模组系统 **全部可用接口** 的教学模组。
涵盖：配置覆盖 / 自定义物体 / 声明式层规则 / 补丁(patches) / 链式钩子(hooks) / 观察钩子(observe) / 前置依赖 / 图标与默认启用。

> **关于本目录文件**：
> - `README.md` 和 `icon.png` 是**示例假配套**，仅为教学目录完整性——
>   真实模组**只需 `mod.js`**（以及用到的 `img/` 图片）；
> - 封面图片透明时管理器不加底色；无图时显示纯黑占位。

---

## 文件结构

| 文件 | 作用 | 必需 |
|---|---|---|
| `mod.js` | 模组全部内容（配置/物体/规则/补丁/钩子/观察，自注册到 `MODS_REG`，修改后刷新生效，离线可用） | 是 |
| `img/` | 物体图片（尺寸不满足 shape 时用黑色补齐） | 按 objects 引用 |
| `icon.png` | 模组图标（管理器封面与左上角图标条；无图用纯黑代替） | 否 |

---

## 模组格式完整字段表 (mod.js)

```js
{
  meta: {           // 展示信息
    name: '模组名',
    apiVersion: 2,
    icon: 'icon.png',       // 可选: 目录下图标文件名；缺省找 icon.png；无图则纯黑
    defaultOn: false,       // 是否默认启用(管理器初始勾选)
    desc: '描述文本',
  },
  requires: ['mode_default'], // 前置模组(未加载则"应用"报错; 排序在后自动调整)
  config: {         // 覆盖 Core.config (深合并)
    boardSize: 10,         // 棋盘边长(默认 10)
    cell: 36,              // 每格像素(默认 36)
    terrain: {             // 内置噪声地形参数
      grid: 4,             // 噪声网格数(默认 4)
      minLand: 20,         // 陆地最大连通块最小格数(默认 20)
      minSea: 20,          // 海面最大连通块最小格数(默认 20)
    },
  },
  objects: [        // 追加自定义物体 (进物体坞)
    {
      name: 'key',           // 唯一标识
      label: '显示名',
      img: 'img.png',        // img/ 下文件名
      placeable: true,       // false=不可摆放物(不进坞, 由钩子管理)
      hidden: false,         // true=调试面板隐藏
      shape: [[0,0],[0,1]],  // 坐标对 或 0/1 矩阵 均可
      adj: [0, 0],           // 图片朝向偏移 [rot, mirror]
    },
  ],
  rules: {          // 声明式规则 (深合并进 Core.rules)
    vars: { ... },           // 自定义变量供谓词引用
    layers: {                // 层归属规则
      key: {
        layers: ['lower','upper'], // 允许的层
        pick: [ { if: {谓词}, layer: 'upper' }, ... ],
        fallback: 'reject',        // 'reject'=悬空非法
      },
    },
    overlap: {
      sameLayer: [ ['a','b'] ],   // 同层互斥组
      crossLayer: [ ['a','b'] ],  // 跨层共格白名单(可选)
    },
    preview: {
      overlapCells: true,         // 同层重叠格标红
      noSupportCells: true,       // 悬空格标红
      treeRootCells: true,        // 树根离地标红
      hookRejectCells: true,      // evaluate 的 rejectCells 标红
    },
    place: {
      insideShape: true,          // 占格必须在 mapshape=1 内
      maxItems: 5,                // 可摆放物体数上限
    },
  },
  patches: {        // 补丁: 覆盖或 wrap Core/游戏类方法
    canPlace: { wrap: prev => function(objs,obj,r,c,t){...} },
    genTerrain: { wrap: prev => function(){...} },
    'game.drawMine': { wrap: prev => function(){...} },
    'game._battleFlash': function(){... }, // 直接替换(非 wrap)
  },
  hooks: {          // 链式判定钩子 (权威端执行)
    update(ctx) {            // 每回合(开火结算后)
      // ctx: { board, uids, flyOf, setFly, random01 }
      return { changed: true };
    },
    onShot(ctx) {            // 每炮落点判定
      // ctx: { shooter, target, r, c, flyOf }
      return { hit: true, kills: true, res: 'sunk', reason: '' };
    },
    evaluate(ctx) {          // 摆放校验(预览红格联动)
      // ctx: { board, objs, layerOf, touches, fullyOn, cellsOf, vars }
      return { ok: false, rejectCells: [[r,c],...] };
    },
  },
  observe: {        // 观察钩子 (只读)
    result(res, game) {      // 每炮结算后通知
      // res: 结算结果对象, game: Game 实例
    },
  },
}
```

---

## 核心概念

### 1. 加载顺序与优先级
- 模组按**管理器右侧从上到下**顺序加载（上=先加载=低优先级，可被后者覆盖）。
- `requires` 声明前置：未加载则应用报错；排序在后会被自动调整到前置之后。

### 2. 配置 `config` (Core.config)
| 字段 | 默认 | 说明 |
|---|---|---|
| `boardSize` | 10 | 棋盘边长，级联 AI/服务器 |
| `cell` | 36 | 每格像素(视觉级，无联机风险) |
| `terrain.grid` | 4 | 噪声网格数 |
| `terrain.minLand` | 20 | 陆地最大连通块最小格数 |
| `terrain.minSea` | 20 | 海面最大连通块最小格数 |

### 3. 物体 `objects`
- `shape`: 支持 **坐标对** `[[r,c],...]` 与 **0/1 矩阵** `[[1,0,1]]` 两种写法。
- `adj`: `[rot, mirror]` 图片内容相对 shape 的朝向偏移（绘制时求逆合成）。
- `placeable: false` → 不可摆放物（不进坞、不参与摆放，开战由钩子随机生成）。
- `hidden: true` → 调试面板物体列表隐藏。

### 4. 声明式规则 `rules` (单一真源)
**谓词词汇表** (在 `layers[key].pick[].if` 中使用)：

| 谓词 | 含义 |
|---|---|
| `always` | 恒真(兜底层) |
| `touches: "key" / ["key","key@upper"]` | 与某物体(可带层限定)有交集 |
| `fullyOn: "land" / "sea"` | 实际占格全部在陆/海(经典地形模式) |
| `balanced` | 车体陆基平衡(沿长轴三段，任意两段有陆或中段有陆) |
| `var: "$名"` | 引用 `vars` 区参数(对局中可被事件更新) |
| `any / all / not` | 组合子，任意嵌套 |

**层判定流程**：`pick` 数组按顺序求值，命中即定层；全不命中走 `fallback`（`'reject'`=悬空非法）。

**预览红白格**：与 `canPlace` **同一次规则求值**；红格 = 所有失败谓词的并集（同层重叠格 / 悬空格 / 出镂空格 / `evaluate` 的 `rejectCells`），预览永远与服务器判定一致。

### 5. 补丁 `patches`
两种写法：
- `'路径': 值` → 直接替换
- `'路径': { wrap: fn }` → 包裹：`fn(prev)` 返回新实现，`prev` 是之前的实现(可调用)

| 路径前缀 | 作用域 |
|---|---|
| `game.方法名` | 覆盖 `Game.prototype` 任意方法(含 GUI/回合逻辑) |
| 其他 | 覆盖 `Core` 字段(`canPlace/genTerrain/config.*` 等底层) |

### 6. 链式判定钩子 `hooks`
| 钩子 | 调用时机 | ctx | 返回值 |
|---|---|---|---|
| `update(ctx)` | 权威端每次开火结算后(每回合) | `{ board, uids, flyOf(uid)→{r,c}\|null, setFly(uid,r,c), random01() }` | `{ changed:true }` 有状态变化则重绘 |
| `onShot(ctx)` | 每炮落点判定链(与服务器权威同源) | `{ shooter, target, r, c, flyOf(target) }` | `{ hit:true, kills:true, res:'sunk', reason }` 接管结果；`{ hit:false }` 交给后续 |
| `evaluate(ctx)` | 摆放校验链(预览红格联动) | `{ board, objs, layerOf, touches, fullyOn, cellsOf, vars }` | `{ ok:false, rejectCells:[[r,c]...] }` 标红且禁止 |

### 7. 观察钩子 `observe`
- `result(res, game)`：每炮结算后通知(只读)，可用于成就/统计/外部播报。

---

## 不可摆放物与每回合 update (本示例演示)

- `objects` 里 `placeable:false` 的物体(如 `fly`/`mine`)：不进物体坞、不参与摆放、开战由钩子随机生成；`hidden:true` 可不在调试面板物体列表显示。
- `hooks.update(ctx)`：每回合(每次开火结算后)由权威端调用——示例实现四方向随机游走；
- `hooks.onShot(ctx)`：每炮落点判定——被打中返回 `{hit,kills,res:'sunk'}` 走整队淘汰链。
- 权威端(服务器 / P2P 防守方)跑同一份钩子代码，结果经 `fly_pos` 下发同步。

---

## 加载与离线

- 页面启动时 `_modsDiscover()` 依次尝试服务器动态枚举：本地 `/mods/list.json`、
  EdgeOne 部署版 `/api/mods`（实时扫描 mods/ 子目录，**上传新模组文件夹重新部署即识别**）；
  全部不可达（file:// 双击）时回退 game.js 内置清单 `_MODS_BUILTIN`（离线可用，新增模组目录需同步该常量）。
- 启用选择存 `localStorage`(`seawarMods2`)，房间内以主机/服务器的模组哈希为准同步。

---

## 沙箱钩子安全保证

- 钩子经白名单 `ctx`(只读棋盘与物体 + `layerOf/touches/fullyOn/cellsOf` + `vars`)，无 DOM/网络/import；
- 抛异常/返回非法 → 该钩子跳过，游戏本体永不崩；
- 服务器**自己重新求值**全部规则做权威判定(客户端计算结果不可信)。

---

## 许可与修改

- 本目录为**公共领域/零条款 BSD**示例代码，可直接复制改写制作新模组。
- 修改 `mod.js` 后刷新页面即可生效(无需重启服务器)。
- 新模组只需在 `mods/` 下建文件夹，放入 `mod.js` + `img/` + 可选 `icon.png`，无需改任何游戏代码。