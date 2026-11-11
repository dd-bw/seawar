# seawar

#### 介绍
海战小游戏（模组化 v2 架构：核心 + mods/ 目录自动发现装载）。

#### 模组系统速览

- 模组目录放 `animals/mods/<名>/`（部署树 `edgeone/animals/mods/` 同步），
  含 `mod.js`（全部逻辑，自注册）与 `desc.js`（元数据小文件，script 装载）；
  全部目录名列在 `animals/mods/mods.js` 清单里（`MODS_MANIFEST.dirs`）；
- **装载协议**：启动时用 `<script>` 标签拉 `mods/mods.js` 清单与各模组
  `desc.js` 元数据（与 mod.js 同获取模式，file:// 双击同样可用）；
  管理器确认"应用"后才装载对应 `mod.js` 全量；旧源 `/api/mods`、
  `mods/list.json` 兜底其后；
- 服务器 `/api/mods` 实时枚举模组目录、`/api/mod-files/<mod>/<sub>`
  枚举模组子目录里的 .js（如现代战争 camps 阵营文件）——上传新模组/
  新阵营重新部署即被识别，无需改任何代码；
- 管理器：主界面按钮或游戏内打开；双击/箭头移栏、↑↓ 调序、Enter 应用、
  Esc 返回；应用成功立即生效（不刷新页面）；
- **URL 安全参数**（只影响本次装配，不改已保存的启用清单）：
  `?modreset` ＝ 0 模组启动（模组出错卡死时的逃生口）；
  `?modsonly=a,b` ＝ 只装指定模组（排查问题用；未知名警告后忽略，
  空值按 0 模组启动并警告列出可用名；`?modeonly=a,b` 为等价别名）。

详细模组开发文档见 `animals/mods/mod_example/README.md`（v2 完整接口）、
`tools/moddev.md`（Python 工具链）。

#### 事故
不小心点到自荐了，发现取消不了这件事
