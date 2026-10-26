/* ===== 标准动物海战(默认模组) — 与内置规则等价的模组化版本 =====
 * 自注册: <script src="mods/mode_default/mod.js"> 后由 mod_engine 装配。
 * 本文件即模组全部内容(数据+规则), 修改后刷新页面生效, 离线可用。
 */
(function (g) {
'use strict';
g.ModEngine.registerMod('mode_default', {
    meta: {
        name: '标准动物海战',
        apiVersion: 1,
        desc: '内置动物版规则的模组化版本: 5 物体 + 噪声地形 + 层模型'
            + '(树占两层/车叠树免平衡/同层动物互不重叠)',
    },
    /* ---- 物体与棋盘 ---- */
    items: {
        imgrace: 45,            // 实际 img 图片多少像素的正方形代表一格
        mapshape: 'gen',        // 'gen'=按 terrain 参数随机噪声生成陆/海
        terrain: { minLand: 20, minSea: 20, grid: 4 },
        items: [
            { name: 'monkey',  label: '猴子',     img: '猴子.png',     placeable: true,
              shape: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2]], adj: [0, 0] },
            { name: 'train',   label: '绿皮火车', img: '绿皮火车.png', placeable: true,
              shape: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]], adj: [0, 0] },
            { name: 'tree',    label: '树',       img: '树.png',       placeable: true,
              shape: [[0, 0], [0, 1], [0, 2], [1, 1], [2, 1]], adj: [2, 0] },
            { name: 'octopus', label: '八爪鱼',   img: '八爪鱼.png',   placeable: true,
              shape: [[0, 0], [0, 1], [1, 0], [1, 1]], adj: [0, 0] },
            { name: 'squid',   label: '鱿鱼',     img: '鱿鱼.png',     placeable: true,
              shape: [[0, 0], [0, 1], [0, 2], [1, 0]], adj: [1, 1] },
        ],
    },
    /* ---- 层模型(单一真源, 与服务器权威判定同源) ----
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
        overlap: {
            sameLayer: [ ['monkey', 'octopus', 'squid'] ],
        },
        preview: {
            overlapCells: true,
            noSupportCells: true,
            treeRootCells: true,
        },
        vars: {},
    },
});
})(typeof window !== 'undefined' ? window : global);
