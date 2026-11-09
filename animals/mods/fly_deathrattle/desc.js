// 模组元数据(与 mod.js 内 meta 保持一致; script 装载, file:// 可用)
window.MODS_DESC = window.MODS_DESC || {};
window.MODS_DESC["fly_deathrattle"] = {
  "meta": {
    "name": "苍蝇亡语",
    "apiVersion": 2,
    "defaultOn": false,
    "desc": "苍蝇被击中: 开启亡语回合 —— 苍蝇巨影盖住海图, 9 只小苍蝇飞向 3×3 逐格爆炸; 打中自己的苍蝇判战败, 炸中别人的则连锁亡语。前置: 苍蝇机制。仅轮战模式生效。"
  },
  "requires": [
    "fly_mod"
  ]
};
