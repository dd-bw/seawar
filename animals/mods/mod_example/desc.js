// 模组元数据(与 mod.js 内 meta 保持一致; script 装载, file:// 可用)
window.MODS_DESC = window.MODS_DESC || {};
window.MODS_DESC["mod_example"] = {
  "meta": {
    "name": "示例模组",
    "apiVersion": 2,
    "icon": "icon.png",
    "defaultOn": false,
    "desc": "全功能教学: 演示配置覆盖/自定义物体/层规则/补丁替换与 wrap 包裹/GUI 方法覆盖/每回合钩子/落点钩子/摆放校验/结算观察。"
  },
  "requires": [
    "mode_default"
  ]
};
