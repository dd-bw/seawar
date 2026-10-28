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
 *    hooks      链式判定钩子(预留: 引擎已装载但当前未接线, 不生效)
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
        /* 不可摆放物示例(placeable:false): 不进物体坞 —— 注意底层专用槽位
         * (flySpawn/flyWander/flyHit)当前只服务 fly; 其他隐藏物需自给逻辑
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
        /* preview/place 是预留声明位: 引擎会合并存储 preview, 但当前
         * 预览标红直接由判定结果驱动, 不消费这些开关 —— 写上无害, 别指望生效 */
        preview: {
            overlapCells: true,      // 预留
            noSupportCells: true,    // 预留
        },
        // place: { insideShape: true, maxItems: 2 },   // 预留: 引擎尚未合并此区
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
                const cv = this.mineC            // 我方画布(Game 属性真名)
                    || document.getElementById('mineC') || null;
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

    /* ============ 链式判定钩子(hooks) —— 预留接口, 当前不生效 ============
     * 引擎会把 hooks 装进 Core.hookUpdate/hookOnShot/hookEvaluate 链,
     * 但当前版本客户端/服务器都没有消费点 —— 写了不报错, 也不生效。
     * 现阶段请用等效替代: patches.canPlace(摆放判定)/patches.genTerrain
     * (地形)/patches['game.*'](任意回合与 GUI 方法)/observe.result(结算)。 */
    hooks: {},

    /* ============ 观察钩子(observe) ============
     * result(ctx): 每炮结算后通知(只读, 勿改 res) ——
     *   引擎以【单参数】ctx = { res: 结算对象, game: Game 实例 } 调用。 */
    observe: {
        result(ctx) {
            // 示例: 射手击中时在控制台留痕(演示用, 正式模组可静默)
            const res = ctx && ctx.res;
            if (res && res.hit && typeof console !== 'undefined')
                console.log('[mod_example] 命中 @', res.r, res.c);
        },
    },
});
})(typeof window !== 'undefined' ? window : global);
