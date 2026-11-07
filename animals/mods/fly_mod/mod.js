/* ===== 苍蝇机制模组 — 依赖前置 + patch/钩子示例(v2) =====
 * 每方一只 1x1 苍蝇: 不可摆放, 开战随机生成, 每回合(每次开火结算后)
 * 四方向随机游走一格, 被打中直接判整队阵亡, 位置仅主人可见。
 * 自注册: <script src="mods/fly_mod/mod.js">
 *
 * 演示要点:
 *  - requires: 声明前置模组(苍蝇的随机位置依赖基础动物模组的棋盘) ——
 *    未加载前置时"应用"会报错, 管理器也会显示依赖徽标;
 *  - patches: 直接覆盖 Core 上的最底层函数(Core.flySpawn/flyWander);
 *  - hooks.onShot: 链式落点判定钩子(与服务器权威判定同源)。 */
(function (g) {
'use strict';
g.ModEngine.registerMod('fly_mod', {
    meta: {
        name: '苍蝇机制',
        apiVersion: 2,
        defaultOn: false,   // 可选模组: 需在管理器手动启用
        desc: '每方一只 1x1 苍蝇: 不可摆放物, 每回合随机游走, '
            + '被打中直接判整队阵亡。前置: 标准动物海战 / 现代战争 二选一。',
    },
    /* 前置模组: 缺失/未加载/排序在后时, "应用"阶段会被拦截或自动修正顺序。
     * requiresAny: 二选一前置 —— 标准动物海战 或 现代战争 任一已启用即可 */
    requires: [],
    requiresAny: ['mode_default', 'mod_modern'],

    /* ---- 苍蝇运行参数(记录用, 实际行为由下方 patches/hook 决定) ---- */
    rules: {
        fly: {
            spawn: 'random',        // 开战随机生成(每方一只)
            wander: 'random4',      // 每次游走: 四方向随机一格(不出界)
            wanderOn: 'everyShot',  // 游走时机: 每次开火结算后
            hitKills: true,         // 被打中 -> 整队阵亡
            reveal: 'ownerOnly',    // 位置只对主人可见(服务器 fly_pos 下发)
            hideOnFiredCell: true,  // 落点格有圈叉标记时不显示图像
        },
    },

    /* ---- 补丁: 覆盖 Core 上的底层函数 ----
     * Core.flySpawn(game)  -> {r,c} 开战苍蝇出生点;
     * Core.flyWander(fly, game) -> {r,c} 游走一格后的新位置(或返回原位)。 */
    patches: {
        flySpawn(game) {
            const N = g.ModEngine ? (game && game.terrain ? game.terrain.length : 10) : 10;
            return { r: Math.floor(Math.random() * N),
                     c: Math.floor(Math.random() * N) };
        },
        flyWander(fly, game) {
            const N = game && game.terrain ? game.terrain.length : 10;
            const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            const d = dirs[Math.floor(Math.random() * 4)];
            const nr = fly.r + d[0], nc = fly.c + d[1];
            if (nr >= 0 && nr < N && nc >= 0 && nc < N)
                return { r: nr, c: nc };   // 不出界才移动
            return { r: fly.r, c: fly.c };
        },
    },

    /* ---- 链式落点判定钩子 ----
     * onShot(ctx): ctx = { shooter, target, r, c, flyOf(target)->{r,c}|null }
     * 返回 { hit:true, kills:true, res:'sunk', reason } 即走整队淘汰链;
     * 返回 { hit:false } / 不返回 -> 继续后续判定。 */
    hooks: {
        onShot(ctx) {
            const f = ctx.flyOf(ctx.target);
            if (f && f.r === ctx.r && f.c === ctx.c)
                return { hit: true, kills: true, res: 'sunk',
                    reason: '苍蝇被击中' };
            return { hit: false };
        },
    },
});
})(typeof window !== 'undefined' ? window : global);
