# mod_example — 示例模组

演示"数据 + 声明式规则 + 沙箱钩子"三层结构的示例模组。
两个分离点物体（形状 `[[1,0,1]]`），演示分层、重叠、距离钩子。

## 文件结构

| 文件 | 作用 | 必需 |
|---|---|---|
| `mod.js` | 模组全部内容（数据+规则+钩子真函数，自注册到 MODS_REG，修改后刷新生效，离线可用） | 是 |
| `img/` | 物体图片（尺寸不满足 shape 时用黑色补齐） | 按 items 引用 |
| `icon.png` | 模组图标（面板封面与左上角图标条；无图用纯黑代替） | 否 |

## 模组格式（mod.js）

- `meta`：name / apiVersion / desc（模组管理面板展示用）；
- `items`：`imgrace`(图片格素) / `mapshape`(棋盘镂空或 'gen') / `items`(name/img/shape/adj/placeable)；
- `rules`：`vars`(参数) / `layers`(层归属) / `overlap`(共格) / `preview`(红白格) / `place`；
- `hooks`：`evaluate`(摆放校验) / `update`(每回合) / `onShot`(落点判定)，均为真函数。

## 不可摆放物与每回合 update（本示例演示）

- `items` 里 `placeable:false` 的物体（示例 `fly`）：不进物体坞、不参与摆放、
  开战由钩子随机生成；`hidden:true` 可不在调试面板物体列表显示。
- `rules.fly` 区声明运行参数（spawn/wander/wanderOn/hitKills/reveal/hideOnFiredCell）。
- `hooks.update(ctx)`：每回合（每次开火结算后）由权威端调用——示例实现四方向随机游走；
  `hooks.onShot(ctx)`：每炮落点判定——苍蝇被打中返回 `{hit,kills,res:'sunk'}` 走整队淘汰链。
- 权威端（服务器 / P2P 防守方）跑同一份钩子代码，结果经 `fly_pos` 下发同步。

## 加载与离线

- index.html 以 `<script src="mods/<dir>/mod.js">` 静态引入各模组；
  **script 标签不受 CORS 限制，file:// 双击打开即可用（离线可用）**。
- `mods/index.js` 是清单（可用模组/优先级/默认启用），浏览器与服务器共用同一份。
- 启用选择存 localStorage（模组管理面板），房间内以主机/服务器的模组哈希为准同步。

## 谓词词汇表（rules.layers 的 `if` 里可用）

| 谓词 | 含义 |
|---|---|
| `always` | 恒真（兜底层） |
| `touches: "key"` 或 `["key","key@upper"]` | 与某物体（可带层限定）有交集 |
| `fullyOn: "land"/"sea"` | 实际占格全部在陆/海（经典地形模式） |
| `balanced` | 车体陆基平衡（沿长轴三段，任意两段有陆或中段有陆） |
| `var: "$名"` | 引用 vars 区参数（对局中可被事件更新） |
| `any / all / not` | 组合子，任意嵌套 |

层规则按 `pick` 顺序求值，命中即定层；全不命中走 `fallback`（`reject`=悬空非法）。

## 红白格从哪里来

预览与 `canPlace` 是**同一次规则求值**：每个谓词返回失败的格子集合，
红格 = 所有失败谓词的并集（同层重叠格 / 悬空格 / 出镂空格 / evaluate 的 rejectCells）。
所以预览永远不会与服务器判定不一致。

## 沙箱钩子安全保证

- 钩子经白名单 ctx（只读棋盘与物体 + layerOf/touches/fullyOn/cellsOf + vars），
  无 DOM、无网络、无 import；
- 抛异常/返回非法 → 该钩子跳过，游戏本体永不崩；
- 服务器**自己重新求值**全部规则做权威判定（客户端计算结果不可信）。
