/* ===== 示例模组 — 展示模组系统全部可用功能与接口(v2) =====
 * 自注册: <script src="mods/mod_example/mod.js">, 关闭状态(需在模组管理器启用)。
 * 本文件覆盖模组系统的每一个扩展点, 每个字段/钩子都有注释说明:
 *
 *  def = {
 *    meta       展示信息(name/apiVersion/icon/defaultOn/desc)
 *    requires   前置模组(未加载则"应用"报错; 排序在后会被自动调整)
 *    config     覆盖最底层配置(棋盘尺寸/格子像素/地形参数), 深合并进 Core.config
 *    objects    追加自定义物体(进物体坞, 可含不可摆放物)
 *    rules      声明式规则(层归属/重叠/预览/变量), 深合并进 Core.rules
 *    patches    补丁: 覆盖或 wrap 包裹 Core 上的任意底层函数,
 *               'game.方法名' 可覆盖游戏类的任意方法(含 GUI 绘制)
 *    hooks      链式判定钩子(update 每回合 / onShot 落点 / evaluate 摆放校验)
 *    observe    观察钩子(result: 每炮结算通知, 只读统计/触发副作用)
 *  }
 */
(function (g) {
'use strict';
g.ModEngine.registerMod('mod_example', {
    /* ============ 展示信息 ============ */
    meta: {
        name: '示例模组',
        apiVersion: 2,
        icon: 'icon.png',           // 可选: 指定本模组目录下图标文件名
                                    // 缺省自动找 mods/mod_example/icon.png,
                                    // 仍没有则管理器/左上角图标条用纯黑代替
        defaultOn: false,           // 是否默认启用(管理器初始勾选)
        desc: '全功能教学: 演示配置覆盖/自定义物体/层规则/补丁替换与 wrap 包裹/'
            + 'GUI 方法覆盖/每回合钩子/落点钩子/摆放校验/结算观察。',
    },

    /* ============ 前置模组 ============ */
    requires: ['mode_default'],   // 未加载时"应用"报错; 排序在后自动调整

    /* ============ 底层配置覆盖(config) ============
     * 深合并进 Core.config, 游戏启动时读取:
     *   boardSize       棋盘边长(默认 10) —— 会级联影响 AI/服务器
     *                   (房间两侧模组列表经哈希同步, 双端一致才安全)
     *   cell            每格像素(默认 36)
     *   terrain         内置噪声地形参数:
     *     grid          噪声网格数(默认 4)
     *     minLand       陆地最大连通块最小格数(默认 20)
     *     minSea        海面最大连通块最小格数(默认 20)
     * 下面演示改格子像素(视觉级, 无联机风险); 棋盘尺寸示例已注释。 */
    config: {
        cell: 40,                 // 每格 40px(默认 36)
        // boardSize: 12,         // 12x12 大棋盘(需双端同装此模组)
        terrain: { grid: 5, minLand: 25, minSea: 25 },
    },

    /* ============ 追加自定义物体(objects) ============
     * 与 mode_default 的物体同一格式; name 冲突时先装入者优先(默认模组先载)。
     * shape: 坐标对数组 [[r,c],...] 或 0/1 矩阵([[1,0,1]])均可;
     * adj: 图片内容相对 shape 的朝向偏移 [rot, mirror], 绘制时求逆合成。 */
    objects: [
        { name: 'drone', label: '无人机', img: '1.png', placeable: true,
          shape: [[0, 0], [0, 1]], adj: [0, 0] },
        /* 不可摆放物示例(placeable:false): 不进物体坞, 由钩子管理 ——
         * { name: 'mine', label: '水雷', img: '1.png', placeable: false,
         *   hidden: true, shape: [[0, 0]] }, */
    ],

    /* ============ 声明式规则(rules) ============
     * 深合并进 Core.rules —— 与服务器权威判定同源; 谓词:
     *   always                      恒真(兜底层)
     *   touches: "key" / ["key","key@upper"]  与某物体(可带层限定)有交集
     *   fullyOn: "land"|"sea"       实际占格全部在陆/海(经典地形模式)
     *   balanced                    车体陆基平衡(沿长轴三段, 任意两段有陆或中段有陆)
     *   var: "$名"                  引用 vars 区参数(对局中可被事件更新)
     *   any / all / not             组合子, 任意嵌套
     * pick 按顺序命中即定层; 全不命中走 fallback('reject'=悬空不合法)。 */
    rules: {
        vars: {
            droneNeedsLand: true,   // 自定义变量, 供下方 pick 里 var 谓词引用
        },
        layers: {
            drone: {   // 新物体的层规则: 与 mode_default 里 1/2 碰头 -> 上层
                layers: ['lower', 'upper'],
                pick: [
                    { if: { touches: 'tree' }, layer: 'upper' },
                    { if: { var: '$droneNeedsLand' }, layer: 'lower' },
                ],
                fallback: 'reject',
            },
        },
        overlap: {
            // 追加同层互斥组(与 mode_default 的组并存)
            sameLayer: [ ['drone'] ],
            // 跨层共格白名单(可选): [['drone','tree']] 允许 drone 与 tree 跨层共格
            // crossLayer: [ ['drone','tree'] ],
        },
        preview: {
            overlapCells: true,      // 同层重叠格标红
            noSupportCells: true,    // 悬空格标红
            treeRootCells: true,     // 树根离地标红
            hookRejectCells: true,   // evaluate 的 rejectCells 标红
        },
        place: {
            insideShape: true,       // 占格必须落在 mapshape=1 内(若配置 mapshape)
            maxItems: 2,             // 可摆放物体数上限
        },
    },

    /* ============ 补丁(patches) ============
     * 两种写法:
     *   '路径': 值               -> 直接替换
     *   '路径': { wrap: fn }     -> 包裹: fn(prev) 返回新实现, prev 是
     *                               之前(更低优先级模组/内置)的实现, 可调用它
     * 路径以 'game.' 开头 -> 覆盖 Game 类的原型方法(任意方法含 GUI 绘制);
     * 其余路径 -> 覆盖 Core 上的字段(canPlace/genTerrain/config.* 等底层)。 */
    patches: {
        /* --- 底层逻辑: 摆放判定 wrap(在原判定之上加额外约束) --- */
        canPlace: { wrap: prev => function (objs, obj, r, c, terrain) {
            // 先跑原判定(mode_default 的层模型); 不合法直接 false
            if (!prev(objs, obj, r, c, terrain)) return false;
            // 额外规则演示: 无人机(drone)不能放在最外圈
            if (obj.key === 'drone'
                && (r === 0 || c === 0
                    || r >= terrain.length - 1 || c >= terrain.length - 1))
                return false;
            return true;
        } },

        /* --- 底层逻辑: 地形生成 wrap(生成后再挖一个小湖) --- */
        genTerrain: { wrap: prev => function () {
            const t = prev();                 // 先用内置噪声地形
            const N = t.length;
            const cr = 2 + Math.floor(Math.random() * (N - 4));
            const cc = 2 + Math.floor(Math.random() * (N - 4));
            for (const [dr, dc] of [[0, 0], [0, 1], [1, 0], [1, 1]])
                t[cr + dr][cc + dc] = false;  // 挖 2x2 湖(改陆为海)
            return t;
        } },

        /* --- GUI: 覆盖 Game 原型方法(画完我方海图后加水印) ---
         * 游戏类的任意方法都能这样覆盖 —— 包括 drawMine/drawEnemyBoard/
         * _fireResult/_battleFlash/_hsPanel/_buildDock 等最上层界面与回合逻辑入口。 */
        'game.drawMine': { wrap: prev => function () {
            const r = prev.apply(this, arguments);   // 先照常绘制
            try {
                const cv = document.getElementById('mineCv')
                    || (this.mineCv || null);
                if (cv && cv.getContext) {
                    const ctx = cv.getContext('2d');
                    ctx.save();
                    ctx.globalAlpha = 0.18;
                    ctx.font = '16px sans-serif';
                    ctx.fillStyle = '#fff';
                    ctx.fillText('mod_example', 8, cv.height - 10);
                    ctx.restore();
                }
            } catch (e) { /* 绘制层异常不影响游戏 */ }
            return r;
        } },

        /* --- 直接替换示例(非 wrap): 覆盖战斗横幅文字 ---
         * 'game._battleFlash': function () { ... }  // 完全替换, 不调原实现 */
    },

    /* ============ 链式判定钩子(hooks) ============
     * update(ctx): 权威端每次开火结算后调用(每回合) —— 不可摆放物/状态机;
     *   ctx = { board, uids, flyOf(uid)->{r,c}|null, setFly(uid,r,c), random01() }
     *   返回 { changed:true } 表示有状态变化(客户端会重绘)。
     * onShot(ctx): 每炮落点判定链(与服务器权威同源):
     *   ctx = { shooter, target, r, c, flyOf(target) }
     *   返回 { hit:true, kills:true, res:'sunk', reason } 即接管本炮结果;
     *   返回 { hit:false }/undefined -> 交给后续钩子/常规判定。
     * evaluate(ctx): 摆放校验链(预览红格联动):
     *   ctx = { board, objs, layerOf, touches, fullyOn, cellsOf, vars }
     *   返回 { ok:false, rejectCells:[[r,c]...] } -> 对应格标红且禁止摆放。 */
    hooks: {
        /* 演示: 每回合给"mine"不可摆放物做随机游走(与苍蝇同款接口) */
        update(ctx) {
            for (const uid of ctx.uids) {
                const m = ctx.flyOf(uid);          // 这里复用 flyOf 槽位演示
                if (!m) continue;
                const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
                const d = dirs[Math.floor(ctx.random01() * 4)];
                const nr = m.r + d[0], nc = m.c + d[1];
                if (nr >= 0 && nr < ctx.board.length
                    && nc >= 0 && nc < ctx.board.length)
                    ctx.setFly(uid, nr, nc);
            }
            return { changed: true };
        },
        /* 演示: 落点在(0,0)时报" reefs 击中"(不接管结果, 仅演示返回格式) */
        onShot(ctx) {
            if (ctx.r === 0 && ctx.c === 0)
                return { hit: false, note: '礁区(演示钩子被调用)' };
            return { hit: false };
        },
        /* 演示: 两个"点组"物体任意占格至少隔 1 格(切比雪夫距离>=2) */
        evaluate(ctx) {
            const a = ctx.objs.find(o => o.key === '1' && o.placed);
            const b = ctx.objs.find(o => o.key === '2' && o.placed);
            if (!a || !b) return { ok: true };
            for (const pa of ctx.cellsOf(a))
                for (const pb of ctx.cellsOf(b)) {
                    const d = Math.max(Math.abs(pa[0] - pb[0]),
                        Math.abs(pa[1] - pb[1]));
                    if (d < 2)
                        return { ok: false, rejectCells: [pa, pb] };
                }
            return { ok: true };
        },
    },

    /* ============ 观察钩子(observe) ============
     * result(res, game): 每炮结算后通知(只读, 勿改 res) ——
     *   可用于成就/统计/外部播报。game 为本端 Game 实例。 */
    observe: {
        result(res, game) {
            // 示例: 射手击中时在控制台留痕(演示用, 正式模组可静默)
            if (res && res.hit && typeof console !== 'undefined')
                console.log('[mod_example] 命中 @', res.r, res.c);
        },
    },
});
})(typeof window !== 'undefined' ? window : global);
