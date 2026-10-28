/* ===== 标准动物海战 — 基础模组(v2) =====
 * 默认启用、最低优先级(最先加载, 可被后续模组覆盖)。
 * 自注册: <script src="mods/mode_default/mod.js"> 后由 mod_engine 装配。
 * 本文件即模组全部内容(物体+层规则), 修改后刷新页面生效, 离线可用。 */
(function (g) {
'use strict';
g.ModEngine.registerMod('mode_default', {
    meta: {
        name: '标准动物海战',
        apiVersion: 2,
        defaultOn: true,   // 默认启用(管理器初始已在"已加载"且排最上=最先加载)
        desc: '基础规则模组: 5 物体 + 层模型(树占两层/车叠树免平衡/'
            + '同层动物互不重叠)。其他模组可 requires 本模组作为前置。',
    },
    /* ---- 物体定义(追加到 Core.objects, 进物体坞) ----
     * shape: 坐标对; adj: 图片内容相对形状的朝向偏移; img: 本模组 img/ 下。 */
    objects: [
        { name: 'monkey',  label: '猴子',     img: '猴子.png',
          shape: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2]], adj: [0, 0] },
        { name: 'train',   label: '绿皮火车', img: '绿皮火车.png',
          shape: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]], adj: [0, 0] },
        { name: 'tree',    label: '树',       img: '树.png',
          shape: [[0, 0], [0, 1], [0, 2], [1, 1], [2, 1]], adj: [2, 0] },
        { name: 'octopus', label: '八爪鱼',   img: '八爪鱼.png',
          shape: [[0, 0], [0, 1], [1, 0], [1, 1]], adj: [0, 0] },
        { name: 'squid',   label: '鱿鱼',     img: '鱿鱼.png',
          shape: [[0, 0], [0, 1], [0, 2], [1, 0]], adj: [1, 1] },
    ],
    /* ---- 层模型(单一真源, 客户端预览与服务器权威判定同源) ----
     * 树: 占上下两层, rootOn 要求树根在陆(树冠可悬海);
     * 车: 叠树->上层(免平衡), 否则陆基平衡->下层, 都不满足->不合法;
     * 猴: 碰树或上层车->上层, 否则全陆或下层车->下层, 悬空->不合法;
     * 海物: 碰上层车->上层, 否则全海或下层车->下层, 悬空->不合法;
     * 同层动物互不重叠; 不同层可共格。 */
    rules: {
        layers: {
            tree: {
                layers: ['both'],
                rootOn: 'land',
                pick: [ { if: { always: true }, layer: 'both' } ],
            },
            train: {
                layers: ['lower', 'upper'],
                pick: [
                    { if: { touches: 'tree' }, layer: 'upper' },
                    { if: { balanced: true }, layer: 'lower' },
                ],
                fallback: 'reject',
            },
            monkey: {
                layers: ['lower', 'upper'],
                pick: [
                    { if: { any: [ { touches: 'tree' },
                        { touches: 'train@upper' } ] }, layer: 'upper' },
                    { if: { any: [ { fullyOn: 'land' },
                        { touches: 'train@lower' } ] }, layer: 'lower' },
                ],
                fallback: 'reject',
            },
            octopus: {
                layers: ['lower', 'upper'],
                pick: [
                    { if: { touches: 'train@upper' }, layer: 'upper' },
                    { if: { any: [ { fullyOn: 'sea' },
                        { touches: 'train@lower' } ] }, layer: 'lower' },
                ],
                fallback: 'reject',
            },
            squid: {
                layers: ['lower', 'upper'],
                pick: [
                    { if: { touches: 'train@upper' }, layer: 'upper' },
                    { if: { any: [ { fullyOn: 'sea' },
                        { touches: 'train@lower' } ] }, layer: 'lower' },
                ],
                fallback: 'reject',
            },
        },
        overlap: { sameLayer: [ ['monkey', 'octopus', 'squid'] ] },
        preview: { overlapCells: true, noSupportCells: true, treeRootCells: true },
        vars: {},
    },

    patches: {
        /* ---- 胜利奖杯(本模组专属演出) ----
         * 🏆 在赢家名条上方淡入放大后呆住, 常驻直到退出对战
         * (_backToMenu 统一清理 .winTrophy)。挂在标准模组:
         * 未装 mode_default 的模组组合(如现代战争)不显示奖杯。 */
        'game._endGame': { wrap: prev => function (msg, winnerUid) {
            const r = prev.apply(this, arguments);
            try {
                if (winnerUid && typeof this._crownFly === 'function')
                    this._crownFly(winnerUid);   // 播完常驻赢家名条上方
            } catch (e) { /* 演出层异常不影响对局 */ }
            return r;
        } },
    },
});
})(typeof window !== 'undefined' ? window : global);
