# seawar

#### 介绍
海战小游戏（模组化 v2 架构：核心 + mods/ 目录自动发现装载）。

#### 模组系统速览

- 模组目录放 `animals/mods/<名>/`（部署树 `edgeone/animals/mods/` 同步），
  含 `mod.js`（全部逻辑，自注册）与 `mod.json`（元数据小文件）；
- **懒加载协议**：网页/http 部署下，未装载的模组只请求 `mod.json`
  （名称/图标/前置/默认开关，几 KB）；管理器确认"应用"后才装载对应
  `mod.js` 全量。file:// 双击场景 fetch 受 CORS 限制，直接装载 mod.js
  获取元数据（行为同旧版）；
- 服务器 `/api/mods` 实时枚举模组目录、`/api/mod-files/<mod>/<sub>`
  枚举模组子目录里的 .js（如现代战争 camps 阵营文件）——上传新模组/
  新阵营重新部署即被识别，无需改任何代码；
- 管理器：主界面按钮或游戏内打开；双击/箭头移栏、↑↓ 调序、Enter 应用、
  Esc 返回；应用成功立即生效（不刷新页面）。

详细模组开发文档见 `animals/mods/mod_example/README.md`（v2 完整接口）、
`tools/moddev.md`（Python 工具链）。

#### 事故
不小心点到自荐了，发现取消不了这件事
