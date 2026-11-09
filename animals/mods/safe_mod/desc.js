// 模组元数据(与 mod.js 内 meta 保持一致; script 装载, file:// 可用)
window.MODS_DESC = window.MODS_DESC || {};
window.MODS_DESC["safe_mod"] = {
  "meta": {
    "name": "安全模组",
    "apiVersion": 2,
    "icon": "icon.svg",
    "defaultOn": false,
    "desc": "紧急离场: 同时按住键盘按键超过 5 个立即关闭当前页面并跳转到预设网页(默认新建标签页)。右上角设置按钮可配置跳转网址, 记录在浏览器 localStorage(键 safeModUrl)。"
  },
  "requires": []
};
