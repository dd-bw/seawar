// 模组元数据(与 mod.js 内 meta 保持一致; script 装载, file:// 可用)
window.MODS_DESC = window.MODS_DESC || {};
window.MODS_DESC["fly_deathrattle"] = {
  "meta": {
    "name": "苍蝇亡语",
    "apiVersion": 2,
    "defaultOn": false,
    "desc": "苍蝇被击中: 立即暂停正常回合开启亡语回合 —— 半透明苍蝇巨影盖住被击中者海图(随滚动), 9 只小苍蝇旋转飞向 3×3 逐格爆炸; 开完战败, 炸中别人的苍蝇则连锁亡语。要求前置: 苍蝇机制。仅轮战模式生效。"
  },
  "requires": [
    "fly_mod"
  ]
};
