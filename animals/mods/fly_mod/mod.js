/* ===== 苍蝇机制模组 — 不可摆放物 + 每回合 update 示例 =====
 * 每方一只 1x1 苍蝇: 不可摆放, 开战随机生成, 每回合(每次开火结算后)
 * 四方向随机游走一格, 被打中直接判整队阵亡, 位置仅主人可见。
 * 自注册: <script src="mods/fly_mod/mod.js">
 */
(function (g) {
'use strict';
g.ModEngine.registerMod('fly_mod', {
    meta: {
        name: '苍蝇机制',
        apiVersion: 1,
        desc: '每方一只 1x1 苍蝇: 不可摆放物, 每回合随机游走, '
            + '被打中直接判整队阵亡',
    },
    items: {
        imgrace: 45,
        items: [
            {
                name: 'fly',
                label: '苍蝇',
                img: '苍蝇.png',
                placeable: false,   // 不可摆放物: 不进物体坞, 开战由钩子生成
                shape: [[0, 0]],    // 1x1
                hidden: true,       // 不在调试面板物体列表显示
            },
        ],
    },
    /* 苍蝇运行参数(权威端与客户端共同遵守) */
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
    /* ---- 钩子(真函数, 沙箱白名单 ctx, 异常自动跳过) ---- */
    hooks: {
        /* 每回合 update: 权威端每次开火结算后调用 —— 苍蝇随机游走 */
        update(ctx) {
            // ctx: { board, uids, flyOf(uid)->{r,c}|null,
            //        setFly(uid,r,c), random01()->[0,1) }
            for (const uid of ctx.uids) {
                const f = ctx.flyOf(uid);
                if (!f) continue;
                const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
                const d = dirs[Math.floor(ctx.random01() * 4)];
                const nr = f.r + d[0], nc = f.c + d[1];
                if (nr >= 0 && nr < ctx.board.length
                    && nc >= 0 && nc < ctx.board.length)
                    ctx.setFly(uid, nr, nc);
            }
            return { changed: true };
        },
        /* 每炮落点判定: 命中苍蝇 -> 整队阵亡(走淘汰链) */
        onShot(ctx) {
            // ctx: { shooter, target, r, c, flyOf(target) }
            const f = ctx.flyOf(ctx.target);
            if (f && f.r === ctx.r && f.c === ctx.c)
                return { hit: true, kills: true, res: 'sunk',
                    reason: '苍蝇被击中' };
            return { hit: false };
        },
    },
});
})(typeof window !== 'undefined' ? window : global);
