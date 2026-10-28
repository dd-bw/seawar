# seawar — EdgeOne 部署版

网页部署版：经典海战（根目录）+ 动物海战（`animals/`，含模组系统）+ 作弊页。

## 目录结构

| 路径 | 内容 |
|---|---|
| `index.html` / `game.js` / `net.js` | 经典版海战（访问 `a.b.c/` 显示） |
| `cheat-mode_ddbw/` | 经典版作弊页（访问 `a.b.c/cheat-mode_ddbw/`） |
| `animals/` | 动物版（模组系统主战场）：`animals/` 页面 + `animals/cheat-mode_ddbw/` 作弊页 |
| `animals/mods/` | **模组目录**——每个子文件夹（含 `mod.js`）即一个模组 |
| `node-functions/api/[[route]].js` | EdgeOne Node Functions：权威引擎 + `/api/mods` 模组枚举 |
| `edgeone.json` / `package.json` | 部署配置（Node 20.18.0，ESM） |

## 模组自动发现（git push 即识别，零代码改动）

**加新模组只有一步**：把模组文件夹（内含 `mod.js`，可选 `icon.png`、`img/`）放进
`animals/mods/`，git push。之后：

1. EdgeOne 构建时运行 `node tools/gen-mods-list.mjs`（edgeone.json `buildCommand`）
   —— 扫描 `animals/mods/` 生成静态清单 `animals/mods/list.json`；
2. 页面启动 `_modsDiscover()` 依次尝试：
   - `/api/mods`（Node Functions 运行时 fs 扫描，最优先/最新鲜）
   - `mods/list.json`（构建期生成的静态清单，函数探测不到文件树时的保底）
   - game.js 内置 `_MODS_BUILTIN`（file:// 双击离线兜底）
3. 三条链路任意一条命中即识别新模组——**无需改任何代码、无需注册**。

删除模组同理：文件夹从 `animals/mods/` 移除后 push，构建清单与运行时扫描同步收敛。

## 本地验证

```bash
# 动物版本地跑(模组经 /mods/list.json 动态枚举, 请求时重扫: 拖入免重启)
cd animals && node server.js --auth

# EdgeOne 函数本地冒烟(无需 blob 依赖)
node -e "import('./node-functions/api/[[route]].js').then(async m => { const r = await m.onRequest({ request: new Request('http://x/api/mods') }); console.log(await r.json()); })"

# 构建期清单生成(与部署 buildCommand 相同)
node tools/gen-mods-list.mjs
```

## 部署

EdgeOne Pages 控制台指向本目录（git 仓库根=本目录，或把「根目录」设为 `edgeone/`）。
构建命令 `node tools/gen-mods-list.mjs` 已写入 edgeone.json；`node-functions/` 自动识别为
Node Functions；`/api/mods`、`/api/animals/pub|poll` 等由函数承接，其余走静态托管。
