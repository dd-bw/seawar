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
        vars: {
            land: ['monkey'],                                            // 陆生动物(核心落地/图层判定消费)
            z: { tree: 0, train: 1, monkey: 2, octopus: 3, squid: 4 },   // 击沉图像图层序(底->顶)
        },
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

        /* 覆盖核心 _crownFly: 🏆 从屏幕中央巨大淡入,
         * 然后飞到赢家名条上方落位常驻 —— 全程文档坐标
         * absolute, 随界面滚动而滚动; 退出对战由核心
         * _backToMenu 的全局 .winTrophy 清理收走 */
        'game._crownFly': function (winnerUid) {
            if (typeof document === 'undefined') return;
            const t = this._winnerPlate(winnerUid);
            if (!t) return;
            const m = t.parentElement || t;
            if (m.querySelector('.winTrophy')) return;
            const sx = (typeof window !== 'undefined'
              ? window.scrollX : 0);
            const sy = (typeof window !== 'undefined'
              ? window.scrollY : 0);
            const iw = (typeof window !== 'undefined'
              && window.innerWidth) || 800;
            const ih = (typeof window !== 'undefined'
              && window.innerHeight) || 600;
            const c = document.createElement('span');
            c.className = 'winTrophy';
            c.textContent = '\uD83C\uDFC6';   // 🏆
            c.style.cssText = 'position:absolute;z-index:60;'
              + 'pointer-events:none;line-height:1;font-size:170px;'
              + 'opacity:0;left:' + Math.round(sx + iw / 2) + 'px;top:'
              + Math.round(sy + ih / 2) + 'px;'
              + 'transform:translate(-50%,-50%) scale(.3);'
              + 'transition:opacity .55s ease, transform .55s ease;';
            document.body.appendChild(c);
            requestAnimationFrame(() => requestAnimationFrame(() => {
                c.style.opacity = '1';
                c.style.transform = 'translate(-50%,-50%) scale(1)';
            }));
            setTimeout(() => {
                if (!c.isConnected) return;
                const rc = t.getBoundingClientRect();
                const tx = sx + rc.left + rc.width / 2;   // 名条中心
                const ty = sy + rc.top - 34;              // 名条上沿外
                c.style.transition = 'left .7s cubic-bezier(.3,.7,.3,1),'
                  + 'top .7s cubic-bezier(.3,.7,.3,1),'
                  + 'font-size .7s ease;';
                c.style.left = Math.round(tx) + 'px';
                c.style.top = Math.round(ty) + 'px';
                c.style.fontSize = '44px';
            }, 650);
        },
    },
});
})(typeof window !== 'undefined' ? window : global);
