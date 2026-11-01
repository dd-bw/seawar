/* ===== 大地图海陆沙 — 仅用现有模组功能的完整示例(v2) =====
 * 自注册: <script src="mods/bigmap/mod.js">(默认关闭, 需在模组管理器启用)
 *
 * 本模组演示(全程只用模组公开接口, 未改任何游戏代码):
 *   1. config.boardSize        -> 20×20 大棋盘(最底层配置覆盖);
 *   2. patches.genTerrain wrap -> 三种地形: 海(0)/沙(1)/陆(2),
 *      沙滩自动夹在海陆之间, 随机生成偏向陆地多;
 *   3. 摆放规则与标准动物版完全一致(继承 mode_default 的层模型),
 *      沙=陆: 地形真值判断下 沙与陆同为 truthy, 所有谓词自动成立;
 *   4. patches['game._terrainCell'] wrap -> 沙格专属配色(全部棋盘绘制共用);
 *   5. patches['game._bindUI'] wrap -> 主界面只保留"线下轮战"入口 + 红色背景;
 *   6. meta.icon 指向 icon.svg -> 管理器封面(透明 png/svg 均可, 无图纯黑)。
 *
 * 注意: 服务器默认只装载 defaultOn 模组(标准+苍蝇), 大地图组合请用于
 * 单机 AI / 线下轮战(热座); 联机需双端在管理器里装同一组合。 */
(function (g) {
'use strict';
g.ModEngine.registerMod('bigmap', {
    meta: {
        name: '大地图海陆沙',
        apiVersion: 2,
        icon: 'icon.svg',   // 封面: 本模组目录下 icon.svg(透明也可)
        desc: '20×20 大棋盘; 海/沙/陆三种地形, 沙滩夹在海陆之间, '
            + '生成偏向陆地多; 摆放规则与标准动物版一致(沙=陆); '
            + '主界面仅保留线下轮战; 红色主题背景。',
    },
    /* 前置: 摆放层模型(树/车/猴/海物)直接继承标准动物版 */
    requires: ['mode_default'],

    /* ---- 底层配置: 20×20 大棋盘 ---- */
    config: {
        boardSize: 20,
    },

    patches: {
        /* ---- 地形生成 wrap: 海(0) / 沙(1) / 陆(2) 三态 ----
         * 地形真值约定: 全游戏摆放判定用 truthy ——
         *   0=海(falsy)  1=沙/2=陆(truthy, 摆放时沙=陆, 与普通版一致)。 */
        genTerrain: { wrap: prev => function () {
            const t = prev();                 // 内置噪声海陆(false=海, true=陆)
            const N = t.length;
            /* 1) 偏向陆地多: 从已有陆块边缘成块生长, 直到陆地占比 >= 55% */
            let land = 0;
            for (const row of t) for (const v of row) if (v) land++;
            let guard = 0;
            while (land < N * N * 0.55 && guard++ < 2000) {
                const r = 1 + Math.floor(Math.random() * (N - 2));
                const c = 1 + Math.floor(Math.random() * (N - 2));
                if (t[r][c]) continue;
                let nb = 0;
                for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1],
                    [1, 1], [-1, -1], [1, -1], [-1, 1]])
                    if (t[r + dr] && t[r + dr][c + dc]) nb++;
                if (nb >= 3) { t[r][c] = true; land++; }
            }
            /* 2) 三态化: 海=0; 陆=2; 陆侧海岸线一圈=沙(1) —— 沙夹在海陆中间 */
            for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
                if (t[r][c] === false) { t[r][c] = 0; continue; }
                const coast = [[1, 0], [-1, 0], [0, 1], [0, -1]]
                    .some(([dr, dc]) => t[r + dr] !== undefined
                        && t[r + dr][c + dc] === 0);
                t[r][c] = coast ? 1 : 2;
            }
            return t;
        } },

        /* ---- 沙格专属配色(wrap 全部棋盘共用的地形格绘制) ----
         * _terrainCell 是我方/敌方/热座所有棋盘画地形的统一入口。 */
        'game._terrainCell': { wrap: prev => function (ctx, r, c) {
            try {
                if (this.terrain[r][c] === 1) {          // 沙: 亮沙色
                    const cell = (g.Core && g.Core.config.cell) || 36;
                    ctx.fillStyle = '#d9c27a';
                    ctx.fillRect(c * cell, r * cell, cell, cell);
                    return;
                }
            } catch (e) { /* 绘制层异常不影响游戏 */ }
            return prev.call(this, ctx, r, c);       // 海/陆: 原配色
        } },

        /* ---- 主界面: 只保留线下轮战 + 红色主题背景 ---- */
        'game._bindUI': { wrap: prev => function () {
            const r = prev.apply(this, arguments);   // 正常完成控件绑定
            try {
                for (const id of ['btnJoin', 'btnLanJoin', 'btnAi'])
                    if (document.getElementById(id))
                        document.getElementById(id).style.display = 'none';
                document.body.style.background = '#7a1f1f';
                const app = document.getElementById('app');
                if (app) app.style.background = '#7a1f1f';
            } catch (e) { /* 界面装饰异常不影响游戏 */ }
            return r;
        } },
    },
});
})(typeof window !== 'undefined' ? window : global);
