/* tools/gen-mods-list.mjs —— 构建期模组清单生成
 * git push 后 EdgeOne 构建时运行(edgeone.json buildCommand):
 * 扫描 animals/mods/ 下含 mod.js 的子目录, 生成静态 animals/mods/list.json。
 * 新模组文件夹推上来 -> 构建即收录 -> 页面自动识别, 全程零代码改动。
 * 与运行时 /api/mods(函数内 fs 扫描)双保险: 函数探测不到文件树时,
 * 客户端落到这份构建期清单。 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const modsDir = path.join(root, 'animals', 'mods');
let dirs = [];
try {
    dirs = fs.readdirSync(modsDir, { withFileTypes: true })
        .filter(e => e.isDirectory()
            && fs.existsSync(path.join(modsDir, e.name, 'mod.js')))
        .map(e => e.name);
} catch (e) {
    console.error('[gen-mods-list] 扫描失败:', e.message);
    process.exit(1);   // 构建失败醒目: 模组清单是部署的一部分
}
fs.writeFileSync(path.join(modsDir, 'list.json'),
    JSON.stringify({ dirs, src: 'build' }, null, 2) + '\n');
console.log('[gen-mods-list] animals/mods/list.json <-', dirs.join(', '));
