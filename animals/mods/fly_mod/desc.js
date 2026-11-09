// 模组元数据(与 mod.js 内 meta 保持一致; script 装载, file:// 可用)
window.MODS_DESC = window.MODS_DESC || {};
window.MODS_DESC["fly_mod"] = {
  "meta": {
    "name": "苍蝇机制",
    "apiVersion": 2,
    "defaultOn": false,
    "desc": "每方一只 1x1 苍蝇: 不可摆放物, 每回合随机游走, 被打中直接判整队阵亡。前置: 标准动物海战 / 现代战争 二选一。"
  },
  "requires": [],
  "requiresAny": [
    "mode_default",
    "mod_modern"
  ]
};
