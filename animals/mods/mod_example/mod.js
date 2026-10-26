/* ===== 示例模组 — 全功能教学(自定义物体/层/重叠/不可摆放物/钩子) =====
 * 自注册: <script src="mods/mod_example/mod.js">
 * 本文件即模组全部内容(数据+规则+钩子), 修改后刷新页面生效, 离线可用。
 */
(function (g) {
'use strict';
g.ModEngine.registerMod('mod_example', {
    meta: {
        name: '示例模组',
        apiVersion: 1,
        desc: '全功能教学: 自定义物体形状 + 层规则 + 不可摆放物 + 每回合钩子',
    },
    /* ---- 物体与棋盘 ----
     * shape 支持 0/1 矩阵([[1,0,1]])与坐标对([[0,0],[0,2]])两种写法;
     * adj: 图片内容相对形状的朝向偏移(绘制时求逆合成)。 */
    items: {
        imgrace: 40,   // img 图片多少像素的正方形代表一格
        mapshape: [    // 棋盘形状, 1=有 0=无(镂空); 也可写 'gen' 走随机地形
            [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
            [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
            [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
            [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
            [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
            [1, 1, 1, 1, 1, 0, 1, 1, 1, 1],
            [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
            [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
            [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
            [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
        ],
        items: [
            { name: '1', label: '点组A', img: '1.png', placeable: true,
              shape: [[1, 0, 1]], adj: [0, 0] },
            { name: '2', label: '点组B', img: '1.png', placeable: true,
              shape: [[1, 0, 1]], adj: [0, 0] },
            {   // ==== 不可摆放物示例(苍蝇): placeable=false ====
                name: 'fly',
                label: '苍蝇',
                img: '1.png',        // 实际做苍蝇模组时换成自己的苍蝇图
                placeable: false,    // 不进物体坞、不参与摆放, 开战由钩子生成
                hidden: true,        // 不在调试面板物体列表显示
                shape: [[0, 0]],     // 1x1
            },
        ],
    },
    /* ---- 声明式规则 ---- */
    rules: {
        vars: {
            sameLayerOverlap: true,   // 开关示例: 同层互不重叠(关掉就允许叠)
            touchMeansUpper: true,    // 开关示例: "2"碰到"1"就归上层
        },
        layers: {
            '1': {   // 永远在下层
                layers: ['lower'],
                pick: [ { if: { always: true }, layer: 'lower' } ],
                fallback: 'reject',
            },
            '2': {   // 碰到"1"就归上层(踩在上面), 否则下层
                layers: ['lower', 'upper'],
                pick: [
                    { if: { and: [ { touches: '1' },
                        { var: '$touchMeansUpper' } ] }, layer: 'upper' },
                    { if: { always: true }, layer: 'lower' },
                ],
                fallback: 'reject',
            },
        },
        overlap: {
            sameLayer: [ ['1', '2'] ],       // 同层互斥组
            crossLayer: [ ['1', '2'] ],      // 跨层共格白名单
        },
        preview: {
            overlapCells: true,      // 同层重叠格标红
            outOfShapeCells: true,   // 落在 mapshape=0 的格标红
            noSupportCells: true,    // 悬空格标红
            hookRejectCells: true,   // evaluate 的 rejectCells 也标红
        },
        place: {
            insideShape: true,       // 占格必须落在 mapshape=1 内
            maxItems: 2,             // 2 个可摆放物体全部放完才可开战
        },
        /* 不可摆放物运行规则(与 fly_mod 等价的教学版) */
        fly: {
            spawn: 'random',
            wander: 'random4',
            wanderOn: 'everyShot',
            hitKills: true,
            reveal: 'ownerOnly',
            hideOnFiredCell: true,
        },
    },
    /* ---- 钩子(真函数, 沙箱白名单 ctx, 异常自动跳过) ---- */
    hooks: {
        /* 摆放校验: "1"与"2"任意占格至少隔 1 格(切比雪夫距离>=2) */
        evaluate(ctx) {
            const a = ctx.objs.find(o => o.key === '1' && o.placed);
            const b = ctx.objs.find(o => o.key === '2' && o.placed);
            if (!a || !b) return { ok: true };
            const ca = ctx.cellsOf(a), cb = ctx.cellsOf(b);
            for (const pa of ca)
                for (const pb of cb) {
                    const d = Math.max(Math.abs(pa[0] - pb[0]),
                        Math.abs(pa[1] - pb[1]));
                    if (d < 2)
                        return { ok: false, rejectCells: [pa, pb] };
                }
            return { ok: true };
        },
        /* 每回合 update: 苍蝇随机游走(见 fly 区 + items 的 fly 定义) */
        update(ctx) {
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
        /* 每炮落点判定: 苍蝇被打中 -> 整队阵亡 */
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
