/* ===== 现代战争 · 阵营 A 数据文件 =====
 * 阵营文件约定(放 camps/ 目录, 自注册):
 *   - load.js 先行, 定义 ModModern.registerCamp 后再载入本文件;
 *   - 新增阵营 = 在 img/ 放图片 + 加 camp_N.js(编号顺延)即可, 详见 readme.md;
 *   - 字段: name 阵营显示名; units 物体表 ——
 *       id      全局唯一(建议 '阵营前缀_名'), 决定 img/ 里的图片名;
 *       name    显示名; shape 占地(相对格); traits 特性文案;
 *       place   摆放要求: 'sea'全落海 | 'land'全落陆 | 'both'不限(缺省)
 *                       | 'balanced'跨海陆(足印须同时含海格与陆格);
 *       stats   { armor 重甲, pierce 破甲, stealth 隐身 };
 *       patterns 攻击/侦查图案 { name, type:'attack'|'recon', w, h };
 *       desc    军火库详情; hidden true=不入军火库(「部署:」召唤单位);
 *       grid_width 图片里多少像素对应一格(默认 45); offset 图片在 shape 上的
 *                 平移 [x,y](格); dock_img 物体坞专用图(缺省用主图);
 *                 dock_rate 坞里缩放倍率(默认 1); dock_offset 坞里偏移(px);
 *                 killed_img 击沉显示图(缺省用主图)
 *       img     图片文件名(在 mod_modern/img/ 下), 省略取 id 推导;
 *       grid_width 图片里多少像素对应一格(默认 45), 密度绘制基准;
 *       offset    图片平移 [x,y] (单位: 格, 正=右下/负=左上, 默认 [0,0]) */
window.ModModern.registerCamp('A', {
    name: '阵营 A',
    icon: 'A.png',
    units: [
        { id: 'A_m1', place: 'land', name: 'M1艾布拉姆斯', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]],
          traits: '重甲III', stats: { armor: 3, pierce: 0, stealth: 0 },
          patterns: [ { name: '3x3伤害', type: 'attack', w: 3, h: 3 } ],
          desc: '重甲主战坦克，可以发射高爆弹造成3x3伤害', img: 'm1.png', grid_width: 150 },
        { id: 'A_f35', place: 'both', name: 'F35闪电II', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,1]],
          traits: '隐身IV', stats: { armor: 0, pierce: 0, stealth: 4 },
          patterns: [ { name: '2x4伤害', type: 'attack', w: 4, h: 2 },
                      { name: '4x4侦查', type: 'recon', w: 4, h: 4 } ],
          desc: '可以最大限度规避侦查的隐身战机，自身也有航空侦察及对地打击能力', img: 'f35.png' , grid_width: 150},
        { id: 'A_ford', place: 'sea', name: '福特级航母', shape: [[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[1,1],[1,2],[1,3],[1,4]],
          traits: '重甲II，破甲I', stats: { armor: 2, pierce: 1, stealth: 0 },
          patterns: [ { name: '2x6伤害', type: 'attack', w: 6, h: 2 },
                      { name: '3x4伤害', type: 'attack', w: 4, h: 3 } ],
          desc: '一艘航空母舰，搭载的舰载机能为它带来巨大攻击范围，但庞大体积也使它更易被命中。', img: 'ford.png' ,grid_width:150},
        { id: 'A_bradley', place: 'land', name: '布雷德利战车', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]],
          traits: '装甲I，部署：突击小队', stats: { armor: 1, pierce: 0, stealth: 0 },
          patterns: [ { name: '1x5伤害', type: 'attack', w: 5, h: 1 },
                      { name: '2x3伤害', type: 'attack', w: 3, h: 2 } ],
          desc: '一辆步兵战车。在拥有机关炮与反坦克导弹火力同时，还能运载步兵班组。', img: 'bradley.png',grid_width:150,
          /* accessory 附属物: 与外层物体完全相同的定义格式
           * (id/place/name/shape/img...), 展开进物体坞/图片链;
           * hidden: true = 不入军火库, 由本单位的"部署：XXX"特性召唤 */
          accessory: [
            { id: 'A_squad', place: 'land', name: '突击小队', shape: [[0,0],[0,1],[0,2]],
              traits: '轻步兵', stats: { armor: 0, pierce: 0, stealth: 0 },
              patterns: [ { name: '1x3扫射', type: 'attack', w: 3, h: 1 } ],
              desc: '由布雷德利释放的步兵单位。', hidden: true, img: 'squad.png' ,grid_width:150},
          ] },
        { id: 'A_m109', place: 'land', name: 'M109帕拉丁', shape: [[0,0],[0,1],[0,2],[0,3],[1,0],[1,1],[1,2],[1,3]],
          traits: '破甲II', stats: { armor: 0, pierce: 2, stealth: 0 },
          patterns: [ { name: '3x3伤害', type: 'attack', w: 3, h: 3 } ],
          desc: '一台自行榴弹炮。防护较为薄弱，但没人想被它的大口径炮弹击中。', img: 'm109.png',grid_width:150 },
        { id: 'A_a10', place: 'both', name: 'A10疣猪', shape: [[0,1],[1,0],[1,1],[1,2],[2,1]],
          traits: '破甲II', stats: { armor: 0, pierce: 2, stealth: 0 },
          patterns: [ { name: '1x6伤害', type: 'attack', w: 6, h: 1 },
                      { name: '2x4伤害', type: 'attack', w: 4, h: 2 } ],
          desc: '搭载转管机炮与空对地飞弹的飞行坦克杀手。', img: 'a10.png' ,grid_width:150}
    ]
}，{ id: 'A_virginia', place: 'sea', name: '弗吉尼亚级潜艇', shape: [[0,0],[0,1],[0,2],[0,3],[1,0],[1,1],[1,2],[1,3]],
          traits: '隐身VII', stats: { armor: 0, pierce: 0, stealth: 7 },
          patterns: [ { name: '交叉鱼雷阵', type: 'attack', w: 3, h: 5, shape: [
            [0,1],
            [1,0],[1,1],[1,2],
            [2,1],
            [3,0],[3,1],[3,2],
            [4,1]
          ] } ],
          desc: '游弋在深海的幽灵，拥有极高的隐匿性。发射的集束鱼雷轨迹呈奇特的交叉状。', img: 'virginia.png', grid_width: 150 },
        { id: 'A_nasa', place: 'land', name: 'NASA总部', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,0],[2,1],[2,2]],
          traits: '部署：20%概率召唤外星人', 
          summon: { target: 'A_alien', chance: 0.2 },
          stats: { armor: 0, pierce: 0, stealth: 0 },
          patterns: [],
          desc: '表面上毫无防备的航天机构。有传言说，他们秘密联系了外星势力…', img: 'nasa_hq.png', grid_width: 150 },
        { id: 'A_alien', place: 'both', name: '骑着好奇号的外星人', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,0],[2,1],[2,2]],
          traits: '重甲IV', stats: { armor: 4, pierce: 0, stealth: 0 },
          patterns: [ { name: '死光射线', type: 'attack', w: 6, h: 6, shape: [
            [0,0], [2,0], [4,0],
            [0,2],[1,2],[2,2],[3,2],[4,2],[5,2],
            [0,3],[1,3],[2,3],[3,3],[4,3],[5,3],
            [0,5], [2,5], [4,5]
          ] }, { name: '广域深空扫描', type: 'recon', w: 5, h: 4 } ],
          desc: '搭载着未知外星生命体。它的武器系统与常规物理规则截然不同。', hidden: true, img: 'alien_curiosity.png', grid_width: 150 });
