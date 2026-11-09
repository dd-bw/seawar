// 模组元数据(与 mod.js 内 meta 保持一致; script 装载, file:// 可用)
window.MODS_DESC = window.MODS_DESC || {};
window.MODS_DESC["bigmap"] = {
  "meta": {
    "name": "大地图海陆沙",
    "apiVersion": 2,
    "icon": "icon.svg",
    "desc": "20×20 大棋盘; 海/沙/陆三种地形, 沙滩夹在海陆之间, 生成偏向陆地多; 摆放规则与标准动物版一致(沙=陆); 主界面仅保留线下轮战; 红色主题背景。"
  },
  "requires": [
    "mode_default"
  ]
};
