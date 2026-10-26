/* ===== 模组清单(可用模组 + 默认启用 + 优先级) =====
 * UMD: 浏览器挂 window.MODS_MANIFEST, 服务器(node server.js) require 后
 * 挂 global.MODS_MANIFEST —— 客户端与服务器用同一份清单。
 * 优先级: 数字小者先装配(作为基础, 后装者覆盖同名规则)。
 * 新增模组: 建目录 mods/<dir>/mod.js + img/, 在下面加一行,
 *           并在 index.html 加 <script src="mods/<dir>/mod.js"></script>。 */
(function (g) {
'use strict';
g.MODS_MANIFEST = {
    mods: [
        { dir: 'mode_default', priority: 1,  defaultOn: true,
          desc: '标准动物海战(基础规则)' },
        { dir: 'fly_mod',      priority: 20, defaultOn: true,
          desc: '苍蝇机制(每方一只, 随机游走, 打中即整队阵亡)' },
        { dir: 'mod_example',  priority: 90, defaultOn: false,
          desc: '示例模组(教学用, 平时勿开)' },
    ],
};
})(typeof window !== 'undefined' ? window : global);
