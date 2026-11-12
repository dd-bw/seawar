// 模组元数据(与 mod.js 内 meta 保持一致; script 装载, file:// 可用)
window.MODS_DESC = window.MODS_DESC || {};
window.MODS_DESC["point_line_sym"] = {
  "meta": {
    "name": "点线对称",
    "apiVersion": 2,
    "icon": "icon.svg",
    "defaultOn": false,
    "desc": "数学工具: 精确输入点/线(分数/√k/字母), 坐标系滚轮缩放拖拽; 支持任意曲线方程(如 x^2+y^2=25, ^幂/字母滑条)绘制并数值求交点; 对称支持点/线(精确)与曲线(以点/线为心或轴, 复合对称公式), 连线/中垂; 选中线显示五种形式, 精确计算显示分数与根号。"
  },
  "requires": []
};
